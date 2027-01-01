import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.routes import analyze, games, health
from app.core.config import get_settings
from app.engine.stockfish import EngineUnavailableError, StockfishEngine
from app.storage.games import GameStore

logger = logging.getLogger(__name__)


def create_app(engine: StockfishEngine | None = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    settings = get_settings()
    owns_engine = engine is None
    active_engine = engine or StockfishEngine(
        path=settings.stockfish_path,
        threads=settings.stockfish_threads,
        hash_mb=settings.stockfish_hash_mb,
        timeout=settings.stockfish_timeout_seconds,
    )

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        application.state.engine = active_engine
        if owns_engine:
            try:
                active_engine.start()
            except EngineUnavailableError as exc:
                logger.warning("Starting without active Stockfish engine: %s", exc)
        yield
        if owns_engine:
            active_engine.close()

    application = FastAPI(title=settings.app_name, lifespan=lifespan)
    application.state.games = GameStore(settings.database_path, settings.usernames)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(health.router, prefix="/api")
    application.include_router(analyze.router, prefix="/api")
    application.include_router(games.router, prefix="/api")
    if settings.frontend_dist is not None:
        # Mounted last so it does not shadow the API routes.
        application.mount("/", StaticFiles(directory=settings.frontend_dist, html=True))
    return application


app = create_app()
