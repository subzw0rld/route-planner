#!/usr/bin/env bash
set -euo pipefail

HOST="${PGHOST:-localhost}"
PORT="${PGPORT:-5432}"

is_pg_ready() {
  if [ -x "/Applications/Postgres.app/Contents/Versions/latest/bin/pg_isready" ]; then
    /Applications/Postgres.app/Contents/Versions/latest/bin/pg_isready -h "$HOST" -p "$PORT" >/dev/null 2>&1
    return $?
  fi
  nc -z "$HOST" "$PORT" >/dev/null 2>&1
}

if is_pg_ready; then
  exit 0
fi

if [ -d "/Applications/Postgres.app" ]; then
  echo "Starting Postgres.app..."
  open -a Postgres
elif command -v brew >/dev/null 2>&1 && brew services list | grep -q postgresql; then
  echo "Starting Homebrew PostgreSQL..."
  brew services start "$(brew services list | awk '/postgresql/{print $1; exit}')"
fi

for _ in $(seq 1 30); do
  if is_pg_ready; then
    echo "Postgres is ready on $HOST:$PORT."
    break
  fi
  sleep 0.5
done

if ! is_pg_ready; then
  echo "Error: Postgres did not become ready on $HOST:$PORT." >&2
  exit 1
fi

if ! nc -z localhost 6379 >/dev/null 2>&1; then
  if command -v redis-server >/dev/null 2>&1; then
    echo "Starting Redis..."
    redis-server --daemonize yes
  fi
fi
