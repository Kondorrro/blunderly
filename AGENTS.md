# AGENTS.md

Guidelines for AI coding agents working in the **Blunderly** repository.

## Project Overview

Blunderly is a chess game and position analysis web application powered by a local **Stockfish** binary over UCI:

- `backend/` — Python 3.12+, FastAPI, Pydantic v2, `python-chess`, managed with `uv` (`backend/pyproject.toml`).
- `frontend/` — React 18, TypeScript, Vite, `chess.js`, `react-chessboard` (`frontend/package.json`).

## Common Commands

Run from the repository root:

```bash
./dev.sh                    # Backend and frontend with live reload
./start.sh                  # Built frontend served by the backend, for everyday use
```

### Backend (`backend/`)

```bash
uv sync                     # Install/sync dependencies
uv run uvicorn app.main:app --reload
uv run pytest -v            # Run test suite (also: .venv/bin/pytest)
uv run ruff check .         # Lint Python code
```

### Frontend (`frontend/`)

```bash
npm install                 # Install dependencies
npm run dev                 # Start Vite dev server
npm test                    # Run test suite (Vitest)
npm run build               # Type-check (tsc -b) and build production bundle
```

## Architecture & Conventions

- **API & Schemas**: FastAPI routes live in `backend/app/api/routes/` and Pydantic models in `backend/app/schemas/`. Keep frontend types in `frontend/src/types/analysis.ts` in sync with backend schemas.
- **Game & Move Analysis**:
  - `backend/app/engine/stockfish.py` wraps the native Stockfish UCI engine.
  - `backend/app/services/game_analysis.py` parses PGNs, evaluates positions, and classifies moves (`brilliant`, `best`, `excellent`, `good`, `inaccuracy`, `mistake`, `blunder`).
  - `backend/app/storage/games.py` saves analyzed games in SQLite (`data/blunderly.db`). Tests use a temporary database (`backend/tests/conftest.py`).
  - `frontend/src/hooks/useChessAnalysis.ts` manages board state, live position analysis, and PGN game review.
- **UI Components**:
  - Keep board rendering in `frontend/src/components/ChessBoardView.tsx` and move classification badges/legend in `frontend/src/components/MoveClassificationBadge.tsx`.
  - Styles are centralized in `frontend/src/index.css`.
- **Verification**: After backend changes, run `pytest` (and `ruff check .` if modified Python files). After frontend changes, run `npm test` and `npm run build` to verify TypeScript and Vite bundling.
- **Commits**: Use Conventional Commits (`type(scope): imperative summary`). Do not commit `.env`, secrets, or build artifacts.
