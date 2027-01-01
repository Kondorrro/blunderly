import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from threading import Event

import chess
from fastapi import APIRouter, HTTPException, Request, status

from app.core.config import get_settings
from app.engine.stockfish import AnalysisCancelledError, EngineUnavailableError, StockfishEngine
from app.schemas.analysis import (
    AnalysisLine,
    AnalyzeRequest,
    AnalyzeResponse,
    GameAnalyzeRequest,
    GameAnalyzeResponse,
)
from app.services.game_analysis import InvalidPgnError, analyze_pgn_game
from app.storage.games import GameStore, GameStoreError

logger = logging.getLogger(__name__)

router = APIRouter(tags=["analysis"])

_DISCONNECT_POLL_SECONDS = 0.25
_CLIENT_CLOSED_REQUEST = 499


async def _cancel_on_disconnect(request: Request, cancel_event: Event) -> None:
    """Set the event once the client has closed the connection."""
    while not await request.is_disconnected():
        await asyncio.sleep(_DISCONNECT_POLL_SECONDS)
    cancel_event.set()


@asynccontextmanager
async def _cancel_event_for(request: Request) -> AsyncIterator[Event]:
    """Provide an event that is set when the client disconnects or the handler exits."""
    cancel_event = Event()
    watcher = asyncio.create_task(_cancel_on_disconnect(request, cancel_event))
    try:
        yield cancel_event
    finally:
        # Also stops the worker thread if the handler itself was cancelled.
        cancel_event.set()
        watcher.cancel()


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
        async with _cancel_event_for(request) as cancel_event:
            engine_lines = await asyncio.to_thread(
                engine.analyze, board, depth, payload.multipv, cancel_event
            )
    except AnalysisCancelledError as exc:
        # The client is gone, so this status only shows up in server logs.
        raise HTTPException(status_code=_CLIENT_CLOSED_REQUEST, detail=str(exc)) from exc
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
    """Analyze a full chess game provided in PGN notation and save it."""
    engine: StockfishEngine = request.app.state.engine
    store: GameStore = request.app.state.games

    try:
        async with _cancel_event_for(request) as cancel_event:
            analysis = await asyncio.to_thread(
                analyze_pgn_game, engine, payload.pgn, payload.depth, cancel_event
            )
    except AnalysisCancelledError as exc:
        # The client is gone, so this status only shows up in server logs.
        raise HTTPException(status_code=_CLIENT_CLOSED_REQUEST, detail=str(exc)) from exc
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

    try:
        analysis.game_id = await asyncio.to_thread(store.save, payload.pgn.strip(), analysis)
    except GameStoreError as exc:
        # The analysis took a while, so still return it; a null game_id tells the client.
        logger.warning("Could not save the analyzed game: %s", exc)
    return analysis
