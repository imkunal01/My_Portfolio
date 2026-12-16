from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
import math
from typing import Any
import numpy as np

from app.chunker import tokenize


@dataclass
class RetrievedChunk:
    chunk_id: str
    source_file: str
    title: str
    section: str
    category: str
    tags: list[str]
    content: str
    score: float
    semantic_score: float
    lexical_score: float


FOLLOWUP_HINTS = {"it", "that", "this", "them", "they", "those", "there", "more", "why", "how"}


def expand_query_with_history(
    query: str,
    history: list[dict[str, str]] | None = None,
) -> str:
    """Enrich short or pronoun-heavy follow-up queries using recent conversation context."""
    if not history:
        return query

    raw_words = [w.strip(".,?!").lower() for w in query.split()]
    needs_context = len(raw_words) <= 6 or any(w in FOLLOWUP_HINTS for w in raw_words)
    if not needs_context:
        return query

    recent_tokens: list[str] = []
    for turn in history[-4:]:
        content = turn.get("content", "")
        for tok in tokenize(content):
            if tok not in recent_tokens:
                recent_tokens.append(tok)
            if len(recent_tokens) >= 8:
                break
        if len(recent_tokens) >= 8:
            break

    if not recent_tokens:
        return query
    return f"{query} {' '.join(recent_tokens)}"


class HybridRetriever:
    """Combines semantic cosine similarity with BM25-inspired lexical & metadata scoring."""

    # Calibrated floor/ceiling for Gemini embeddings so unrelated queries score near 0
    COSINE_FLOOR = 0.42
    COSINE_SPAN = 0.45

    def retrieve(
        self,
        query: str,
        chunks: list[dict[str, Any]],
        query_embedding: list[float] | None = None,
        top_k: int = 5,
    ) -> list[RetrievedChunk]:
        if not chunks:
            return []

        q_tokens = tokenize(query)
        q_unique = set(q_tokens)
        q_lower = query.lower().strip()

        # Precompute corpus document frequencies & average length for BM25 lexical scoring
        n_docs = len(chunks)
        df: Counter[str] = Counter()
        doc_lens: list[int] = []
        for c in chunks:
            toks = c.get("tokens") or tokenize(c.get("content", ""))
            doc_lens.append(len(toks))
            for t in set(toks):
                df[t] += 1
        avg_dl = max(1.0, sum(doc_lens) / max(1, n_docs))

        # Vectorized semantic similarity if Gemini embeddings exist; otherwise char 3-5gram cosine fallback
        q_vec = None
        if query_embedding:
            q_arr = np.asarray(query_embedding, dtype=np.float32)
            norm = np.linalg.norm(q_arr)
            if norm > 0:
                q_vec = q_arr / norm

        def _char_ngrams(text: str) -> Counter[str]:
            clean = " ".join(text.lower().split())
            grams: Counter[str] = Counter()
            for n in (3, 4):
                for pos in range(max(0, len(clean) - n + 1)):
                    grams[clean[pos : pos + n]] += 1
            return grams

        q_grams = _char_ngrams(query)
        q_gram_norm = math.sqrt(sum(v * v for v in q_grams.values())) if q_grams else 0.0

        scored: list[RetrievedChunk] = []
        k1 = 1.4
        b = 0.65

        for idx, c in enumerate(chunks):
            toks = c.get("tokens") or tokenize(c.get("content", ""))
            tf = Counter(toks)
            dl = max(1, doc_lens[idx])

            bm25_raw = 0.0
            for qt in q_unique:
                if qt not in tf:
                    continue
                freq = tf[qt]
                idf = max(0.5, math.log(1.0 + (n_docs - df[qt] + 0.5) / (df[qt] + 0.5)))
                denom = freq + k1 * (1.0 - b + b * (dl / avg_dl))
                bm25_raw += idf * ((freq * (k1 + 1.0)) / max(1e-6, denom))

            # Normalize BM25 by query breadth & reward high query-token coverage
            matched_count = sum(1 for qt in q_unique if qt in tf)
            coverage = (matched_count / len(q_unique)) if q_unique else 0.0
            max_possible = max(1.0, len(q_unique) * 1.9)
            bm25_norm = min(1.0, bm25_raw / max_possible) if q_unique else 0.0
            lexical_base = min(1.0, (0.72 * bm25_norm) + (0.28 * coverage))

            # Title, section & tag alignment boost weighted by token rarity (IDF)
            tags = [t.lower() for t in c.get("tags", [])]
            title_lower = c.get("title", "").lower()
            section_lower = c.get("section", "").lower()
            meta_score = 0.0
            for qt in q_unique:
                if qt in tags or qt in title_lower or qt in section_lower:
                    idf = max(0.5, math.log(1.0 + (n_docs - df.get(qt, 0) + 0.5) / (df.get(qt, 0) + 0.5)))
                    weight = 0.12 if qt in section_lower else 0.07
                    meta_score += weight * min(2.4, idf)
            meta_boost = min(0.38, meta_score)

            # Exact multi-word phrase boost
            phrase_boost = 0.15 if len(q_lower) >= 6 and q_lower in c.get("content", "").lower() else 0.0
            lexical_score = min(1.0, lexical_base + meta_boost + phrase_boost)

            # Semantic cosine score (calibrated Gemini vector OR subword char-ngram similarity)
            semantic_score = 0.0
            has_sem = False
            emb = c.get("embedding")
            if q_vec is not None and isinstance(emb, list) and len(emb) == q_vec.shape[0]:
                d_arr = np.asarray(emb, dtype=np.float32)
                d_norm = np.linalg.norm(d_arr)
                if d_norm > 0:
                    raw_cos = float(np.dot(q_vec, d_arr / d_norm))
                    semantic_score = min(
                        1.0,
                        max(0.0, (raw_cos - self.COSINE_FLOOR) / self.COSINE_SPAN),
                    )
                    has_sem = True

            if has_sem:
                hybrid = (0.60 * semantic_score) + (0.40 * lexical_score)
            else:
                # Subword morphology cosine helps catch spelling/suffix variants cleanly
                d_grams = _char_ngrams(c.get("content", ""))
                if q_gram_norm > 0 and d_grams:
                    dot = sum(cnt * d_grams[g] for g, cnt in q_grams.items() if g in d_grams)
                    d_gram_norm = math.sqrt(sum(v * v for v in d_grams.values()))
                    ngram_cos = dot / max(1e-6, q_gram_norm * d_gram_norm)
                    semantic_score = min(1.0, max(0.0, (ngram_cos - 0.18) / 0.45))
                hybrid = min(1.0, (0.85 * lexical_score) + (0.22 * semantic_score))

            scored.append(
                RetrievedChunk(
                    chunk_id=c["chunk_id"],
                    source_file=c.get("source_file", "unknown"),
                    title=c.get("title", ""),
                    section=c.get("section", ""),
                    category=c.get("category", "general"),
                    tags=tags,
                    content=c["content"],
                    score=round(hybrid, 4),
                    semantic_score=round(semantic_score, 4),
                    lexical_score=round(lexical_score, 4),
                )
            )

        scored.sort(key=lambda item: item.score, reverse=True)

        # Keep diverse sections in top_k (max 2 chunks per section unless needed)
        selected: list[RetrievedChunk] = []
        section_counts: Counter[str] = Counter()
        for item in scored:
            if section_counts[item.section] < 2:
                selected.append(item)
                section_counts[item.section] += 1
            if len(selected) >= top_k:
                break

        if len(selected) < top_k:
            selected_ids = {s.chunk_id for s in selected}
            for item in scored:
                if item.chunk_id not in selected_ids:
                    selected.append(item)
                    if len(selected) >= top_k:
                        break

        return selected
