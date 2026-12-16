from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    port: int = 8000
    host: str = "0.0.0.0"
    allowed_origins: str = (
        "http://localhost:5173,http://localhost:3000,"
        "https://kunaldhangar.me,https://www.kunaldhangar.me,"
        "https://kunaldhangar.vercel.app"
    )

    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"
    groq_timeout_seconds: float = 25.0

    mongo_uri: str = ""
    mongo_db_name: str = "kunal_rag"

    gemini_api_key: str = ""
    embedding_model: str = "gemini-embedding-001"

    admin_key: str = ""
    knowledge_dir: str = str(BASE_DIR / "knowledge")

    # Retrieval & Guardrail tuning
    top_k: int = 5
    min_relevance_score: float = 0.12
    max_history_turns: int = 10

    @property
    def cors_origins(self) -> list[str]:
        return [
            origin.strip().rstrip("/")
            for origin in self.allowed_origins.split(",")
            if origin.strip()
        ]


@lru_cache
def get_settings() -> Settings:
    return Settings()
