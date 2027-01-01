from collections.abc import Iterator
from pathlib import Path

import pytest

from app.core.config import get_settings


@pytest.fixture(autouse=True)
def database_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    """Keep tests away from the user's saved games."""
    path = tmp_path / "data" / "games.db"
    monkeypatch.setenv("DATABASE_PATH", str(path))
    # The developer's .env may set these.
    monkeypatch.setenv("CHESS_COM_USERNAME", "")
    monkeypatch.setenv("LICHESS_USERNAME", "")
    get_settings.cache_clear()
    yield path
    get_settings.cache_clear()
