from typing import Annotated

from fastapi import APIRouter, HTTPException, Path, Query, Request, status

from app.schemas.games import SavedGame, SavedGameList
from app.storage.games import GameStore, GameStoreError

router = APIRouter(prefix="/games", tags=["games"])

GameId = Annotated[int, Path(ge=1, le=2**63 - 1)]


def _unavailable(exc: GameStoreError) -> HTTPException:
    return HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))


def _not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Saved game not found.")


@router.get("", response_model=SavedGameList)
def list_games(
    request: Request,
    player: Annotated[str, Query(max_length=100)] = "",
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=2**63 - 1)] = 0,
) -> SavedGameList:
    """List saved games, most recently played first."""
    store: GameStore = request.app.state.games
    try:
        return store.list(player=player.strip(), limit=limit, offset=offset)
    except GameStoreError as exc:
        raise _unavailable(exc) from exc


@router.get("/{game_id}", response_model=SavedGame)
def get_game(game_id: GameId, request: Request) -> SavedGame:
    """Return a saved game with its analysis."""
    store: GameStore = request.app.state.games
    try:
        game = store.get(game_id)
    except GameStoreError as exc:
        raise _unavailable(exc) from exc
    if game is None:
        raise _not_found()
    return game


@router.delete("/{game_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_game(game_id: GameId, request: Request) -> None:
    """Delete a saved game."""
    store: GameStore = request.app.state.games
    try:
        deleted = store.delete(game_id)
    except GameStoreError as exc:
        raise _unavailable(exc) from exc
    if not deleted:
        raise _not_found()
