from __future__ import annotations

import logging
from app.chunker import load_knowledge_directory
from app.config import Settings
from app.db import RagDatabase
from app.embeddings import EmbeddingClient

logger = logging.getLogger("rag.ingest")


async def run_ingestion(
    settings: Settings,
    db: RagDatabase,
    reset: bool = False,
) -> dict:
    """Parse knowledge/ files, generate embeddings, and sync into MongoDB Atlas."""
    chunks, files_scanned = load_knowledge_directory(settings.knowledge_dir)
    if not chunks:
        return {
            "ok": False,
            "files_scanned": files_scanned,
            "chunks_total": 0,
            "embeddings_generated": 0,
            "inserted": 0,
            "updated": 0,
            "deleted": 0,
            "message": "No knowledge chunks found.",
        }

    embedder = EmbeddingClient(
        api_key=settings.gemini_api_key,
        model=settings.embedding_model,
    )
    vectors = await embedder.embed_documents([c.content for c in chunks])
    embeddings_generated = sum(1 for v in vectors if v is not None)

    docs = []
    for chunk, vec in zip(chunks, vectors):
        doc = chunk.to_document()
        if vec is not None:
            doc["embedding"] = vec
            doc["embedding_model"] = settings.embedding_model
        docs.append(doc)

    sync_stats = db.sync_chunks(docs, reset=reset)
    logger.info(
        "Ingested %d chunks from %d files (embeddings: %d)",
        len(docs),
        len(files_scanned),
        embeddings_generated,
    )
    return {
        "ok": True,
        "files_scanned": files_scanned,
        "chunks_total": sync_stats["total"],
        "embeddings_generated": embeddings_generated,
        "inserted": sync_stats["inserted"],
        "updated": sync_stats["updated"],
        "deleted": sync_stats["deleted"],
    }
