# Deployment and operations

For Cloudflare, use the [Cloudflare deployment guide](CLOUDFLARE.md). The following instructions cover the standalone server.

CrewX is prepared for a single-organisation deployment with Express serving the built React app on the same origin. No public service has been created. Start with one application replica and a private PostgreSQL database.

## Railway service setup

Use the repository-root `Dockerfile`. Set these values in the service configuration:

| Setting            | Value                                            |
| ------------------ | ------------------------------------------------ |
| Build context      | Repository root                                  |
| Dockerfile         | `Dockerfile`                                     |
| Pre-deploy command | `npm run db:migrate`                             |
| Start command      | `npm start` (also the image default)             |
| Healthcheck        | `/api/health`                                    |
| Application port   | Railway's injected `PORT`; local default is 4310 |
| Initial replicas   | 1                                                |

There is intentionally no legacy `railway.json`: Railway's current documentation marks that format deprecated and directs new projects to Infrastructure as Code or service settings. If configuration must be managed as code, describe the final project using the current IaC workflow after the service/database names and environment are chosen. [Railway IaC documentation](https://docs.railway.com/infrastructure-as-code).

The Docker runtime includes the Prisma migration CLI. It runs as the `node` user and serves both API and frontend. Docker itself was unavailable during implementation, so build and smoke-test the image before deploying it publicly.

## Environment

Set secrets in the deployment platform's private environment settings, not in committed files or command history.

| Variable              | Purpose                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `NODE_ENV=production` | Secure cookies, production security headers, bind on all interfaces, SMTP requirement                              |
| `DATABASE_URL`        | PostgreSQL connection string; use the provider's private connection and TLS options appropriate to that connection |
| `JWT_SECRET`          | Unique random secret of at least 32 characters; rotating it logs out all users                                     |
| `WEB_ORIGIN`          | Exact public HTTPS origin, with no trailing slash, e.g. `https://crew.example.org`                                 |
| `SMTP_URL`            | Authenticated SMTP transport for password reset emails; production refuses to start without it                     |
| `MAIL_FROM`           | Sender approved by the email provider                                                                              |
| `PORT`                | Injected by hosting; do not hard-code the local development port on the platform                                   |
| `REDIS_URL`           | Optional on one replica; required for cross-replica Socket.IO delivery if replicas are added                       |

The HTTP application expects one trusted reverse proxy and uses HttpOnly, Secure, SameSite=Lax session cookies in production. Serve the frontend and API at the same HTTPS origin. Configure HTTPS at the hosting edge and verify secure cookie behaviour and reset URLs before inviting real users.

## Upgrading to three roles

Run the database migrations before starting the updated API. Former HR accounts with a linked employee become Employees with that employee’s departments. Unlinked accounts are disabled until a System Admin assigns access. Former HR sessions expire during the upgrade.

## First System Admin

Use a new empty production database. Run migrations first, then execute the one-time command in the application runtime with private environment variables:

```text
ADMIN_EMAIL=<administrator's email>
ADMIN_NAME=<administrator's display name>
ADMIN_PASSWORD=<unique password of at least 12 characters>
ORGANISATION_NAME=<organisation name>
ORGANISATION_TIMEZONE=Asia/Colombo
```

```sh
npm run admin:create
```

The command refuses to run if any user already exists. Remove the bootstrap password variable after success. Do not run the synthetic demo seed in production; it is explicitly disabled there.

The System Admin can then create departments, accounts, employee records, skills, membership, and initial availability requests. Approve availability before generating shifts. Configure shift templates and organisation rules before the first publication. The timezone becomes fixed once rosters exist, avoiding reinterpretation of existing local schedules.

## Backups and recovery

`npm run backup` uses PostgreSQL's custom dump format and writes files with owner-only permissions. It requires Node, `dotenv`, and PostgreSQL client tools compatible with the server. `BACKUP_DIR` defaults to `.local/backups`; use a persistent mounted directory for hosted runs. The backup script uses database credentials through child-process environment variables rather than printing them.

A separate scheduled service can use `Dockerfile.backup`, the same private `DATABASE_URL`, and a volume at `/backups`. Its default command creates one backup and exits. For example, `0 20 * * *` runs daily at approximately 01:30 Asia/Colombo on the following local calendar day. Railway cron uses UTC and requires each task to exit; execution is not guaranteed to the exact minute. [Railway cron documentation](https://docs.railway.com/cron-jobs).

This schedule has not been activated. Configure backup retention, disk-capacity alerts, and an encrypted off-host copy or managed database backup as part of hosting. A file on the same service's volume is not sufficient protection against loss of that service or account.

Run `npm run test:restore` from an operator environment with matching PostgreSQL tools and permission to create/drop a disposable database. It backs up the configured database, restores into a uniquely named database, compares key record counts, and drops only that disposable target. It never restores over the live database. The local check passed; repeat periodically against the hosted backup source.

For an actual recovery, restore a selected backup into a **new** database, verify schema and application behaviour, then explicitly change the application's connection to the recovered database. Preserve the previous database until the recovery has been accepted. Choose and document retention, acceptable data-loss window, and recovery-time targets with the organisation.

## Health, metrics, and scaling

- Probe `GET /api/health` from an external uptime monitor. It checks database connectivity and returns 503 on failure. Configure alert recipients and agreed business hours before tracking the proposal's 99% target.
- Collect stdout/stderr. Generation logs include engine duration and gap count; errors include timestamps. Avoid logging request bodies or authentication credentials at the proxy.
- `GET /api/v1/metrics` requires an administrator session. It exposes process request/error counters, generation p95 for up to 100 samples, and pending outbox count. Counters reset on restart and are not an organisation-wide monitoring database.
- Track HTTP latency/error rate, generation latency, database connections, undelivered notifications, disk space, and time since the last successful backup. Investigate a growing outbox or a missing daily backup.
- Before adding replicas, configure Redis for Socket.IO and verify routing/session affinity when HTTP long-polling is used. Socket.IO documents the adapter and sticky-session requirements for multiple servers. [Socket.IO multi-node guidance](https://socket.io/docs/v4/using-multiple-nodes/).
- The database is the session authority, and scheduling mutations use a transaction-scoped advisory lock across processes. This preserves consistency but serialises writes. The current login limiter is process-local; use a shared rate-limit store or an edge limiter before running multiple public replicas.

The local 100-user performance result is documented in [VERIFICATION.md](VERIFICATION.md). Repeat it on the selected hosting resources. No hosted uptime, disaster-recovery time, or multi-replica performance claim has been made.

## Release checks

Run type checks, rules tests, integration tests, and the production build before release. Build both Docker images and verify the web image's health and static assets. Execute browser acceptance on desktop and mobile, test a real reset email and notification reconnect, and verify a hosted backup restore. The CI workflow covers local application checks; it does not publish or configure paid services.
