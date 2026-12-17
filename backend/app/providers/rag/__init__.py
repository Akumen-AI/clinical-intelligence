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


# Words that say nothing about which policy answers a question ("how much notice do I
# need" is about "notice"). Without this, short questions match whichever passage shares
# the most filler words.
STOP_WORDS = frozenset("""
a about after all also an and any are as at be been before being both but by can could
did do does doing during each every for from get had has have having how i i'm if in into
is it its just may me might more most much must my need needs no not of on only or other
our own per same shall should so some such than that the their them then there these
they this those to too us very was we were what when where which who whom why will with
would you your
""".split())


def _stem(token: str) -> str:
    """Fold plurals so 'requests' matches 'request' and 'policies' matches 'policy'."""
    if len(token) > 4 and token.endswith("ies"):
        return token[:-3] + "y"
    if len(token) > 3 and token.endswith("s") and not token.endswith(("ss", "us", "is")):
        return token[:-1]
    return token


def content_terms(text: str) -> list[str]:
    """The words of a text that can tell passages apart: lower case, no punctuation, no stop words."""
    import re
    return [_stem(token) for token in re.findall(r"[a-z0-9]+", text.lower()) if token not in STOP_WORDS]


class LexicalEmbeddingProvider(HashingEmbeddingProvider):
    """Hashed bag of content words for the policy library when Gemini is not configured.

    Unlike HashingEmbeddingProvider it ignores case, punctuation and stop words, so
    'leave?' matches 'Leave' and 'how', 'do' and 'for' no longer decide the ranking. It is
    still lexical: 'annual leave' does not match 'PTO' unless the passage uses those words.
    """

    dimensions = 1024
    # Below this a passage shares little more than a word with the question (calibrated on
    # data/policy_documents: answerable questions score 0.25+, unrelated ones about 0.1).
    min_similarity = 0.15

    def embed(self, text: str) -> list[float]:
        return super().embed(" ".join(content_terms(text)))


def get_policy_embedding_provider() -> EmbeddingProvider:
    """Embeddings for the policy library. Ingestion and questions must use the same one."""
    from app.config import settings
    if settings.AI_PROVIDER.lower() == "gemini":
        return get_embedding_provider()
    return LexicalEmbeddingProvider()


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
