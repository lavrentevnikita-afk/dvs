#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 /absolute/path/to/backup.sql.gz"
  exit 1
fi

BACKUP_FILE="$1"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/docker-compose.prod.yml"
POSTGRES_ENV="$ROOT_DIR/env/postgres.env"

if [[ ! -f "$BACKUP_FILE" ]]; then
  echo "Backup file not found: $BACKUP_FILE"
  exit 1
fi

if [[ ! -f "$POSTGRES_ENV" ]]; then
  echo "Missing $POSTGRES_ENV"
  exit 1
fi

set -a
source "$POSTGRES_ENV"
set +a

echo "About to restore $BACKUP_FILE into DB: $POSTGRES_DB"
read -r -p "Type 'YES' to continue: " CONFIRM
if [[ "$CONFIRM" != "YES" ]]; then
  echo "Restore aborted"
  exit 1
fi

gunzip -c "$BACKUP_FILE" | docker compose -f "$COMPOSE_FILE" exec -T db \
  psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"

echo "Restore complete"
