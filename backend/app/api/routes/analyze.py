import asyncio

import chess
from fastapi import APIRouter, HTTPException, Request, status

from app.core.config import get_settings
from app.engine.stockfish import EngineUnavailableError, StockfishEngine
from app.schemas.analysis import (
    AnalysisLine,
    AnalyzeRequest,
    AnalyzeResponse,
    GameAnalyzeRequest,
    GameAnalyzeResponse,
)
from app.services.game_analysis import InvalidPgnError, analyze_pgn_game

router = APIRouter(tags=["analysis"])


@router.post("/analyze", response_model=AnalyzeResponse)
async def analyze_position(payload: AnalyzeRequest, request: Request) -> AnalyzeResponse:
    """Analyze a single chess position given in FEN notation."""
    try:
        board = chess.Board(payload.fen)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Invalid FEN: {exc}",
        ) from exc

    if not board.is_valid():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Invalid chess position.",
        )

    settings = get_settings()
    depth = payload.depth if payload.depth is not None else settings.stockfish_depth
    engine: StockfishEngine = request.app.state.engine

    try:
        engine_lines = await asyncio.to_thread(engine.analyze, board, depth, payload.multipv)
    except EngineUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    return AnalyzeResponse(
        fen=board.fen(),
        turn="white" if board.turn == chess.WHITE else "black",
        is_game_over=board.is_game_over(),
        lines=[
            AnalysisLine(
                multipv=line.multipv,
                depth=line.depth,
                score_cp=line.score_cp,
                score_mate=line.score_mate,
                best_move=line.best_move,
                pv_uci=line.pv_uci,
                pv_san=line.pv_san,
            )
            for line in engine_lines
        ],
    )


@router.post("/analyze/game", response_model=GameAnalyzeResponse)
async def analyze_game(payload: GameAnalyzeRequest, request: Request) -> GameAnalyzeResponse:
    """Analyze a full chess game provided in PGN notation."""
    engine: StockfishEngine = request.app.state.engine

    try:
        return await asyncio.to_thread(analyze_pgn_game, engine, payload.pgn, payload.depth)
    except InvalidPgnError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except EngineUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
