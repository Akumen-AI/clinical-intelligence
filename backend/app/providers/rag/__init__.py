from .base import LLMProvider, EmbeddingProvider, VectorStoreProvider, RetrievalScope, RAGChunk
from .faiss_provider import FaissVectorStoreProvider

# We can initialize the vector store as a singleton
vector_store = FaissVectorStoreProvider()

def get_llm_provider() -> LLMProvider:
    from app.config import settings
    provider = settings.AI_PROVIDER.lower()
    if provider == "gemini":
        if not settings.GEMINI_API_KEY:
            raise ValueError("GEMINI_API_KEY is not set")
        from .gemini_provider import GeminiLLMProvider
        return GeminiLLMProvider(api_key=settings.GEMINI_API_KEY)

    if provider == "ollama":
        from .ollama_provider import OllamaLLMProvider
        return OllamaLLMProvider(host=settings.OLLAMA_HOST, model=settings.OLLAMA_MODEL, timeout=settings.OLLAMA_TIMEOUT)

    # Any other value (e.g. "mock" in tests): deterministic stub, never presented as an answer
    # because callers validate grounding/citations before using it.
    class StubLLM(LLMProvider):
        def generate(self, prompt: str, context=None) -> str:
            return "This is a dummy response."
    return StubLLM()


class HashingEmbeddingProvider(EmbeddingProvider):
    """Deterministic lexical embedding (hashed bag of words, 256 dims).

    Used whenever Gemini embeddings are not configured. It needs no model or network,
    but it only matches on shared words - it is not a semantic embedding.
    """

    dimensions = 256

    def embed(self, text: str) -> list[float]:
        import hashlib
        import math
        vector = [0.0] * self.dimensions
        for token in text.split():
            index = int.from_bytes(hashlib.blake2b(token.encode(), digest_size=8).digest(), "big") % self.dimensions
            vector[index] += 1.0
        norm = math.sqrt(sum(value * value for value in vector))
        return [value / norm for value in vector] if norm else vector


def get_embedding_provider() -> EmbeddingProvider:
    from app.config import settings
    if settings.AI_PROVIDER.lower() == "gemini":
        if not settings.GEMINI_API_KEY:
            raise ValueError("GEMINI_API_KEY is not set")
        from .gemini_provider import GeminiEmbeddingProvider
        return GeminiEmbeddingProvider(api_key=settings.GEMINI_API_KEY)
    return HashingEmbeddingProvider()

def get_vector_store() -> VectorStoreProvider:
    return vector_store
