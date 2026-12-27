# Blunderly

Web application for analyzing chess games using the **Stockfish** engine (UCI protocol).

![Blunderly chess analysis interface](image.png)

## Features

- **Import Games & Positions (PGN / FEN)**: Paste a game or upload a `.pgn` file exported from popular chess platforms (such as Chess.com or Lichess), or load any custom position using **FEN**.
- **Full Game Analysis**: Stockfish evaluates every move, calculates per-side accuracy, and marks each move with classification badges (`brilliant`, `best`, `excellent`, `good`, `inaccuracy`, `mistake`, `blunder`).
- **Interactive Engine Lines**: Explore multiple engine variations (`MultiPV`), hover over lines to preview candidate moves on the board, and click a line to play it.

## Architecture

- **Backend**: Python + FastAPI (HTTP API, PGN/FEN parsing, communication with the native Stockfish binary via UCI).
- **Frontend**: React + TypeScript + Vite (user interface, chessboard, analysis panel).

## Directory Structure

```text
Blunderly/
├── .env.example
├── .gitignore
├── README.md
├── backend/
│   ├── pyproject.toml
│   ├── app/
│   │   ├── main.py          # FastAPI entry point
│   │   ├── core/            # Application configuration
│   │   ├── api/
│   │   │   └── routes/      # REST API endpoints
│   │   ├── engine/          # Stockfish UCI adapter
│   │   ├── schemas/         # Pydantic models (request/response)
│   │   └── services/        # Game analysis logic
│   └── tests/               # Backend tests
└── frontend/
    ├── index.html
    ├── package.json
    ├── tsconfig*.json
    ├── vite.config.ts
    ├── public/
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

- Python 3.11+ and [uv](https://docs.astral.sh/uv/) (locally installed: Python 3.12)
- Node.js 18+ and npm
- **Stockfish** engine binary (available in `PATH` or configured via `STOCKFISH_PATH`)

## Setup

1. Copy `.env.example` to `.env` and adjust the settings (especially `STOCKFISH_PATH`).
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

## Running Locally

Start the backend and frontend together from the project root:
```bash
./dev.sh
```

Press `Ctrl+C` to stop both servers. This uses the existing `uv` environment in
`backend/` and installed npm dependencies in `frontend/`.

To start either service separately:

Backend:
```bash
cd backend
uv run uvicorn app.main:app --reload
```

Backend checks:
```bash
cd backend
uv run pytest -v
uv run ruff check .
```

Frontend:
```bash
cd frontend
npm run dev
```
