import asyncio
from pathlib import Path
from threading import Event

import chess
import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.engine.stockfish import EngineLine, EngineUnavailableError, StockfishEngine
from app.main import create_app
from app.schemas.analysis import GameAnalyzeRequest
from app.services.game_analysis import (
    MAX_PLIES,
    AnalysisCancelledError,
    InvalidPgnError,
    analyze_pgn_game,
    classify_move,
    cp_to_win_percent,
    move_accuracy,
    score_to_white_cp,
)

FOOLS_MATE_PGN = """
[Event "Casual Game"]
[White "Alice"]
[Black "Bob"]
[Result "0-1"]

1. f3 e5 2. g4 Qh4# 0-1
""".strip()


def _shuffling_pgn(plies: int) -> str:
    """Build a game of the given length by moving knights back and forth."""
    return " ".join(["Nf3", "Nf6", "Ng1", "Ng8"][ply % 4] for ply in range(plies))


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


class _SequenceEngine(StockfishEngine):
    def __init__(self, evals: list[tuple[int | None, int | None, str | None, str | None]]) -> None:
        super().__init__(path="unused")
        self._evals = evals
        self._index = 0
        self.calls: list[tuple[str, int, int]] = []

    def analyze(
        self,
        board: chess.Board,
        depth: int,
        multipv: int = 1,
        cancel_event: Event | None = None,
    ) -> list[EngineLine]:
        self.calls.append((board.fen(), depth, multipv))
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
    assert classify_move(0.0, is_best_move=True, is_brilliant=True) == "brilliant"
    assert classify_move(12.0, is_best_move=True) == "best"
    assert classify_move(0.2, is_best_move=False) == "best"
    assert classify_move(1.5, is_best_move=False) == "excellent"
    assert classify_move(4.0, is_best_move=False) == "good"
    assert classify_move(8.0, is_best_move=False) == "inaccuracy"
    assert classify_move(15.0, is_best_move=False) == "mistake"
    assert classify_move(25.0, is_best_move=False) == "blunder"


def test_analyze_game_detects_brilliant_sacrifice() -> None:
    pgn = """
    [Event "Greek Gift"]
    [SetUp "1"]
    [FEN "r1bq1rk1/pppp1ppp/2n2n2/2b1p3/3P4/3B1N2/PPP2PPP/RNBQ1RK1 w - - 0 1"]
    [Result "*"]

    1. Bxh7+ *
    """
    engine = _SequenceEngine(
        [
            (250, None, "d3h7", "Bxh7+"),
            (260, None, "g8h7", "Kxh7"),
        ]
    )

    result = analyze_pgn_game(engine, pgn, depth=10)

    assert len(result.moves) == 1
    assert result.moves[0].san == "Bxh7+"
    assert result.moves[0].classification == "brilliant"
    assert result.white.brilliant == 1


def test_win_percent_and_accuracy_helpers() -> None:
    assert abs(cp_to_win_percent(0) - 50.0) < 0.01
    assert cp_to_win_percent(300) > cp_to_win_percent(0) > cp_to_win_percent(-300)
    assert move_accuracy(0.0) == 100.0
    assert move_accuracy(25.0) < move_accuracy(5.0) < move_accuracy(0.0)


@pytest.mark.parametrize(
    ("score_cp", "score_mate", "turn", "expected"),
    [
        (125, None, chess.WHITE, 125.0),
        (-125, None, chess.BLACK, -125.0),
        (None, 3, chess.WHITE, 1000.0),
        (None, -2, chess.BLACK, -1000.0),
        (None, 0, chess.WHITE, -1000.0),
        (None, 0, chess.BLACK, 1000.0),
        (None, None, chess.WHITE, 0.0),
    ],
)
def test_score_to_white_cp_handles_mate_and_missing_scores(
    score_cp: int | None,
    score_mate: int | None,
    turn: chess.Color,
    expected: float,
) -> None:
    assert score_to_white_cp(score_cp, score_mate, turn) == expected


def test_classify_move_uses_inclusive_thresholds() -> None:
    assert classify_move(0.5, is_best_move=False) == "best"
    assert classify_move(2.0, is_best_move=False) == "excellent"
    assert classify_move(5.0, is_best_move=False) == "good"
    assert classify_move(10.0, is_best_move=False) == "inaccuracy"
    assert classify_move(20.0, is_best_move=False) == "mistake"
    assert classify_move(20.1, is_best_move=False) == "blunder"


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


def test_analyze_game_rejects_illegal_pgn_move() -> None:
    app = create_app(engine=_SequenceEngine([]))
    with TestClient(app) as client:
        response = client.post(
            "/api/analyze/game",
            json={"pgn": '[Event "Invalid"]\n\n1. e5 *'},
        )

    assert response.status_code == 422
    assert "Invalid PGN" in response.json()["detail"]


def test_engine_best_move_is_not_penalized_for_evaluation_noise() -> None:
    engine = _SequenceEngine([(40, None, "e2e4", "e4"), (10, None, "e7e5", "e5")])

    move = analyze_pgn_game(engine, "1. e4 *", depth=8).moves[0]

    assert (move.classification, move.accuracy) == ("best", 100.0)
    assert (move.cp_loss, move.win_loss) == (0, 0.0)


@pytest.mark.parametrize("variant", ["Atomic", "Crazyhouse", "Three-check"])
def test_analyze_game_rejects_unsupported_variant(variant: str) -> None:
    engine = _SequenceEngine([])
    app = create_app(engine=engine)
    with TestClient(app) as client:
        response = client.post(
            "/api/analyze/game",
            json={"pgn": f'[Variant "{variant}"]\n\n1. e4 e5 *', "depth": 8},
        )

    assert response.status_code == 422
    assert f"'{variant}' is not supported" in response.json()["detail"]
    assert engine.calls == []


@pytest.mark.parametrize("variant", ["Standard", "From Position", "Chess960"])
def test_analyze_game_accepts_variants_stockfish_can_play(variant: str) -> None:
    engine = _SequenceEngine([(20, None, "e2e4", "e4"), (20, None, "e7e5", "e5")])
    pgn = f'[Variant "{variant}"]\n[SetUp "1"]\n[FEN "{chess.STARTING_FEN}"]\n\n1. e4 *'

    assert len(analyze_pgn_game(engine, pgn, depth=8).moves) == 1


def test_analyze_game_respects_ply_limit_before_calling_engine() -> None:
    engine = _SequenceEngine([])

    with pytest.raises(InvalidPgnError, match=str(MAX_PLIES)):
        analyze_pgn_game(engine, _shuffling_pgn(MAX_PLIES + 1), depth=8)

    assert engine.calls == []


def test_analyze_game_accepts_longest_known_tournament_game_length() -> None:
    engine = _SequenceEngine([(0, None, None, None)] * 539)
    assert len(analyze_pgn_game(engine, _shuffling_pgn(538), depth=8).moves) == 538


def test_analyze_game_preserves_nonstandard_initial_position_and_move_numbers() -> None:
    pgn = """
    [Event "Custom start"]
    [SetUp "1"]
    [FEN "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"]
    [Result "*"]

    1... e5 2. Nf3 *
    """
    engine = _SequenceEngine([(0, None, None, None)] * 3)

    result = analyze_pgn_game(engine, pgn, depth=9)

    assert result.initial_fen == chess.Board(
        "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
    ).fen()
    assert [(move.move_number, move.color, move.san) for move in result.moves] == [
        (1, "black", "e5"),
        (2, "white", "Nf3"),
    ]
    assert len(engine.calls) == len(result.moves) + 1
    assert all(call_depth == 9 and multipv == 1 for _, call_depth, multipv in engine.calls)


def test_analyze_game_rejects_too_long_game_via_api() -> None:
    app = create_app(engine=_SequenceEngine([]))
    with TestClient(app) as client:
        response = client.post(
            "/api/analyze/game",
            json={"pgn": _shuffling_pgn(MAX_PLIES + 1)},
        )

    assert response.status_code == 422
    assert str(MAX_PLIES) in response.json()["detail"]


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


class _BlockingEngine(_SequenceEngine):
    """Signal when the first search starts and hold it until released."""

    def __init__(self) -> None:
        super().__init__([(0, None, None, None)] * 5)
        self.started = Event()
        self.release = Event()

    def analyze(
        self,
        board: chess.Board,
        depth: int,
        multipv: int = 1,
        cancel_event: Event | None = None,
    ) -> list[EngineLine]:
        self.started.set()
        self.release.wait(timeout=5)
        return super().analyze(board, depth, multipv)


def test_analyze_game_stops_when_cancelled() -> None:
    engine = _SequenceEngine([])
    cancel_event = Event()
    cancel_event.set()

    with pytest.raises(AnalysisCancelledError):
        analyze_pgn_game(engine, FOOLS_MATE_PGN, depth=8, cancel_event=cancel_event)

    assert engine.calls == []


def test_analyze_game_stops_when_client_disconnects() -> None:
    engine = _BlockingEngine()
    app = create_app(engine=engine)
    app.state.engine = engine
    body = GameAnalyzeRequest(pgn=FOOLS_MATE_PGN, depth=8).model_dump_json().encode()
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": "/api/analyze/game",
        "raw_path": b"/api/analyze/game",
        "query_string": b"",
        "root_path": "",
        "headers": [(b"content-type", b"application/json")],
        "client": ("test", 1),
        "server": ("test", 80),
    }

    async def run() -> None:
        body_sent = False

        async def receive() -> dict[str, object]:
            nonlocal body_sent
            if not body_sent:
                body_sent = True
                return {"type": "http.request", "body": body, "more_body": False}
            return {"type": "http.disconnect"}

        async def send(message: dict[str, object]) -> None:
            pass

        request = asyncio.create_task(app(scope, receive, send))
        assert await asyncio.to_thread(engine.started.wait, 5)
        await asyncio.sleep(0.1)  # Let the disconnect watcher run.
        engine.release.set()
        await request

    asyncio.run(run())

    assert len(engine.calls) == 1
