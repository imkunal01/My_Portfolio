from app.chunker import chunk_markdown
from app.retriever import HybridRetriever, expand_query_with_history


SAMPLE_MD = """---
title: Projects
category: projects
tags: hirecompass, kripaconnect, fastapi, rag
---

# Projects

## HireCompass
Built Sweety, an AI career copilot using Groq tool calling and Next.js 14.

## KripaConnect
Built an AI product-recommendation microservice in Python FastAPI with Pinecone and Redis caching.
"""


def _sample_docs():
    return [c.to_document() for c in chunk_markdown(SAMPLE_MD, "projects.md")]


def test_retriever_ranks_matching_project_highest():
    retriever = HybridRetriever()
    docs = _sample_docs()
    results = retriever.retrieve("How did you build KripaConnect with FastAPI?", docs, top_k=2)
    assert len(results) == 2
    assert "KripaConnect" in results[0].section
    assert results[0].score > 0.35


def test_retriever_scores_unrelated_query_below_threshold():
    retriever = HybridRetriever()
    docs = _sample_docs()
    results = retriever.retrieve("What is the best lasagna recipe with ricotta?", docs, top_k=2)
    assert results[0].score < 0.20


def test_followup_expansion_adds_previous_context():
    expanded = expand_query_with_history(
        "How did you deploy it?",
        history=[{"role": "user", "content": "Tell me about KripaConnect Redis caching"}],
    )
    assert "kripaconnect" in expanded.lower()
    assert "redis" in expanded.lower()
