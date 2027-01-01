"""Stockfish UCI adapter backed by python-chess."""

import logging
import time
from dataclasses import dataclass
from threading import Event, Lock, Thread

import chess
import chess.engine

logger = logging.getLogger(__name__)

_WATCH_POLL_SECONDS = 0.05
# How long a search may take to end after it was told to stop or ran out of time.
_STOP_GRACE_SECONDS = 5.0


class EngineUnavailableError(RuntimeError):
    """Raised when the Stockfish engine process is not available."""


class AnalysisCancelledError(Exception):
    """Raised when an analysis is cancelled before it completes."""


@dataclass(frozen=True)
class EngineLine:
    """Single principal variation line returned by Stockfish."""

    multipv: int
    depth: int
    score_cp: int | None
    score_mate: int | None
    best_move: str | None
    pv_uci: list[str]
    pv_san: list[str]


class StockfishEngine:
    """Thread-safe wrapper around a persistent Stockfish UCI process."""

    def __init__(self, path: str, threads: int = 2, hash_mb: int = 128, timeout: float = 60.0) -> None:
        self._path = path
        self._threads = threads
        self._hash_mb = hash_mb
        self._timeout = timeout
        self._engine: chess.engine.SimpleEngine | None = None
        self._lock = Lock()
        self._closed = False

    @property
    def is_running(self) -> bool:
        """Return whether the underlying engine process is active."""
        return self._engine is not None

    def start(self) -> None:
        """Launch the Stockfish process and apply configured UCI options."""
        with self._lock:
            self._closed = False
            self._ensure_running()

    def _ensure_running(self) -> chess.engine.SimpleEngine:
        """Return the active process, launching it if needed. The caller must hold the lock."""
        if self._closed:
            raise EngineUnavailableError("Stockfish engine is shut down.")
        if self._engine is not None:
            return self._engine

        engine: chess.engine.SimpleEngine | None = None
        try:
            engine = chess.engine.SimpleEngine.popen_uci(self._path)
            engine.configure({"Threads": self._threads, "Hash": self._hash_mb})
        except (OSError, chess.engine.EngineError) as exc:
            if engine is not None:
                engine.close()
            raise EngineUnavailableError(
                f"Failed to start Stockfish at '{self._path}': {exc}"
            ) from exc
        self._engine = engine
        return engine

    def close(self) -> None:
        """Terminate the Stockfish process and prevent automatic restarts."""
        with self._lock:
            self._closed = True
            if self._engine is None:
                return
            try:
                self._engine.quit()
            except (chess.engine.EngineError, TimeoutError):
                pass
            finally:
                self._engine.close()
                self._engine = None

    def analyze(
        self,
        board: chess.Board,
        depth: int,
        multipv: int = 1,
        cancel_event: Event | None = None,
    ) -> list[EngineLine]:
        """Analyze a chess position and return principal variation lines.

        Scores are normalized from White's perspective. When the board is already
        in checkmate, ``score_mate`` is ``0`` and ``best_move`` is ``None``; the
        caller can inspect ``board.turn`` to determine which side is checkmated.

        If the process is down it is launched on demand. If it crashes or stops
        responding during the search, the search is retried once on a fresh process.

        A search that reaches the configured timeout returns the depth it got to.

        Setting ``cancel_event`` stops a running search, or skips one still waiting
        for the engine, and raises ``AnalysisCancelledError``.
        """
        if board.is_game_over():
            if board.is_checkmate():
                score_cp: int | None = None
                score_mate: int | None = 0
            else:
                score_cp = 0
                score_mate = None
            return [
                EngineLine(
                    multipv=1,
                    depth=0,
                    score_cp=score_cp,
                    score_mate=score_mate,
                    best_move=None,
                    pv_uci=[],
                    pv_san=[],
                )
            ]

        with self._lock:
            try:
                infos = self._search(board, depth, multipv, cancel_event)
            except chess.engine.EngineTerminatedError:
                logger.warning("Stockfish terminated unexpectedly; restarting it.")
                try:
                    infos = self._search(board, depth, multipv, cancel_event)
                except chess.engine.EngineTerminatedError as exc:
                    raise EngineUnavailableError(
                        "Stockfish process terminated unexpectedly."
                    ) from exc

        lines: list[EngineLine] = []
        for idx, info in enumerate(infos, start=1):
            pv = info.get("pv", [])
            pv_uci = [move.uci() for move in pv]
            pv_san = _pv_to_san(board, pv)
            white_score = info["score"].white() if "score" in info else None
            is_mate = bool(white_score and white_score.is_mate())
            lines.append(
                EngineLine(
                    multipv=info.get("multipv", idx),
                    depth=info.get("depth", 0),
                    score_cp=white_score.score() if white_score and not is_mate else None,
                    score_mate=white_score.mate() if white_score and is_mate else None,
                    best_move=pv_uci[0] if pv_uci else None,
                    pv_uci=pv_uci,
                    pv_san=pv_san,
                )
            )
        return lines

    def _search(
        self, board: chess.Board, depth: int, multipv: int, cancel_event: Event | None
    ) -> list[chess.engine.InfoDict]:
        """Run one search, discarding the process if it dies. The caller must hold the lock."""
        _raise_if_cancelled(cancel_event)
        engine = self._ensure_running()
        try:
            limit = chess.engine.Limit(depth=depth, time=self._timeout)
            analysis = engine.analysis(board, limit, multipv=multipv)
            _wait_for_analysis(engine, analysis, self._timeout, cancel_event)
            _raise_if_cancelled(cancel_event)
            return analysis.multipv
        except chess.engine.EngineTerminatedError:
            self._engine = None
            engine.close()
            raise
        except TimeoutError as exc:
            # The process did not even start the search.
            self._engine = None
            engine.close()
            raise chess.engine.EngineTerminatedError("Stockfish stopped responding.") from exc
        except chess.engine.EngineError as exc:
            raise EngineUnavailableError(
                f"Stockfish failed to analyze the position: {exc}"
            ) from exc


def _raise_if_cancelled(cancel_event: Event | None) -> None:
    if cancel_event is not None and cancel_event.is_set():
        raise AnalysisCancelledError("Analysis was cancelled.")


def _wait_for_analysis(
    engine: chess.engine.SimpleEngine,
    analysis: chess.engine.SimpleAnalysisResult,
    timeout: float,
    cancel_event: Event | None,
) -> None:
    """Block until the search ends, stopping it early once ``cancel_event`` is set.

    Stockfish enforces ``timeout`` itself, so a search still running well past it means the
    process hangs. It is then killed, which ends the wait with ``EngineTerminatedError``.
    """
    finished = Event()

    def watch() -> None:
        deadline = time.monotonic() + timeout + _STOP_GRACE_SECONDS
        stopped = False
        while not finished.wait(_WATCH_POLL_SECONDS):
            if not stopped and cancel_event is not None and cancel_event.is_set():
                analysis.stop()
                stopped = True
                deadline = min(deadline, time.monotonic() + _STOP_GRACE_SECONDS)
            if time.monotonic() >= deadline:
                logger.warning("Stockfish stopped responding; killing it.")
                engine.protocol.loop.call_soon_threadsafe(engine.transport.kill)
                return

    watcher = Thread(target=watch, daemon=True)
    watcher.start()
    try:
        analysis.wait()
    finally:
        finished.set()
        watcher.join()


def _pv_to_san(board: chess.Board, pv: list[chess.Move]) -> list[str]:
    """Convert a sequence of UCI moves into SAN relative to the given board."""
    temp = board.copy(stack=False)
    san_moves: list[str] = []
    for move in pv:
        if move not in temp.legal_moves:
            break
        san_moves.append(temp.san(move))
        temp.push(move)
    return san_moves
