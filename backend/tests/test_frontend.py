from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.engine.stockfish import StockfishEngine
from app.main import create_app


@pytest.fixture(autouse=True)
def _fresh_settings() -> Iterator[None]:
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_serves_built_frontend_next_to_api(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "index.html").write_text("<title>Blunderly</title>")
    monkeypatch.setenv("FRONTEND_DIST", str(tmp_path))

    with TestClient(create_app(engine=StockfishEngine(path="unused"))) as client:
        assert "Blunderly" in client.get("/").text
        assert client.get("/api/health").json() == {"status": "ok"}


def test_does_not_serve_frontend_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("FRONTEND_DIST", raising=False)

    with TestClient(create_app(engine=StockfishEngine(path="unused"))) as client:
        assert client.get("/").status_code == 404
