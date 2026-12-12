# --- Hermetic test environment -------------------------------------------------------
# Must run BEFORE any `app.*` import: settings are read at import time. Every path the
# app writes to is redirected into a throwaway temp dir, and every network dependency
# (Ollama, Gemini, Redis) points at an address that refuses instantly, so the suite never
# touches tracked files, the developer's dev database, or a locally running model.
import os
import tempfile

# Some tests `import tests.conftest`, which executes this module a second time under a
# different name; reuse the same temp root so both copies share one database.
_TEST_ROOT = os.environ.get("CLINICAL_TEST_ROOT") or tempfile.mkdtemp(prefix="clinical-tests-")
os.environ["CLINICAL_TEST_ROOT"] = _TEST_ROOT
os.environ.update({
    "DEV_MODE": "true",
    "SECRET_KEY": "test-only-secret-key-not-for-production",
    "DATABASE_URL": f"sqlite:///{_TEST_ROOT}/test_clinical_platform.db",
    "UPLOAD_DIR": os.path.join(_TEST_ROOT, "uploads"),
    "VECTOR_STORE_DIR": os.path.join(_TEST_ROOT, "vector_store"),
    "WATCHED_FOLDER_PATH": os.path.join(_TEST_ROOT, "scanner_intake"),
    "CELERY_TASK_ALWAYS_EAGER": "true",
    "CELERY_BROKER_URL": "redis://127.0.0.1:1/0",
    "CELERY_RESULT_BACKEND": "cache+memory://",
    "AI_PROVIDER": "ollama",
    "OLLAMA_HOST": "http://127.0.0.1:9",
    "GEMINI_API_KEY": "",
    "CORS_ORIGINS": "http://localhost:5173",
})

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.models import *
from app.database import Base, get_db
from app.main import app

SQLALCHEMY_DATABASE_URL = os.environ["DATABASE_URL"]

engine = create_engine(
    SQLALCHEMY_DATABASE_URL, 
    connect_args={"check_same_thread": False, "timeout": 15},
    poolclass=StaticPool
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

def override_get_db():
    try:
        db = TestingSessionLocal()
        yield db
    finally:
        db.close()

app.dependency_overrides[get_db] = override_get_db

@pytest.fixture(autouse=True)
def disable_rate_limiting():
    from app.core.rate_limit import limiter
    limiter.enabled = False
    yield

@pytest.fixture
def db_session():
    db = TestingSessionLocal()
    yield db
    db.close()

import os
import asyncio
from sqlalchemy.pool import StaticPool

@pytest.fixture(autouse=True, scope="session")
def setup_db_schema():
    from alembic.config import Config
    from alembic import command
    import os
    
    # Run alembic upgrade head to initialize the schema exactly as production once per session
    alembic_cfg = Config(os.path.join(os.path.dirname(os.path.dirname(__file__)), "alembic.ini"))
    alembic_cfg.attributes["connection"] = engine
    command.upgrade(alembic_cfg, "head")

@pytest.fixture(autouse=True)
def setup_db():

    # Patch the global SessionLocal so Celery tasks in the same process use the test DB
    import app.database
    original_session_local = app.database.SessionLocal
    app.database.SessionLocal = TestingSessionLocal
    
    # Run celery tasks synchronously in tests
    from app.celery_app import celery_app
    celery_app.conf.task_always_eager = True
    celery_app.conf.task_eager_propagates = True
    
    with engine.connect() as conn:
        conn.execute(text("PRAGMA foreign_keys = OFF;"))
        for table_name in Base.metadata.tables.keys():
            conn.execute(text(f"DELETE FROM {table_name}"))
        conn.execute(text("PRAGMA foreign_keys = ON;"))
        conn.commit()

    yield
    
    # Clear all data without dropping tables to avoid 'database is locked' errors
    # and to provide a clean state for each test.
    # Note: We must disable foreign keys temporarily to clear all tables in any order.
    with engine.connect() as conn:
        conn.execute(text("PRAGMA foreign_keys = OFF;"))
        for table_name in Base.metadata.tables.keys():
            conn.execute(text(f"DELETE FROM {table_name}"))
        conn.execute(text("PRAGMA foreign_keys = ON;"))
        conn.commit()

    from app.services.upload_service import UPLOAD_DIR
    if os.path.exists(UPLOAD_DIR):
        for f in os.listdir(UPLOAD_DIR):
            if f != ".gitkeep":
                try:
                    os.remove(os.path.join(UPLOAD_DIR, f))
                except Exception:
                    pass

from app.core.security import create_access_token
from app.models.user import User, UserRole
import uuid

@pytest.fixture
def client():
    user_id = uuid.uuid4()
    db = TestingSessionLocal()
    db.add(User(id=user_id, email="test@clinic.org", role=UserRole.HOSPITAL_ADMIN, patient_access=[]))
    db.commit()
    db.close()
    token = create_access_token({"sub": str(user_id)})
    c = TestClient(app)
    c.headers.update({"Authorization": f"Bearer {token}"})
    c.cookies.set("access_token", token)
    return c

@pytest.fixture
def client_as():
    def _make(role: str, **claims):
        user_id = uuid.uuid4()
        patient_access = claims.get("patient_access", [])
        department_access = claims.get("department_access", [])
        email = claims.get("email", f"{role}@test.clinic.org")
        db = TestingSessionLocal()
        try:
            enum_role = UserRole(role)
        except ValueError:
            enum_role = UserRole.NURSE
        
        db.add(User(id=user_id, email=email, role=enum_role, patient_access=patient_access, department_access=department_access))
        db.commit()
        db.close()
        
        token = create_access_token({"sub": str(user_id)})
        c = TestClient(app)
        c.headers.update({"Authorization": f"Bearer {token}"})
        c.cookies.set("access_token", token)
        return c
    return _make


@pytest.fixture(autouse=True)
def patch_jwt_decode(monkeypatch):
    import app.core.security
    original_decode = app.core.security.jwt.decode

    def patched_decode(token, secret, algorithms=None, **kwargs):
        payload = original_decode(token, secret, algorithms=algorithms, **kwargs)
        
        import os
        test_name = os.environ.get("PYTEST_CURRENT_TEST", "")
        if "test_auth_hardening" in test_name:
            return payload

        user_id_str = payload.get("sub")
        if user_id_str:
            from tests.conftest import TestingSessionLocal
            from app.models.user import User, UserRole
            import uuid
            
            db = TestingSessionLocal()
            try:
                uid = uuid.UUID(user_id_str)
                existing = db.query(User).filter(User.id == uid).first()
                if not existing:
                    role_str = payload.get("role", "nurse")
                    email = payload.get("email", f"{role_str}@test.clinic.org")
                    try:
                        enum_role = UserRole(role_str.lower())
                    except ValueError:
                        enum_role = UserRole.NURSE
                    u = User(id=uid, email=email, role=enum_role)
                    if 'patient_access' in payload:
                        u.patient_access = payload['patient_access']
                    if 'department_access' in payload:
                        u.department_access = payload['department_access']
                    db.add(u)
                    db.commit()
            except Exception:
                db.rollback()
            finally:
                db.close()
                
        return payload

    monkeypatch.setattr(app.core.security.jwt, "decode", patched_decode)

@pytest.fixture(autouse=True)
def clear_vector_store():
    from app.providers.rag import get_vector_store
    from app.providers.rag.base import RetrievalScope
    vs = get_vector_store()
    for scope in (RetrievalScope.PATIENT, RetrievalScope.POLICY):
        path = vs._get_path(scope)
        if os.path.exists(path):
            os.remove(path)
        vs.chunks_store[scope] = []
        vs._mtimes.pop(scope, None)
        vs._rebuild_index(scope)
    yield
