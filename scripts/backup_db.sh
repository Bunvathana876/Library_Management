#!/usr/bin/env bash
# Automated PostgreSQL 17 logical backup with integrity verification, optional encryption,
# optional off-host upload, and local retention cleanup.
#
# Usage:
#   COMPOSE_PROJECT=athenaeum-prod ENV_FILE=/secure/athenaeum.env BACKUP_DIR=/secure/backups \
#     ./scripts/backup_db.sh
#
# Optional environment variables:
#   COMPOSE_FILE     Compose file path (default: compose.production.yaml)
#   RETENTION_DAYS   Local backup retention in days (default: 14)
#   AGE_RECIPIENT    Encrypt dump with `age -r "$AGE_RECIPIENT"` (removes plaintext dump)
#   GPG_RECIPIENT    Encrypt dump with `gpg --encrypt --recipient "$GPG_RECIPIENT"`
#   S3_URI           Off-host destination prefix (e.g. s3://my-bucket/athenaeum-backups)
#   RCLONE_REMOTE    Alternative off-host destination via rclone (e.g. b2:my-bucket/athenaeum)

set -euo pipefail
umask 077

COMPOSE_PROJECT="${COMPOSE_PROJECT:-athenaeum-prod}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.production.yaml}"
ENV_FILE="${ENV_FILE:?Set ENV_FILE to the protected production env file path}"
BACKUP_DIR="${BACKUP_DIR:?Set BACKUP_DIR to a private backup directory outside Git}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

mkdir -p "$BACKUP_DIR"

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
dump_file="$BACKUP_DIR/athenaeum-${timestamp}.dump"
artifact_file="$dump_file"

compose() {
  docker compose -p "$COMPOSE_PROJECT" --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$(dirname "$1")" && sha256sum "$(basename "$1")" > "$(basename "$1").sha256")
  else
    (cd "$(dirname "$1")" && shasum -a 256 "$(basename "$1")" > "$(basename "$1").sha256")
  fi
}

echo "[backup] Dumping PostgreSQL database from project '$COMPOSE_PROJECT'..."
compose exec -T db pg_dump -U library_user -d library_db -Fc > "$dump_file"

echo "[backup] Verifying archive table of contents..."
compose exec -T db pg_restore --list < "$dump_file" > /dev/null

if [[ -n "${AGE_RECIPIENT:-}" ]]; then
  echo "[backup] Encrypting archive with age..."
  age -r "$AGE_RECIPIENT" -o "${dump_file}.age" "$dump_file"
  rm -f "$dump_file"
  artifact_file="${dump_file}.age"
elif [[ -n "${GPG_RECIPIENT:-}" ]]; then
  echo "[backup] Encrypting archive with gpg..."
  gpg --batch --yes --encrypt --recipient "$GPG_RECIPIENT" --output "${dump_file}.gpg" "$dump_file"
  rm -f "$dump_file"
  artifact_file="${dump_file}.gpg"
fi

sha256_file "$artifact_file"
checksum_file="${artifact_file}.sha256"

if [[ -n "${S3_URI:-}" ]]; then
  echo "[backup] Uploading archive and checksum to ${S3_URI}..."
  aws s3 cp "$artifact_file" "${S3_URI%/}/$(basename "$artifact_file")"
  aws s3 cp "$checksum_file" "${S3_URI%/}/$(basename "$checksum_file")"
fi

if [[ -n "${RCLONE_REMOTE:-}" ]]; then
  echo "[backup] Uploading archive and checksum to ${RCLONE_REMOTE}..."
  rclone copy "$artifact_file" "$RCLONE_REMOTE"
  rclone copy "$checksum_file" "$RCLONE_REMOTE"
fi

echo "[backup] Pruning local backups older than ${RETENTION_DAYS} days..."
find "$BACKUP_DIR" -maxdepth 1 -type f \
  \( -name 'athenaeum-*.dump' -o -name 'athenaeum-*.dump.age' -o -name 'athenaeum-*.dump.gpg' -o -name 'athenaeum-*.sha256' \) \
  -mtime "+${RETENTION_DAYS}" -delete

echo "[backup] Completed: $artifact_file"
