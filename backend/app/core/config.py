from functools import lru_cache
from pathlib import Path

from pydantic import DirectoryPath, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

_PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """Application settings loaded from environment variables or a .env file."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Blunderly API"
    app_env: str = "development"
    app_host: str = "0.0.0.0"
    app_port: int = 8000
    cors_origins: str = "http://localhost:5180"

    # Directory with the built frontend to serve at "/"; unset in development.
    frontend_dist: DirectoryPath | None = None

    database_path: Path = _PROJECT_ROOT / "data" / "blunderly.db"

    # The user's own accounts, used to tell wins from losses in saved games.
    chess_com_username: str = ""
    lichess_username: str = ""

    stockfish_path: str = "stockfish"
    stockfish_threads: int = 2
    stockfish_hash_mb: int = 128
    stockfish_depth: int = 18
    stockfish_timeout_seconds: float = Field(default=60.0, gt=0)

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def usernames(self) -> list[str]:
        names = (self.chess_com_username.strip(), self.lichess_username.strip())
        return [name for name in names if name]


@lru_cache
def get_settings() -> Settings:
    return Settings()
