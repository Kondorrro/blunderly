from fastapi.testclient import TestClient

from app.engine.stockfish import StockfishEngine
from app.main import create_app


class _StubEngine(StockfishEngine):
    def __init__(self) -> None:
        super().__init__(path="unused")


def test_health_check_returns_ok() -> None:
    app = create_app(engine=_StubEngine())
    with TestClient(app) as client:
        response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
