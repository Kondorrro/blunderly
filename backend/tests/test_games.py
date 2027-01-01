from collections.abc import Iterator
from pathlib import Path

import chess
import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.engine.stockfish import EngineLine, StockfishEngine
from app.main import create_app


class _CountingEngine(StockfishEngine):
    def __init__(self) -> None:
        super().__init__(path="unused")
        self.calls = 0

    def analyze(
        self, board: chess.Board, depth: int, *args: object, **kwargs: object
    ) -> list[EngineLine]:
        self.calls += 1
        return [EngineLine(1, depth, 20, None, None, [], [])]


@pytest.fixture
def engine() -> _CountingEngine:
    return _CountingEngine()


@pytest.fixture
def client(engine: _CountingEngine) -> Iterator[TestClient]:
    with TestClient(create_app(engine=engine)) as test_client:
        yield test_client


def _pgn(
    white: str = "Alice",
    black: str = "Bob",
    moves: str = "1. e4 e5 *",
    date: str = "2026.12.31",
) -> str:
    return f'[White "{white}"]\n[Black "{black}"]\n[Date "{date}"]\n\n{moves}'


def _analyze(client: TestClient, pgn: str, depth: int = 8) -> dict:
    response = client.post("/api/analyze/game", json={"pgn": pgn, "depth": depth})
    assert response.status_code == 200
    return response.json()


def test_analyzed_game_can_be_reopened_without_the_engine(
    client: TestClient, engine: _CountingEngine
) -> None:
    analysis = _analyze(client, _pgn())
    calls = engine.calls

    saved = client.get(f"/api/games/{analysis['game_id']}").json()

    assert saved["analysis"] == analysis
    assert saved["pgn"] == _pgn()
    assert engine.calls == calls


def test_games_survive_a_restart(client: TestClient) -> None:
    _analyze(client, _pgn())
    with TestClient(create_app(engine=_CountingEngine())) as restarted:
        assert restarted.get("/api/games").json()["total"] == 1


def test_same_day_games_are_sorted_by_time(client: TestClient) -> None:
    headers = {
        "chess.com 13:07": '[EndTime "13:07:49 GMT+0000"]',
        "no time": "",
        "lichess 9:05": '[UTCDate "2026.12.31"]\n[UTCTime "09:05:00"]',
        "after UTC midnight": '[UTCDate "2027.01.01"]\n[UTCTime "00:30:00"]',
        "chess.com 16:12": '[EndTime "16:12:52 GMT+0000"]',
        "4 PM": '[EndTime "4:00:00 PM PST"]',
        "unknown time": '[UTCTime "??:??:??"]',
    }
    for white, extra in headers.items():
        _analyze(client, f"{extra}\n{_pgn(white=white)}")

    games = client.get("/api/games").json()["games"]

    assert [game["white"] for game in games] == [
        "after UTC midnight",
        "chess.com 16:12",
        "4 PM",
        "chess.com 13:07",
        "lichess 9:05",
        "unknown time",
        "no time",
    ]


def test_chess_com_games_without_a_time_are_sorted_by_number(client: TestClient) -> None:
    link = '[Link "https://www.chess.com/game/{}"]'
    headers = {
        "latest": link.format("191547453242"),
        "no time or link": "",
        "timed 16:12": link.format("live/191528949092") + '\n[EndTime "16:12:52 GMT+0000"]',
        "earliest": link.format("191500000000"),
        "after 16:12": link.format("191531974120?move=46&action=createLiveChallenge"),
        "timed 13:07": link.format("live/191512918488") + '\n[EndTime "13:07:49 GMT+0000"]',
        "after 13:07": link.format("191520000000"),
        "daily": link.format("daily/999999999999"),
        "lichess 15:00": '[UTCDate "2026.12.31"]\n[UTCTime "15:00:00"]',
    }
    for white, extra in headers.items():
        _analyze(client, f"{extra}\n{_pgn(white=white)}")

    games = client.get("/api/games").json()["games"]

    assert [game["white"] for game in games] == [
        "latest",
        "after 16:12",
        "timed 16:12",
        "lichess 15:00",
        "after 13:07",
        "timed 13:07",
        "earliest",
        "daily",
        "no time or link",
    ]


def test_same_day_games_are_last_added_first_and_paginated(client: TestClient) -> None:
    for white in ("First", "Second", "Third"):
        _analyze(client, _pgn(white=white))

    page = client.get("/api/games", params={"limit": 2}).json()
    rest = client.get("/api/games", params={"limit": 2, "offset": 2}).json()

    assert page["total"] == rest["total"] == 3
    assert [game["white"] for game in page["games"]] == ["Third", "Second"]
    assert [game["white"] for game in rest["games"]] == ["First"]
    assert page["games"][0]["ply_count"] == 2


def test_list_is_sorted_by_date_played_with_unknown_dates_last(client: TestClient) -> None:
    dates = ["2026.05.01", "????.??.??", "2026.12.30", "2026.??.??", "2025.12.31", "2026.05.??"]
    for date in dates:
        _analyze(client, _pgn(date=date))

    games = client.get("/api/games").json()["games"]

    assert [game["date"] for game in games] == [
        "2026.12.30",
        "2026.05.01",
        "2026.05.??",
        "2026.??.??",
        "2025.12.31",
        "????.??.??",
    ]


@pytest.mark.parametrize(
    ("query", "expected"),
    [("łuk", ["Łukasz"]), ("BOB", ["Łukasz", "Alice"]), ("%", []), ("nobody", [])],
)
def test_list_filters_by_player(client: TestClient, query: str, expected: list[str]) -> None:
    _analyze(client, _pgn(white="Alice"))
    _analyze(client, _pgn(white="Łukasz"))

    body = client.get("/api/games", params={"player": query}).json()

    assert [game["white"] for game in body["games"]] == expected
    assert body["total"] == len(expected)


@pytest.mark.parametrize(
    ("white", "black", "result", "expected"),
    [
        ("Me", "Bob", "1-0", "win"),
        ("me", "Bob", "0-1", "loss"),
        ("Bob", "ME", "0-1", "win"),
        ("Bob", "Me", "1-0", "loss"),
        ("Bob", "Me", "1/2-1/2", "draw"),
        ("LiMe", "Bob", "1-0", "win"),
        ("Me", "Bob", "*", None),
        ("Alice", "Bob", "1-0", None),
        ("Me", "LiMe", "1-0", None),
    ],
)
def test_list_shows_the_outcome_for_the_configured_usernames(
    engine: _CountingEngine,
    monkeypatch: pytest.MonkeyPatch,
    white: str,
    black: str,
    result: str,
    expected: str | None,
) -> None:
    monkeypatch.setenv("CHESS_COM_USERNAME", " Me ")
    monkeypatch.setenv("LICHESS_USERNAME", "LiMe")
    get_settings.cache_clear()
    with TestClient(create_app(engine=engine)) as client:
        _analyze(client, _pgn(white=white, black=black, moves=f"1. e4 e5 {result}"))
        game = client.get("/api/games").json()["games"][0]

    assert game["result"] == result
    assert game["outcome"] == expected


def test_outcome_is_unknown_without_a_username(client: TestClient) -> None:
    _analyze(client, _pgn(moves="1. e4 e5 1-0"))

    assert client.get("/api/games").json()["games"][0]["outcome"] is None


def test_same_game_is_stored_once_and_keeps_the_deepest_analysis(client: TestClient) -> None:
    first = _analyze(client, _pgn(), depth=10)
    shallower = _analyze(client, _pgn(moves="1. e4 {a comment} e5 *"), depth=8)
    assert client.get("/api/games").json()["games"][0]["depth"] == 10
    deeper = _analyze(client, _pgn(), depth=12)

    body = client.get("/api/games").json()
    assert first["game_id"] == shallower["game_id"] == deeper["game_id"]
    assert body["total"] == 1
    assert body["games"][0]["depth"] == 12


def test_games_with_different_moves_are_kept_apart(client: TestClient) -> None:
    _analyze(client, _pgn(moves="1. e4 e5 *"))
    _analyze(client, _pgn(moves="1. e4 c5 *"))
    assert client.get("/api/games").json()["total"] == 2


def test_delete_removes_the_game(client: TestClient) -> None:
    url = f"/api/games/{_analyze(client, _pgn())['game_id']}"

    assert client.delete(url).status_code == 204
    assert client.get(url).status_code == 404
    assert client.delete(url).status_code == 404


def test_invalid_game_is_not_saved(client: TestClient) -> None:
    assert client.post("/api/analyze/game", json={"pgn": "1. e4 e4"}).status_code == 422
    assert client.get("/api/games").json()["total"] == 0


def test_analysis_is_returned_even_if_saving_fails(
    client: TestClient, database_path: Path
) -> None:
    database_path.mkdir(parents=True)  # A directory cannot be opened as a database.

    analysis = _analyze(client, _pgn())

    assert analysis["game_id"] is None
    assert len(analysis["moves"]) == 2
    assert client.get("/api/games").status_code == 503
