#!/usr/bin/env bash
# Restore a backup made by scripts/backup.sh into the running compose stack.
# DESTROYS the current database contents and /data volume.
#
#   scripts/restore.sh backups/20261212T101500Z          # asks for confirmation
#   RESTORE_YES=1 scripts/restore.sh backups/<stamp>      # non-interactive
set -euo pipefail

SRC="${1:?usage: scripts/restore.sh <backup directory>}"
COMPOSE=(docker compose ${COMPOSE_FILES:-})
if [[ -n "${COMPOSE_PROJECT:-}" ]]; then COMPOSE+=(-p "$COMPOSE_PROJECT"); fi

( cd "$SRC" && shasum -a 256 -c SHA256SUMS >/dev/null ) || { echo "Checksum mismatch in $SRC" >&2; exit 1; }
if [[ "${RESTORE_YES:-}" != 1 ]]; then
  read -r -p "This replaces ALL data in the running stack with $SRC. Type 'restore' to continue: " answer
  [[ "$answer" == restore ]] || { echo "Aborted."; exit 1; }
fi

echo "== Stopping workers"
"${COMPOSE[@]}" stop worker beat >/dev/null

echo "== Restoring database"
"${COMPOSE[@]}" exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < "$SRC/database.dump"

echo "== Restoring /data"
"${COMPOSE[@]}" exec -T api sh -c 'find /data -mindepth 1 -delete && tar -C /data -xzf -' < "$SRC/data.tar.gz"

echo "== Bringing the schema to head (backup was at $(cat "$SRC/schema_revision"))"
"${COMPOSE[@]}" exec -T api python -m app.db.migrate

echo "== Restarting"
"${COMPOSE[@]}" restart api >/dev/null
"${COMPOSE[@]}" start worker beat >/dev/null
echo "== Restore complete"
