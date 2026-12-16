"""index_document must index a patient's verified values, whatever case the status is stored in."""
import uuid

from app.models.document import Document
from app.models.extracted_field import ExtractedField, VerificationStatus
from app.providers.rag.base import EmbeddingProvider, RetrievalScope
from app.services import rag_service


class _Embedder(EmbeddingProvider):
    def embed(self, text):
        return [0.1] * 8

    def embed_batch(self, texts):
        return [[0.1] * 8 for _ in texts]


class _Store:
    def __init__(self):
        self.added = []

    def delete_chunks(self, scope, filters=None):
        pass

    def add_chunks(self, scope, chunks):
        self.added.extend((scope, c) for c in chunks)


def test_verified_and_auto_passed_values_are_indexed_and_unverified_are_not(db_session, monkeypatch):
    store = _Store()
    monkeypatch.setattr(rag_service, "get_vector_store", lambda: store)
    monkeypatch.setattr(rag_service, "get_embedding_provider", lambda: _Embedder())
    doc_id = str(uuid.uuid4())
    doc = Document(document_id=doc_id, filename="n.pdf", raw_uri="uploads/n.pdf", filetype="pdf", status="committed", patient_id=str(uuid.uuid4()))
    fields = {
        VerificationStatus.HUMAN_VERIFIED: str(uuid.uuid4()),
        VerificationStatus.AUTO_PASSED: str(uuid.uuid4()),
        VerificationStatus.PENDING: str(uuid.uuid4()),
        VerificationStatus.REJECTED: str(uuid.uuid4()),
    }
    db_session.add(doc)
    for status, fid in fields.items():
        db_session.add(ExtractedField(field_id=fid, document_id=doc_id, field_name="medications", raw_value=f"value {status}",
                                      confidence_score=0.9, verification_status=status))
    db_session.commit()

    rag_service.index_document(db_session, doc, "")

    indexed = {c.metadata["source_field_id"] for scope, c in store.added if scope == RetrievalScope.PATIENT}
    assert indexed == {fields[VerificationStatus.HUMAN_VERIFIED], fields[VerificationStatus.AUTO_PASSED]}
