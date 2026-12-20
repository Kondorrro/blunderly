"""Stockfish UCI adapter backed by python-chess."""

from dataclasses import dataclass
from threading import Lock

import chess
import chess.engine


class EngineUnavailableError(RuntimeError):
    """Raised when the Stockfish engine process is not available."""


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

    def __init__(self, path: str, threads: int = 2, hash_mb: int = 128) -> None:
        self._path = path
        self._threads = threads
        self._hash_mb = hash_mb
        self._engine: chess.engine.SimpleEngine | None = None
        self._lock = Lock()

    @property
    def is_running(self) -> bool:
        """Return whether the underlying engine process is active."""
        return self._engine is not None

    def start(self) -> None:
        """Launch the Stockfish process and apply configured UCI options."""
        with self._lock:
            if self._engine is not None:
                return
            try:
                engine = chess.engine.SimpleEngine.popen_uci(self._path)
                engine.configure({"Threads": self._threads, "Hash": self._hash_mb})
            except (OSError, chess.engine.EngineError) as exc:
                raise EngineUnavailableError(
                    f"Failed to start Stockfish at '{self._path}': {exc}"
                ) from exc
            self._engine = engine

    def close(self) -> None:
        """Terminate the running Stockfish process if active."""
        with self._lock:
            if self._engine is None:
                return
            try:
                self._engine.quit()
            except chess.engine.EngineError:
                pass
            finally:
                self._engine = None

    def analyze(self, board: chess.Board, depth: int, multipv: int = 1) -> list[EngineLine]:
        """Analyze a chess position and return principal variation lines.

        Scores are normalized from White's perspective. When the board is already
        in checkmate, ``score_mate`` is ``0`` and ``best_move`` is ``None``; the
        caller can inspect ``board.turn`` to determine which side is checkmated.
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
            if self._engine is None:
                raise EngineUnavailableError("Stockfish engine is not running.")
            try:
                raw_info = self._engine.analyse(
                    board,
                    chess.engine.Limit(depth=depth),
                    multipv=multipv,
                )
            except chess.engine.EngineTerminatedError as exc:
                self._engine = None
                raise EngineUnavailableError("Stockfish process terminated unexpectedly.") from exc

        infos = raw_info if isinstance(raw_info, list) else [raw_info]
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
