from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


def _settings_env_files(config_file: Path = Path(__file__)) -> tuple[Path, Path]:
    ai_service_root = config_file.resolve().parents[2]
    repo_root = ai_service_root.parent
    return (repo_root / ".env", ai_service_root / ".env")


class Settings(BaseSettings):
    """
    Env-driven config. This service owns AI processing only — no app-state
    DB access (users/tickets/conversations live in Node/Postgres). DATABASE_URL
    here is used strictly for the pgvector knowledge-base tables (Phase 7).
    """

    model_config = SettingsConfigDict(env_file=_settings_env_files(), extra="ignore")

    ENV: str = "development"
    PORT: int = 8000

    DATABASE_URL: str = ""
    REDIS_URL: str = ""

    # LLM provider — supported: "gemini", "openai", "deepseek", "openai-compatible"
    LLM_PROVIDER: str = "gemini"

    # OpenAI key — required when LLM_PROVIDER=openai
    OPENAI_API_KEY: str = ""

    # Optional OpenAI-compatible base URL (used by deterministic test fixtures).
    OPENAI_BASE_URL: str = ""

    # DeepSeek key — required when LLM_PROVIDER=deepseek
    DEEPSEEK_API_KEY: str = ""

    # DeepSeek base URL override (keep default unless self-hosting)
    DEEPSEEK_BASE_URL: str = "https://api.deepseek.com"
    DEEPSEEK_MODEL: str = "deepseek-flash"

    # Generic OpenAI-compatible endpoint (for example NVIDIA Build).
    LLM_BASE_URL: str = ""
    LLM_API_KEY: str = ""
    LLM_MODEL: str = ""
    LLM_INPUT_COST_PER_MILLION: float = 0.15
    LLM_OUTPUT_COST_PER_MILLION: float = 0.60

    # Embeddings provider — supported: "gemini", "openai".
    # Both produce 1536-dimensional vectors so the pgvector schema is unchanged.
    EMBEDDINGS_PROVIDER: str = "gemini"
    GEMINI_API_KEY: str = ""
    GEMINI_CHAT_MODEL: str = "gemini-3.5-flash-lite"
    GEMINI_JUDGE_MODEL: str = "gemini-3.1-flash-lite"
    EVAL_JUDGE_PROMOTION_ENABLED: bool = False
    GEMINI_EMBEDDING_MODEL: str = "gemini-embedding-001"
    OPENAI_EMBEDDING_MODEL: str = "text-embedding-3-small"

    # Node backend base URL, for any AI-service -> Node callbacks if ever needed.
    BACKEND_URL: str = "http://localhost:4000"

    CORS_ORIGINS: list[str] = ["http://localhost:5173", "http://localhost:4000"]


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
