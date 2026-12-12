"""Record-level authorization (who may touch *which* patient / document / department).

Route-level role checks live in ``app.core.rbac.RBAC_MATRIX``; this module answers the
second question once a role is allowed onto a route. Scoping rules:

* ``hospital_admin``  – global access.
* ``doctor``/``nurse`` – READ/WRITE on patients listed in ``user.patient_access``;
  unlinked documents are visible so they can be reviewed and linked.
* ``department_head`` – READ on patients who have at least one ``Visit`` in a department
  listed in ``user.department_access``. WRITE only where a caller opts in with
  ``allow_department_write=True`` (duplicate-record reconciliation).
* ``compliance``      – audit logs (read/export) only; no patient records.
* ``it``              – system configuration only; no patient records.
"""
import json
from enum import Enum
from typing import List, Optional

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session
import structlog

from app.models.user import UserRole
from app.core.security import User
from app.models.document import Document
from app.models.patient import Patient

log = structlog.get_logger(__name__)

class ResourceType(str, Enum):
    PATIENT = "patient"
    DOCUMENT = "document"
    DASHBOARD = "dashboard"
    REPORT = "report"
    AUDIT_LOG = "audit_log"
    SYSTEM_CONFIG = "system_config"

class Operation(str, Enum):
    READ = "read"
    WRITE = "write"
    DELETE = "delete"
    EXPORT = "export"


def _role(user: User) -> str:
    role = getattr(user, "role", None)
    return str(getattr(role, "value", role) or "").lower()


def _dept_access(user: User) -> List[str]:
    """``department_access`` may arrive as a list or a JSON-encoded string."""
    value = getattr(user, "department_access", None) or []
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except json.JSONDecodeError:
            value = [value]
    return [str(v) for v in value]


def _department_patient_ids_select(departments: List[str]):
    """SELECT of patient_ids with at least one visit in the given departments."""
    from app.models.visit import Visit
    return select(Visit.patient_id).where(Visit.department.in_(departments)).distinct()


class AuthorizationService:
    @staticmethod
    def _has_global_access(user: User, resource: ResourceType, operation: Operation) -> bool:
        """Evaluate access against the authorization matrix for global roles."""
        role = _role(user)

        if role == UserRole.HOSPITAL_ADMIN.value:
            return True

        if role == UserRole.COMPLIANCE.value:
            return resource == ResourceType.AUDIT_LOG and operation in (Operation.READ, Operation.EXPORT)

        if role == UserRole.IT.value:
            return resource == ResourceType.SYSTEM_CONFIG

        return False

    @staticmethod
    def _department_head_can_see_patient(user: User, patient_id: str, db: Optional[Session]) -> bool:
        departments = _dept_access(user)
        if not departments:
            return False
        from app.models.visit import Visit
        owns_session = db is None
        if owns_session:
            import app.database as database
            db = database.SessionLocal()
        try:
            hit = (
                db.query(Visit.visit_id)
                .filter(Visit.patient_id == str(patient_id), Visit.department.in_(departments))
                .first()
            )
            return hit is not None
        finally:
            if owns_session:
                db.close()

    @staticmethod
    def assert_can_access_patient(
        user: User,
        patient_id: str,
        operation: Operation = Operation.READ,
        db: Optional[Session] = None,
        allow_department_write: bool = False,
    ) -> None:
        """
        Verify the user has permission to perform the operation on the specified patient.
        """
        if AuthorizationService._has_global_access(user, ResourceType.PATIENT, operation):
            return

        role = _role(user)

        # Doctor / Nurse checks
        if role in (UserRole.DOCTOR.value, UserRole.NURSE.value):
            if operation not in (Operation.READ, Operation.WRITE):
                log.warning("authz.access_denied", user_id=str(user.id), role=role, resource="patient", operation=operation.value)
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Role not permitted to perform this operation.")

            patient_access = getattr(user, "patient_access", []) or []
            if str(patient_id) in patient_access:
                return

            log.warning("authz.access_denied", user_id=str(user.id), role=role, resource="patient", patient_id=str(patient_id))
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Not authorized to access patient {patient_id}")

        # Department heads: scoped by the departments of the patient's visits.
        if role == UserRole.DEPARTMENT_HEAD.value:
            write_ok = operation == Operation.WRITE and allow_department_write
            if (operation == Operation.READ or write_ok) and AuthorizationService._department_head_can_see_patient(user, patient_id, db):
                return
            log.warning("authz.access_denied", user_id=str(user.id), role=role, resource="patient", patient_id=str(patient_id), operation=operation.value)
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Not authorized to access patient {patient_id}")

        log.warning("authz.access_denied", user_id=str(user.id), role=role, resource="patient", patient_id=str(patient_id))
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Role not permitted to access patient records.")

    @staticmethod
    def assert_can_access_document(db: Session, user: User, document_id: str, operation: Operation = Operation.READ) -> None:
        """
        Verify the user has permission to perform the operation on the specified document.
        Uses the document's patient_id to determine access if it is linked.
        """
        if AuthorizationService._has_global_access(user, ResourceType.DOCUMENT, operation):
            return

        role = _role(user)

        doc = db.query(Document).filter(Document.document_id == document_id).first()
        if not doc or getattr(doc, "deleted_at", None) is not None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

        # Unlinked documents: doctors/nurses may access them to review and link them.
        if doc.patient_id is None:
            if role in (UserRole.DOCTOR.value, UserRole.NURSE.value):
                return
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Role not permitted to access unlinked documents.")

        # If it is linked, defer to patient access.
        AuthorizationService.assert_can_access_patient(user, doc.patient_id, operation, db=db)

    @staticmethod
    def assert_can_access_dashboard(user: User, department: Optional[str] = None) -> None:
        """
        Verify the user has permission to view the operational dashboards.
        """
        if AuthorizationService._has_global_access(user, ResourceType.DASHBOARD, Operation.READ):
            return

        role = _role(user)

        if role == UserRole.DEPARTMENT_HEAD.value:
            if not department:
                log.warning("authz.access_denied", user_id=str(user.id), role=role, reason="Department Heads cannot access the hospital-wide dashboard.")
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Department Heads are not authorized to view the hospital-wide dashboard.")

            if department in _dept_access(user):
                return

            log.warning("authz.access_denied", user_id=str(user.id), role=role, resource="dashboard", department=department)
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Not authorized to view dashboard for department '{department}'.")

        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Role not permitted to access operational dashboards.")

    @staticmethod
    def assert_can_export_report(user: User, department: Optional[str] = None) -> None:
        """
        Verify the user has permission to export reports.
        """
        if AuthorizationService._has_global_access(user, ResourceType.REPORT, Operation.EXPORT):
            return

        role = _role(user)

        if role == UserRole.DEPARTMENT_HEAD.value:
            if not department:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Department Heads cannot export hospital-wide reports.")
            if department in _dept_access(user):
                return
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Not authorized to export reports for department '{department}'.")

        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Role not permitted to export reports.")

    @staticmethod
    def assert_can_access_audit_logs(user: User) -> None:
        if AuthorizationService._has_global_access(user, ResourceType.AUDIT_LOG, Operation.READ):
            return
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Role not permitted to read audit logs.")

    @staticmethod
    def assert_can_access_system_config(user: User, operation: Operation) -> None:
        if AuthorizationService._has_global_access(user, ResourceType.SYSTEM_CONFIG, operation):
            return
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Role not permitted to access system configuration.")

    @staticmethod
    def get_patient_access_filter(user: User, column):
        """
        SQLAlchemy filter restricting ``column`` (a patient_id column) to the patients the
        user may read, or ``None`` if the user has global patient access.
        """
        if AuthorizationService._has_global_access(user, ResourceType.PATIENT, Operation.READ):
            return None

        role = _role(user)
        if role in (UserRole.DOCTOR.value, UserRole.NURSE.value):
            access_list = getattr(user, "patient_access", []) or []
            return column.in_(access_list)

        if role == UserRole.DEPARTMENT_HEAD.value:
            departments = _dept_access(user)
            if not departments:
                return column.in_([])
            return column.in_(_department_patient_ids_select(departments))

        # Deny by default
        return column.in_([])

    @staticmethod
    def get_department_access_filter(user: User, column):
        """
        SQLAlchemy filter restricting ``column`` (a department column) to the user's
        departments, or ``None`` for global access. Only meaningful for department heads;
        every other non-global role is denied.
        """
        if AuthorizationService._has_global_access(user, ResourceType.REPORT, Operation.READ):
            return None

        if _role(user) == UserRole.DEPARTMENT_HEAD.value:
            return column.in_(_dept_access(user))

        return column.in_([])

    @staticmethod
    def get_report_scope_filter(user: User, patient_column, department_column):
        """
        One filter per role for aggregate reports:
        doctors/nurses → their patients; department heads → their departments;
        admins → unrestricted (``None``); everyone else → nothing.
        """
        if AuthorizationService._has_global_access(user, ResourceType.REPORT, Operation.READ):
            return None
        role = _role(user)
        if role in (UserRole.DOCTOR.value, UserRole.NURSE.value):
            return AuthorizationService.get_patient_access_filter(user, patient_column)
        if role == UserRole.DEPARTMENT_HEAD.value:
            return AuthorizationService.get_department_access_filter(user, department_column)
        return patient_column.in_([])
