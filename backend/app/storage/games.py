"""SQLite storage for analyzed games."""

import hashlib
import json
import re
import sqlite3
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

from app.schemas.analysis import GameAnalyzeResponse
from app.schemas.games import Outcome, SavedGame, SavedGameList, SavedGameSummary

_SCHEMA = """
CREATE TABLE IF NOT EXISTS games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fingerprint TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    white TEXT NOT NULL,
    black TEXT NOT NULL,
    event TEXT NOT NULL,
    date TEXT NOT NULL,
    result TEXT NOT NULL,
    white_accuracy REAL NOT NULL,
    black_accuracy REAL NOT NULL,
    depth INTEGER NOT NULL,
    ply_count INTEGER NOT NULL,
    pgn TEXT NOT NULL,
    analysis TEXT NOT NULL
)
"""
_SUMMARY_COLUMNS = (
    "id, created_at, white, black, event, date, result, "
    "white_accuracy, black_accuracy, depth, ply_count"
)
_PLAYER_FILTER = "instr(casefold(white), :player) > 0 OR instr(casefold(black), :player) > 0"

# PGN dates look like "2026.12.31", with "?" for unknown parts. Turning those into zeros
# sorts games with an unknown date last.
_PLAYED_ON = "replace(replace(date, '?', '0'), '-', '.')"

_PGN_HEADER = re.compile(r'\[(\w+)\s+"([^"]*)"\]')
# Daily games are numbered separately, so their links are not matched.
_CHESS_COM_GAME = re.compile(r"chess\.com/(?:analysis/)?(?:game/live/|live/game/|game/)(\d{1,18})\b")
_TIME = re.compile(r"(\d{1,2}):(\d{2}):(\d{2})(?:\s*([AP])M)?", re.IGNORECASE)


class GameStoreError(RuntimeError):
    """Raised when the game database cannot be read or written."""


class GameStore:
    """Saved games in a single SQLite file, created on first use."""

    def __init__(self, path: Path, usernames: Iterable[str] = ()) -> None:
        self._path = path
        self._usernames = frozenset(name.casefold() for name in usernames)

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        """Open a connection for one transaction; each call may come from another thread."""
        connection: sqlite3.Connection | None = None
        try:
            self._path.parent.mkdir(parents=True, exist_ok=True)
            connection = sqlite3.connect(self._path)
            connection.row_factory = sqlite3.Row
            # SQLite's own case folding only covers ASCII, which misses names like "Łukasz".
            connection.create_function("casefold", 1, str.casefold, deterministic=True)
            connection.create_function("played_at", 1, _played_at, deterministic=True)
            connection.create_function("chess_com_id", 1, _chess_com_id, deterministic=True)
            with connection:
                connection.execute(_SCHEMA)
                yield connection
        except (sqlite3.Error, OSError) as exc:
            raise GameStoreError(f"Game database is unavailable: {exc}") from exc
        finally:
            if connection is not None:
                connection.close()

    def save(self, pgn: str, analysis: GameAnalyzeResponse) -> int:
        """Save a game and return its id.

        A game that is already stored keeps its id, and its analysis is replaced
        unless the stored one is deeper.
        """
        metadata = analysis.metadata
        fingerprint = _fingerprint(analysis)
        with self._connect() as connection:
            connection.execute(
                """
                INSERT INTO games (
                    fingerprint, created_at, white, black, event, date, result,
                    white_accuracy, black_accuracy, depth, ply_count, pgn, analysis
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (fingerprint) DO UPDATE SET
                    event = excluded.event,
                    result = excluded.result,
                    white_accuracy = excluded.white_accuracy,
                    black_accuracy = excluded.black_accuracy,
                    depth = excluded.depth,
                    pgn = excluded.pgn,
                    analysis = excluded.analysis
                WHERE excluded.depth >= games.depth
                """,
                (
                    fingerprint,
                    datetime.now(UTC).isoformat(timespec="seconds"),
                    metadata.white,
                    metadata.black,
                    metadata.event,
                    metadata.date,
                    metadata.result,
                    analysis.white.accuracy,
                    analysis.black.accuracy,
                    analysis.depth,
                    len(analysis.moves),
                    pgn,
                    analysis.model_dump_json(exclude={"game_id"}),
                ),
            )
            row = connection.execute(
                "SELECT id FROM games WHERE fingerprint = ?", (fingerprint,)
            ).fetchone()
            return row["id"]

    def list(self, player: str = "", limit: int = 20, offset: int = 0) -> SavedGameList:
        """Return saved games, most recently played first, optionally filtered by player.

        Games from the same day are ordered by time if their PGN has it. Chess.com games
        without a time are placed by their number, right after the closest earlier game
        whose time is known. Remaining ties are ordered by when the games were added.
        """
        where = f"WHERE {_PLAYER_FILTER}" if player else ""
        params = {"player": player.casefold(), "limit": limit, "offset": offset}
        with self._connect() as connection:
            total = connection.execute(f"SELECT COUNT(*) FROM games {where}", params).fetchone()[0]
            rows = connection.execute(
                f"""
                WITH timed AS MATERIALIZED (
                    SELECT {_SUMMARY_COLUMNS}, {_PLAYED_ON} AS day,
                        played_at(pgn) AS time, chess_com_id(pgn) AS number
                    FROM games
                ), placed AS (
                    SELECT *, CASE
                        WHEN time = '' AND number > 0
                        THEN max(time) OVER (PARTITION BY day, number > 0 ORDER BY number)
                        ELSE time
                    END AS position
                    FROM timed
                )
                SELECT {_SUMMARY_COLUMNS} FROM placed {where}
                ORDER BY day DESC, position DESC, number DESC, id DESC
                LIMIT :limit OFFSET :offset
                """,
                params,
            ).fetchall()
        games = [
            SavedGameSummary(
                **row, outcome=self._outcome(row["white"], row["black"], row["result"])
            )
            for row in rows
        ]
        return SavedGameList(games=games, total=total)

    def _outcome(self, white: str, black: str, result: str) -> Outcome | None:
        """Return the result from the user's side, if exactly one player is the user."""
        is_white = white.casefold() in self._usernames
        is_black = black.casefold() in self._usernames
        if is_white == is_black:
            return None
        if result == "1/2-1/2":
            return "draw"
        if result not in ("1-0", "0-1"):
            return None
        return "win" if is_white == (result == "1-0") else "loss"

    def get(self, game_id: int) -> SavedGame | None:
        """Return a saved game with its full analysis."""
        with self._connect() as connection:
            row = connection.execute(
                "SELECT id, pgn, analysis FROM games WHERE id = ?", (game_id,)
            ).fetchone()
        if row is None:
            return None
        analysis = GameAnalyzeResponse.model_validate_json(row["analysis"])
        analysis.game_id = row["id"]
        return SavedGame(id=row["id"], pgn=row["pgn"], analysis=analysis)

    def delete(self, game_id: int) -> bool:
        """Delete a game and return whether it existed."""
        with self._connect() as connection:
            return connection.execute("DELETE FROM games WHERE id = ?", (game_id,)).rowcount > 0


def _headers(pgn: str) -> dict[str, str]:
    """Read the PGN headers without parsing the moves."""
    headers: dict[str, str] = {}
    for line in pgn.splitlines():
        match = _PGN_HEADER.match(line.strip())
        if match:
            headers.setdefault(match[1], match[2])
        elif line.strip():
            break  # The moves start here.
    return headers


def _chess_com_id(pgn: str) -> int:
    """Return the number of a live Chess.com game, which grows over time, or 0."""
    headers = _headers(pgn)
    for name in ("Link", "Site"):
        match = _CHESS_COM_GAME.search(headers.get(name, ""))
        if match:
            return int(match[1])
    return 0


def _played_at(pgn: str) -> str:
    """Return a sortable date and time from the PGN headers, or "" if there is no time.

    Lichess and the Chess.com API give the start in ``UTCDate`` and ``UTCTime``, while PGN
    copied from Chess.com only has ``EndTime``, such as "16:12:52 GMT+0000".
    """
    headers = _headers(pgn)
    for name in ("UTCTime", "StartTime", "Time", "EndTime"):
        time = _TIME.match(headers.get(name, ""))
        if time is None:
            continue
        hour = int(time[1])
        if time[4]:
            hour = hour % 12 + (12 if time[4].upper() == "P" else 0)
        date = headers.get("Date", "")
        if name == "UTCTime":
            # A local day can span two UTC dates.
            date = headers.get("UTCDate", date)
        return f"{date.replace('-', '.')} {hour:02}:{time[2]}:{time[3]}"
    return ""


def _fingerprint(analysis: GameAnalyzeResponse) -> str:
    """Identify a game by its players, date, starting position and moves."""
    metadata = analysis.metadata
    identity = [
        metadata.white,
        metadata.black,
        metadata.date,
        analysis.initial_fen,
        [move.uci for move in analysis.moves],
    ]
    return hashlib.sha256(json.dumps(identity).encode()).hexdigest()
