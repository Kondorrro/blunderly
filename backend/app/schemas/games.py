"""Pydantic schemas for games saved in the database."""

from typing import Literal

from pydantic import BaseModel

from app.schemas.analysis import GameAnalyzeResponse

Outcome = Literal["win", "loss", "draw"]


class SavedGameSummary(BaseModel):
    """Saved game as shown in the list, without moves."""

    id: int
    created_at: str
    white: str
    black: str
    event: str
    date: str
    result: str
    white_accuracy: float
    black_accuracy: float
    depth: int
    ply_count: int
    # From the user's side; None if they did not play or the game is unfinished.
    outcome: Outcome | None = None


class SavedGameList(BaseModel):
    """One page of saved games."""

    games: list[SavedGameSummary]
    total: int


class SavedGame(BaseModel):
    """Saved game with its PGN and full analysis."""

    id: int
    pgn: str
    analysis: GameAnalyzeResponse
