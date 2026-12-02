# Athenaeum production deployment

Use Docker Engine with Compose v2 on one host. Run the standalone `compose.production.yaml` from a checkout of the release. Keep the same Compose project name across releases so PostgreSQL uses the same volume. Development uses `compose.yaml` and isolated staging uses `compose.staging.yaml`.

## Host configuration

Point two distinct DNS hostnames at the host. Allow inbound TCP 443. The member frontend's Nginx terminates TLS and serves both sites. Member requests use the member origin's API. The public origin proxies to the public site's Nginx, which exposes only read-only catalog endpoints. Foreign browser origins are rejected. Spring receives forwarding information reconstructed at the HTTPS listener. Deploy this listener directly at the network boundary for accurate client-IP rate limiting.

Provision a renewable certificate covering **both** hostnames. Place the certificate chain and private key in a dedicated directory as `fullchain.pem` and `privkey.pem`. Mount the actual files or ensure symlink targets are inside the mounted directory. Limit private-key access to the deployment administrator and Nginx. After renewal, run `prod exec frontend nginx -t && prod exec frontend nginx -s reload`.

Create a private env file outside Git (mode 0600). Use the production section of `.env.example` as a field reference. Supply:

| Variable | Value |
| --- | --- |
| MEMBER_HOST, PUBLIC_HOST | Distinct, fully qualified DNS names, without scheme, port or path. Both apps run at their origin root. |
| TLS_DIRECTORY | Absolute path to the certificate directory. |
| LIBRARY_DB_PASSWORD | Fresh random value, e.g. output of `openssl rand -hex 32`. The database requires at least 32 characters at startup. Retain the original value for an existing volume. |
| LIBRARY_JWT_SECRET_BASE64 | Output of `openssl rand -base64 32`. Keep this signing key stable across restarts. |
| LIBRARY_EMAIL_FROM | Provider-verified sender address. |
| SPRING_MAIL_HOST, SPRING_MAIL_USERNAME, SPRING_MAIL_PASSWORD | Provider's authenticated STARTTLS submission settings. |
| SPRING_MAIL_PORT | Provider port, default 587. |
| HTTPS_PORT, HTTPS_BIND_ADDRESS | Default 443 on all interfaces. For isolated tests set a free high port and 127.0.0.1. |

The production manifest sets the Spring profile and builds the member URL into the public site from MEMBER_HOST and HTTPS_PORT. Rebuild for a hostname or port change. The API uses this same URL for verification email. A fresh database has no development accounts. Existing verified accounts retain their roles after a database restore. Plan the first authorized staff account with your database administrator.

## First start and release checks

From the release checkout, define this shell function, substituting your protected env-file path:

```sh
prod() { docker compose -p athenaeum-prod --env-file /secure/athenaeum.env -f compose.production.yaml "$@"; }
prod config --quiet
prod build
prod up -d --no-build --wait
prod ps
prod exec frontend nginx -t
prod exec api curl -fsS http://localhost:8080/actuator/health/readiness
```

Flyway runs on API startup. Only the frontend HTTPS listener publishes a port. Database, API and public-site HTTP are private to Compose. Verify both hostnames with a normal TLS-validating browser. Browse Discover, open a book, follow its member link, sign in with a designated reader, confirm checkout and check My Bookshelf. A checkout changes inventory. Use a designated copy and arrange its return. Verify SMTP delivery separately with an approved recipient.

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
docker image save athenaeum-prod-api athenaeum-prod-frontend athenaeum-prod-public-website postgres:17-alpine | gzip > "$backup/images.tar.gz"
```

Check command exit codes, the archive contents and the backup before proceeding. Rehearse a restore on an isolated database. From the new checkout, run the first-start commands with the **same project name**. If the new release fails before applying migrations, stop the application services, return to the saved checkout and environment, load the saved images, then run `prod up -d --no-build --pull never --wait`.

If a migration changed the schema, restore the matching backup before starting old application images. The example below retains the failed database under a separate name. Choose an unused recovery name and ensure enough free disk space. Writes after the backup require reconciliation.

```sh
prod stop frontend public-website api
# Return to the previous checkout and protected environment before continuing.
gzip -dc "$backup/images.tar.gz" | docker image load
prod exec -T db psql -v ON_ERROR_STOP=1 -U library_user -d postgres \
  -c 'ALTER DATABASE library_db RENAME TO library_db_failed_release' \
  -c 'CREATE DATABASE library_db OWNER library_user'
prod exec -T db pg_restore --exit-on-error --single-transaction --no-owner \
  -U library_user -d library_db < "$backup/library.dump"
prod up -d --no-build --pull never --wait
prod ps
```

Keep the PostgreSQL volume and the failed-release database until recovery is verified. A normal `prod down` retains the named volume. The `-v` option deletes it.
