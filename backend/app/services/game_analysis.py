"""Domain service for parsing PGN games and classifying moves with Stockfish."""

import io
import math
from threading import Event

import chess
import chess.pgn

from app.engine.stockfish import AnalysisCancelledError, EngineLine, StockfishEngine
from app.schemas.analysis import (
    AnalyzedMove,
    GameAnalyzeResponse,
    GameMetadata,
    MoveClassification,
    SideSummary,
)

# The longest known tournament game has 538 half-moves.
MAX_PLIES = 600
_MATE_SCORE_CP = 1000.0
_PIECE_VALUES: dict[chess.PieceType, int] = {
    chess.PAWN: 1,
    chess.KNIGHT: 3,
    chess.BISHOP: 3,
    chess.ROOK: 5,
    chess.QUEEN: 9,
}


class InvalidPgnError(ValueError):
    """Raised when a PGN string cannot be parsed into a valid playable game."""


def score_to_white_cp(
    score_cp: int | None,
    score_mate: int | None,
    turn: chess.Color,
) -> float:
    """Convert centipawn or mate score into a capped centipawn value from White's perspective."""
    if score_mate is not None:
        if score_mate == 0:
            return -_MATE_SCORE_CP if turn == chess.WHITE else _MATE_SCORE_CP
        return _MATE_SCORE_CP if score_mate > 0 else -_MATE_SCORE_CP
    if score_cp is None:
        return 0.0
    return max(-_MATE_SCORE_CP, min(_MATE_SCORE_CP, float(score_cp)))


def cp_to_win_percent(cp_white: float) -> float:
    """Map White's centipawn evaluation to win probability in [0, 100] (Lichess curve)."""
    return 50.0 + 50.0 * (2.0 / (1.0 + math.exp(-0.00368208 * cp_white)) - 1.0)


def move_accuracy(win_loss: float) -> float:
    """Compute per-move accuracy in [0, 100] from win-probability loss."""
    raw = 103.1668 * math.exp(-0.04354 * win_loss) - 3.1669
    return round(max(0.0, min(100.0, raw)), 1)


def classify_move(
    win_loss: float,
    is_best_move: bool,
    is_brilliant: bool = False,
) -> MoveClassification:
    """Classify a move based on engine best-move match and win-probability loss."""
    if is_brilliant and (is_best_move or win_loss <= 0.5):
        return "brilliant"
    if is_best_move or win_loss <= 0.5:
        return "best"
    if win_loss <= 2.0:
        return "excellent"
    if win_loss <= 5.0:
        return "good"
    if win_loss <= 10.0:
        return "inaccuracy"
    if win_loss <= 20.0:
        return "mistake"
    return "blunder"


def _is_brilliant_sacrifice(
    board_before: chess.Board,
    board_after: chess.Board,
    move: chess.Move,
    is_best_move: bool,
    win_after_mover: float,
) -> bool:
    """Return True when a top engine move sacrifices a piece without leaving the mover losing."""
    if not is_best_move or win_after_mover < 35.0 or board_after.is_checkmate():
        return False

    moved_piece = board_after.piece_at(move.to_square)
    if moved_piece is None or moved_piece.piece_type in (chess.PAWN, chess.KING):
        return False

    moved_value = _PIECE_VALUES[moved_piece.piece_type]
    captured_piece = board_before.piece_at(move.to_square)
    captured_value = _PIECE_VALUES.get(captured_piece.piece_type, 0) if captured_piece else 0
    if captured_value >= moved_value:
        return False

    opponent = board_after.turn
    attackers = board_after.attackers(opponent, move.to_square)
    if not attackers:
        return False

    has_lower_attacker = any(
        (attacker := board_after.piece_at(sq)) is not None
        and _PIECE_VALUES.get(attacker.piece_type, 100) < moved_value
        for sq in attackers
    )
    defenders = board_after.attackers(moved_piece.color, move.to_square)
    return has_lower_attacker or len(attackers) > len(defenders)


def _parse_pgn(pgn_text: str) -> chess.pgn.Game:
    cleaned = pgn_text.strip()
    if not cleaned:
        raise InvalidPgnError("PGN input is empty.")
    try:
        game = chess.pgn.read_game(io.StringIO(cleaned))
    except Exception as exc:
        raise InvalidPgnError(f"Failed to parse PGN: {exc}") from exc
    if game is None:
        raise InvalidPgnError("No valid chess game found in PGN.")
    if game.errors:
        raise InvalidPgnError(f"Invalid PGN: {game.errors[0]}")
    return game


def _extract_metadata(game: chess.pgn.Game) -> GameMetadata:
    headers = game.headers
    return GameMetadata(
        white=headers.get("White") or "White",
        black=headers.get("Black") or "Black",
        event=headers.get("Event") or "",
        date=headers.get("Date") or "",
        result=headers.get("Result") or "*",
    )


def _summarize_side(moves: list[AnalyzedMove], color: str) -> SideSummary:
    side_moves = [move for move in moves if move.color == color]
    if not side_moves:
        return SideSummary(accuracy=0.0)

    counts = {
        "brilliant": 0,
        "best": 0,
        "excellent": 0,
        "good": 0,
        "inaccuracy": 0,
        "mistake": 0,
        "blunder": 0,
    }
    for move in side_moves:
        counts[move.classification] += 1

    avg_accuracy = round(sum(m.accuracy for m in side_moves) / len(side_moves), 1)
    return SideSummary(accuracy=avg_accuracy, **counts)


def _top_line(lines: list[EngineLine]) -> EngineLine:
    if lines:
        return lines[0]
    return EngineLine(
        multipv=1,
        depth=0,
        score_cp=0,
        score_mate=None,
        best_move=None,
        pv_uci=[],
        pv_san=[],
    )


def analyze_pgn_game(
    engine: StockfishEngine,
    pgn_text: str,
    depth: int,
    cancel_event: Event | None = None,
) -> GameAnalyzeResponse:
    """Parse a PGN game, evaluate every position once, and classify all mainline moves.

    Setting ``cancel_event`` stops the analysis, including the search in progress.
    """

    def evaluate(position: chess.Board) -> EngineLine:
        if cancel_event is not None and cancel_event.is_set():
            raise AnalysisCancelledError("Game analysis was cancelled.")
        return _top_line(engine.analyze(position, depth, multipv=1, cancel_event=cancel_event))

    game = _parse_pgn(pgn_text)
    board = game.board()
    if board.uci_variant != chess.Board.uci_variant:
        variant = game.headers.get("Variant")
        raise InvalidPgnError(
            f"Chess variant '{variant}' is not supported. Only standard chess can be analyzed."
        )
    if not board.is_valid():
        raise InvalidPgnError("PGN starting position is invalid.")

    initial_fen = board.fen()
    mainline_moves = list(game.mainline_moves())
    if not mainline_moves:
        raise InvalidPgnError("PGN does not contain any moves.")
    if len(mainline_moves) > MAX_PLIES:
        raise InvalidPgnError(f"PGN exceeds maximum supported length of {MAX_PLIES} half-moves.")

    # Evaluate every position once: positions[0] is before move 1, positions[N] is after move N.
    positions: list[tuple[chess.Board, EngineLine]] = []
    positions.append((board.copy(stack=False), evaluate(board)))

    move_records: list[tuple[int, int, str, str, str, str, str]] = []
    for ply, move in enumerate(mainline_moves, start=1):
        color = "white" if board.turn == chess.WHITE else "black"
        move_number = board.fullmove_number
        fen_before = board.fen()
        san = board.san(move)
        uci = move.uci()
        board.push(move)
        fen_after = board.fen()
        move_records.append((ply, move_number, color, san, uci, fen_before, fen_after))
        positions.append((board.copy(stack=False), evaluate(board)))

    analyzed_moves: list[AnalyzedMove] = []
    for idx, (ply, move_number, color, san, uci, fen_before, fen_after) in enumerate(move_records):
        board_before, line_before = positions[idx]
        board_after, line_after = positions[idx + 1]

        cp_before_w = score_to_white_cp(
            line_before.score_cp, line_before.score_mate, board_before.turn
        )
        cp_after_w = score_to_white_cp(
            line_after.score_cp, line_after.score_mate, board_after.turn
        )

        win_before_w = cp_to_win_percent(cp_before_w)
        win_after_w = cp_to_win_percent(cp_after_w)

        if color == "white":
            cp_loss = max(0, round(cp_before_w - cp_after_w))
            win_loss = max(0.0, win_before_w - win_after_w)
        else:
            cp_loss = max(0, round(cp_after_w - cp_before_w))
            win_loss = max(0.0, win_after_w - win_before_w)

        best_move_uci = line_before.best_move
        best_move_san = line_before.pv_san[0] if line_before.pv_san else None
        is_best = best_move_uci is not None and uci == best_move_uci
        if is_best:
            # Any drop comes from the two searches disagreeing, not from the move.
            cp_loss = 0
            win_loss = 0.0
        win_after_mover = win_after_w if color == "white" else 100.0 - win_after_w
        is_brilliant = _is_brilliant_sacrifice(
            board_before,
            board_after,
            chess.Move.from_uci(uci),
            is_best,
            win_after_mover,
        )
        classification = classify_move(win_loss, is_best, is_brilliant=is_brilliant)

        analyzed_moves.append(
            AnalyzedMove(
                ply=ply,
                move_number=move_number,
                color="white" if color == "white" else "black",
                san=san,
                uci=uci,
                fen_before=fen_before,
                fen_after=fen_after,
                eval_before_cp=line_before.score_cp,
                eval_before_mate=line_before.score_mate,
                eval_after_cp=line_after.score_cp,
                eval_after_mate=line_after.score_mate,
                best_move_uci=best_move_uci,
                best_move_san=best_move_san,
                cp_loss=cp_loss,
                win_loss=round(win_loss, 1),
                accuracy=move_accuracy(win_loss),
                classification=classification,
            )
        )

    initial_line = positions[0][1]
    return GameAnalyzeResponse(
        metadata=_extract_metadata(game),
        initial_fen=initial_fen,
        initial_eval_cp=initial_line.score_cp,
        initial_eval_mate=initial_line.score_mate,
        depth=depth,
        moves=analyzed_moves,
        white=_summarize_side(analyzed_moves, "white"),
        black=_summarize_side(analyzed_moves, "black"),
    )
