#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/docker-compose.prod.yml"
POSTGRES_ENV="$ROOT_DIR/env/postgres.env"
BACKUP_DIR="$ROOT_DIR/backups"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

if [[ ! -f "$POSTGRES_ENV" ]]; then
  echo "Missing $POSTGRES_ENV"
  exit 1
fi

set -a
source "$POSTGRES_ENV"
set +a

mkdir -p "$BACKUP_DIR"
TS="$(date +%Y%m%d-%H%M%S)"
OUT_FILE="$BACKUP_DIR/postgres-${POSTGRES_DB}-${TS}.sql.gz"

echo "Creating backup: $OUT_FILE"
docker compose -f "$COMPOSE_FILE" exec -T db \
  pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" | gzip -9 > "$OUT_FILE"

echo "Pruning backups older than $RETENTION_DAYS days"
find "$BACKUP_DIR" -type f -name '*.sql.gz' -mtime "+$RETENTION_DAYS" -delete

echo "Backup complete"
