from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from pypdf import PdfReader

STOPWORDS = {
    "a", "about", "actually", "an", "and", "anything", "are", "as", "at",
    "be", "but", "by", "can", "could", "describe", "did", "do", "does",
    "everything", "explain", "for", "from", "give", "had", "has", "have",
    "he", "hello", "her", "here", "hey", "hi", "his", "how", "i", "if",
    "in", "into", "is", "it", "its", "just", "know", "many", "me", "more",
    "much", "my", "no", "not", "of", "on", "or", "our", "out", "please",
    "really", "share", "she", "so", "some", "something", "tell", "that",
    "the", "their", "them", "then", "there", "these", "they", "this", "to",
    "too", "up", "us", "very", "was", "we", "were", "what", "when", "where",
    "which", "who", "why", "will", "with", "would", "you", "your",
}

SYNONYM_MAP = {
    "genai": "ai",
    "llm": "ai",
    "llms": "ai",
    "gpt": "ai",
    "groq": "ai",
    "gemini": "ai",
    "copilot": "hirecompass",
    "sweety": "hirecompass",
    "chatbot": "rag",
    "bot": "rag",
    "twin": "rag",
    "ecommerce": "kripaconnect",
    "e-commerce": "kripaconnect",
    "shop": "kripaconnect",
    "store": "kripaconnect",
    "internship": "intern",
    "interned": "intern",
    "company": "experience",
    "work": "experience",
    "worked": "experience",
    "job": "experience",
    "role": "experience",
    "roles": "experience",
    "opportunity": "experience",
    "opportunities": "experience",
    "resume": "cv",
    "college": "lpu",
    "university": "lpu",
    "school": "education",
    "schooling": "education",
    "study": "education",
    "studying": "education",
    "degree": "btech",
    "cgpa": "education",
    "stack": "skills",
    "technologies": "skills",
    "tech": "skills",
    "framework": "skills",
    "frameworks": "skills",
    "languages": "skills",
    "reach": "contact",
    "email": "contact",
    "hire": "contact",
    "dsa": "leetcode",
    "algorithms": "leetcode",
    "algorithmic": "leetcode",
    "competitive": "codechef",
    "coding": "leetcode",
    "fast": "latency",
    "speed": "latency",
    "scale": "scalable",
    "scaling": "scalable",
    "performance": "latency",
    "mindset": "personality",
    "philosophy": "personality",
    "think": "personality",
    "vibe": "personality",
    "unique": "mindset",
    "different": "mindset",
    # Hinglish query terms -> English knowledge keywords
    "kaam": "experience",
    "naukri": "experience",
    "banaya": "projects",
    "banayi": "projects",
    "banao": "projects",
    "padhai": "education",
    "padha": "education",
    "kahan": "identity",
    "rehta": "identity",
    "rehte": "identity",
    "aata": "skills",
    "jaanta": "skills",
    "baat": "contact",
    "milna": "contact",
    "bata": "identity",
    "batao": "identity",
    "samjhao": "projects",
    # Persona, lifestyle & cinema keywords
    "movie": "movies",
    "film": "movies",
    "films": "movies",
    "cinema": "movies",
    "anime": "movies",
    "series": "movies",
    "show": "movies",
    "shows": "movies",
    "documentary": "movies",
    "bored": "movies",
    "watch": "movies",
    "song": "music",
    "songs": "music",
    "listen": "music",
    "listening": "music",
    "singer": "music",
    "artist": "music",
    "playlist": "music",
    "radiohead": "music",
    "arijit": "music",
    "eat": "food",
    "chicken": "food",
    "khana": "food",
    "dish": "food",
    "game": "games",
    "gaming": "games",
    "routine": "day",
    "schedule": "day",
    "daily": "day",
    "sleep": "day",
    "wake": "day",
    "criticism": "feedback",
    "criticise": "feedback",
    "criticize": "feedback",
    "wrong": "mistakes",
    "mistake": "mistakes",
    "fail": "failure",
    "failed": "failure",
    "failure": "failure",
    "sad": "upset",
    "depressed": "upset",
    "heartbroken": "upset",
    "breakup": "upset",
    "console": "upset",
    "lend": "money",
    "loan": "money",
    "paisa": "money",
    "pesa": "money",
    "paise": "money",
    "vision": "future",
    "goal": "future",
    "goals": "future",
    "arrogant": "impression",
    "funny": "story",
    "joke": "story",
}


def tokenize(text: str) -> list[str]:
    """Normalize text into meaningful lowercase tokens with light synonym expansion."""
    raw_tokens = re.findall(r"[a-z0-9][a-z0-9+#.-]*", text.lower())
    tokens: list[str] = []
    for tok in raw_tokens:
        cleaned = tok.strip(".-")
        if len(cleaned) < 2 or cleaned in STOPWORDS:
            continue
        tokens.append(cleaned)
        if cleaned in SYNONYM_MAP:
            tokens.append(SYNONYM_MAP[cleaned])
    return tokens


@dataclass
class KnowledgeChunk:
    chunk_id: str
    source_file: str
    title: str
    section: str
    category: str
    tags: list[str]
    content: str
    tokens: list[str] = field(default_factory=list)

    def to_document(self) -> dict:
        return {
            "chunk_id": self.chunk_id,
            "source_file": self.source_file,
            "title": self.title,
            "section": self.section,
            "category": self.category,
            "tags": self.tags,
            "content": self.content,
            "tokens": self.tokens,
        }


def _make_chunk_id(source_file: str, section: str, content: str) -> str:
    digest = hashlib.sha256(
        f"{source_file}::{section}::{content}".encode("utf-8")
    ).hexdigest()
    return digest[:16]


def _parse_frontmatter(raw: str) -> tuple[dict[str, str], str]:
    match = re.match(r"^---\s*\n(.*?)\n---\s*\n(.*)$", raw, flags=re.DOTALL)
    if not match:
        return {}, raw
    meta_block, body = match.group(1), match.group(2)
    meta: dict[str, str] = {}
    for line in meta_block.splitlines():
        if ":" in line:
            key, val = line.split(":", 1)
            meta[key.strip().lower()] = val.strip()
    return meta, body


def _split_long_text(text: str, max_chars: int = 760) -> list[str]:
    text = text.strip()
    if len(text) <= max_chars:
        return [text] if text else []

    paragraphs = [p.strip() for p in re.split(r"\n{2,}", text) if p.strip()]
    chunks: list[str] = []
    current = ""

    for para in paragraphs:
        if len(para) > max_chars:
            if current:
                chunks.append(current.strip())
                current = ""
            lines = [ln.strip() for ln in para.splitlines() if ln.strip()]
            buf = ""
            for ln in lines:
                if len(buf) + len(ln) + 1 <= max_chars:
                    buf = f"{buf}\n{ln}".strip()
                else:
                    if buf:
                        chunks.append(buf)
                    buf = ln
            if buf:
                chunks.append(buf)
            continue

        candidate = f"{current}\n\n{para}".strip() if current else para
        if len(candidate) <= max_chars:
            current = candidate
        else:
            if current:
                chunks.append(current.strip())
            current = para

    if current:
        chunks.append(current.strip())

    return chunks


def chunk_markdown(raw_text: str, source_file: str) -> list[KnowledgeChunk]:
    meta, body = _parse_frontmatter(raw_text)
    doc_title = meta.get("title") or Path(source_file).stem.replace("_", " ").title()
    category = meta.get("category", "general")
    tags = [
        t.strip().lower()
        for t in meta.get("tags", "").split(",")
        if t.strip()
    ]

    sections: list[tuple[str, str]] = []
    current_h1 = doc_title
    current_heading = doc_title
    buffer: list[str] = []

    for line in body.splitlines():
        h1_match = re.match(r"^#\s+(.+)$", line)
        h2_match = re.match(r"^##\s+(.+)$", line)
        if h1_match:
            if buffer and "\n".join(buffer).strip():
                sections.append((current_heading, "\n".join(buffer).strip()))
                buffer = []
            current_h1 = h1_match.group(1).strip()
            current_heading = current_h1
        elif h2_match:
            if buffer and "\n".join(buffer).strip():
                sections.append((current_heading, "\n".join(buffer).strip()))
                buffer = []
            sub = h2_match.group(1).strip()
            current_heading = f"{current_h1} > {sub}" if current_h1 else sub
        else:
            buffer.append(line)

    if buffer and "\n".join(buffer).strip():
        sections.append((current_heading, "\n".join(buffer).strip()))

    result: list[KnowledgeChunk] = []
    for section_title, section_body in sections:
        for idx, sub_text in enumerate(_split_long_text(section_body)):
            contextual_text = f"[{doc_title} | {section_title}]\n{sub_text}"
            section_key = f"{section_title}#{idx}"
            chunk_id = _make_chunk_id(source_file, section_key, contextual_text)
            tokens = tokenize(f"{doc_title} {section_title} {' '.join(tags)} {sub_text}")
            result.append(
                KnowledgeChunk(
                    chunk_id=chunk_id,
                    source_file=source_file,
                    title=doc_title,
                    section=section_title,
                    category=category,
                    tags=tags,
                    content=contextual_text,
                    tokens=tokens,
                )
            )
    return result


def chunk_plain_text(raw_text: str, source_file: str, category: str = "notes") -> list[KnowledgeChunk]:
    title = Path(source_file).stem.replace("_", " ").title()
    result: list[KnowledgeChunk] = []
    for idx, sub_text in enumerate(_split_long_text(raw_text)):
        contextual_text = f"[{title}]\n{sub_text}"
        chunk_id = _make_chunk_id(source_file, f"part#{idx}", contextual_text)
        result.append(
            KnowledgeChunk(
                chunk_id=chunk_id,
                source_file=source_file,
                title=title,
                section=title,
                category=category,
                tags=[title.lower()],
                content=contextual_text,
                tokens=tokenize(contextual_text),
            )
        )
    return result


def load_knowledge_directory(knowledge_dir: str | Path) -> tuple[list[KnowledgeChunk], list[str]]:
    base = Path(knowledge_dir)
    if not base.exists():
        return [], []

    chunks: list[KnowledgeChunk] = []
    files_scanned: list[str] = []

    for path in sorted(base.rglob("*")):
        if not path.is_file():
            continue
        rel_name = path.relative_to(base).as_posix()
        # Skip meta documentation inside knowledge/
        if path.name.lower() == "readme.md":
            continue

        suffix = path.suffix.lower()
        if suffix == ".md":
            text = path.read_text(encoding="utf-8")
            chunks.extend(chunk_markdown(text, rel_name))
            files_scanned.append(rel_name)
        elif suffix == ".txt":
            text = path.read_text(encoding="utf-8")
            chunks.extend(chunk_plain_text(text, rel_name))
            files_scanned.append(rel_name)
        elif suffix == ".json":
            data = json.loads(path.read_text(encoding="utf-8"))
            serialized = json.dumps(data, indent=2, ensure_ascii=False)
            chunks.extend(chunk_plain_text(serialized, rel_name, category="structured"))
            files_scanned.append(rel_name)
        elif suffix == ".pdf":
            reader = PdfReader(str(path))
            pages = [page.extract_text() or "" for page in reader.pages]
            full_text = "\n\n".join(p.strip() for p in pages if p.strip())
            if full_text:
                chunks.extend(chunk_plain_text(full_text, rel_name, category="document"))
                files_scanned.append(rel_name)

    return chunks, files_scanned
