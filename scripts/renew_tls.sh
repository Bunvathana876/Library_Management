#!/usr/bin/env bash
# Certbot / acme.sh post-renewal deploy hook for Athenaeum production Nginx.
#
# Usage with Certbot:
#   certbot renew --deploy-hook \
#     "COMPOSE_PROJECT=athenaeum-prod ENV_FILE=/secure/athenaeum.env TLS_DIRECTORY=/secure/tls /path/to/repo/scripts/renew_tls.sh"

set -euo pipefail

COMPOSE_PROJECT="${COMPOSE_PROJECT:-athenaeum-prod}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.production.yaml}"
ENV_FILE="${ENV_FILE:?Set ENV_FILE to the protected production env file path}"

if [[ -n "${RENEWED_LINEAGE:-}" ]]; then
  TLS_DIRECTORY="${TLS_DIRECTORY:?Set TLS_DIRECTORY when copying renewed certificates}"
  install -m 0644 "${RENEWED_LINEAGE}/fullchain.pem" "${TLS_DIRECTORY}/fullchain.pem"
  install -m 0600 "${RENEWED_LINEAGE}/privkey.pem" "${TLS_DIRECTORY}/privkey.pem"
fi

compose() {
  docker compose -p "$COMPOSE_PROJECT" --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

echo "[tls-renew] Validating Nginx configuration..."
compose exec -T frontend nginx -t

echo "[tls-renew] Reloading Nginx to serve renewed certificate..."
compose exec -T frontend nginx -s reload

echo "[tls-renew] Certificate reload complete."
