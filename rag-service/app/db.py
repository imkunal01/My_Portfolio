from __future__ import annotations

from datetime import datetime, timezone
import logging
import time
from typing import Any
from pymongo import MongoClient, UpdateOne
from pymongo.errors import PyMongoError

logger = logging.getLogger("rag.db")


class RagDatabase:
    """MongoDB Atlas repository for RAG knowledge chunks and chat telemetry."""

    def __init__(self, mongo_uri: str, db_name: str = "kunal_rag") -> None:
        self.mongo_uri = mongo_uri.strip()
        self.db_name = db_name
        self._client: MongoClient | None = None
        self._chunk_cache: list[dict[str, Any]] = []
        self._cache_loaded_at: float = 0.0
        self._cache_ttl_seconds: float = 60.0

    @property
    def configured(self) -> bool:
        return bool(self.mongo_uri)

    def _get_db(self):
        if not self.configured:
            raise RuntimeError("MONGO_URI is not configured")
        if self._client is None:
            self._client = MongoClient(
                self.mongo_uri,
                serverSelectionTimeoutMS=8000,
                connectTimeoutMS=8000,
                socketTimeoutMS=20000,
                maxPoolSize=10,
            )
            db = self._client[self.db_name]
            db.rag_chunks.create_index("chunk_id", unique=True)
            db.rag_chunks.create_index("source_file")
            db.rag_chunks.create_index("category")
            db.rag_chat_logs.create_index("created_at")
            db.rag_chat_logs.create_index("session_id")
            db.chat_profiles.create_index("session_id", unique=True)
            db.visitor_messages.create_index("created_at")
        return self._client[self.db_name]

    def health_check(self) -> dict[str, Any]:
        """Run a live MongoDB ping and collect database diagnostics."""
        if not self.configured:
            return {
                "connected": False,
                "database": self.db_name,
                "latency_ms": None,
                "chunks_count": 0,
                "chat_logs_count": 0,
                "error": "MONGO_URI is not configured",
            }

        started = time.perf_counter()
        try:
            db = self._get_db()
            db.command("ping")
            latency_ms = round((time.perf_counter() - started) * 1000, 1)
            chunks_count = db.rag_chunks.count_documents({})
            chat_logs_count = db.rag_chat_logs.count_documents({})
            return {
                "connected": True,
                "database": self.db_name,
                "latency_ms": latency_ms,
                "chunks_count": chunks_count,
                "chat_logs_count": chat_logs_count,
                "error": None,
            }
        except Exception as exc:
            latency_ms = round((time.perf_counter() - started) * 1000, 1)
            err_msg = type(exc).__name__
            logger.warning("MongoDB health check failed (%sms): %s", latency_ms, exc)
            return {
                "connected": False,
                "database": self.db_name,
                "latency_ms": latency_ms,
                "chunks_count": 0,
                "chat_logs_count": 0,
                "error": err_msg,
            }

    def ping(self) -> bool:
        return bool(self.health_check().get("connected"))

    def invalidate_cache(self) -> None:
        self._cache_loaded_at = 0.0

    def get_all_chunks(self, force_refresh: bool = False) -> list[dict[str, Any]]:
        now = time.monotonic()
        if (
            not force_refresh
            and self._chunk_cache
            and (now - self._cache_loaded_at) < self._cache_ttl_seconds
        ):
            return self._chunk_cache

        db = self._get_db()
        docs = list(db.rag_chunks.find({}, {"_id": 0}))
        self._chunk_cache = docs
        self._cache_loaded_at = now
        return docs

    def sync_chunks(
        self,
        chunks: list[dict[str, Any]],
        reset: bool = False,
    ) -> dict[str, int]:
        db = self._get_db()
        col = db.rag_chunks
        now = datetime.now(timezone.utc)

        if reset:
            deleted = col.delete_many({}).deleted_count
            if chunks:
                docs = [{**chunk, "updated_at": now} for chunk in chunks]
                col.insert_many(docs)
            self.invalidate_cache()
            return {
                "inserted": len(chunks),
                "updated": 0,
                "deleted": deleted,
                "total": len(chunks),
            }

        existing_ids = {
            doc["chunk_id"]
            for doc in col.find({}, {"_id": 0, "chunk_id": 1})
        }
        incoming_ids = {chunk["chunk_id"] for chunk in chunks}

        stale_ids = list(existing_ids - incoming_ids)
        deleted = 0
        if stale_ids:
            deleted = col.delete_many({"chunk_id": {"$in": stale_ids}}).deleted_count

        ops = [
            UpdateOne(
                {"chunk_id": chunk["chunk_id"]},
                {"$set": {**chunk, "updated_at": now}},
                upsert=True,
            )
            for chunk in chunks
        ]
        inserted = 0
        updated = 0
        if ops:
            result = col.bulk_write(ops, ordered=False)
            inserted = result.upserted_count
            updated = result.modified_count

        self.invalidate_cache()
        return {
            "inserted": inserted,
            "updated": updated,
            "deleted": deleted,
            "total": len(chunks),
        }

    def get_knowledge_summary(self) -> dict[str, Any]:
        chunks = self.get_all_chunks()
        sources: dict[str, dict[str, Any]] = {}
        for c in chunks:
            src = c.get("source_file", "unknown")
            if src not in sources:
                sources[src] = {
                    "source_file": src,
                    "title": c.get("title", src),
                    "category": c.get("category", "general"),
                    "tags": c.get("tags", []),
                    "chunks": 0,
                    "has_embeddings": False,
                }
            sources[src]["chunks"] += 1
            if c.get("embedding"):
                sources[src]["has_embeddings"] = True

        return {
            "total_chunks": len(chunks),
            "documents": list(sources.values()),
        }

    def log_chat(self, entry: dict[str, Any]) -> None:
        if not self.configured:
            return
        try:
            db = self._get_db()
            db.rag_chat_logs.insert_one(
                {**entry, "created_at": datetime.now(timezone.utc)}
            )
        except PyMongoError as exc:
            logger.warning("Failed to log chat telemetry: %s", exc)

    def get_session_history(
        self,
        session_id: str,
        limit: int = 10,
    ) -> list[dict[str, str]]:
        """Load recent user/assistant turns for a session from MongoDB."""
        if not self.configured or not session_id:
            return []
        try:
            db = self._get_db()
            rows = list(
                db.rag_chat_logs.find(
                    {"session_id": session_id},
                    {"_id": 0, "question": 1, "answer": 1},
                )
                .sort("created_at", -1)
                .limit(limit)
            )
            turns: list[dict[str, str]] = []
            for row in reversed(rows):
                q = (row.get("question") or "").strip()
                a = (row.get("answer") or "").strip()
                if q:
                    turns.append({"role": "user", "content": q})
                if a:
                    turns.append({"role": "assistant", "content": a})
            return turns[-limit * 2 :]
        except PyMongoError as exc:
            logger.warning("Failed reading session history: %s", exc)
            return []

    def save_session_profile(
        self,
        session_id: str | None,
        visitor_name: str | None = None,
        friend_key: str | None = None,
    ) -> None:
        if not self.configured or not session_id or (not visitor_name and not friend_key):
            return
        try:
            db = self._get_db()
            update_fields: dict[str, Any] = {"updated_at": datetime.now(timezone.utc)}
            if visitor_name:
                update_fields["visitor_name"] = visitor_name
            if friend_key is not None:
                update_fields["friend_key"] = friend_key
            db.chat_profiles.update_one(
                {"session_id": session_id},
                {"$set": update_fields, "$setOnInsert": {"session_id": session_id}},
                upsert=True,
            )
        except PyMongoError as exc:
            logger.warning("Failed saving session profile: %s", exc)

    def get_session_profile(self, session_id: str | None) -> dict[str, Any]:
        if not self.configured or not session_id:
            return {}
        try:
            db = self._get_db()
            doc = db.chat_profiles.find_one(
                {"session_id": session_id},
                {"_id": 0, "visitor_name": 1, "friend_key": 1},
            )
            return doc or {}
        except PyMongoError as exc:
            logger.warning("Failed reading session profile: %s", exc)
            return {}

    def save_contact_message(
        self,
        name: str,
        contact: str,
        message: str,
        source: str = "portfolio_chat",
    ) -> str:
        """Persist visitor message + contact info to rag DB and main ContactSubmission collection."""
        db = self._get_db()
        now = datetime.now(timezone.utc)
        doc = {
            "name": name.strip() or "Visitor",
            "contact": contact.strip(),
            "message": message.strip(),
            "source": source,
            "created_at": now,
        }
        inserted = db.visitor_messages.insert_one(doc)

        # Mirror into main portfolio database (`test.contactsubmissions`) so Admin dashboard sees it too
        try:
            assert self._client is not None
            portfolio_db = self._client["test"]
            portfolio_db.contactsubmissions.insert_one(
                {
                    "name": doc["name"],
                    "email": doc["contact"],
                    "message": doc["message"],
                    "emailSent": False,
                    "createdAt": now,
                }
            )
        except Exception as exc:
            logger.warning("Could not mirror note to contactsubmissions: %s", exc)

        return str(inserted.inserted_id)

    def get_contact_messages(self, limit: int = 50) -> list[dict[str, Any]]:
        db = self._get_db()
        rows = list(
            db.visitor_messages.find({}, {"_id": 0})
            .sort("created_at", -1)
            .limit(limit)
        )
        return rows

    def get_stats(self) -> dict[str, Any]:
        db = self._get_db()
        total_chats = db.rag_chat_logs.count_documents({})
        in_scope = db.rag_chat_logs.count_documents({"in_scope": True})
        blocked = db.rag_chat_logs.count_documents({"in_scope": False})
        recent = list(
            db.rag_chat_logs.find(
                {},
                {
                    "_id": 0,
                    "question": 1,
                    "in_scope": 1,
                    "guardrail_status": 1,
                    "top_score": 1,
                    "latency_ms": 1,
                    "created_at": 1,
                },
            )
            .sort("created_at", -1)
            .limit(20)
        )
        return {
            "total_chunks": db.rag_chunks.count_documents({}),
            "total_chats": total_chats,
            "in_scope_chats": in_scope,
            "guardrail_blocked_chats": blocked,
            "recent_chats": recent,
        }

    def close(self) -> None:
        if self._client is not None:
            self._client.close()
            self._client = None
