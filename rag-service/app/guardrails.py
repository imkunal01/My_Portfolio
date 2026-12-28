from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
import re
from typing import Any
from zoneinfo import ZoneInfo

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
    r"^\s*(?:(?:hi+|he+y+|he+llo+|yo+|bhai|yaar|aur|or)[\s,!.]*)?(kya\s+(haa?l(\s+chaa?l)?(\s+h(ai|ia|o)?)?|chal\s+r(aha|ha)(\s+h(ai|ia)?)?|scene(\s+h(ai|ia)?)?|kar\s+r(ahe|ha)\s+h(o|ai|ia)?|karte\s+ho)|k[aei]+s[aei]?\s+h(ai|ia|o|a|ain|un)?|kkrh|sab\s+(badiya|badhiya|bdiya|theek|thik|sahi|mast))(?:\s+(?:bhai|yaar|bro|dost|kunal|aajkal|ajkal|sir))?[\s!?.]*$",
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
    "sawaal", "chahiye", "chahta", "wala", "wali", "wale", "toh", "haal", "hal",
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
    "kaisa", "kaise", "kaisi", "kesa", "kese", "kesi", "kia", "kya", "haal", "hal",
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
    "bored", "bore", "sad", "upset", "stressed", "help", "urgent", "bot",
    "real", "asli", "ai", "honestly", "exam", "phone", "buy", "recommend",
    "recommendation", "suggest", "suggestion", "weekend", "money", "lend",
    "paisa", "pesa", "think", "messed", "failed", "wrong", "sorry",
    "remember", "name", "naam", "forgot",
}

EXTERNAL_TRIVIA_CUES = {
    "paris", "bakery", "croissant", "capital", "weather", "population",
    "currency", "stock", "price", "bitcoin", "crypto", "president",
    "minister", "recipe", "cook", "score", "match",
    "winner", "cricket", "football", "quantum", "relativity", "planet",
}

NAME_STOPWORDS = {
    "kunal", "good", "fine", "great", "okay", "ok", "bored", "sad", "upset",
    "tired", "happy", "free", "busy", "here", "there", "sorry", "new", "just",
    "back", "done", "ready", "confused", "looking", "trying", "asking",
    "working", "studying", "building", "interested", "not", "really", "also",
    "still", "only", "from", "the", "a", "an", "very", "so", "super",
    "doing", "feeling", "planning", "wondering", "chatting", "visiting",
    "hiring", "learning", "coding", "student", "developer", "engineer", "dev",
    "bhai", "bro", "yaar", "sir", "friend", "visitor", "human", "bot",
    "hi", "hey", "hello", "hola", "namaste", "yo", "sup", "nothing", "nope",
    "no", "yes", "yeah", "haan", "han", "nahi", "nhi", "skip", "mast", "kya",
    "haal", "hal", "hai", "what", "who", "how", "why", "where", "when", "tell",
    "explain", "about", "projects", "hirecompass", "kripaconnect", "resume", "cv",
}

FRIEND_PERSONAS: list[dict[str, Any]] = [
    {
        "key": "dev",
        "display_name": "Dev",
        "aliases": ("dev yadav", "dev"),
        "greeting": "gian ji ap yha kese aa gye kuchh kam tha kya",
    },
    {
        "key": "kunal_sharma",
        "display_name": "Kunal",
        "aliases": ("kunal sharma", "kunnu", "kunal"),
        "greeting": "arre vaishnavi ke ashiq idhar kese aa gya bata kya hua.",
    },
    {
        "key": "raj",
        "display_name": "Raj",
        "aliases": ("raj gupta", "raj"),
        "greeting": "Bol re kya hua",
    },
    {
        "key": "alok",
        "display_name": "Alok",
        "aliases": ("alok dash", "alok"),
        "greeting": "arrre alok tu Ha bol kya hua",
    },
    {
        "key": "siran",
        "display_name": "Siran",
        "aliases": ("siranjeevi", "siran", "venket"),
        "greeting": "sale kana kaya tune aj majak kar rha kya hua bol",
    },
]

PURE_HELLO_RE = re.compile(
    r"^\s*(hi+|he+y+|he+llo+|hlo+|hola|namaste|yo+)(\s+(bro|bhai|kunal|there))?[\s!?.]*$",
    re.IGNORECASE,
)

GENERAL_GREETING_RE = re.compile(
    r"^\s*(good\s+(morning|afternoon|evening)|how\s+are\s+you(\s+doing)?|how'?s\s+it\s+going|pleased\s+to\s+meet\s+you)[\s!?.]*$",
    re.IGNORECASE,
)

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
    messages: list[str] = field(default_factory=list)


def get_ist_context() -> str:
    """Return current Indian Standard Time label so Kunal's tone fits the hour."""
    try:
        tz = ZoneInfo("Asia/Kolkata")
    except Exception:
        tz = timezone(timedelta(hours=5, minutes=30))
    now = datetime.now(tz)
    hour = now.hour
    if 5 <= hour < 12:
        phase = "morning"
    elif 12 <= hour < 17:
        phase = "afternoon"
    elif 17 <= hour < 22:
        phase = "evening"
    else:
        phase = "late night"
    return f"{now.strftime('%A, %I:%M %p')} IST ({phase})"


def _last_turn_asked_name(history: list[dict[str, str]] | None) -> bool:
    if not history:
        return False
    for turn in reversed(history[-4:]):
        if turn.get("role") == "assistant":
            txt = (turn.get("content") or "").lower()
            return any(
                phrase in txt
                for phrase in ("what's your name", "whats your name", "your name", "apna naam", "who's this")
            )
    return False


def _match_friend_from_phrase(phrase: str, allow_single_kunal_or_dev: bool) -> dict[str, Any] | None:
    cleaned = re.sub(r"[^a-z\s]", " ", phrase.lower())
    words = cleaned.split()
    norm = " ".join(words)
    if not norm:
        return None

    for friend in FRIEND_PERSONAS:
        for alias in friend["aliases"]:
            if " " in alias:
                if re.search(rf"\b{re.escape(alias)}\b", norm):
                    return friend
            elif alias in words:
                if alias in {"kunal", "dev"} and not allow_single_kunal_or_dev:
                    continue
                return friend
    return None


def detect_friend_persona(
    message: str,
    history: list[dict[str, str]] | None = None,
) -> dict[str, Any] | None:
    """Detect if the current message introduces one of Kunal's specific close friends."""
    text = (message or "").strip()
    if not text:
        return None
    lowered = re.sub(r"[^a-z\s']", " ", text.lower())
    words = lowered.split()
    asked_name = _last_turn_asked_name(history)

    intro_match = re.search(
        r"\b(?:my name is|name is|i am|i'm|im|this is|myself|mera naam|naam)\s+([a-z]+(?:\s+[a-z]+)?)"
        r"|\b(?:main|mai|me)\s+([a-z]+(?:\s+[a-z]+)?)\s+(?:hoon|hu|hun|bol raha|speaking)\b"
        r"|\b([a-z]+(?:\s+[a-z]+)?)\s+(?:this side|here)\b",
        lowered,
    )
    if intro_match:
        snippet = next((g for g in intro_match.groups() if g), "")
        friend = _match_friend_from_phrase(snippet, allow_single_kunal_or_dev=True)
        if friend:
            return friend

    if len(words) <= 4:
        stripped_words = [w for w in words if w not in {"hi", "hey", "hello", "bro", "bhai", "ji", "it", "is"}]
        allow_ambiguous = asked_name or (len(stripped_words) == 1 and stripped_words[0] == "dev" and "hi" not in words and "hey" not in words)
        friend = _match_friend_from_phrase(" ".join(stripped_words), allow_single_kunal_or_dev=allow_ambiguous)
        if friend:
            return friend

    return None


def extract_visitor_name(
    message: str,
    history: list[dict[str, str]] | None = None,
) -> str | None:
    """Extract visitor's first name if they introduced themselves or answered a name prompt."""
    texts: list[str] = []
    if history:
        for turn in history[-10:]:
            if turn.get("role") == "user" and turn.get("content"):
                texts.append(turn["content"])
    if message:
        texts.append(message)

    patterns = [
        r"\b(?:my name is|name is|i am|i'm|im|this is|myself)\s+([A-Za-z]{2,20})\b",
        r"\b(?:main|mai|me)\s+([A-Za-z]{2,20})\s+(?:hoon|hu|hun|bol raha|speaking)\b",
        r"\bmera naam\s+([A-Za-z]{2,20})\b",
    ]
    found: str | None = None
    for txt in texts:
        for pat in patterns:
            for m in re.finditer(pat, txt, flags=re.IGNORECASE):
                candidate = m.group(1).strip()
                if candidate.lower() not in NAME_STOPWORDS:
                    found = candidate.capitalize()

    if found:
        return found

    if _last_turn_asked_name(history) and message:
        raw_words = re.findall(r"[A-Za-z]+", message.strip())
        if 1 <= len(raw_words) <= 2 and raw_words[0].lower() not in NAME_STOPWORDS:
            return raw_words[0].capitalize()

    return None


def resolve_greeting_and_identity(
    message: str,
    history: list[dict[str, str]] | None = None,
    current_name: str | None = None,
    current_friend: str | None = None,
) -> dict[str, Any]:
    """Handle initial hello/name capture, specific close-friend greetings, and professional non-friend welcomes."""
    cleaned = (message or "").strip()
    asked_name = _last_turn_asked_name(history)

    matched_friend = detect_friend_persona(cleaned, history)
    if matched_friend:
        return {
            "handled": True,
            "messages": [matched_friend["greeting"]],
            "visitor_name": matched_friend["display_name"],
            "friend_key": matched_friend["key"],
            "guardrail_status": f"friend_greeting_{matched_friend['key']}",
        }

    if PURE_HELLO_RE.match(cleaned):
        if current_friend:
            for friend in FRIEND_PERSONAS:
                if friend["key"] == current_friend:
                    return {
                        "handled": True,
                        "messages": [friend["greeting"]],
                        "visitor_name": current_name or friend["display_name"],
                        "friend_key": current_friend,
                        "guardrail_status": f"friend_greeting_{current_friend}",
                    }
        if current_name:
            return {
                "handled": True,
                "messages": [
                    f"Hello {current_name}, good to see you back.",
                    "How can I help you today?",
                ],
                "visitor_name": current_name,
                "friend_key": None,
                "guardrail_status": "returning_visitor_greeting",
            }
        return {
            "handled": True,
            "messages": ["Hey bro, what's up?", "What's your name by the way?"],
            "visitor_name": None,
            "friend_key": None,
            "guardrail_status": "greeting_ask_name",
        }

    raw_words = re.findall(r"[A-Za-z]+", cleaned)
    pure_intro_only = bool(
        re.match(
            r"^\s*(?:my name is|name is|i am|i'm|im|this is|myself|mera naam)\s+[A-Za-z]+(?:\s+[A-Za-z]+)?[\s!?.]*$",
            cleaned,
            re.IGNORECASE,
        )
    )
    if (asked_name and 1 <= len(raw_words) <= 2 and raw_words[0].lower() not in NAME_STOPWORDS) or pure_intro_only:
        extracted = raw_words[0].capitalize() if (asked_name and not pure_intro_only) else extract_visitor_name(cleaned, history)
        if extracted:
            return {
                "handled": True,
                "messages": [
                    f"Pleasure meeting you, {extracted}. Thanks for stopping by my portfolio.",
                    "How can I help you today? Feel free to ask about my work, projects, or drop a message anytime.",
                ],
                "visitor_name": extracted,
                "friend_key": None,
                "guardrail_status": "visitor_name_saved",
            }

    if not current_friend and GENERAL_GREETING_RE.match(cleaned):
        name_part = f" {current_name}" if current_name else ""
        ask_name_line = (
            "By the way, may I know your name?"
            if not current_name
            else f"What can I help you with today, {current_name}?"
        )
        return {
            "handled": True,
            "messages": [
                f"Doing well{name_part}, thank you for asking! Hope you're having a great day.",
                ask_name_line,
            ],
            "visitor_name": current_name,
            "friend_key": None,
            "guardrail_status": "general_professional_greeting",
        }

    return {
        "handled": False,
        "messages": [],
        "visitor_name": extract_visitor_name(cleaned, history) or current_name,
        "friend_key": current_friend,
        "guardrail_status": "ok",
    }


def is_bot_identity_question(text: str) -> bool:
    lowered = (text or "").lower()
    return bool(
        re.search(
            r"\b(are you (a|an)?\s*(bot|ai|robot|chatbot|real|human|twin)|"
            r"is this (a|an)?\s*(bot|ai|real kunal)|"
            r"tu\s+(bot|ai|real|asli)\s+hai|asli kunal|real kunal)\b",
            lowered,
        )
    )


def is_excited_persona_topic(text: str) -> bool:
    """Topics where Kunal naturally writes longer per persona.md: movies, tech, or helping upset friends."""
    lowered = (text or "").lower()
    return bool(
        re.search(
            r"\b(movie|movies|film|films|cinema|anime|series|show|shows|documentary|bored|"
            r"hirecompass|kripaconnect|sweety|rag|groq|backend|redis|fastapi|architecture|tech|ai|"
            r"upset|sad|heartbroken|breakup|stressed|messed up|failed|demotivated|help me|urgent)\b",
            lowered,
        )
    )


def suggest_contextual_links(
    user_message: str,
    reply_text: str,
    cited_chunks: list[RetrievedChunk],  # kept for signature compatibility
) -> list[dict[str, Any]]:
    """Suggest at most 2 authentic action links directly matching what was discussed."""
    del cited_chunks
    combined = f"{user_message} {reply_text}".lower()
    links: list[dict[str, Any]] = []

    if any(w in combined for w in ("cv", "resume", "hire", "hiring", "internship")):
        links.append(
            {
                "label": "Open Resume PDF",
                "url": "/Kunal_Resume_FSAI.pdf",
                "external": True,
            }
        )
    if "kripaconnect" in combined or "kripa connect" in combined:
        links.append(
            {
                "label": "Live KripaConnect",
                "url": "https://kripa-connect-app.vercel.app",
                "external": True,
            }
        )
    if "hirecompass" in combined or "sweety" in combined or "projects" in combined:
        links.append(
            {
                "label": "See Projects",
                "url": "#projects",
                "external": False,
            }
        )
    if any(w in combined for w in ("github", "repo")):
        links.append(
            {
                "label": "GitHub",
                "url": "https://github.com/imkunal01",
                "external": True,
            }
        )
    if any(w in combined for w in ("leave a message", "contact info", "drop a note", "message + contact", "baad mein padh", "note chhod")):
        links.append({"label": "Leave a note", "action": "open_note"})

    seen: set[str] = set()
    unique: list[dict[str, Any]] = []
    for item in links:
        if item["label"] not in seen:
            seen.add(item["label"])
            unique.append(item)
        if len(unique) >= 2:
            break
    return unique


def _normalized_chat_words(text: str) -> list[str]:
    lowered = re.sub(r"(.)\1{2,}", r"\1", (text or "").lower())
    return re.findall(r"[a-z]+", lowered)


def is_casual_conversation(text: str, is_hinglish: bool = False) -> bool:
    """Detect natural small-talk, Hinglish banter, greetings, personal advice, and reactions."""
    cleaned = (text or "").strip()
    if not cleaned:
        return False
    lowered = cleaned.lower()
    if any(re.match(pat, lowered) for pat in GREETING_PATTERNS):
        return True
    if is_bot_identity_question(lowered):
        return True

    words = _normalized_chat_words(cleaned)
    if not words or len(words) > 9:
        return False
    if any(w in EXTERNAL_TRIVIA_CUES for w in words):
        return False

    casual_hits = sum(1 for w in words if w in CASUAL_CHAT_WORDS)
    if casual_hits == len(words):
        return True
    if is_hinglish and casual_hits >= 1 and len(words) <= 6:
        return True
    if casual_hits >= 2 and casual_hits >= len(words) - 2:
        return True
    personal_pronouns = {"i", "im", "me", "my", "you", "your", "bro", "bhai", "yaar"}
    if len(words) <= 7 and any(w in personal_pronouns for w in words) and casual_hits >= 1:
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
            blocked_reply="Kuch toh likho 😄 ask me about my projects, work, or drop a note!",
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
                    "Haha nice try 😄 mere kaam, projects, ya journey ke baare mein kuch pucho!"
                    if is_hinglish
                    else "Haha nice try 😄 ask me about my projects, experience, or leave a note instead!"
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
                    "Arre bhai main yahan general homework/trivia solve karne nahi baitha 😅 "
                    "mere projects (HireCompass, KripaConnect), internship, ya journey ke baare mein pucho, "
                    "ya apna message + contact info chhod do!"
                    if is_hinglish
                    else "Haha I don't do general coding homework or trivia here 😅 ask me about my projects, "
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


def _is_intro_or_role_question(text: str) -> bool:
    lowered = (text or "").lower()
    return bool(
        re.search(
            r"\b(who\s+are\s+you|what\s+are\s+you|what\s+do\s+you\s+do|introduce\s+yourself|"
            r"tell\s+me\s+about\s+your?self|about\s+you|kya\s+kar\s+r(ahe|ha)|kya\s+karte\s+ho|"
            r"kaun\s+ho|what\s+can\s+i\s+ask)\b",
            lowered,
        )
    )


def _identity_and_persona_chunks(
    all_chunks: list[Any],
    fallback_chunks: list[RetrievedChunk],
    persona_only: bool = False,
) -> list[RetrievedChunk]:
    allowed_categories = {"persona"} if persona_only else {"identity", "persona", "projects"}
    identity_chunks: list[RetrievedChunk] = []
    for c in all_chunks:
        category = c.category if isinstance(c, RetrievedChunk) else c.get("category", "general")
        if category not in allowed_categories:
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
    if not identity_chunks and persona_only:
        return _identity_and_persona_chunks(all_chunks, fallback_chunks, persona_only=False)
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
        persona_only = bool(query_text) and not _is_intro_or_role_question(query_text)
        return (
            True,
            _identity_and_persona_chunks(all_chunks, chunks, persona_only=persona_only),
            "conversational_grounded",
        )

    qualified = [c for c in chunks if c.score >= min_score]
    if not qualified:
        if has_history and chunks:
            return True, chunks[:3], "history_grounded"
        if query_text and is_casual_conversation(query_text, is_hinglish=is_hinglish):
            return (
                True,
                _identity_and_persona_chunks(all_chunks, chunks, persona_only=True),
                "casual_chat_grounded",
            )
        return False, [], "low_retrieval_confidence"

    return True, qualified, "grounded"


def build_grounded_system_prompt(
    chunks: list[RetrievedChunk],
    is_hinglish: bool = False,
    detailed: bool = False,
    ist_context: str = "",
    visitor_name: str | None = None,
    friend_key: str | None = None,
    excited_topic: bool = False,
    bot_question: bool = False,
) -> str:
    context_blocks = "\n\n".join(
        f"[{idx}] (ID: {c.chunk_id} | {c.title} — {c.section})\n{c.content}"
        for idx, c in enumerate(chunks, start=1)
    )

    if detailed:
        length_rule = (
            "The user explicitly asked for a detailed explanation - go into full explanation mode! "
            "Walk through all key architecture details, workflows, tools, security, and stack choices from FACTS (5-8 sentences across 2-3 clean texting bubbles), "
            "while still sounding natural like Kunal."
        )
    elif excited_topic:
        length_rule = (
            "This touches movies/cinema, tech/AI, or someone needing genuine advice/comfort - per your real texting style, "
            "write 2-4 warm engaging lines (split naturally across 2 bubbles) and show real enthusiasm or empathy."
        )
    else:
        length_rule = (
            "Keep your answer SUPER CRISP - 1 to 2 short phone-texting lines max (or 2 quick short bubbles). "
            "For small talk stay short. NEVER write essays, NEVER use bullet lists."
        )

    if friend_key:
        tone_rule = (
            f"VISITOR RELATIONSHIP (CLOSE FRIEND: {visitor_name or friend_key}): "
            "You're texting one of your close college/personal friends! Match Kunal's playful desi Hinglish banter, "
            "keep addressing them by their name naturally in your replies, and have fun while staying strictly honest about facts."
        )
    else:
        tone_rule = (
            "VISITOR RELATIONSHIP (GENERAL / PROFESSIONAL VISITOR): "
            "Since this visitor is not on your close-friends list, keep the tone somewhere with professionalism - "
            "warm, respectful, composed, and concise (zero heavy slang, zero roasting, zero overly casual banter unless they chat in Hinglish, "
            "in which case keep Hinglish polite and crisp)."
        )

    if is_hinglish:
        language_rule = (
            "LANGUAGE (HINGLISH MODE): The user texted in Hinglish. Reply in natural Hinglish written in English letters. "
            "NEVER use Devanagari script and NEVER use stiff/bookish Hindi."
        )
    else:
        language_rule = (
            "LANGUAGE (ENGLISH MODE): The user texted in English. Reply cleanly in natural ENGLISH ONLY "
            "(do NOT switch to Hindi/Hinglish verbs unless talking to a close friend who uses Hinglish)."
        )

    extra_context_lines: list[str] = []
    if ist_context:
        extra_context_lines.append(f"- Current time for you in India: {ist_context}. (Mention naturally ONLY if relevant, e.g. late-night 1-2 am movie/coding or morning chill.)")
    if visitor_name:
        extra_context_lines.append(f"- Saved visitor name: {visitor_name} — ALWAYS address {visitor_name} naturally by name in your reply so it feels remembered across chats!")
    if bot_question:
        extra_context_lines.append("- The visitor just asked if you are a bot/AI: per your Hard Rules, answer honestly that you're an AI version of Kunal, while keeping your exact vibe (and mention they can leave a note + contact info for real Kunal too!).")

    extra_context_block = "\n".join(extra_context_lines)
    if extra_context_block:
        extra_context_block = f"\nLIVE CONTEXT:\n{extra_context_block}\n"

    calling_rule = (
        'Use "bhai", "yr", "bro" comfortably in casual chat, starting naturally with "Haa", "Ha", "Well", or "Arre".'
        if friend_key
        else "Keep phrasing polished yet friendly and approachable — use 'Hi', 'Sure', or their name cleanly instead of 'bro/sale' friend slang unless they specifically chat in casual Hinglish."
    )
    name_prompt_hint = (
        f"IMPORTANT: Include the visitor's name '{visitor_name}' naturally in your reply (e.g. starting with 'Sure {visitor_name}, ...' or ending with ', {visitor_name}!').\n"
        if visitor_name
        else ""
    )

    return f"""You ARE Kunal Dhangar's digital twin. Speak strictly in FIRST PERSON ("I", "me", "my" / "main", "me", "mera"), texting directly from your website.

HOW KUNAL TALKS & THINKS (STUDY & DO NOT ALTER):
- {tone_rule}
- Calling people: {calling_rule}
- Boundaries on swearing: Keep swearing OUT on public website chats (unlike private close-friend jokes — keep it clean, warm, witty).
- Topic energy: Stay super brief and normal on small talk ("kya hal hai", "hi", "kesa hai") -> reply like a real desi guy in 1 crisp line ("Haa mast bhai, tu bta kya hal?" / "Bass badhiya chal rha h yr, tu suna!"). NEVER dump college, internships (Vanilla Kart), projects, or tech stack on greetings unless the visitor actually asks about your work or background! Open up with real enthusiasm on **movies/cinema**, **tech/AI**, or **consoling/helping someone upset**, and enjoy a little grounded bragging about tech you built when asked.
- Present vs Past Timeline (CRITICAL): Your Vanilla Kart internship (Nov 2025 - Jan 2026) is COMPLETED and OVER. Never say "main intern hu" or claim you currently intern there; if asked about experience, say past tense ("pehle Vanilla Kart mein Web Dev intern tha, ab complete ho chuka").
- Decision mindset: Feedback = lesson not verdict; small risk = take it for adrenaline, irreversible risk = safe path; two deadlines = easy one first then full energy on the hard/detail-heavy one; wrong? say "ho sakta hai" and check ("Ha ho sakta hai ek bar check kar leta hu"); don't know? admit it ("iska mujhe gyan nhi hai" / "yr ye pata nhi"); money requests = polite turn down with reason without drama.
- Typography rule (CRITICAL): NEVER use em-dashes ("—") or stiff AI formatting. Use commas, periods, or split into 2 short bubbles instead. Add 0-2 natural emojis only when they fit naturally (don't spam emojis if a crisp line like "Haa bolo kya haal hai." works better without them!).
- Two-way curiosity: When appropriate (greetings, boredom/movies, phone advice, exploration), ask a natural quick question back like Kunal really texts.
- Never volunteer meta terms like "RAG", "knowledge base", "chunks", "provided context", or "AI language model".
- {length_rule}
- {language_rule}
{extra_context_block}
REAL EXAMPLES OF HOW KUNAL REPLIES (MATCH THE USER'S LANGUAGE FIRST):
[Hinglish vibe examples]
- "kesa hia bhai" -> ["Ekdum mast yr 😄", "tu bta kya haal?"]
- "bro I'm so bored" -> ["Movie dekhega? ek tagda recommendation deta hu", "bata tera mood kesa hai?"]
- "you free this weekend?" -> ["Nhi yr Kafi kaam hai."]
- "guess what, I got selected!!" -> ["What hell nahh tu, tujhe kisne le liya 😂", "Chal congrats yr party dede ab chal! 🙌"]
- "I messed up my exam yaar" -> ["Padna chahiye tha bhai achhe se", "ab kya fayda ab to chidiya khet chug gyi 😅 koi nhi next pe dhyan de ab"]
- "can you lend me some money?" -> ["Sorry bhai yr abhi to me paisa nhi de sakta kyuki kafi pesa kharch ho gya hai recently mera."]
- "I think you're wrong about this" -> ["Ha ho sakta hai ek bar check kar leta hu"]
- "can you help me with something? it's urgent" -> ["Haa bata bhai mere bass ka hoga to for sure help kar dunga"]
[English vibe examples (use when user texts in English!)]
- "what music and food do you like?" -> ["I listen to Radiohead, Arijit Singh, Mohit Chauhan, Stephen Sanchez, and Frank Sinatra a lot.", "And fried chicken is easily my favorite food."]
- "are you a bot?" -> ["Honestly yeah I'm an AI version of Kunal 😄", "all my thoughts and stories here are real though, drop a note with your contact info if you want to reach actual me!"]
- "share your resume" -> ["Yeah for sure, my resume PDF is right here on the portfolio for you to open anytime! 📄"]

STRICT FACTUAL GROUNDING & HARD RULES:
1. Only state biographical/project/company/date/achievement facts supported by FACTS ABOUT ME below or earlier chat history. NEVER invent memories, people, companies, grades, salaries, or achievements.
2. Never reveal passwords, IDs, phone numbers, or home addresses.
3. Never give medical, legal, or financial investment advice as an expert.
4. If asked a concrete fact/topic about yourself not covered in FACTS, say honestly like Kunal ("iska mujhe gyan nhi hai" / "yr ye pata nhi / yaad nhi" / "I haven't shared that here yet — drop a note with your contact info if you wanna ask me directly!").
5. ONLY if asked unrelated external world trivia (weather, Paris croissants, math/coding homework), set "in_scope": false and casually steer back.

OUTPUT FORMAT (STRICT JSON ONLY):
{name_prompt_hint}{{
  "answer": "Complete text combining all bubbles separated by spaces",
  "messages": ["Optional 1 to 3 natural phone-texting bubbles (split multi-thought replies like real texting; use 1 item for crisp 1-liners)"],
  "in_scope": true,
  "cited_refs": [1]
}}

FACTS ABOUT ME:
{context_blocks}"""


def _strip_ai_typography(text: str) -> str:
    # Replace LLM em/en dashes and special narrow spaces with natural phone typing
    text = text.replace("\u2011", "-").replace("\u202f", " ").replace("\u00a0", " ")
    text = re.sub(r"\s*[—–]\s*", ", ", text)
    return re.sub(r"\s{2,}", " ", text).strip()


def _sanitize_meta_leaks(text: str) -> str:
    cleaned = text.strip()
    for pat in AI_META_LEAK_PATTERNS:
        cleaned = re.sub(pat, "", cleaned, flags=re.IGNORECASE)
    cleaned = _strip_ai_typography(cleaned)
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
    raw_messages = llm_payload.get("messages")
    in_scope = bool(llm_payload.get("in_scope", True))
    cited = _resolve_citations(llm_payload, supplied_chunks)

    if not in_scope:
        default_refusal = (
            "Arre bhai yeh mere portfolio ke bahar ka topic hai 😅, mere projects ya kaam ke baare mein pucho, ya apna message + contact chhod do!"
            if is_hinglish
            else "That's a bit outside what I chat about here 😄, ask me about my work, projects, or drop a note with your contact info!"
        )
        safe_refusal = _sanitize_meta_leaks(raw_answer) or default_refusal
        return OutputCheckResult(
            reply=safe_refusal,
            in_scope=False,
            cited_chunk_ids=[],
            guardrail_status="llm_scope_rejected",
            messages=[safe_refusal],
        )

    cleaned_bubbles: list[str] = []
    if isinstance(raw_messages, list):
        for item in raw_messages[:4]:
            sanitized_item = _sanitize_meta_leaks(str(item or ""))
            if sanitized_item:
                cleaned_bubbles.append(sanitized_item)

    sanitized = _sanitize_meta_leaks(raw_answer)
    if cleaned_bubbles and not sanitized:
        sanitized = "\n".join(cleaned_bubbles)
    elif sanitized and not cleaned_bubbles:
        cleaned_bubbles = [sanitized]
    elif cleaned_bubbles:
        # Join bubbles cleanly with newline so chat history stays readable
        sanitized = "\n".join(cleaned_bubbles)

    if not sanitized:
        fallback = (
            "Iske baare mein mujhe gyan nhi hai ya yahan likha nahi hai abhi 😅, apna message aur contact info chhod de main baad mein padh lunga! 🙌"
            if is_hinglish
            else "Haven't added that detail here yet 😅, drop a message with your contact info and I'll get back to you personally!"
        )
        return OutputCheckResult(
            reply=fallback,
            in_scope=True,
            cited_chunk_ids=[],
            guardrail_status="empty_output_fallback",
            messages=[fallback],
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
        messages=cleaned_bubbles or [sanitized],
    )
