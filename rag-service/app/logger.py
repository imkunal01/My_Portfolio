from __future__ import annotations

import logging
from logging.handlers import RotatingFileHandler
from pathlib import Path
import sys


LOG_DIR = Path(__file__).resolve().parent.parent / "logs"

RESET = "\033[0m"
DIM = "\033[2m"
BOLD = "\033[1m"
CYAN = "\033[36m"
GREEN = "\033[32m"
YELLOW = "\033[33m"
RED = "\033[31m"
MAGENTA = "\033[35m"

LEVEL_COLORS = {
    logging.DEBUG: DIM,
    logging.INFO: CYAN,
    logging.WARNING: YELLOW,
    logging.ERROR: RED,
    logging.CRITICAL: f"{BOLD}{RED}",
}


class ColorConsoleFormatter(logging.Formatter):
    def __init__(self, use_color: bool) -> None:
        super().__init__(datefmt="%Y-%m-%d %H:%M:%S")
        self.use_color = use_color

    def format(self, record: logging.LogRecord) -> str:
        ts = self.formatTime(record, self.datefmt)
        level = record.levelname.ljust(7)
        name = record.name
        msg = record.getMessage()

        if record.exc_info and not record.exc_text:
            record.exc_text = self.formatException(record.exc_info)
        if record.exc_text:
            msg = f"{msg}\n{record.exc_text}"

        if not self.use_color:
            return f"{ts} | {level} | {name:<14} | {msg}"

        lvl_color = LEVEL_COLORS.get(record.levelno, RESET)
        return (
            f"{DIM}{ts}{RESET} "
            f"{lvl_color}{level}{RESET} "
            f"{DIM}|{RESET} {MAGENTA}{name:<14}{RESET} "
            f"{DIM}|{RESET} {msg}"
        )


def configure_logging(level: int = logging.INFO) -> None:
    """Configure clean colorized console logging and rotating file logs."""
    LOG_DIR.mkdir(parents=True, exist_ok=True)

    root = logging.getLogger()
    root.setLevel(level)
    root.handlers.clear()

    use_color = bool(getattr(sys.stdout, "isatty", lambda: False)())
    console_handler = logging.StreamHandler(sys.stdout)
    console_handler.setLevel(level)
    console_handler.setFormatter(ColorConsoleFormatter(use_color=use_color))
    root.addHandler(console_handler)

    plain_fmt = logging.Formatter(
        "%(asctime)s | %(levelname)-7s | %(name)-14s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    combined_handler = RotatingFileHandler(
        LOG_DIR / "combined.log",
        maxBytes=5 * 1024 * 1024,
        backupCount=3,
        encoding="utf-8",
    )
    combined_handler.setLevel(logging.INFO)
    combined_handler.setFormatter(plain_fmt)
    root.addHandler(combined_handler)

    error_handler = RotatingFileHandler(
        LOG_DIR / "error.log",
        maxBytes=5 * 1024 * 1024,
        backupCount=3,
        encoding="utf-8",
    )
    error_handler.setLevel(logging.ERROR)
    error_handler.setFormatter(plain_fmt)
    root.addHandler(error_handler)

    # Silence noisy third-party INFO chatter so request/DB/LLM logs stay crisp
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)
    logging.getLogger("pymongo").setLevel(logging.WARNING)
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)


def print_startup_banner(
    host: str,
    port: int,
    db_health: dict,
    groq_configured: bool,
    groq_model: str,
    embeddings_enabled: bool,
) -> None:
    display_host = "127.0.0.1" if host in ("0.0.0.0", "::") else host
    base = f"http://{display_host}:{port}"
    db_ok = db_health.get("connected", False)
    db_name = db_health.get("database", "kunal_rag")
    chunks = db_health.get("chunks_count", 0)
    db_lat = db_health.get("latency_ms")

    db_status = (
        f"{GREEN}CONNECTED{RESET} ({db_name}, {db_lat}ms, {chunks} chunks)"
        if db_ok
        else f"{RED}DISCONNECTED{RESET} ({db_health.get('error') or 'check MONGO_URI'})"
    )
    groq_status = (
        f"{GREEN}READY{RESET} ({groq_model})"
        if groq_configured
        else f"{YELLOW}MISSING GROQ_API_KEY{RESET}"
    )
    emb_status = f"{GREEN}ENABLED{RESET}" if embeddings_enabled else f"{DIM}LEXICAL + NGRAM HYBRID{RESET}"

    lines = [
        "",
        f"  {BOLD}{CYAN}Kunal RAG Service{RESET} {DIM}v1.0.0{RESET}",
        f"  {DIM}────────────────────────────────────────────────────{RESET}",
        f"  ➜ Local:      {base}",
        f"  ➜ Check:      {base}/check",
        f"  ➜ Health:     {base}/healthz",
        f"  ➜ Ready:      {base}/readyz",
        f"  ➜ Ping:       {base}/ping",
        f"  {DIM}────────────────────────────────────────────────────{RESET}",
        f"  • MongoDB:    {db_status}",
        f"  • Groq LLM:   {groq_status}",
        f"  • Embeddings: {emb_status}",
        "",
    ]
    print("\n".join(lines), flush=True)
