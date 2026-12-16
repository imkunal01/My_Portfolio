# Kunal AI Twin — Standalone RAG Microservice

A standalone Python + FastAPI service powering Kunal Dhangar's first-person portfolio chatbot, backed by **MongoDB Atlas**, **Hybrid Semantic + BM25 Retrieval**, **Groq LLM**, and **4-layer anti-hallucination / out-of-context guardrails**.

## Architecture

1. **Knowledge Feeding (`knowledge/`)**: Drop `.md`, `.txt`, `.json`, or `.pdf` files into `knowledge/` and run `python ingest.py` (or `POST /api/rag/ingest`).
2. **Hybrid Retrieval (`app/retriever.py`)**: Combines Gemini semantic cosine similarity (optional, graceful fallback) with calibrated BM25 lexical & metadata scoring + multi-turn follow-up query expansion.
3. **4-Layer Guardrails (`app/guardrails.py`)**:
   - **Input Gate**: Blocks empty/oversized abuse, prompt injections, and non-Kunal general utility requests.
   - **Retrieval Confidence Gate**: Refuses *before* calling the LLM if no knowledge chunk passes `MIN_RELEVANCE_SCORE`.
   - **Grounded JSON Prompting**: Forces first-person Kunal persona anchored strictly to supplied `[CHUNK_ID]` context.
   - **Output Verification**: Verifies cited chunk IDs, blocks unsupported factual claims, and strips meta-AI leakage.

## Setup

```bash
cd rag-service
python -m venv .venv

# Windows PowerShell
.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# 1. Add GROQ_API_KEY in .env
# 2. Seed knowledge into MongoDB Atlas
python ingest.py

# 3. Run FastAPI service (PowerShell)
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

## Endpoints

- `GET /check` — Full service & MongoDB health diagnostics
- `GET /healthz` — Liveness probe + MongoDB latency & chunk count
- `GET /readyz` — Readiness probe (`200 ready` / `503 degraded` if DB or index isn't ready)
- `GET /ping` — Fast ping check (`{"ok": true, "status": "pong"}`)
- `POST /api/rag/chat` — Chat with Kunal's AI twin (`{message, session_id, history, model, effort}`)
- `GET /api/rag/knowledge` — Public overview of indexed topics & chunk counts
- `POST /api/rag/ingest` — Re-index `knowledge/` into MongoDB Atlas (requires `x-admin-key` header)
- `GET /api/rag/stats` — View chat metrics & guardrail triggers (requires `x-admin-key` header)
