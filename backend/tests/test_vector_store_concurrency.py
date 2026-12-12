"""Two processes sharing one FAISS store on disk must not lose each other's chunks."""
import multiprocessing as mp

from app.providers.rag.base import RAGChunk, RetrievalScope
from app.providers.rag.faiss_provider import FaissVectorStoreProvider


def _writer(data_dir, tag, n):
    store = FaissVectorStoreProvider(data_dir=data_dir)
    for i in range(n):
        store.add_chunks(RetrievalScope.POLICY, [RAGChunk(content=f"{tag}-{i}", metadata={"tag": tag}, embedding=[1.0, float(i), 0.5])])


def test_concurrent_writers_keep_all_chunks(tmp_path):
    ctx = mp.get_context("spawn")
    procs = [ctx.Process(target=_writer, args=(str(tmp_path), tag, 15)) for tag in ("a", "b")]
    for p in procs:
        p.start()
    for p in procs:
        p.join(60)
        assert p.exitcode == 0
    reader = FaissVectorStoreProvider(data_dir=str(tmp_path))
    contents = {c.content for c in reader.chunks_store[RetrievalScope.POLICY]}
    assert len(contents) == 30


def test_reader_sees_writes_from_another_instance(tmp_path):
    api_side = FaissVectorStoreProvider(data_dir=str(tmp_path))
    worker_side = FaissVectorStoreProvider(data_dir=str(tmp_path))
    worker_side.add_chunks(RetrievalScope.PATIENT, [RAGChunk(content="x", metadata={"patient_id": "p"}, embedding=[1.0, 0.0])])
    hits = api_side.search(RetrievalScope.PATIENT, [1.0, 0.0], top_k=1)
    assert [h.content for h in hits] == ["x"]
