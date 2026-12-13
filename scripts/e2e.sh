#!/usr/bin/env bash
# Browser end-to-end test (Playwright) against a running docker compose stack.
#
#   docker compose up -d --build
#   scripts/e2e.sh                       # uses http://localhost:${HTTP_PORT:-8080}
#
# Bootstraps a throwaway admin (temporary password, forced change) and runs
# frontend/e2e/*.spec.js in Chromium. Install browsers once: (cd frontend && npx playwright install chromium)
set -euo pipefail
COMPOSE=(docker compose)
if [[ -n "${COMPOSE_PROJECT:-}" ]]; then COMPOSE+=(-p "$COMPOSE_PROJECT"); fi
here="$(cd "$(dirname "$0")" && pwd)"

EMAIL="e2e-admin-$(date +%s)@example.com"
OUT=$("${COMPOSE[@]}" exec -T api python scripts/seed_users.py --admin "$EMAIL")
TEMP=$(echo "$OUT" | sed -n 's/.*Temporary password (change at first login): //p' | tail -1)
[[ -n "$TEMP" ]] || { echo "could not bootstrap admin: $OUT" >&2; exit 1; }

cd "$here/../frontend"
E2E_BASE_URL="${BASE_URL:-http://localhost:${HTTP_PORT:-8080}}" \
E2E_ADMIN_EMAIL="$EMAIL" E2E_ADMIN_TEMP_PASSWORD="$TEMP" \
  npx playwright test "$@"
