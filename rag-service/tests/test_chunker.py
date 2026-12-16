from pathlib import Path
from app.chunker import chunk_markdown, load_knowledge_directory, tokenize


def test_tokenize_expands_synonyms_and_strips_stopwords():
    tokens = tokenize("Tell me about your ecommerce genai chatbot stack")
    assert "tell" not in tokens
    assert "about" not in tokens
    assert "kripaconnect" in tokens
    assert "ai" in tokens
    assert "rag" in tokens
    assert "skills" in tokens


def test_chunk_markdown_preserves_frontmatter_and_sections():
    md = """---
title: Projects
category: projects
tags: hirecompass, groq
---

# Flagship

## HireCompass
Built Sweety using Groq gpt-oss-120b with 15+ tools.

## KripaConnect
Built Python FastAPI RAG microservice.
"""
    chunks = chunk_markdown(md, "projects.md")
    assert len(chunks) == 2
    assert chunks[0].category == "projects"
    assert "hirecompass" in chunks[0].tags
    assert "HireCompass" in chunks[0].section
    assert "Sweety" in chunks[0].content
    assert chunks[0].chunk_id != chunks[1].chunk_id


def test_load_knowledge_directory_skips_readme():
    knowledge_path = Path(__file__).resolve().parent.parent / "knowledge"
    chunks, files = load_knowledge_directory(knowledge_path)
    assert len(chunks) >= 5
    assert "README.md" not in files
    assert any("HireCompass" in c.content for c in chunks)
