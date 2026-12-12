#!/usr/bin/env bash
# Back up the compose stack: PostgreSQL (pg_dump, custom format) + the /data volume
# (uploads, vector store, scanner intake).
#
#   scripts/backup.sh                    # → backups/<UTC timestamp>/
#   BACKUP_KEEP=14 scripts/backup.sh     # keep the newest 14 backups (default 7)
#
# Environment: COMPOSE_PROJECT, COMPOSE_FILES (e.g. "-f docker-compose.yml -f docker-compose.prod.yml"),
#              BACKUP_DIR (default ./backups). Backups contain PHI: store them encrypted.
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-backups}"
KEEP="${BACKUP_KEEP:-7}"
COMPOSE=(docker compose ${COMPOSE_FILES:-})
if [[ -n "${COMPOSE_PROJECT:-}" ]]; then COMPOSE+=(-p "$COMPOSE_PROJECT"); fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="$BACKUP_DIR/$STAMP"
mkdir -p "$DEST"
umask 077

echo "== Backing up to $DEST"
"${COMPOSE[@]}" exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner' > "$DEST/database.dump"
echo "ok   database ($(du -h "$DEST/database.dump" | cut -f1))"

"${COMPOSE[@]}" exec -T api tar -C /data -czf - . > "$DEST/data.tar.gz"
echo "ok   /data volume ($(du -h "$DEST/data.tar.gz" | cut -f1))"

"${COMPOSE[@]}" exec -T api python -c "from alembic.script import ScriptDirectory; from alembic.config import Config; print(ScriptDirectory.from_config(Config('alembic.ini')).get_current_head())" > "$DEST/schema_revision"
( cd "$DEST" && shasum -a 256 database.dump data.tar.gz schema_revision > SHA256SUMS )
echo "ok   checksums"

# Retention: drop all but the newest $KEEP backups.
ls -1d "$BACKUP_DIR"/*/ | sort | awk -v keep="$KEEP" '{a[NR]=$0} END {for (i=1;i<=NR-keep;i++) print a[i]}' \
  | while read -r old; do rm -rf "$old"; done
echo "== Done: $DEST"
