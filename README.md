# Blunderly

Web application for analyzing chess games using the **Stockfish** engine (UCI protocol).

![Blunderly chess analysis interface](image.png)

## Features

- **Import Games & Positions (PGN / FEN)**: Paste a game or upload a `.pgn` file exported from popular chess platforms (such as Chess.com or Lichess), or load any custom position using **FEN**.
- **Full Game Analysis**: Stockfish evaluates every move, calculates per-side accuracy, and marks each move with classification badges (`brilliant`, `best`, `excellent`, `good`, `inaccuracy`, `mistake`, `blunder`).
- **Interactive Engine Lines**: Explore multiple engine variations (`MultiPV`), hover over lines to preview candidate moves on the board, and click a line to play it.
- **Variations**: Play your own moves from any point in a loaded game, then return to the original game with its analysis intact.
- **Saved Games**: Every game loaded from PGN is saved with its analysis, so you can reopen it without analyzing it again. Set your username in `.env` to mark your wins, losses and draws.
- **Board Options**: Flip the board and switch between piece sets.

## Architecture

- **Backend**: Python + FastAPI (HTTP API, PGN/FEN parsing, communication with the native Stockfish binary via UCI).
- **Frontend**: React + TypeScript + Vite (user interface, chessboard, analysis panel).

## Directory Structure

```text
Blunderly/
├── .env.example
├── .gitignore
├── AGENTS.md                # Guidelines for AI coding agents
├── README.md
├── dev.sh                   # Starts backend and frontend together
├── start.sh                 # Builds the frontend and serves the whole app
├── image.png                # Screenshot used in this README
├── backend/
│   ├── pyproject.toml
│   ├── app/
│   │   ├── main.py          # FastAPI entry point
│   │   ├── core/            # Application configuration
│   │   ├── api/
│   │   │   └── routes/      # REST API endpoints
│   │   ├── engine/          # Stockfish UCI adapter
│   │   ├── schemas/         # Pydantic models (request/response)
│   │   ├── services/        # Game analysis logic
│   │   └── storage/         # SQLite database of saved games
│   └── tests/               # Backend tests
└── frontend/
    ├── index.html
    ├── package.json
    ├── tsconfig*.json
    ├── vite.config.ts
    ├── public/              # Static assets (piece sets)
    └── src/
        ├── main.tsx
        ├── App.tsx
        ├── index.css
        ├── api/             # HTTP client for the backend
        ├── components/      # UI components
        ├── hooks/           # React hooks
        ├── pages/           # Application views
        └── types/           # TypeScript types
```

## Requirements

- Python 3.11+ and [uv](https://docs.astral.sh/uv/) (`backend/.python-version` selects 3.12)
- Node.js 18+ and npm
- **Stockfish** engine binary (available in `PATH` or configured via `STOCKFISH_PATH`)

## Setup

Run each step from the project root.

1. Create `.env` and set `STOCKFISH_PATH` to your Stockfish binary:
   ```bash
   cp .env.example .env
   ```
2. Install backend dependencies with `uv`:
   ```bash
   cd backend
   uv sync
   ```
3. Install frontend dependencies:
   ```bash
   cd frontend
   npm install
   ```

### Configuration

The backend reads these settings from `.env` or from environment variables:

| Variable | Default | Description |
| --- | --- | --- |
| `STOCKFISH_PATH` | `stockfish` | Path to the engine binary, or its name if it is in `PATH` |
| `STOCKFISH_THREADS` | `2` | Number of engine threads |
| `STOCKFISH_HASH_MB` | `128` | Engine hash table size in MB |
| `STOCKFISH_DEPTH` | `18` | Search depth for `/api/analyze` requests that do not set one |
| `STOCKFISH_TIMEOUT_SECONDS` | `60` | Time limit for analyzing one position; a slower search returns the depth it reached |
| `DATABASE_PATH` | `data/blunderly.db` in the project root | SQLite file with saved games |
| `CHESS_COM_USERNAME` | empty | Your Chess.com username, used to mark wins and losses in My games |
| `LICHESS_USERNAME` | empty | Same for Lichess |
| `CORS_ORIGINS` | `http://localhost:5180` | Comma-separated origins allowed to call the API directly |

## Running Locally

To use the app, build it and serve everything from a single process:
```bash
./start.sh
```

Then open <http://localhost:8000>. Set `PORT` to use another port, for example
`PORT=8080 ./start.sh`. Run the script again after updating the code.

### Development

Start the backend and frontend with live reload from the project root:
```bash
./dev.sh
```

Then open <http://localhost:5180>. The Vite dev server forwards `/api` requests to the
backend at <http://localhost:8000>. Press `Ctrl+C` to stop both servers.

To start either service separately, run from the project root:

Backend:
```bash
cd backend
uv run uvicorn app.main:app --reload
```

Frontend:
```bash
cd frontend
npm run dev
```

If Stockfish crashes or stops responding, the backend restarts it automatically.

### Saved games

Games are stored in `data/blunderly.db`, which Git ignores. To back them up, copy that file
while the app is stopped. Loading the same game again does not create a copy; its analysis is
replaced unless the saved one is deeper.

The list is sorted by the date and time in the PGN. Chess.com games
without a time are placed by the game number in their link. Other games without a time come after
the rest of the games from the same day.

## API

Interactive documentation is available at <http://localhost:8000/docs> while the backend is running.

| Endpoint | Description |
| --- | --- |
| `GET /api/health` | Liveness check |
| `POST /api/analyze` | Analyze a FEN position (`fen`, optional `depth` 1–30 and `multipv` 1–5) |
| `POST /api/analyze/game` | Analyze a PGN game of up to 600 half-moves (`pgn`, optional `depth` 1–22, default 12) and save it |
| `GET /api/games` | List saved games, most recently played first (optional `player`, `limit` 1–100, `offset`) |
| `GET /api/games/{id}` | Saved game with its PGN and analysis |
| `DELETE /api/games/{id}` | Delete a saved game |

Example:
```bash
curl http://localhost:8000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "depth": 12}'
```

## Checks

Backend:
```bash
cd backend
uv run pytest -v
uv run ruff check .
```

Frontend (tests, type check and production build):
```bash
cd frontend
npm test
npm run build
```
