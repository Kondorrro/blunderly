"""Pydantic schemas for position analysis requests and responses."""

from typing import Literal

from pydantic import BaseModel, Field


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
