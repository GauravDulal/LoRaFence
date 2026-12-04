#!/bin/sh
# Apply migrations, bootstrap the admin (or the full demo), then exec the server.
set -eu

alembic upgrade head

if [ "${LORAFENCE_SEED_DEMO:-0}" = "1" ]; then
  # Demo data: legacy fences, demo gateway + collar. Credentials go to a file inside the container
  # volume only; read them with `docker compose exec api cat /app/data/.seed-credentials.json`.
  python -m scripts.seed --credentials /app/data/.seed-credentials.json
else
  python -m scripts.seed --admin-only
fi

exec "$@"
