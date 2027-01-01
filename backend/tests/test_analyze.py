from pathlib import Path
from threading import Event

import chess
import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.engine.stockfish import EngineLine, EngineUnavailableError, StockfishEngine
from app.main import create_app


class _UnavailableEngine(StockfishEngine):
    def __init__(self) -> None:
        super().__init__(path="missing-stockfish")

    def analyze(
        self,
        board: chess.Board,
        depth: int,
        multipv: int = 1,
        cancel_event: Event | None = None,
    ) -> list[EngineLine]:
        raise EngineUnavailableError("Stockfish engine is not running.")


class _FakeEngine(StockfishEngine):
    def __init__(self) -> None:
        super().__init__(path="unused")

    def analyze(
        self,
        board: chess.Board,
        depth: int,
        multipv: int = 1,
        cancel_event: Event | None = None,
    ) -> list[EngineLine]:
        return [
            EngineLine(
                multipv=1,
                depth=depth,
                score_cp=35,
                score_mate=None,
                best_move="e2e4",
                pv_uci=["e2e4", "e7e5"],
                pv_san=["e4", "e5"],
            )
        ]


def test_analyze_invalid_fen_returns_422() -> None:
    app = create_app(engine=_FakeEngine())
    with TestClient(app) as client:
        response = client.post("/api/analyze", json={"fen": "not-a-valid-fen"})

    assert response.status_code == 422


def test_analyze_missing_kings_returns_422() -> None:
    app = create_app(engine=_FakeEngine())
    with TestClient(app) as client:
        response = client.post("/api/analyze", json={"fen": "8/8/8/8/8/8/8/8 w - - 0 1"})

    assert response.status_code == 422


def test_analyze_unavailable_engine_returns_503() -> None:
    app = create_app(engine=_UnavailableEngine())
    with TestClient(app) as client:
        response = client.post("/api/analyze", json={"fen": chess.STARTING_FEN})

    assert response.status_code == 503


def test_analyze_with_stub_engine_returns_lines() -> None:
    app = create_app(engine=_FakeEngine())
    with TestClient(app) as client:
        response = client.post("/api/analyze", json={"fen": chess.STARTING_FEN, "depth": 10})

    assert response.status_code == 200
    body = response.json()
    assert body["turn"] == "white"
    assert body["is_game_over"] is False
    assert body["lines"][0]["best_move"] == "e2e4"
    assert body["lines"][0]["score_cp"] == 35
    assert body["lines"][0]["pv_san"] == ["e4", "e5"]


def test_analyze_with_local_stockfish_binary() -> None:
    stockfish_path = get_settings().stockfish_path
    if not Path(stockfish_path).is_file():
        pytest.skip(f"Stockfish binary not found at {stockfish_path}")

    app = create_app()
    with TestClient(app) as client:
        response = client.post(
            "/api/analyze",
            json={"fen": chess.STARTING_FEN, "depth": 8, "multipv": 2},
        )

    assert response.status_code == 200
    body = response.json()
    assert len(body["lines"]) == 2
    board = chess.Board(chess.STARTING_FEN)
    first_line = body["lines"][0]
    assert first_line["score_cp"] is not None
    assert chess.Move.from_uci(first_line["best_move"]) in board.legal_moves
