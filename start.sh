#!/usr/bin/env bash
# Build the frontend and serve the whole app from a single process.
set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PORT="${PORT:-8000}"

cd "$ROOT_DIR/frontend"
if [[ ! -d node_modules || package-lock.json -nt node_modules/.package-lock.json ]]; then
  npm ci
fi
npm run build

cd "$ROOT_DIR/backend"
echo "Blunderly: http://localhost:$PORT"
FRONTEND_DIST="$ROOT_DIR/frontend/dist" exec uv run uvicorn app.main:app --host 127.0.0.1 --port "$PORT"
