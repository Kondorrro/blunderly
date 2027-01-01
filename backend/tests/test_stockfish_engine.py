import chess
import chess.engine
import pytest

from app.engine.stockfish import EngineUnavailableError, StockfishEngine


class _FakeProcess:
    def __init__(self, crashes: bool) -> None:
        self.crashes = crashes
        self.closed = False

    def configure(self, options: dict[str, int]) -> None:
        pass

    def analyse(
        self, board: chess.Board, limit: chess.engine.Limit, multipv: int
    ) -> list[chess.engine.InfoDict]:
        if self.crashes:
            raise chess.engine.EngineTerminatedError("engine process died")
        score = chess.engine.PovScore(chess.engine.Cp(20), chess.WHITE)
        return [{"score": score, "pv": [chess.Move.from_uci("e2e4")], "depth": limit.depth or 0}]

    def quit(self) -> None:
        self.closed = True

    def close(self) -> None:
        self.closed = True


def _patch_processes(
    monkeypatch: pytest.MonkeyPatch, processes: list[_FakeProcess]
) -> list[_FakeProcess]:
    """Serve the given processes in order; return the list of those launched."""
    launched: list[_FakeProcess] = []

    def popen_uci(path: str) -> _FakeProcess:
        process = processes[len(launched)]
        launched.append(process)
        return process

    monkeypatch.setattr(chess.engine.SimpleEngine, "popen_uci", popen_uci)
    return launched


def test_analyze_restarts_engine_after_crash(monkeypatch: pytest.MonkeyPatch) -> None:
    crashed, healthy = _FakeProcess(crashes=True), _FakeProcess(crashes=False)
    launched = _patch_processes(monkeypatch, [crashed, healthy])
    engine = StockfishEngine(path="unused")
    engine.start()

    lines = engine.analyze(chess.Board(), depth=5)

    assert lines[0].best_move == "e2e4"
    assert launched == [crashed, healthy]
    assert crashed.closed
    assert engine.is_running


def test_analyze_gives_up_after_second_crash_then_recovers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    launched = _patch_processes(
        monkeypatch, [_FakeProcess(True), _FakeProcess(True), _FakeProcess(False)]
    )
    engine = StockfishEngine(path="unused")

    with pytest.raises(EngineUnavailableError):
        engine.analyze(chess.Board(), depth=5)
    assert len(launched) == 2

    assert engine.analyze(chess.Board(), depth=5)[0].score_cp == 20


def test_analyze_does_not_restart_closed_engine(monkeypatch: pytest.MonkeyPatch) -> None:
    launched = _patch_processes(monkeypatch, [_FakeProcess(False)])
    engine = StockfishEngine(path="unused")
    engine.start()
    engine.close()

    with pytest.raises(EngineUnavailableError):
        engine.analyze(chess.Board(), depth=5)
    assert len(launched) == 1
