#!/bin/sh
set -e

# Only the API container sets RUN_MIGRATIONS=true, so migrations run exactly once per
# deploy; worker/beat start after the API is healthy (schema already at head).
if [ "${RUN_MIGRATIONS:-false}" = "true" ]; then
  echo "Applying database migrations..."
  python -m app.db.migrate
fi

exec "$@"
