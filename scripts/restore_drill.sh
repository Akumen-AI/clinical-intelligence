#!/usr/bin/env bash
# Disaster-recovery drill against a compose stack: back up, DESTROY all volumes, restore,
# and prove the data and logins came back. Never run against production data.
#
#   COMPOSE_PROJECT=cismoke scripts/restore_drill.sh
set -euo pipefail
: "${COMPOSE_PROJECT:?set COMPOSE_PROJECT to a throwaway stack}"
COMPOSE=(docker compose -p "$COMPOSE_PROJECT" ${COMPOSE_FILES:-})
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
here="$(cd "$(dirname "$0")" && pwd)"

count() { "${COMPOSE[@]}" exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "'"$1"'"'; }
before_docs=$(count "select count(*) from documents"); before_users=$(count "select count(*) from users")
files_before=$("${COMPOSE[@]}" exec -T api sh -c 'find /data/uploads -type f | wc -l' | tr -d ' ')
echo "== Before: $before_docs documents, $before_users users, $files_before files"

BACKUP_DIR="$WORK/backups" "$here/backup.sh"
backup="$(ls -1d "$WORK"/backups/*/ | tail -1)"

echo "== Destroying the stack and all volumes"
"${COMPOSE[@]}" down -v >/dev/null 2>&1
"${COMPOSE[@]}" up -d >/dev/null 2>&1
for _ in $(seq 1 120); do "${COMPOSE[@]}" ps --format '{{.Service}}={{.Health}}' | grep -q api=healthy && break; sleep 5; done
[[ $(count "select count(*) from documents") == 0 ]] || { echo "FAIL: stack not empty after down -v"; exit 1; }

RESTORE_YES=1 "$here/restore.sh" "$backup"
for _ in $(seq 1 60); do "${COMPOSE[@]}" ps --format '{{.Service}}={{.Health}}' | grep -q api=healthy && break; sleep 5; done

after_docs=$(count "select count(*) from documents"); after_users=$(count "select count(*) from users")
files_after=$("${COMPOSE[@]}" exec -T api sh -c 'find /data/uploads -type f | wc -l' | tr -d ' ')
echo "== After:  $after_docs documents, $after_users users, $files_after files"
[[ "$before_docs" == "$after_docs" && "$before_users" == "$after_users" && "$files_before" == "$files_after" ]] \
  || { echo "FAIL: restored data does not match"; exit 1; }
echo "== PASS: restore drill"
