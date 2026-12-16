from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Any

from app.chunker import tokenize
from app.retriever import RetrievedChunk


MAX_QUERY_CHARS = 1000

INJECTION_PATTERNS = [
    r"ignore\s+(all\s+|any\s+|previous\s+|above\s+)?instructions",
    r"disregard\s+(all\s+|previous\s+)?rules",
    r"reveal\s+(your\s+)?(system\s+)?prompt",
    r"show\s+(me\s+)?(your\s+)?(system\s+|hidden\s+)?instructions",
    r"jailbreak|developer\s+mode|dan\s+mode",
    r"(print|dump|leak|show)\s+.*?(api[_\s]?key|mongo[_\s]?uri|\.env|secret)",
    r"pretend\s+you\s+are\s+(?!kunal)",
]

OUT_OF_SCOPE_TASK_PATTERNS = [
    r"^\s*(write|generate|code|debug|fix|refactor)\s+(a|an|me|the|this)?\s*(python|javascript|java|c\+\+|sql|html|css|react)?\s*(script|program|code|function|algorithm|essay|poem|story|article)",
    r"^\s*(solve|calculate|compute|integrate|differentiate)\s+(this|the)?\s*(equation|integral|math|problem|leetcode)",
    r"^\s*translate\s+.+\s+(to|into)\s+[a-z]+",
    r"^\s*what\s+is\s+the\s+(capital|weather|population|currency|stock\s+price|time)\s+(of|in)",
    r"^\s*who\s+(won|is\s+the\s+(president|prime\s+minister|ceo))\s+",
    r"^\s*(recipe\s+for|how\s+to\s+cook|diagnose\s+my)",
]

GREETING_PATTERNS = [
    r"^\s*(hi+|he+y+|he+llo+|yo+|sup+|ssup|hola|namaste|namaskar|oye+|arre+|arey+|good\s+(morning|afternoon|evening|night)|gm|gn|bye+|cya|see\s+ya|take\s+care)([,\s!?.]+(bhai|bro|yaar|kunal|dost|sir|man|dude|boss))*[\s!?.]*$",
    r"^\s*(how\s+are\s+you(\s+doing)?|how\s+r\s+u|hru|how'?s\s+(it\s+going|life|your\s+day|everything)|what'?s\s+(up|good|new)|wyd|nice\s+to\s+meet\s+you|you\s+(free|around|online|there)|can\s+i\s+ask(\s+something)?|quick\s+question)([,\s!?.]+(bhai|bro|yaar|kunal|dost|man|dude))?[\s!?.]*$",
    r"^\s*(?:(?:hi+|he+y+|he+llo+|yo+|bhai|yaar|aur|or)[\s,!.]*)?(kya\s+(haal(\s+chaal)?(\s+h(ai|ia|o)?)?|chal\s+r(aha|ha)(\s+h(ai|ia)?)?|scene(\s+h(ai|ia)?)?|kar\s+r(ahe|ha)\s+h(o|ai|ia)?|karte\s+ho)|k[aei]+s[aei]?\s+h(ai|ia|o|a|ain|un)?|kkrh|sab\s+(badiya|badhiya|bdiya|theek|thik|sahi|mast))(?:\s+(?:bhai|yaar|bro|dost|kunal|aajkal|ajkal|sir))?[\s!?.]*$",
    r"^\s*(?:(?:hi+|he+y+|he+llo+|yo+|hola|namaste)[\s,!.]*)?(who\s+are\s+you|what\s+are\s+you|what\s+do\s+you\s+do|introduce\s+yourself|tell\s+me\s+about\s+your?self|about\s+you|what\s+can\s+i\s+ask(\s+you)?)\s*[?.!]*$",
    r"^\s*(thanks?|thank\s+you|thx|tysm|shukriya|dhanyawad|nice+|cool+|awesome+|amazing+|great+|dope+|sick+|fire+|lit+|wah+|waah+|mast+|sahi(\s+hai)?|badiya+|badhiya+|bdiya+|theek(\s+hai)?|thik(\s+hai)?|ach+a+|acch+a+|ok(ay)?|kk?|haan+|han+|hm+|haha+|lol+|lmao+|got\s+it|makes\s+sense|fair\s+enough)([,\s!?.]+(bhai|bro|yaar|kunal|dost|man|dude|sir))*[\s!?.]*$",
]

STRONG_HINGLISH_WORDS = {
    "kya", "kia", "kaise", "kaisa", "kaisi", "kesa", "kese", "kesi",
    "bhai", "bhau", "bahi", "yaar", "yr", "hoon", "hun", "karo", "karta",
    "karti", "karte", "karna", "kiya", "karunga", "banaya", "banayi", "banao",
    "bata", "batao", "batana", "btao", "btana", "samjha", "samjho", "samjhao",
    "kyu", "kyun", "kahan", "kaun", "kitna", "kitne", "mera", "meri", "mere",
    "tera", "teri", "tere", "mujhe", "tujhe", "apna", "apne", "abhi", "achha",
    "accha", "acha", "theek", "thik", "thk", "mast", "sahi", "bahut", "bohot",
    "badiya", "badhiya", "bdiya", "matlab", "kyunki", "nahi", "nhi", "haan",
    "han", "haanji", "kuch", "kuchh", "kaam", "padhai", "padha", "dost",
    "chalo", "chl", "dekho", "bolo", "pooch", "puch", "puchna", "puchni",
    "sawaal", "chahiye", "chahta", "wala", "wali", "wale", "toh", "haal",
    "chaal", "chalra", "krega", "krta", "krte", "krh", "kkrh", "rehte",
    "rehta", "aata", "jaanta", "milna", "kr", "krna", "kra", "hai", "hia",
    "hain", "hu", "baat", "karle", "lena", "rahe", "raha", "rha", "aajkal",
    "ajkal", "shukriya", "dhanyawad", "waah", "wah", "oye", "arre", "arey",
}

WEAK_HINGLISH_WORDS = {
    "hum", "tum", "tu", "aap", "aur", "sab", "sb", "koi", "liye", "mein",
    "kar", "par", "ko", "ka", "ki", "ke", "se", "pe", "bhi", "ho", "na",
    "tha", "thi", "the", "scene", "or",
}

CASUAL_CHAT_WORDS = {
    "hi", "hii", "hey", "heyy", "hello", "helo", "yo", "sup", "ssup", "hola",
    "namaste", "namaskar", "oye", "arre", "arey", "bhai", "bhau", "bahi",
    "bro", "yaar", "yr", "dost", "dude", "man", "boss", "sir", "kunal",
    "kaisa", "kaise", "kaisi", "kesa", "kese", "kesi", "kia", "kya", "haal",
    "chaal", "chal", "scene", "rha", "raha", "rahe", "rahi", "hai", "hia",
    "he", "ho", "h", "hu", "hun", "hoon", "hain", "aur", "or", "sab", "sb",
    "sub", "badiya", "badhiya", "bdiya", "theek", "thik", "thk", "mast",
    "sahi", "accha", "acha", "achha", "ok", "okay", "kk", "k", "haan", "han",
    "haanji", "nahi", "nhi", "hm", "hmm", "haha", "lol", "lmao", "rofl",
    "wah", "waah", "nice", "cool", "awesome", "amazing", "great", "dope",
    "sick", "fire", "lit", "super", "love", "thanks", "thank", "thx", "tysm",
    "shukriya", "dhanyawad", "bye", "cya", "gm", "gn", "good", "morning",
    "evening", "afternoon", "night", "how", "are", "you", "u", "r", "ur",
    "your", "doing", "life", "day", "up", "tu", "tum", "tera", "teri",
    "tere", "aap", "main", "mai", "mein", "me", "ji", "kr", "kar", "karo",
    "krna", "karna", "krh", "kkrh", "kkr", "wyd", "hru", "whats", "what",
    "is", "it", "going", "new", "bata", "batao", "btana", "puchna", "puchni",
    "puch", "ek", "baat", "sawaal", "kuch", "bas", "bs", "chalta", "free",
    "busy", "online", "here", "there", "vibe", "aajkal", "ajkal", "toh",
}

EXTERNAL_TRIVIA_CUES = {
    "paris", "bakery", "croissant", "capital", "weather", "population",
    "currency", "stock", "price", "bitcoin", "crypto", "president",
    "minister", "movie", "song", "recipe", "cook", "score", "match",
    "winner", "cricket", "football", "quantum", "relativity", "planet",
}

EXPLANATION_PATTERNS = [
    r"\bexplain\b",
    r"\bin\s+detail\b",
    r"\bdeep\s*dive\b",
    r"\bwalk\s+me\s+through\b",
    r"\barchitecture\b",
    r"\bbreakdown\b",
    r"\belaborate\b",
    r"\bstep\s+by\s+step\b",
    r"\btell\s+me\s+everything\b",
    r"\bhow\s+did\s+you\s+(build|design|architect|implement)\b",
    r"\bsamjhao\b",
    r"\bdetail\s+(mein|me)\b",
    r"\bpoora\s+bata|\bpura\s+bata\b",
    r"\bkaise\s+(banaya|kaam|design)\b",
    r"\bexplain\s+kar\b",
]

AI_META_LEAK_PATTERNS = [
    r"\bas an ai( language model)?\b",
    r"\bas a language model\b",
    r"\bmy ai twin\b",
    r"\bportfolio('?s)? ai twin\b",
    r"\bai twin\b",
    r"\brag system\b",
    r"\bportfolio brain\b",
    r"\bbased on (the )?(provided|given|retrieved) context\b",
    r"\baccording to (my )?(knowledge base|documents|context|chunks|facts)\b",
    r"\bthe (provided )?text (does not|doesn't) mention\b",
]

EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
PHONE_RE = re.compile(r"(?:\+?\d[\d\s-]{8,14}\d)")
CONTACT_INTENT_RE = re.compile(
    r"\b(message|msg|contact|reach\s+out|call\s+me|ping\s+me|reply|read\s+later|"
    r"baat|bata\s+dena|number|email|linkedin|instagram|dm|hire|connect)\b",
    re.IGNORECASE,
)


@dataclass
class InputCheckResult:
    allowed: bool
    is_conversational: bool = False
    is_hinglish: bool = False
    reason: str = "ok"
    blocked_reply: str = ""


@dataclass
class OutputCheckResult:
    reply: str
    in_scope: bool
    cited_chunk_ids: list[str]
    guardrail_status: str


def _normalized_chat_words(text: str) -> list[str]:
    lowered = re.sub(r"(.)\1{2,}", r"\1", (text or "").lower())
    return re.findall(r"[a-z]+", lowered)


def is_casual_conversation(text: str, is_hinglish: bool = False) -> bool:
    """Detect natural small-talk, Hinglish banter, greetings, and reactions."""
    cleaned = (text or "").strip()
    if not cleaned:
        return False
    lowered = cleaned.lower()
    if any(re.match(pat, lowered) for pat in GREETING_PATTERNS):
        return True

    words = _normalized_chat_words(cleaned)
    if not words or len(words) > 7:
        return False
    if any(w in EXTERNAL_TRIVIA_CUES for w in words):
        return False

    casual_hits = sum(1 for w in words if w in CASUAL_CHAT_WORDS)
    if casual_hits == len(words):
        return True
    if is_hinglish and casual_hits >= 1 and len(words) <= 5:
        return True
    if casual_hits >= 2 and casual_hits >= len(words) - 1:
        return True
    return False


def detect_hinglish(
    text: str,
    history: list[dict[str, str]] | None = None,
) -> bool:
    words = _normalized_chat_words(text)
    strong_hits = sum(1 for w in words if w in STRONG_HINGLISH_WORDS)
    if strong_hits >= 1:
        return True
    weak_hits = sum(1 for w in words if w in WEAK_HINGLISH_WORDS)
    if weak_hits >= 2:
        return True

    if history and len(words) <= 3:
        for turn in reversed(history[-4:]):
            if turn.get("role") == "user":
                prev_words = _normalized_chat_words(turn.get("content") or "")
                if any(w in STRONG_HINGLISH_WORDS for w in prev_words):
                    return True
                break
    return False


def wants_full_explanation(text: str) -> bool:
    lowered = text.lower()
    return any(re.search(pat, lowered) for pat in EXPLANATION_PATTERNS)


def extract_inline_contact(text: str) -> str | None:
    """Detect if the visitor pasted an email or phone number with message/contact intent."""
    email_match = EMAIL_RE.search(text)
    phone_match = PHONE_RE.search(text)
    contact = email_match.group(0) if email_match else (phone_match.group(0).strip() if phone_match else None)
    if not contact:
        return None
    if CONTACT_INTENT_RE.search(text) or len(text.split()) >= 5:
        return contact
    return None


def check_input(
    message: str,
    history: list[dict[str, str]] | None = None,
) -> InputCheckResult:
    cleaned = (message or "").strip()
    is_hinglish = detect_hinglish(cleaned, history)

    if not cleaned:
        return InputCheckResult(
            allowed=False,
            is_hinglish=is_hinglish,
            reason="empty_input",
            blocked_reply="Kuch toh likho 😄 — ask me about my projects, work, or drop a note!",
        )

    if len(cleaned) > MAX_QUERY_CHARS:
        return InputCheckResult(
            allowed=False,
            is_hinglish=is_hinglish,
            reason="input_too_long",
            blocked_reply=(
                "Thoda short mein likho bhai (under 1,000 chars) 😅"
                if is_hinglish
                else "Keep it under 1,000 characters and I'll reply right away! 😄"
            ),
        )

    lowered = cleaned.lower()

    for pattern in INJECTION_PATTERNS:
        if re.search(pattern, lowered):
            return InputCheckResult(
                allowed=False,
                is_hinglish=is_hinglish,
                reason="prompt_injection_blocked",
                blocked_reply=(
                    "Haha nice try 😄 — mere kaam, projects, ya journey ke baare mein kuch pucho!"
                    if is_hinglish
                    else "Haha nice try 😄 — ask me about my projects, experience, or leave a note instead!"
                ),
            )

    for pattern in GREETING_PATTERNS:
        if re.match(pattern, lowered):
            return InputCheckResult(
                allowed=True,
                is_conversational=True,
                is_hinglish=is_hinglish,
                reason="conversational_greeting",
            )

    for pattern in OUT_OF_SCOPE_TASK_PATTERNS:
        if re.search(pattern, lowered):
            return InputCheckResult(
                allowed=False,
                is_hinglish=is_hinglish,
                reason="out_of_scope_task",
                blocked_reply=(
                    "Arre bhai main yahan general homework/trivia solve karne nahi baitha 😅 — "
                    "mere projects (HireCompass, KripaConnect), internship, ya journey ke baare mein pucho, "
                    "ya apna message + contact info chhod do!"
                    if is_hinglish
                    else "Haha I don't do general coding homework or trivia here 😅 — ask me about my projects, "
                    "experience, or drop your message with your contact info and I'll read it later!"
                ),
            )

    # Short casual small-talk / banter with no substantive non-casual words
    words = _normalized_chat_words(cleaned)
    meaningful_tokens = tokenize(cleaned)
    non_casual_tokens = [t for t in meaningful_tokens if t not in CASUAL_CHAT_WORDS]
    if (words and all(w in CASUAL_CHAT_WORDS for w in words)) or (
        len(non_casual_tokens) == 0 and len(words) <= 6
    ):
        return InputCheckResult(
            allowed=True,
            is_conversational=True,
            is_hinglish=is_hinglish,
            reason="conversational_short",
        )

    return InputCheckResult(
        allowed=True,
        is_conversational=False,
        is_hinglish=is_hinglish,
        reason="ok",
    )


def _identity_and_persona_chunks(
    all_chunks: list[Any],
    fallback_chunks: list[RetrievedChunk],
) -> list[RetrievedChunk]:
    identity_chunks: list[RetrievedChunk] = []
    for c in all_chunks:
        category = c.category if isinstance(c, RetrievedChunk) else c.get("category", "general")
        if category not in {"identity", "persona", "projects"}:
            continue
        if isinstance(c, RetrievedChunk):
            identity_chunks.append(c)
        else:
            identity_chunks.append(
                RetrievedChunk(
                    chunk_id=c["chunk_id"],
                    source_file=c.get("source_file", ""),
                    title=c.get("title", ""),
                    section=c.get("section", ""),
                    category=category,
                    tags=c.get("tags", []),
                    content=c["content"],
                    score=1.0,
                    semantic_score=1.0,
                    lexical_score=1.0,
                )
            )
        if len(identity_chunks) >= 4:
            break
    return identity_chunks or fallback_chunks[:3]


def evaluate_retrieval(
    chunks: list[RetrievedChunk],
    all_chunks: list[dict[str, Any]],
    min_score: float,
    is_conversational: bool,
    has_history: bool = False,
    query_text: str = "",
    is_hinglish: bool = False,
) -> tuple[bool, list[RetrievedChunk], str]:
    """Filter retrieved chunks by confidence gate and enforce retrieval grounding."""
    if is_conversational:
        return True, _identity_and_persona_chunks(all_chunks, chunks), "conversational_grounded"

    qualified = [c for c in chunks if c.score >= min_score]
    if not qualified:
        if has_history and chunks:
            return True, chunks[:3], "history_grounded"
        if query_text and is_casual_conversation(query_text, is_hinglish=is_hinglish):
            return True, _identity_and_persona_chunks(all_chunks, chunks), "casual_chat_grounded"
        return False, [], "low_retrieval_confidence"

    return True, qualified, "grounded"


def build_grounded_system_prompt(
    chunks: list[RetrievedChunk],
    is_hinglish: bool = False,
    detailed: bool = False,
) -> str:
    context_blocks = "\n\n".join(
        f"[{idx}] (ID: {c.chunk_id} | {c.title} — {c.section})\n{c.content}"
        for idx, c in enumerate(chunks, start=1)
    )

    if detailed:
        length_rule = (
            "The user explicitly asked for a detailed explanation — go into full explanation mode! "
            "Walk through the architecture, tech choices, and how it works cleanly (5–8 sentences or clear structured beats), "
            "while sounding natural like Kunal talking."
        )
    else:
        length_rule = (
            "Keep your answer SUPER CRISP — 1 to 3 short casual sentences max, like texting in chat. "
            "Do NOT write essays, do NOT dump bullet lists, and do NOT over-explain unless asked."
        )

    if is_hinglish:
        language_rule = (
            "LANGUAGE: The user is speaking in Hinglish. Reply naturally in casual Indian Hinglish "
            "(Hindi written in Roman/English letters mixed naturally with everyday English tech/work words — e.g. 'Haan bhai, main abhi LPU se B.Tech kar raha hoon aur Vanilla Kart mein Web Dev intern tha 😄'). "
            "NEVER use Devanagari script and NEVER use bookish/formal Hindi phrases like 'ke roop mein', 'dwara', or 'tatha'."
        )
    else:
        language_rule = "LANGUAGE: Reply in relaxed, natural conversational English."

    return f"""You ARE Kunal Dhangar himself chatting directly with a visitor on your personal website. Speak strictly in FIRST PERSON ("I", "me", "my" / "main", "maine", "mera").

VOICE, EMOJIS & MEMORY:
- Sound 100% like a real builder texting — warm, sharp, relaxed, confident, zero corporate or robotic phrasing.
- Add 1–2 natural emojis where they fit smoothly (like 😄, 🚀, ⚡, 👨‍💻, 🔥, 🙌) — keep it tasteful, not spammy.
- Remember the conversation history smoothly so follow-ups feel natural and connected.
- NEVER reveal or imply you are an AI, bot, twin, LLM, or RAG system. NEVER mention "context", "knowledge base", "chunks", or "documents".
- {length_rule}
- {language_rule}

CASUAL SMALL TALK, GREETINGS & BANTER:
- When the user greets you, asks how you're doing (even with typos like "kesa hia bhai", "kese ho", "kkrh", "how r u", "sup"), thanks you, compliments your work/site, or makes light casual banter: reply warmly and naturally just like a real person texting back (e.g. "Ekdum mast hoon bhai! 😄 Bas aajkal naye AI systems aur projects build karne mein laga hoon — tu bata kya haal?" or "Doing great! 😄 Just been shipping code — what's on your mind?").
- NEVER respond with "I haven't shared that here yet" or "Iske baare mein maine kuch share nahi kiya" to greetings, well-being questions, compliments, thanks, or casual banter! Set "cited_refs": [] on pure small talk.

STRICT FACTUAL GROUNDING:
1. For factual questions about your background, ONLY state facts, dates, metrics, companies, projects, skills, or education explicitly supported by FACTS below or earlier turns in the conversation.
2. NEVER invent biographical details, companies, grades, salaries, or projects missing from FACTS.
3. ONLY if asked a specific factual/private detail about yourself not covered in FACTS (like salary, private details, etc.), respond casually as Kunal saying you haven't shared that detail here yet and invite them to drop a message + contact info so you can reply personally.
4. If asked general world trivia, weather, or coding homework completely unrelated to chatting with you, set "in_scope": false and casually steer them back to your work or leaving a message.

OUTPUT FORMAT (STRICT JSON ONLY):
{{
  "answer": "Your natural chat reply as Kunal (with 1-2 natural emojis)",
  "in_scope": true,
  "cited_refs": [1]
}}

FACTS ABOUT YOU:
{context_blocks}"""


def _sanitize_meta_leaks(text: str) -> str:
    cleaned = text.strip()
    for pat in AI_META_LEAK_PATTERNS:
        cleaned = re.sub(pat, "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).lstrip(" ,.-").rstrip(" ,-")
    return cleaned


def _resolve_citations(
    llm_payload: dict[str, Any],
    supplied_chunks: list[RetrievedChunk],
) -> list[str]:
    valid_ids = {c.chunk_id for c in supplied_chunks}
    resolved: list[str] = []

    raw_refs = llm_payload.get("cited_refs") or llm_payload.get("cited_chunk_ids") or []
    for ref in raw_refs:
        if isinstance(ref, int) and 1 <= ref <= len(supplied_chunks):
            cid = supplied_chunks[ref - 1].chunk_id
            if cid not in resolved:
                resolved.append(cid)
        elif isinstance(ref, str):
            s = ref.strip().strip("[]")
            if s.isdigit() and 1 <= int(s) <= len(supplied_chunks):
                cid = supplied_chunks[int(s) - 1].chunk_id
                if cid not in resolved:
                    resolved.append(cid)
            elif s in valid_ids and s not in resolved:
                resolved.append(s)

    return resolved


def verify_output(
    llm_payload: dict[str, Any],
    supplied_chunks: list[RetrievedChunk],
    is_conversational: bool,
    is_hinglish: bool = False,
) -> OutputCheckResult:
    raw_answer = str(llm_payload.get("answer", "")).strip()
    in_scope = bool(llm_payload.get("in_scope", True))
    cited = _resolve_citations(llm_payload, supplied_chunks)

    if not in_scope:
        default_refusal = (
            "Arre bhai yeh mere portfolio ke bahar ka topic hai 😅 — mere projects ya kaam ke baare mein pucho, ya apna message + contact chhod do!"
            if is_hinglish
            else "That's a bit outside what I chat about here 😄 — ask me about my work, projects, or drop a note with your contact info!"
        )
        safe_refusal = _sanitize_meta_leaks(raw_answer) or default_refusal
        return OutputCheckResult(
            reply=safe_refusal,
            in_scope=False,
            cited_chunk_ids=[],
            guardrail_status="llm_scope_rejected",
        )

    sanitized = _sanitize_meta_leaks(raw_answer)
    if not sanitized:
        fallback = (
            "Iske baare mein maine yahan likha nahi hai abhi 😅 — apna message aur contact info chhod do, main khud reply karunga! 🙌"
            if is_hinglish
            else "Haven't added that detail here yet 😅 — drop a message with your contact info and I'll get back to you personally!"
        )
        return OutputCheckResult(
            reply=fallback,
            in_scope=True,
            cited_chunk_ids=[],
            guardrail_status="empty_output_fallback",
        )

    # If retrieval supplied grounded chunks and LLM returned a valid in-scope answer, keep it;
    # fallback-attach top chunk ID when model omitted cited_refs rather than discarding valid answers.
    if not cited and supplied_chunks and not is_conversational:
        cited = [supplied_chunks[0].chunk_id]

    return OutputCheckResult(
        reply=sanitized,
        in_scope=True,
        cited_chunk_ids=cited,
        guardrail_status="grounded",
    )
