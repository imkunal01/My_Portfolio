from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime, timezone
import logging
import time
from typing import Literal
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.config import get_settings
from app.db import RagDatabase
from app.embeddings import EmbeddingClient
from app.guardrails import (
    build_grounded_system_prompt,
    check_input,
    evaluate_retrieval,
    extract_inline_contact,
    extract_visitor_name,
    get_ist_context,
    is_bot_identity_question,
    is_excited_persona_topic,
    resolve_greeting_and_identity,
    suggest_contextual_links,
    verify_output,
    wants_full_explanation,
)
from app.ingest_pipeline import run_ingestion
from app.llm import GroqClient, GroqConfigError, GroqUpstreamError
from app.logger import configure_logging, print_startup_banner
from app.retriever import HybridRetriever, expand_query_with_history

configure_logging()
logger = logging.getLogger("rag.api")
http_logger = logging.getLogger("rag.http")

STARTED_AT = time.monotonic()

ALLOWED_MODELS = {
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
}


class HistoryTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=1000)


class ChatRequest(BaseModel):
    message: str = Field(..., max_length=1200)
    session_id: str | None = Field(default=None, max_length=100)
    history: list[HistoryTurn] = Field(default_factory=list, max_length=12)
    visitor_name: str | None = Field(default=None, max_length=64)
    friend_key: str | None = Field(default=None, max_length=32)
    model: str | None = Field(default=None, max_length=64)
    effort: Literal["Brief", "Balanced", "Deep"] = "Balanced"


class IngestRequest(BaseModel):
    reset: bool = False


class ContactNoteRequest(BaseModel):
    name: str = Field(default="Visitor", max_length=100)
    contact: str = Field(..., min_length=3, max_length=160)
    message: str = Field(..., min_length=2, max_length=1500)


settings = get_settings()
db = RagDatabase(mongo_uri=settings.mongo_uri, db_name=settings.mongo_db_name)
embedder = EmbeddingClient(
    api_key=settings.gemini_api_key,
    model=settings.embedding_model,
)
retriever = HybridRetriever()
llm = GroqClient(
    api_key=settings.groq_api_key,
    model=settings.groq_model,
    timeout_seconds=settings.groq_timeout_seconds,
)


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _uptime_seconds() -> int:
    return int(time.monotonic() - STARTED_AT)


def _no_cache_json(payload: dict, status_code: int = 200) -> JSONResponse:
    return JSONResponse(
        content=payload,
        status_code=status_code,
        headers={
            "Cache-Control": "no-store, no-cache, must-revalidate, private",
            "Pragma": "no-cache",
        },
    )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db_health = db.health_check()
    if db_health["connected"]:
        try:
            chunks = db.get_all_chunks(force_refresh=True)
            logger.info(
                "MongoDB ready (%s, %sms) — warmed %d chunks",
                db_health["database"],
                db_health["latency_ms"],
                len(chunks),
            )
        except Exception as exc:
            logger.error("Chunk cache warmup failed: %s", exc)
    else:
        logger.warning(
            "MongoDB unavailable at startup (%s) — service running in degraded mode",
            db_health.get("error"),
        )

    print_startup_banner(
        host=settings.host,
        port=settings.port,
        db_health=db_health,
        groq_configured=llm.configured,
        groq_model=settings.groq_model,
        embeddings_enabled=embedder.enabled,
    )
    yield
    logger.info("Shutting down Kunal RAG Service cleanly...")
    db.close()


app = FastAPI(
    title="Kunal Dhangar — Knowledge-Enriched RAG Service",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def request_logging_middleware(request: Request, call_next):
    started = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception as exc:
        elapsed_ms = round((time.perf_counter() - started) * 1000, 1)
        http_logger.error(
            "%s %s 500 - %.1fms (%s)",
            request.method,
            request.url.path,
            elapsed_ms,
            exc,
        )
        raise

    elapsed_ms = round((time.perf_counter() - started) * 1000, 1)
    response.headers["X-Process-Time-Ms"] = str(elapsed_ms)

    log_fn = (
        http_logger.error
        if response.status_code >= 500
        else http_logger.warning
        if response.status_code >= 400
        else http_logger.info
    )
    log_fn(
        "%s %s %d - %.1fms",
        request.method,
        request.url.path,
        response.status_code,
        elapsed_ms,
    )
    return response


def _require_admin(x_admin_key: str | None) -> None:
    if not settings.admin_key or x_admin_key != settings.admin_key:
        logger.warning("Unauthorized admin request rejected")
        raise HTTPException(status_code=401, detail="Unauthorized admin key")


@app.get("/check")
async def check_service():
    db_health = db.health_check()
    return _no_cache_json(
        {
            "ok": db_health["connected"] and llm.configured,
            "service": "kunal-rag-service",
            "uptimeSeconds": _uptime_seconds(),
            "mongodb": db_health,
            "groq_configured": llm.configured,
            "groq_model": settings.groq_model,
            "embeddings_enabled": embedder.enabled,
            "timestamp": _utc_iso(),
        }
    )


@app.get("/healthz")
async def healthz():
    db_health = db.health_check()
    return _no_cache_json(
        {
            "ok": db_health["connected"] and llm.configured,
            "status": "alive",
            "service": "kunal-rag-service",
            "uptimeSeconds": _uptime_seconds(),
            "mongodb_connected": db_health["connected"],
            "db_latency_ms": db_health["latency_ms"],
            "chunks_indexed": db_health["chunks_count"],
            "groq_configured": llm.configured,
            "groq_model": settings.groq_model,
            "embeddings_enabled": embedder.enabled,
            "timestamp": _utc_iso(),
        }
    )


@app.get("/ping")
async def ping():
    return _no_cache_json(
        {
            "ok": True,
            "status": "pong",
            "timestamp": _utc_iso(),
        }
    )


@app.get("/readyz")
async def readyz():
    db_health = db.health_check()
    chunks_ok = db_health["chunks_count"] > 0
    is_ready = db_health["connected"] and chunks_ok and llm.configured
    status_code = 200 if is_ready else 503

    if not is_ready:
        logger.warning(
            "Readiness check degraded (db=%s, chunks=%d, groq=%s)",
            db_health["connected"],
            db_health["chunks_count"],
            llm.configured,
        )

    return _no_cache_json(
        {
            "ok": is_ready,
            "status": "ready" if is_ready else "degraded",
            "database": "connected" if db_health["connected"] else "disconnected",
            "mongodb": db_health,
            "groq_configured": llm.configured,
            "chunks_indexed": db_health["chunks_count"],
            "uptimeSeconds": _uptime_seconds(),
            "timestamp": _utc_iso(),
        },
        status_code=status_code,
    )


@app.get("/api/rag/knowledge")
async def get_knowledge_overview():
    if not db.configured:
        raise HTTPException(status_code=503, detail="Database is not configured")
    return db.get_knowledge_summary()


@app.post("/api/rag/ingest")
async def trigger_ingest(
    payload: IngestRequest | None = None,
    x_admin_key: str | None = Header(default=None),
):
    _require_admin(x_admin_key)
    if not db.configured:
        raise HTTPException(status_code=503, detail="MONGO_URI is not configured")
    reset = payload.reset if payload else False
    logger.info("Admin triggered RAG ingestion (reset=%s)", reset)
    report = await run_ingestion(settings=settings, db=db, reset=reset)
    logger.info(
        "Ingestion complete: files=%d total=%d inserted=%d updated=%d deleted=%d",
        len(report.get("files_scanned", [])),
        report.get("chunks_total", 0),
        report.get("inserted", 0),
        report.get("updated", 0),
        report.get("deleted", 0),
    )
    return report


@app.get("/api/rag/stats")
async def get_rag_stats(x_admin_key: str | None = Header(default=None)):
    _require_admin(x_admin_key)
    if not db.configured:
        raise HTTPException(status_code=503, detail="MONGO_URI is not configured")
    return db.get_stats()


@app.post("/api/rag/contact")
async def save_visitor_note(req: ContactNoteRequest):
    if not db.configured:
        raise HTTPException(status_code=503, detail="Database is not configured")
    contact = req.contact.strip()
    message = req.message.strip()
    if not contact or not message:
        raise HTTPException(status_code=400, detail="Contact info and message are required")

    try:
        note_id = db.save_contact_message(
            name=req.name.strip() or "Visitor",
            contact=contact,
            message=message,
            source="chat_note_form",
        )
        logger.info("Saved visitor contact note id=%s from=%s", note_id, contact[:40])
        return {
            "ok": True,
            "id": note_id,
            "reply": "Got your message and contact info — I'll read it later and reach back out!",
        }
    except Exception as exc:
        logger.error("Failed saving visitor note: %s", exc)
        raise HTTPException(status_code=500, detail="Could not save your message right now")


@app.get("/api/rag/messages")
async def list_visitor_notes(x_admin_key: str | None = Header(default=None)):
    _require_admin(x_admin_key)
    if not db.configured:
        raise HTTPException(status_code=503, detail="Database is not configured")
    return {"messages": db.get_contact_messages()}


@app.get("/api/rag/history/{session_id}")
async def get_chat_history(session_id: str):
    if not db.configured:
        return {"messages": [], "visitor_name": None, "friend_key": None}
    turns = db.get_session_history(session_id=session_id, limit=12)
    profile = db.get_session_profile(session_id)
    return {
        "messages": turns,
        "visitor_name": profile.get("visitor_name"),
        "friend_key": profile.get("friend_key"),
    }


@app.post("/api/rag/chat")
async def chat_with_kunal(req: ChatRequest):
    started = time.perf_counter()
    history_dicts = [t.model_dump() for t in req.history]
    if not history_dicts and req.session_id and db.configured:
        history_dicts = db.get_session_history(req.session_id, limit=settings.max_history_turns)

    stored_profile = db.get_session_profile(req.session_id) if (req.session_id and db.configured) else {}
    saved_name = (req.visitor_name or "").strip() or stored_profile.get("visitor_name")
    saved_friend = (req.friend_key or "").strip() or stored_profile.get("friend_key")

    # 1. Layer 1 — Input Guardrail (injection, length, Hinglish detection, off-topic tasks)
    input_check = check_input(req.message, history=history_dicts)
    if not input_check.allowed:
        latency_ms = int((time.perf_counter() - started) * 1000)
        logger.info(
            "Guardrail [INPUT] blocked reason=%s hinglish=%s len=%d (%dms)",
            input_check.reason,
            input_check.is_hinglish,
            len(req.message),
            latency_ms,
        )
        db.log_chat(
            {
                "session_id": req.session_id,
                "question": req.message[:400],
                "answer": input_check.blocked_reply,
                "in_scope": False,
                "guardrail_status": input_check.reason,
                "top_score": 0.0,
                "latency_ms": latency_ms,
            }
        )
        return {
            "reply": input_check.blocked_reply,
            "messages": [input_check.blocked_reply],
            "links": [],
            "visitor_name": saved_name or extract_visitor_name(req.message, history_dicts),
            "friend_key": saved_friend,
            "in_scope": False,
            "guardrail_status": input_check.reason,
            "latency_ms": latency_ms,
        }

    # Check if visitor left their contact info + message directly in chat
    inline_contact = extract_inline_contact(req.message)
    if inline_contact and db.configured:
        try:
            active_name = saved_name or extract_visitor_name(req.message, history_dicts)
            note_id = db.save_contact_message(
                name=active_name or "Chat Visitor",
                contact=inline_contact,
                message=req.message,
                source="chat_inline",
            )
            latency_ms = int((time.perf_counter() - started) * 1000)
            logger.info("Saved inline chat message id=%s contact=%s", note_id, inline_contact)
            confirm = (
                f"Done{' ' + active_name if active_name else ' bhai'}, tera message aur contact info save kar liya hai! 🙌 Main baad mein padhke khud reply karunga."
                if input_check.is_hinglish
                else f"Got it{', ' + active_name if active_name else ''}, saved your message and contact info! 🙌 I'll read it later and reach back out personally."
            )
            return {
                "reply": confirm,
                "messages": [confirm],
                "links": [],
                "visitor_name": active_name,
                "friend_key": saved_friend,
                "in_scope": True,
                "saved_note": True,
                "guardrail_status": "contact_saved",
                "latency_ms": latency_ms,
            }
        except Exception as exc:
            logger.warning("Inline contact save fallback failed: %s", exc)

    # Check Greeting -> Ask Name -> Specific Friend Personas & Semi-Pro Welcome
    greeting_res = resolve_greeting_and_identity(
        message=req.message,
        history=history_dicts,
        current_name=saved_name,
        current_friend=saved_friend,
    )
    active_name = greeting_res.get("visitor_name") or saved_name
    active_friend = greeting_res.get("friend_key")
    if req.session_id and db.configured and (active_name or active_friend):
        db.save_session_profile(req.session_id, visitor_name=active_name, friend_key=active_friend)

    if greeting_res.get("handled"):
        latency_ms = int((time.perf_counter() - started) * 1000)
        reply_msgs = greeting_res["messages"]
        combined_reply = "\n".join(reply_msgs)
        db.log_chat(
            {
                "session_id": req.session_id,
                "question": req.message[:400],
                "answer": combined_reply,
                "in_scope": True,
                "guardrail_status": greeting_res["guardrail_status"],
                "top_score": 1.0,
                "latency_ms": latency_ms,
            }
        )
        return {
            "reply": combined_reply,
            "messages": reply_msgs,
            "links": [],
            "visitor_name": active_name,
            "friend_key": active_friend,
            "in_scope": True,
            "guardrail_status": greeting_res["guardrail_status"],
            "latency_ms": latency_ms,
        }

    # 2. Load indexed chunks from MongoDB
    try:
        all_chunks = db.get_all_chunks()
    except Exception as exc:
        logger.error("Failed reading RAG chunks from MongoDB: %s", exc)
        raise HTTPException(status_code=503, detail="Knowledge base temporarily unavailable")

    if not all_chunks:
        logger.warning("RAG knowledge base is empty — ingestion needed")
        raise HTTPException(
            status_code=503,
            detail="Knowledge base is empty. Run `python ingest.py` inside rag-service first.",
        )

    # 3. Hybrid Retrieval (Query expansion + Gemini Embedding + BM25 + Tag/Section Rerank)
    expanded_query = expand_query_with_history(req.message, history_dicts)
    has_stored_embeddings = any(bool(c.get("embedding")) for c in all_chunks)
    query_embedding = (
        await embedder.embed_query(expanded_query)
        if (embedder.enabled and has_stored_embeddings and not input_check.is_conversational)
        else None
    )

    retrieved = retriever.retrieve(
        query=expanded_query,
        chunks=all_chunks,
        query_embedding=query_embedding,
        top_k=settings.top_k,
    )
    top_score = retrieved[0].score if retrieved else 0.0

    # 4. Layer 2 — Retrieval Confidence Gate (prevents guessing before LLM call)
    should_generate, qualified_chunks, gate_reason = evaluate_retrieval(
        chunks=retrieved,
        all_chunks=all_chunks,
        min_score=settings.min_relevance_score,
        is_conversational=input_check.is_conversational,
        has_history=len(history_dicts) > 0,
        query_text=req.message,
        is_hinglish=input_check.is_hinglish,
    )

    if not should_generate:
        latency_ms = int((time.perf_counter() - started) * 1000)
        logger.info(
            "Guardrail [RETRIEVAL] blocked reason=%s hinglish=%s top_score=%.4f (%dms)",
            gate_reason,
            input_check.is_hinglish,
            top_score,
            latency_ms,
        )
        boundary_reply = (
            "yr ye pata nhi ya iske baare mein yahan share nhi kiya abhi 😅, mere projects, music/movies ya journey puch lo, ya apna message + contact info drop kar do main baad mein padh lunga! 🙌"
            if input_check.is_hinglish
            else "Honestly haven't shared anything on that here yet 😅 ask me about my projects, music/movies, or drop a message with your contact info and I'll read it later! 🙌"
        )
        db.log_chat(
            {
                "session_id": req.session_id,
                "question": req.message[:400],
                "answer": boundary_reply,
                "in_scope": False,
                "guardrail_status": gate_reason,
                "top_score": top_score,
                "latency_ms": latency_ms,
            }
        )
        return {
            "reply": boundary_reply,
            "messages": [boundary_reply],
            "links": [{"label": "Leave a note", "action": "open_note"}],
            "visitor_name": active_name,
            "friend_key": active_friend,
            "in_scope": False,
            "guardrail_status": gate_reason,
            "latency_ms": latency_ms,
        }

    # 5. Layer 3 — Grounded Groq Generation (Kunal's persona + IST awareness + multi-bubble support)
    detailed = wants_full_explanation(req.message) or req.effort == "Deep"
    excited_topic = is_excited_persona_topic(req.message)
    bot_question = is_bot_identity_question(req.message)
    system_prompt = build_grounded_system_prompt(
        qualified_chunks,
        is_hinglish=input_check.is_hinglish,
        detailed=detailed,
        ist_context=get_ist_context(),
        visitor_name=active_name,
        friend_key=active_friend,
        excited_topic=excited_topic,
        bot_question=bot_question,
    )
    selected_model = req.model if req.model in ALLOWED_MODELS else None
    try:
        llm_payload = await llm.generate_grounded_reply(
            system_prompt=system_prompt,
            user_message=req.message,
            history=history_dicts,
            model_override=selected_model,
            detailed=detailed,
        )
    except GroqConfigError as exc:
        logger.error("Groq config error: %s", exc)
        raise HTTPException(
            status_code=503,
            detail="Chat service is not configured yet.",
        )
    except GroqUpstreamError as exc:
        logger.error("Groq upstream error: %s", exc)
        raise HTTPException(
            status_code=502,
            detail="Had a quick connection hiccup — try sending that again!",
        )

    # 6. Layer 4 — Output Grounding & Scope Verification
    verified = verify_output(
        llm_payload=llm_payload,
        supplied_chunks=qualified_chunks,
        is_conversational=input_check.is_conversational,
        is_hinglish=input_check.is_hinglish,
    )

    latency_ms = int((time.perf_counter() - started) * 1000)
    logger.info(
        "Chat [%s] hinglish=%s detailed=%s top=%.3f cited=%d (%dms)",
        verified.guardrail_status,
        input_check.is_hinglish,
        detailed,
        top_score,
        len(verified.cited_chunk_ids),
        latency_ms,
    )
    db.log_chat(
        {
            "session_id": req.session_id,
            "question": req.message[:400],
            "answer": verified.reply,
            "in_scope": verified.in_scope,
            "guardrail_status": verified.guardrail_status,
            "cited_chunks": verified.cited_chunk_ids,
            "top_score": top_score,
            "latency_ms": latency_ms,
        }
    )

    links = suggest_contextual_links(req.message, verified.reply, qualified_chunks)

    return {
        "reply": verified.reply,
        "messages": verified.messages,
        "links": links,
        "visitor_name": active_name,
        "friend_key": active_friend,
        "in_scope": verified.in_scope,
        "guardrail_status": verified.guardrail_status,
        "latency_ms": latency_ms,
    }
