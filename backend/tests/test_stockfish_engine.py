from threading import Event, Thread

import chess
import chess.engine
import pytest

from app.engine.stockfish import AnalysisCancelledError, EngineUnavailableError, StockfishEngine


class _FakeAnalysis:
    """Search that finishes at once, or runs until stopped when ``endless``."""

    def __init__(self, multipv: list[chess.engine.InfoDict], endless: bool) -> None:
        self.multipv = multipv
        self.stopped = Event()
        self._endless = endless

    def wait(self) -> None:
        if self._endless:
            assert self.stopped.wait(timeout=5), "search was never stopped"

    def stop(self) -> None:
        self.stopped.set()


class _FakeProcess:
    def __init__(self, crashes: bool, endless_searches: int = 0) -> None:
        self.crashes = crashes
        self.endless_searches = endless_searches
        self.searches: list[_FakeAnalysis] = []
        self.search_started = Event()
        self.closed = False

    def configure(self, options: dict[str, int]) -> None:
        pass

    def analysis(
        self, board: chess.Board, limit: chess.engine.Limit, multipv: int
    ) -> _FakeAnalysis:
        if self.crashes:
            raise chess.engine.EngineTerminatedError("engine process died")
        score = chess.engine.PovScore(chess.engine.Cp(20), chess.WHITE)
        info: chess.engine.InfoDict = {
            "score": score,
            "pv": [chess.Move.from_uci("e2e4")],
            "depth": limit.depth or 0,
        }
        search = _FakeAnalysis([info], endless=len(self.searches) < self.endless_searches)
        self.searches.append(search)
        self.search_started.set()
        return search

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


def test_cancelling_stops_running_search_and_keeps_engine(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    process = _FakeProcess(crashes=False, endless_searches=1)
    launched = _patch_processes(monkeypatch, [process])
    engine = StockfishEngine(path="unused")
    cancel_event = Event()

    def cancel_once_started() -> None:
        process.search_started.wait(timeout=5)
        cancel_event.set()

    canceller = Thread(target=cancel_once_started)
    canceller.start()
    with pytest.raises(AnalysisCancelledError):
        engine.analyze(chess.Board(), depth=30, cancel_event=cancel_event)
    canceller.join()

    assert process.searches[0].stopped.is_set()
    assert engine.analyze(chess.Board(), depth=5)[0].score_cp == 20
    assert launched == [process]


def test_cancelled_analysis_never_starts_a_search(monkeypatch: pytest.MonkeyPatch) -> None:
    process = _FakeProcess(crashes=False)
    _patch_processes(monkeypatch, [process])
    engine = StockfishEngine(path="unused")
    cancel_event = Event()
    cancel_event.set()

    with pytest.raises(AnalysisCancelledError):
        engine.analyze(chess.Board(), depth=30, cancel_event=cancel_event)

    assert process.searches == []


def test_engine_error_is_reported_without_restarting(monkeypatch: pytest.MonkeyPatch) -> None:
    process = _FakeProcess(crashes=False)
    launched = _patch_processes(monkeypatch, [process])
    engine = StockfishEngine(path="unused")

    def fail(*args: object, **kwargs: object) -> None:
        raise chess.engine.EngineError("unexpected engine output")

    with monkeypatch.context() as patch:
        patch.setattr(process, "analysis", fail)
        with pytest.raises(EngineUnavailableError, match="unexpected engine output"):
            engine.analyze(chess.Board(), depth=5)

    assert engine.analyze(chess.Board(), depth=5)[0].score_cp == 20
    assert launched == [process]
