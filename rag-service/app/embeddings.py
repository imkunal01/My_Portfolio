from __future__ import annotations

import logging
import httpx

logger = logging.getLogger("rag.embeddings")

GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta"


class EmbeddingClient:
    """Generates semantic embeddings via Gemini API with graceful degradation."""

    def __init__(self, api_key: str, model: str = "gemini-embedding-001") -> None:
        self.api_key = api_key.strip()
        self.model = model.strip() or "gemini-embedding-001"
        self.enabled = bool(self.api_key)

    async def embed_query(self, text: str) -> list[float] | None:
        if not self.enabled or not text.strip():
            return None

        url = f"{GEMINI_API_BASE}/models/{self.model}:embedContent"
        payload = {
            "model": f"models/{self.model}",
            "content": {"parts": [{"text": text[:2000]}]},
            "taskType": "RETRIEVAL_QUERY",
        }
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.post(
                    url,
                    headers={"x-goog-api-key": self.api_key},
                    json=payload,
                )
                resp.raise_for_status()
                data = resp.json()
                values = data.get("embedding", {}).get("values")
                return values if isinstance(values, list) and values else None
        except Exception as exc:
            logger.warning("Query embedding skipped (falling back to lexical): %s", exc)
            return None

    async def embed_documents(self, texts: list[str]) -> list[list[float] | None]:
        if not self.enabled or not texts:
            return [None for _ in texts]

        results: list[list[float] | None] = []
        batch_size = 20
        url = f"{GEMINI_API_BASE}/models/{self.model}:batchEmbedContents"

        async with httpx.AsyncClient(timeout=20.0) as client:
            for start in range(0, len(texts), batch_size):
                batch = texts[start : start + batch_size]
                requests_body = [
                    {
                        "model": f"models/{self.model}",
                        "content": {"parts": [{"text": item[:2000]}]},
                        "taskType": "RETRIEVAL_DOCUMENT",
                    }
                    for item in batch
                ]
                try:
                    resp = await client.post(
                        url,
                        headers={"x-goog-api-key": self.api_key},
                        json={"requests": requests_body},
                    )
                    resp.raise_for_status()
                    embeddings = resp.json().get("embeddings", [])
                    if len(embeddings) == len(batch):
                        results.extend(
                            emb.get("values") if isinstance(emb.get("values"), list) else None
                            for emb in embeddings
                        )
                    else:
                        results.extend([None] * len(batch))
                except Exception as exc:
                    logger.warning(
                        "Batch document embedding failed (%s); storing lexical-only chunks",
                        exc,
                    )
                    results.extend([None] * len(batch))

        return results
