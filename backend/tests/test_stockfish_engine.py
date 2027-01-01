import os
import signal
import time
from collections.abc import Iterator
from pathlib import Path
from threading import Event, Thread, Timer

import chess
import chess.engine
import pytest

from app.core.config import get_settings
from app.engine import stockfish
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


@pytest.fixture
def real_engine(monkeypatch: pytest.MonkeyPatch) -> Iterator[StockfishEngine]:
    path = get_settings().stockfish_path
    if not Path(path).is_file():
        pytest.skip(f"Stockfish binary not found at {path}")
    monkeypatch.setattr(stockfish, "_STOP_GRACE_SECONDS", 0.5)
    engine = StockfishEngine(path, threads=1, hash_mb=16, timeout=1.0)
    engine.start()
    yield engine
    engine.close()


def _freeze(engine: StockfishEngine) -> int:
    """Suspend the Stockfish process, so it stays alive but stops responding."""
    assert engine._engine is not None
    pid = engine._engine.transport.get_pid()
    os.kill(pid, signal.SIGSTOP)
    return pid


def _is_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


def test_slow_search_returns_the_depth_it_reached(real_engine: StockfishEngine) -> None:
    line = real_engine.analyze(chess.Board(), depth=60)[0]

    assert 0 < line.depth < 60
    assert line.best_move is not None


def test_engine_frozen_during_search_is_replaced(real_engine: StockfishEngine) -> None:
    pids: list[int] = []
    timer = Timer(0.3, lambda: pids.append(_freeze(real_engine)))
    timer.start()

    lines = real_engine.analyze(chess.Board(), depth=60)
    timer.join()

    assert lines[0].best_move is not None
    assert not _is_alive(pids[0])


def test_engine_frozen_while_idle_is_replaced(real_engine: StockfishEngine) -> None:
    assert real_engine._engine is not None
    real_engine._engine.timeout = 0.5
    pid = _freeze(real_engine)

    assert real_engine.analyze(chess.Board(), depth=5)[0].best_move is not None
    assert not _is_alive(pid)


def test_cancelling_a_frozen_search_releases_the_engine(real_engine: StockfishEngine) -> None:
    real_engine._timeout = 60.0
    cancel_event = Event()

    def freeze_and_cancel() -> None:
        _freeze(real_engine)
        cancel_event.set()

    timer = Timer(0.3, freeze_and_cancel)
    timer.start()
    started = time.monotonic()
    with pytest.raises(AnalysisCancelledError):
        real_engine.analyze(chess.Board(), depth=60, cancel_event=cancel_event)

    assert time.monotonic() - started < 5
    assert real_engine.analyze(chess.Board(), depth=5)[0].best_move is not None


def test_closing_a_frozen_engine_kills_it(real_engine: StockfishEngine) -> None:
    assert real_engine._engine is not None
    real_engine._engine.timeout = 0.5
    pid = _freeze(real_engine)

    real_engine.close()

    deadline = time.monotonic() + 5
    while _is_alive(pid) and time.monotonic() < deadline:
        time.sleep(0.05)
    assert not _is_alive(pid)
