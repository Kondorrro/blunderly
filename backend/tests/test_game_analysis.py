from pathlib import Path

import chess
import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.engine.stockfish import EngineLine, EngineUnavailableError, StockfishEngine
from app.main import create_app
from app.services.game_analysis import classify_move, cp_to_win_percent, move_accuracy

FOOLS_MATE_PGN = """
[Event "Casual Game"]
[White "Alice"]
[Black "Bob"]
[Result "0-1"]

1. f3 e5 2. g4 Qh4# 0-1
""".strip()


class _UnavailableEngine(StockfishEngine):
    def __init__(self) -> None:
        super().__init__(path="missing-stockfish")

    def analyze(self, board: chess.Board, depth: int, multipv: int = 1) -> list[EngineLine]:
        raise EngineUnavailableError("Stockfish engine is not running.")


class _SequenceEngine(StockfishEngine):
    def __init__(self, evals: list[tuple[int | None, int | None, str | None, str | None]]) -> None:
        super().__init__(path="unused")
        self._evals = evals
        self._index = 0

    def analyze(self, board: chess.Board, depth: int, multipv: int = 1) -> list[EngineLine]:
        score_cp, score_mate, best_uci, best_san = self._evals[self._index]
        self._index += 1
        return [
            EngineLine(
                multipv=1,
                depth=depth,
                score_cp=score_cp,
                score_mate=score_mate,
                best_move=best_uci,
                pv_uci=[best_uci] if best_uci else [],
                pv_san=[best_san] if best_san else [],
            )
        ]


def test_classify_move_thresholds() -> None:
    assert classify_move(12.0, is_best_move=True) == "best"
    assert classify_move(0.2, is_best_move=False) == "best"
    assert classify_move(1.5, is_best_move=False) == "excellent"
    assert classify_move(4.0, is_best_move=False) == "good"
    assert classify_move(8.0, is_best_move=False) == "inaccuracy"
    assert classify_move(15.0, is_best_move=False) == "mistake"
    assert classify_move(25.0, is_best_move=False) == "blunder"


def test_win_percent_and_accuracy_helpers() -> None:
    assert abs(cp_to_win_percent(0) - 50.0) < 0.01
    assert cp_to_win_percent(300) > cp_to_win_percent(0) > cp_to_win_percent(-300)
    assert move_accuracy(0.0) == 100.0
    assert move_accuracy(25.0) < move_accuracy(5.0) < move_accuracy(0.0)


def test_analyze_game_rejects_empty_pgn() -> None:
    app = create_app(engine=_SequenceEngine([]))
    with TestClient(app) as client:
        response = client.post("/api/analyze/game", json={"pgn": "   "})

    assert response.status_code == 422


def test_analyze_game_rejects_pgn_without_moves() -> None:
    app = create_app(engine=_SequenceEngine([]))
    with TestClient(app) as client:
        response = client.post("/api/analyze/game", json={"pgn": '[Event "Empty"] *'})

    assert response.status_code == 422


def test_analyze_game_unavailable_engine_returns_503() -> None:
    app = create_app(engine=_UnavailableEngine())
    with TestClient(app) as client:
        response = client.post("/api/analyze/game", json={"pgn": FOOLS_MATE_PGN})

    assert response.status_code == 503


def test_analyze_game_detects_blunder_and_summarizes_sides() -> None:
    engine = _SequenceEngine(
        [
            (30, None, "e2e4", "e4"),
            (-50, None, "e7e5", "e5"),
            (-100, None, "e2e4", "e4"),
            (None, -1, "d8h4", "Qh4#"),
            (None, 0, None, None),
        ]
    )
    app = create_app(engine=engine)
    with TestClient(app) as client:
        response = client.post("/api/analyze/game", json={"pgn": FOOLS_MATE_PGN, "depth": 8})

    assert response.status_code == 200
    body = response.json()
    assert body["metadata"]["white"] == "Alice"
    assert body["metadata"]["black"] == "Bob"
    assert body["metadata"]["result"] == "0-1"
    assert len(body["moves"]) == 4

    # 2. g4 allows forced mate in 1 -> blunder
    second_white_move = body["moves"][2]
    assert second_white_move["san"] == "g4"
    assert second_white_move["classification"] == "blunder"
    assert second_white_move["best_move_san"] == "e4"

    # 2... Qh4# is the top engine move -> best
    second_black_move = body["moves"][3]
    assert second_black_move["san"] == "Qh4#"
    assert second_black_move["classification"] == "best"

    assert body["white"]["blunder"] == 1
    assert body["black"]["best"] == 2
    assert body["black"]["accuracy"] > body["white"]["accuracy"]


def test_analyze_game_with_local_stockfish_binary() -> None:
    stockfish_path = get_settings().stockfish_path
    if not Path(stockfish_path).is_file():
        pytest.skip(f"Stockfish binary not found at {stockfish_path}")

    app = create_app()
    with TestClient(app) as client:
        response = client.post("/api/analyze/game", json={"pgn": FOOLS_MATE_PGN, "depth": 6})

    assert response.status_code == 200
    body = response.json()
    assert len(body["moves"]) == 4
    assert body["moves"][2]["classification"] == "blunder"
    assert body["moves"][3]["classification"] == "best"
    assert body["white"]["blunder"] >= 1
