# Athenaeum production deployment

Use Docker Engine with Compose v2 on one host. Run the standalone `compose.production.yaml` from a checkout of the release. Keep the same Compose project name across releases so PostgreSQL uses the same volume. Development uses `compose.yaml` and isolated staging uses `compose.staging.yaml`.

## Host configuration

Point two distinct DNS hostnames at the host. Allow inbound TCP 80 (for automatic HTTPS redirect) and 443. The member frontend's Nginx terminates TLS and serves both sites. Member requests use the member origin's API. The public origin proxies to the public site's Nginx, which exposes only read-only catalog endpoints. Foreign browser origins are rejected. Spring receives forwarding information reconstructed at the HTTPS listener. Deploy this listener directly at the network boundary for accurate client-IP rate limiting.

Provision a renewable certificate covering **both** hostnames. Place the certificate chain and private key in a dedicated directory as `fullchain.pem` and `privkey.pem`. Mount the actual files or ensure symlink targets are inside the mounted directory. Limit private-key access to the deployment administrator and Nginx. After renewal, run `prod exec frontend nginx -t && prod exec frontend nginx -s reload`.

Create a private env file outside Git (mode 0600). Use the production section of `.env.example` as a field reference. Supply:

| Variable | Value |
| --- | --- |
| MEMBER_HOST, PUBLIC_HOST | Distinct, fully qualified DNS names, without scheme, port or path. Both apps run at their origin root. |
| TLS_DIRECTORY | Absolute path to the certificate directory. |
| LIBRARY_DB_PASSWORD | Fresh random value, e.g. output of `openssl rand -hex 32`. The database requires at least 32 characters at startup. Retain the original value for an existing volume. |
| LIBRARY_JWT_SECRET_BASE64 | Output of `openssl rand -base64 32`. Keep this signing key stable across restarts. It also derives the encryption key for queued email. |
| LIBRARY_EMAIL_FROM | Provider-verified sender address. |
| SPRING_MAIL_HOST, SPRING_MAIL_USERNAME, SPRING_MAIL_PASSWORD | Provider's authenticated STARTTLS submission settings. |
| SPRING_MAIL_PORT | Provider port, default 587. |
| LIBRARY_LOGIN_ACCOUNT_LIMIT, LIBRARY_LOGIN_IP_LIMIT | Optional failed-login budgets per normalized email and per client address. Defaults are 5 and 30. Use positive integers. |
| LIBRARY_LOGIN_WINDOW_SECONDS | Optional fixed window, 1–3600 seconds. Default 300. |
| LIBRARY_PASSWORD_RESET_* | Optional password-reset rate limits (`ACCOUNT_LIMIT=5`, `IP_LIMIT=30`, `SUBMIT_IP_LIMIT=40`, `WINDOW_SECONDS=900`). |
| VITE_LIBRARY_* | Optional build-time public website metadata (`NAME`, `ADDRESS`, `HOURS`, `HOLIDAY_NOTICE`, `PHONE`, `EMAIL`) displayed on `/contact` and footer. |
| HTTP_PORT, HTTPS_PORT, HTTPS_BIND_ADDRESS | Default 80 and 443 on all interfaces. For isolated tests set free high ports and 127.0.0.1. |

The production manifest sets the Spring profile and builds the member URL into the public site from MEMBER_HOST and HTTPS_PORT. Rebuild for a hostname or port change. The API uses this same URL for verification email. A fresh database has no development accounts. Existing verified accounts retain their roles after a database restore. Use the first-administrator procedure below after startup.

Login returns 401 for invalid credentials and 429 when either budget is exhausted. An in-flight check reserves one place in each budget; successful authentication releases those places. A blocked retry leaves the expiry unchanged. All API replicas must use the same database, JWT signing key and limit settings. Flyway V13 creates the counter table automatically. Counters use two pools of 65,536 keyed buckets. Identifiers sharing a bucket can temporarily share a limit. Size the IP budget for users behind a shared library network. The API uses the request address supplied by the trusted HTTPS listener; keep the API port private.

Login sets a same-origin HttpOnly refresh cookie; access tokens remain in browser memory. Keep the member site's `/api` cookie forwarding enabled at the HTTPS listener. Flyway V16 stores hashed refresh tokens. Flyway V15 stores encrypted pending email so SMTP outages do not block registration or notification requests. The worker retries temporary delivery failures; expired verification and reset messages are discarded. Retain the JWT secret when restoring a database with pending email, or those messages cannot be decrypted. Verify the SMTP provider and monitor delivery errors after release.

## First start and release checks

From the release checkout, define this shell function, substituting your protected env-file path:

```sh
prod() { docker compose -p athenaeum-prod --env-file /secure/athenaeum.env -f compose.production.yaml "$@"; }
prod config --quiet
prod build
prod up -d --no-build --wait
prod ps
prod exec frontend nginx -t
prod exec api curl -fsS http://localhost:8081/actuator/health/readiness
```

### Observability & automated host scripts

- **Structured logs & request correlation:** Production emits ECS JSON logs (`logging.structured.format.console=ecs`) with an `X-Request-Id` header and MDC `requestId` field on every HTTP request, capped with `json-file` log rotation (`10m` × 5 files per container) and container memory/CPU limits.
- **Internal-only health & Prometheus metrics:** Actuator serves `/actuator/health/readiness` and `/actuator/prometheus` exclusively on internal container port `8081` (blocked at public Nginx). Scrape metrics internally over the private Compose network or host monitoring agent, and alert on readiness probe failures, HTTP 5xx spikes, disk usage >80%, and TLS expiry <14 days.
- **Automated backups (`scripts/backup_db.sh`):** Schedule daily via host cron or systemd timer (`ENV_FILE=/secure/athenaeum.env BACKUP_DIR=/secure/backups ./scripts/backup_db.sh`). Supports optional `age`/`gpg` encryption (`AGE_RECIPIENT`/`GPG_RECIPIENT`), off-host upload (`S3_URI`/`RCLONE_REMOTE`), SHA-256 checksums, and local retention cleanup (`RETENTION_DAYS=14`).
- **Automated restore drills (`scripts/restore_drill.sh`):** Schedule monthly (`./scripts/restore_drill.sh /secure/backups/latest.dump[.age]`) to verify checksums, restore into a disposable network-isolated PostgreSQL 17 container, validate Flyway migration history and table counts, and clean up automatically.
- **TLS renewal hook (`scripts/renew_tls.sh`):** Configure Certbot (`certbot renew --deploy-hook ...`) or `acme.sh` to install renewed certificates with `0600` private-key permissions and run `nginx -t && nginx -s reload`.

Flyway runs on API startup. Only the frontend HTTPS listener publishes a port. Database, API and public-site HTTP are private to Compose. Verify both hostnames with a normal TLS-validating browser. Browse Discover, open a book, follow its member link, sign in with a designated reader, confirm checkout and check My Bookshelf. A checkout changes inventory. Use a designated copy and arrange its return. Verify SMTP delivery separately with an approved recipient.

Before enabling public access to an upgraded database, have library staff reconcile historical account-to-member links against independent membership records and resolve disputed links. The registration migration preserves existing links. It cannot establish who originally controlled an email address. See the [registration release report](P0_STEP_01_REGISTRATION_SECURITY_REPORT.md).

## First administrator and account recovery

The production API uses BCrypt and starts with zero accounts on a fresh volume. Only the `local` Spring profile runs the administrator bootstrap. Public registration creates members. Even a signed-in administrator cannot create or promote another ADMIN through `/api/admin/users`. For a new installation, an authorized database operator creates the first account after Flyway has finished. An existing installation can recover an approved administrator from its backup.

Verify the operator's authorization, the named person's identity, the target project and the database backup before making a change. Use an independent account for each person. If another administrator can sign in, use the existing account-management password reset and, if authorized, enable the intended account. For loss of the sole administrator, use the database procedure below. Record the approval, account ID and time in the incident log. Keep passwords, hashes and tokens out of the log.

Use Bash on the protected deployment host with the `prod` function above and Apache `htpasswd` installed. Disable shell tracing. Choose a fresh password-manager-generated password of 20–72 ASCII characters. The command prompts twice with input hidden. Only the BCrypt hash enters PostgreSQL. Run **one** operation, then verify sign-in over the member HTTPS origin.

```bash
admin_access() (
  set +x
  set -euo pipefail
  case "$1" in
    first)
      change="INSERT INTO app_users(email,password_hash,role,enabled)
              SELECT lower(trim(email)),hash,'ADMIN',true FROM admin_input
              WHERE NOT EXISTS (SELECT FROM app_users WHERE role='ADMIN');" ;;
    recover)
      change="UPDATE app_users u SET password_hash=i.hash, enabled=true,
                     token_version=gen_random_uuid()::text, row_version=u.row_version+1
              FROM admin_input i WHERE u.email=lower(trim(i.email)) AND u.role='ADMIN';" ;;
    *) return 2 ;;
  esac
  read -r -p 'Approved administrator email: ' email
  htpasswd -nBC 12 "$email" | sed '/^$/d' |
    prod exec -T db psql -Xq --single-transaction -v ON_ERROR_STOP=1 -U library_user -d library_db \
      -c 'CREATE TEMP TABLE admin_input(email text NOT NULL, hash text NOT NULL CHECK (length(hash)=60))' \
      -c "COPY admin_input FROM STDIN WITH (DELIMITER ':')" \
      -c 'LOCK TABLE app_users IN SHARE ROW EXCLUSIVE MODE' \
      -c "DO \$body\$ BEGIN $change IF NOT FOUND THEN
          RAISE EXCEPTION 'No eligible administrator. Verify the operation and account.';
          END IF; END \$body\$;"
)
# On a fresh installation: admin_access first
# For an approved reset of an existing administrator: admin_access recover
```

First provisioning refuses to replace an existing account or proceed if any ADMIN already exists, including a disabled one. Recovery targets the exact existing administrator, enables it, and revokes its previous sessions. Confirm that the new password opens the admin account list, then close the recovery session. If the administrator row is missing, inspect a separate restored backup and reconcile the identity before authorizing further writes.

## Backup storage and recovery checks

For routine backups, PostgreSQL 17's `pg_dump -Fc` takes a consistent online snapshot. For a release rollback point, quiesce writers first as shown below. Choose the frequency and retention from the amount of data the library can afford to lose. A logical dump recovers to its snapshot time. It includes password hashes and private reader data. Store archives on encrypted storage, restrict access to backup operators, and keep a separately protected off-host copy. Keep deployment secrets in the secret store. The archive covers the application database; Compose provisions the database owner on a fresh volume.

On the Linux deployment host, write a checksum alongside each completed dump and verify it after transfer. Protect the checksum with the archive. Retain the release revision and matching images for application compatibility.

## Upgrade, backup and rollback

Before upgrading, save the previous release checkout, protected env file, certificate configuration and application images. Select a private backup directory outside Git with ample disk space. Stop writes before the dump and keep the service in maintenance until the release is accepted.

```sh
# Run in Bash; stop if any backup step fails.
set -euo pipefail
umask 077
backup=$(mktemp -d /secure/athenaeum-backup.XXXXXXXX)
git rev-parse HEAD > "$backup/revision"
prod stop frontend public-website api
prod exec -T db pg_dump -U library_user -d library_db -Fc > "$backup/library.dump"
prod exec -T db pg_restore --list < "$backup/library.dump" > "$backup/contents"
(cd "$backup" && sha256sum library.dump > library.dump.sha256)
docker image save athenaeum-prod-api athenaeum-prod-frontend athenaeum-prod-public-website postgres:17-alpine | gzip > "$backup/images.tar.gz"
```

Check command exit codes, the archive contents and the backup before proceeding. Rehearse a restore on an isolated database. From the new checkout, run the first-start commands with the **same project name**. If the new release fails before applying migrations, stop the application services, return to the saved checkout and environment, load the saved images, then run `prod up -d --no-build --pull never --wait`.

If the schema changed, restore the pre-upgrade backup on a **separate** project and volume. Keep the original database intact for reconciliation. For a drill, use a dedicated Docker host or the isolated network settings below. Use the checkout matching the recorded revision. Create a private drill env file with independent database and JWT secrets, test hostnames and dummy SMTP settings. Both database and API stay on internal networks. Only start these two services.

```bash
set -euo pipefail
(cd "$backup" && sha256sum -c library.dump.sha256)
drill_project="athenaeum-restore-$(openssl rand -hex 8)"
cat > "$backup/drill.yaml" <<'YAML'
networks:
  web:
    internal: true
services:
  api:
    environment:
      APP_HOLD_EXPIRY_CRON: "-"
      APP_DUE_REMINDERS_CRON: "-"
      LIBRARY_EMAIL_ENABLED: "false"
YAML
drill() { docker compose -p "$drill_project" --env-file /secure/drill.env \
  -f compose.production.yaml -f "$backup/drill.yaml" "$@"; }
drill config --quiet
drill up -d --wait db
test "$(drill exec -T db psql -XAt -U library_user -d library_db \
  -c "SELECT count(*) FROM pg_tables WHERE schemaname='public'")" = 0
drill exec -T db pg_restore --exit-on-error --single-transaction --no-owner \
  -U library_user -d library_db < "$backup/library.dump"
drill up -d --build --wait api
drill exec -T api curl -fsS http://localhost:8081/actuator/health/readiness
drill logs api | grep -E 'Successfully validated|No migration necessary'
```

Compare the following report against the quiesced source snapshot. Run it as shown on the restore and substitute `prod` for `drill` to record the source at backup time. Fines live on loan records. Check the actual copy, member, hold and account links for selected records as well as the totals. Verify authorized login and role boundaries before any cutover.

```sh
drill exec -T db psql -X -v ON_ERROR_STOP=1 -U library_user -d library_db <<'SQL'
SELECT (SELECT count(*) FROM app_users) AS accounts,
       (SELECT count(*) FROM members) AS members,
       (SELECT count(*) FROM books) AS books,
       (SELECT count(*) FROM book_copies) AS copies,
       (SELECT count(*) FROM loans) AS loans,
       (SELECT count(*) FROM holds) AS holds;
SELECT fine_status, count(*), sum(fine_amount) FROM loans GROUP BY fine_status ORDER BY fine_status;
SELECT version, checksum, success FROM flyway_schema_history ORDER BY installed_rank;
SQL
```

For a genuine rollback, obtain approval for the recovery point, reconcile later writes, and switch traffic only after verifying the previous release against the separately restored database. Keep the original volume and archive until recovery is signed off. Remove only a positively identified disposable drill project after verification.

### Isolated verification on 2026-12-02

The production profile ignored supplied local bootstrap credentials and started with zero users. Operator provisioning created one administrator. A second first-admin attempt failed. Administrator login and account creation succeeded, while librarian and member access to the admin list returned 403. The API rejected ADMIN creation, role promotion, administrator self-disable and demotion. Operator recovery allowed the replacement password and invalidated both the old password and the previous bearer token. The concurrent mutual-disable integration test left exactly one administrator enabled.

Two independent PostgreSQL 17 volumes were used for the dump and restore. Every column matched for four accounts, two members, one book, one copy, two loans, one hold and all twelve Flyway history rows. The restored API accepted administrator login and returned the active loan, hold and one unpaid fine of 3.00. Flyway validated twelve migrations and applied none.
