"""Pydantic schemas for position and game analysis requests and responses."""

from typing import Literal

from pydantic import BaseModel, Field

MoveClassification = Literal[
    "brilliant",
    "best",
    "excellent",
    "good",
    "inaccuracy",
    "mistake",
    "blunder",
]


class AnalyzeRequest(BaseModel):
    """Input payload for analyzing a single FEN position."""

    fen: str = Field(..., min_length=1, description="Position in Forsyth-Edwards Notation (FEN).")
    depth: int | None = Field(
        default=None,
        ge=1,
        le=30,
        description="Search depth override. Uses STOCKFISH_DEPTH from settings when omitted.",
    )
    multipv: int = Field(
        default=1,
        ge=1,
        le=5,
        description="Number of principal variation lines to return.",
    )


class AnalysisLine(BaseModel):
    """Single engine evaluation line from White's perspective."""

    multipv: int
    depth: int
    score_cp: int | None = Field(
        default=None,
        description="Evaluation in centipawns from White's perspective.",
    )
    score_mate: int | None = Field(
        default=None,
        description="Moves to mate from White's perspective (0 indicates delivered checkmate).",
    )
    best_move: str | None = None
    pv_uci: list[str] = Field(default_factory=list)
    pv_san: list[str] = Field(default_factory=list)


class AnalyzeResponse(BaseModel):
    """Analysis result returned for a FEN position."""

    fen: str
    turn: Literal["white", "black"]
    is_game_over: bool
    lines: list[AnalysisLine]


class GameAnalyzeRequest(BaseModel):
    """Input payload for analyzing a full game in PGN format."""

    pgn: str = Field(..., min_length=1, description="Chess game in Portable Game Notation (PGN).")
    depth: int = Field(
        default=12,
        ge=1,
        le=22,
        description="Stockfish search depth applied to each position in the game.",
    )


class GameMetadata(BaseModel):
    """Header metadata extracted from the PGN."""

    white: str = "White"
    black: str = "Black"
    event: str = ""
    date: str = ""
    result: str = "*"


class AnalyzedMove(BaseModel):
    """Evaluation and classification for a single half-move (ply)."""

    ply: int
    move_number: int
    color: Literal["white", "black"]
    san: str
    uci: str
    fen_before: str
    fen_after: str
    eval_before_cp: int | None = None
    eval_before_mate: int | None = None
    eval_after_cp: int | None = None
    eval_after_mate: int | None = None
    best_move_uci: str | None = None
    best_move_san: str | None = None
    cp_loss: int
    win_loss: float
    accuracy: float
    classification: MoveClassification


class SideSummary(BaseModel):
    """Aggregated accuracy and move quality counts for one side."""

    accuracy: float
    brilliant: int = 0
    best: int = 0
    excellent: int = 0
    good: int = 0
    inaccuracy: int = 0
    mistake: int = 0
    blunder: int = 0


class GameAnalyzeResponse(BaseModel):
    """Complete analysis result for a PGN game."""

    game_id: int | None = Field(
        default=None,
        description="Id of the saved game, or null if it could not be saved.",
    )
    metadata: GameMetadata
    initial_fen: str
    initial_eval_cp: int | None = None
    initial_eval_mate: int | None = None
    depth: int
    moves: list[AnalyzedMove]
    white: SideSummary
    black: SideSummary
