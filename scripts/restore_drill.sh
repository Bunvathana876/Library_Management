#!/usr/bin/env bash
# Automated restore drill: verifies checksum, restores a backup dump into a disposable
# isolated PostgreSQL 17 container, checks Flyway schema history and core table counts,
# and removes the temporary container on exit.
#
# Usage:
#   ./scripts/restore_drill.sh /secure/backups/athenaeum-20261226T000000Z.dump
#   AGE_IDENTITY=/secure/backup.key ./scripts/restore_drill.sh /secure/backups/athenaeum-....dump.age

set -euo pipefail

DUMP_INPUT="${1:?Usage: $0 <path-to-dump-or-encrypted-dump>}"
if [[ ! -f "$DUMP_INPUT" ]]; then
  echo "[restore-drill] Backup file not found: $DUMP_INPUT" >&2
  exit 1
fi

checksum_file="${DUMP_INPUT}.sha256"
if [[ -f "$checksum_file" ]]; then
  echo "[restore-drill] Verifying SHA-256 checksum..."
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$(dirname "$DUMP_INPUT")" && sha256sum -c "$(basename "$checksum_file")")
  else
    (cd "$(dirname "$DUMP_INPUT")" && shasum -a 256 -c "$(basename "$checksum_file")")
  fi
fi

tmp_dir="$(mktemp -d)"
container_name="athenaeum-restore-drill-$(date +%s)-$$"
cleanup() {
  docker rm -f "$container_name" >/dev/null 2>&1 || true
  rm -rf "$tmp_dir"
}
trap cleanup EXIT

plain_dump="$DUMP_INPUT"
if [[ "$DUMP_INPUT" == *.age ]]; then
  AGE_IDENTITY="${AGE_IDENTITY:?Set AGE_IDENTITY to decrypt .age archive}"
  plain_dump="$tmp_dir/restore.dump"
  age --decrypt -i "$AGE_IDENTITY" -o "$plain_dump" "$DUMP_INPUT"
elif [[ "$DUMP_INPUT" == *.gpg ]]; then
  plain_dump="$tmp_dir/restore.dump"
  gpg --batch --yes --decrypt --output "$plain_dump" "$DUMP_INPUT"
fi

drill_password="$(openssl rand -hex 24)"
echo "[restore-drill] Starting disposable postgres:17-alpine container ($container_name)..."
docker run -d --rm \
  --name "$container_name" \
  --network none \
  -e POSTGRES_DB=library_db \
  -e POSTGRES_USER=library_user \
  -e "POSTGRES_PASSWORD=$drill_password" \
  postgres:17-alpine >/dev/null

for _ in $(seq 1 30); do
  if docker exec "$container_name" pg_isready -U library_user -d library_db >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
docker exec "$container_name" pg_isready -U library_user -d library_db >/dev/null

echo "[restore-drill] Restoring archive..."
docker exec -i "$container_name" pg_restore \
  --exit-on-error --single-transaction --no-owner \
  -U library_user -d library_db < "$plain_dump"

echo "[restore-drill] Verifying Flyway history and core table row counts..."
failed_migrations="$(docker exec "$container_name" psql -XAt -U library_user -d library_db \
  -c "SELECT count(*) FROM flyway_schema_history WHERE success = false;")"
if [[ "$failed_migrations" != "0" ]]; then
  echo "[restore-drill] ERROR: Found $failed_migrations failed Flyway migrations!" >&2
  exit 1
fi

docker exec "$container_name" psql -X -v ON_ERROR_STOP=1 -U library_user -d library_db <<'SQL'
SELECT (SELECT count(*) FROM app_users) AS accounts,
       (SELECT count(*) FROM members) AS members,
       (SELECT count(*) FROM books) AS books,
       (SELECT count(*) FROM book_copies) AS copies,
       (SELECT count(*) FROM loans) AS loans,
       (SELECT count(*) FROM holds) AS holds,
       (SELECT count(*) FROM flyway_schema_history WHERE success = true) AS flyway_migrations;
SQL

echo "[restore-drill] PASS: archive verified, restored cleanly, and Flyway history intact."
