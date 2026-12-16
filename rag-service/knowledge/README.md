# Kunal RAG Knowledge Base

Drop any `.md`, `.txt`, `.json`, or `.pdf` files into this folder (`rag-service/knowledge/`) to feed Kunal's AI twin with richer details (stories, projects, opinions, favorites, FAQs, resume updates).

## Recommended Markdown Format
```markdown
---
title: Short Descriptive Title
category: projects | experience | personal | skills | thoughts
tags: comma, separated, keywords
---

# Main Heading

Your authentic facts, thoughts, or stories here...
```

## Re-Ingest Into MongoDB Atlas
```bash
# Incremental sync (adds/updates changed chunks, removes deleted files)
python ingest.py

# Full clean rebuild
python ingest.py --reset
```
Or call `POST /api/rag/ingest` with `x-admin-key` header.
