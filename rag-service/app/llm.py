from __future__ import annotations

import json
import logging
import re
from typing import Any
import httpx

logger = logging.getLogger("rag.llm")

GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions"


class GroqConfigError(RuntimeError):
    """Raised when GROQ_API_KEY is missing or rejected."""


class GroqUpstreamError(RuntimeError):
    """Raised when Groq API fails after retry."""


def _parse_json_response(raw_text: str) -> dict[str, Any]:
    text = raw_text.strip()
    # Strip optional markdown code fences if a model wraps JSON
    fence_match = re.match(r"^```(?:json)?\s*(.*?)\s*```$", text, flags=re.DOTALL)
    if fence_match:
        text = fence_match.group(1).strip()

    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    return {
        "answer": text,
        "in_scope": True,
        "cited_chunk_ids": [],
        "suggested_followups": [],
    }


class GroqClient:
    """Async Groq Chat Completions client with structured JSON output & retry."""

    FALLBACK_MODEL = "openai/gpt-oss-20b"

    def __init__(
        self,
        api_key: str,
        model: str = "openai/gpt-oss-120b",
        timeout_seconds: float = 25.0,
    ) -> None:
        self.api_key = api_key.strip()
        self.model = model.strip() or "openai/gpt-oss-120b"
        self.timeout_seconds = timeout_seconds

    @property
    def configured(self) -> bool:
        return bool(self.api_key and not self.api_key.startswith("your_"))

    async def generate_grounded_reply(
        self,
        system_prompt: str,
        user_message: str,
        history: list[dict[str, str]] | None = None,
        model_override: str | None = None,
        detailed: bool = False,
    ) -> dict[str, Any]:
        if not self.configured:
            raise GroqConfigError("GROQ_API_KEY is not configured in rag-service/.env")

        messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
        if history:
            for turn in history[-10:]:
                role = turn.get("role")
                content = (turn.get("content") or "").strip()
                if role in {"user", "assistant"} and content:
                    messages.append({"role": role, "content": content[:800]})
        messages.append({"role": "user", "content": user_message})

        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        primary = model_override or self.model
        models_to_try = [primary]
        if primary != self.FALLBACK_MODEL:
            models_to_try.append(self.FALLBACK_MODEL)

        last_error: Exception | None = None
        async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
            for active_model in models_to_try:
                payload = {
                    "model": active_model,
                    "messages": messages,
                    "temperature": 0.4 if detailed else 0.55,
                    "max_tokens": 950 if detailed else 480,
                    "response_format": {"type": "json_object"},
                }
                for attempt in range(2):
                    try:
                        resp = await client.post(GROQ_CHAT_URL, headers=headers, json=payload)
                        if resp.status_code in (401, 403):
                            raise GroqConfigError("GROQ_API_KEY was rejected by Groq API")
                        if resp.status_code == 404:
                            logger.warning("Groq model %s unavailable (404); trying fallback", active_model)
                            last_error = RuntimeError(f"Model {active_model} returned 404")
                            break
                        if resp.status_code in (429, 500, 502, 503, 504) and attempt == 0:
                            logger.warning("Groq transient status %s; retrying once", resp.status_code)
                            continue
                        resp.raise_for_status()
                        data = resp.json()
                        content = (
                            data.get("choices", [{}])[0]
                            .get("message", {})
                            .get("content", "")
                        )
                        return _parse_json_response(content)
                    except GroqConfigError:
                        raise
                    except Exception as exc:
                        last_error = exc
                        if attempt == 0:
                            continue

        raise GroqUpstreamError(f"Groq API call failed: {last_error}")
