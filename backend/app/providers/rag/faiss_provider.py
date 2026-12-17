import faiss
import numpy as np
from typing import Any, Dict, List, Optional
import os
import pickle
from contextlib import contextmanager

try:  # POSIX advisory locks; Windows dev falls back to in-process only.
    import fcntl
except ImportError:  # pragma: no cover
    fcntl = None

from .base import VectorStoreProvider, RAGChunk, RetrievalScope

class FaissVectorStoreProvider(VectorStoreProvider):
    """FAISS index + pickled chunk metadata, one file per retrieval scope.

    The API process and Celery workers each hold their own in-memory copy. Before every
    read the on-disk file's mtime is checked, so chunks written by a worker become
    visible to the API without a restart.
    """

    def __init__(self, data_dir: Optional[str] = None):
        if data_dir is None:
            from app.config import settings
            data_dir = settings.VECTOR_STORE_DIR
        self.data_dir = data_dir
        os.makedirs(self.data_dir, exist_ok=True)
        self._mtimes: Dict[RetrievalScope, tuple] = {}
        
        # A dictionary mapping scope -> FAISS index
        self.indexes: Dict[RetrievalScope, faiss.Index] = {}
        # A dictionary mapping scope -> list of RAGChunks (the metadata store)
        self.chunks_store: Dict[RetrievalScope, List[RAGChunk]] = {
            RetrievalScope.PATIENT: [],
            RetrievalScope.POLICY: []
        }
        
        self._load()

    def _get_path(self, scope: RetrievalScope) -> str:
        return os.path.join(self.data_dir, f"{scope.value}_store.pkl")

    @contextmanager
    def _write_lock(self, scope: RetrievalScope):
        """Serialize read-modify-write across processes (API + several Celery workers
        share one store on disk). Inside the lock we always re-read the latest file, so
        concurrent writers never overwrite each other's chunks."""
        if fcntl is None:
            yield
            return
        with open(self._get_path(scope) + ".lock", "a") as handle:
            fcntl.flock(handle, fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(handle, fcntl.LOCK_UN)

    def _load(self):
        for scope in RetrievalScope:
            self._load_scope(scope)

    def _load_scope(self, scope: RetrievalScope):
        path = self._get_path(scope)
        if os.path.exists(path):
            with open(path, "rb") as f:
                self.chunks_store[scope] = pickle.load(f)
            self._mtimes[scope] = self._fingerprint(path)
        self._rebuild_index(scope)

    @staticmethod
    def _fingerprint(path: str):
        st = os.stat(path)
        return (st.st_mtime_ns, st.st_size)

    def _refresh_if_stale(self, scope: RetrievalScope):
        path = self._get_path(scope)
        try:
            fingerprint = self._fingerprint(path)
        except OSError:
            return
        if fingerprint != self._mtimes.get(scope):
            self._load_scope(scope)

    def _save(self, scope: RetrievalScope):
        path = self._get_path(scope)
        tmp_path = f"{path}.tmp"
        # Atomic replace so a concurrent reader never sees a half-written file.
        with open(tmp_path, "wb") as f:
            pickle.dump(self.chunks_store[scope], f)
        os.replace(tmp_path, path)
        self._mtimes[scope] = self._fingerprint(path)

    def _rebuild_index(self, scope: RetrievalScope):
        chunks = self.chunks_store[scope]
        if not chunks:
            self.indexes[scope] = None
            return
            
        dim = len(chunks[0].embedding)
        index = faiss.IndexHNSWFlat(dim, 32, faiss.METRIC_INNER_PRODUCT)  # HNSW for better performance at scale
        
        embeddings = np.array([c.embedding for c in chunks], dtype=np.float32)
        # Normalize vectors for cosine similarity
        faiss.normalize_L2(embeddings)
        index.add(embeddings)
        
        self.indexes[scope] = index

    def _append_to_index(self, scope: RetrievalScope, new_chunks: List[RAGChunk]) -> None:
        """Add vectors to the existing HNSW index; rebuild only if it cannot take them."""
        index = self.indexes.get(scope)
        dim = len(new_chunks[0].embedding)
        if index is None or index.d != dim or index.ntotal + len(new_chunks) != len(self.chunks_store[scope]):
            self._rebuild_index(scope)
            return
        embeddings = np.array([c.embedding for c in new_chunks], dtype=np.float32)
        faiss.normalize_L2(embeddings)
        index.add(embeddings)

    def add_chunks(self, scope: RetrievalScope, chunks: List[RAGChunk]) -> None:
        if not chunks:
            return
            
        # Optional validation
        for c in chunks:
            if not c.embedding:
                raise ValueError("Chunk must have an embedding to be added to the vector store.")

        with self._write_lock(scope):
            # Re-read only if another process changed the file since we last saw it
            # (every save is an atomic replace, so the mtime_ns/size fingerprint is reliable).
            self._refresh_if_stale(scope)
            self.chunks_store[scope].extend(chunks)
            self._append_to_index(scope, chunks)
            self._save(scope)

    def replace_scope(self, scope: RetrievalScope, chunks: List[RAGChunk]) -> None:
        """Atomically replace every chunk in a scope (full re-ingestion)."""
        for c in chunks:
            if not c.embedding:
                raise ValueError("Chunk must have an embedding to be added to the vector store.")
        with self._write_lock(scope):
            self.chunks_store[scope] = list(chunks)
            self._rebuild_index(scope)
            self._save(scope)

    def count_by_metadata(self, scope: RetrievalScope, key: str, where: Optional[Dict[str, Any]] = None) -> Dict[str, int]:
        self._refresh_if_stale(scope)
        counts: Dict[str, int] = {}
        for chunk in self.chunks_store.get(scope, []):
            if where and any(chunk.metadata.get(k) != v for k, v in where.items()):
                continue
            value = chunk.metadata.get(key)
            if value is not None:
                counts[str(value)] = counts.get(str(value), 0) + 1
        return counts

    def search(self, scope: RetrievalScope, query_vector: List[float], top_k: int, filters: Optional[Dict[str, Any]] = None) -> List[RAGChunk]:
        self._refresh_if_stale(scope)
        index = self.indexes.get(scope)
        if not index or index.ntotal == 0:
            return []
        if index.d != len(query_vector):
            # Indexed with a different embedder (e.g. before a provider change): nothing in
            # it is comparable until the scope is rebuilt.
            return []

        q = np.array([query_vector], dtype=np.float32)
        faiss.normalize_L2(q)
        
        # We fetch more than top_k initially to account for filtering
        fetch_k = min(index.ntotal, top_k * 10 if filters else top_k)
        
        scores, I = index.search(q, fetch_k)
        
        results = []
        for i in range(len(I[0])):
            idx = I[0][i]
            if idx == -1:
                break
                
            chunk = self.chunks_store[scope][idx]
            
            # Apply filters
            if filters:
                match = True
                for k, v in filters.items():
                    if chunk.metadata.get(k) != v:
                        match = False
                        break
                if not match:
                    continue
                    
            # We attach the score to metadata temporarily for the caller to use if needed
            chunk.metadata["_score"] = float(scores[0][i])
            results.append(chunk)
            
            if len(results) >= top_k:
                break
                
        return results

    def delete_chunks(self, scope: RetrievalScope, filters: Dict[str, Any]) -> None:
        if not filters:
            return

        with self._write_lock(scope):
            self._load_scope(scope)  # always start from the latest on-disk state
            original_len = len(self.chunks_store[scope])

            # Keep chunks that DO NOT match the filters
            new_chunks = []
            for chunk in self.chunks_store[scope]:
                match = True
                for k, v in filters.items():
                    if chunk.metadata.get(k) != v:
                        match = False
                        break
                if not match:
                    new_chunks.append(chunk)

            if len(new_chunks) != original_len:
                self.chunks_store[scope] = new_chunks
                self._rebuild_index(scope)
                self._save(scope)
