# Deploy the full CrewX application on Cloudflare

For the browser-only demo, follow the [README](../README.md#deploy-the-demo-on-cloudflare). The steps below apply only to the database-backed application.

Use a [Workers Paid account with Containers](https://developers.cloudflare.com/containers/platform/pricing/), Node 24, Docker with a running Linux engine, a managed PostgreSQL database and an SMTP provider. The database and mail server must be reachable from Cloudflare. Use TLS for both. Container usage and external services can incur charges.

[Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/) serves the built React app and handles deep links. The Worker sends `/api` and `/socket.io` traffic to one [Durable Object-managed container](https://developers.cloudflare.com/containers/get-started/). A single instance keeps Socket.IO polling and upgrades together. PostgreSQL holds the application data. The container can stop after ten minutes of inactivity, so the first API request may take longer. Frequent health probes can keep it running.

## Check a clean checkout

Run from the repository root.

```sh
npm ci
npm run db:generate
npm run typecheck
npm test
npm run cf:check:production
docker build -f Dockerfile.cloudflare -t crewx-api:test .
```

The check packages the Worker and frontend without uploading or building an image. The last command verifies the Linux image separately. CI also starts the image and checks database connectivity.

## Prepare production

1. Choose the Worker name in `wrangler.production.jsonc` and confirm the account’s workers.dev subdomain. Use the resulting HTTPS origin for the first deployment. For custom domains configure the route and update the origin together.
2. Create an empty production database and enable backups. From a trusted operator environment, set `DATABASE_URL` explicitly to the production migration URL and run `npm run db:migrate`. Confirm the target database first. For an existing installation, back up before migration and review the [role conversion](DEPLOYMENT.md#upgrading-to-three-roles).
3. For a new database only, set `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12 or more characters), `ORGANISATION_NAME` and `ORGANISATION_TIMEZONE` in that environment. Run `npm run admin:create`, then clear the bootstrap credentials. Keep demo seeds and the local development database out of production.
4. Create a private, ignored `.cloudflare-secrets.json` file with exactly these five keys. Replace every sample value. Keep bootstrap credentials separate.

```json
{
  "WEB_ORIGIN": "https://crewx.YOUR-SUBDOMAIN.workers.dev",
  "DATABASE_URL": "postgresql://USER:PASSWORD@HOST:5432/DB?sslmode=require&connection_limit=5",
  "JWT_SECRET": "REPLACE_WITH_RANDOM_SECRET",
  "SMTP_URL": "smtps://USER:PASSWORD@HOST:465",
  "MAIL_FROM": "CrewX <no-reply@example.org>"
}
```

Generate the signing secret using `openssl rand -hex 48`. URL-encode credentials, follow the database provider’s TLS settings, and use an approved sender. The origin must exactly match the browser origin with no trailing slash. Use a private file with owner-only permissions. See [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

## Release and verify

```sh
npx wrangler login
npx wrangler whoami
npm run cf:deploy:production -- --secrets-file .cloudflare-secrets.json
```

Confirm the intended account before deploying. The release command builds the frontend and deploys the Worker and container. Keep migrations separate from container startup. For later releases run pending migrations and repeat the release command. Remove the temporary secrets file after securely storing the credentials.

Verify `/api/health` returns JSON with status `ok`. Open `/schedule` directly, sign in with the new System Admin, and check the live connection. Create a department and test each role, roster publication, a leave decision and email delivery to a controlled inbox. Verify that cached assets update on release and authenticated API responses have `Cache-Control: private, no-store`. Monitor [backups and operations](DEPLOYMENT.md#backups-and-recovery). If a release fails, redeploy the previous compatible version and review migration compatibility before changing database versions.
