# CrewX

A working, single-organisation crew scheduling prototype with a charcoal-and-amber interface, three user roles, and a PostgreSQL-backed scheduling engine.

## Deploy the demo on Cloudflare

The default Cloudflare project is a static, browser-only demonstration. It needs no database, application server, email, secrets or Docker. The original backend is available separately.

1. In [Cloudflare Workers & Pages](https://dash.cloudflare.com/), select **Create application** and import the GitHub repository as a Worker.
2. Use the repository root and the following [Git build settings](https://developers.cloudflare.com/workers/ci-cd/builds/).

| Setting | Value |
| --- | --- |
| Worker name | `crewx-demo` |
| Production branch | `main` |
| Build command | `npm run build:demo` |
| Deploy command | `npx wrangler deploy` |
| Node version | `24` |

3. Deploy and open the workers.dev URL. Choose Employee, submit a leave request, switch to Manager to approve it, then return to Employee to check the result. System Admin can demonstrate account management and settings.

Use synthetic data only. The demo has no authentication. Changes stay in session storage in the same browser tab, including across reloads and role switches. Choose **Switch role → Reset demo** to restore the sample data. It does not send email or sync across devices.

To preview locally, use Node 24, run `npm ci` on a fresh checkout, then run `npm run build:demo` and `npm run preview:demo`. Open http://127.0.0.1:4173. The static output is `frontend/dist-demo`. Run `npm run cf:check` to verify packaging without uploading.

## Full application

See the [full Cloudflare deployment guide](docs/CLOUDFLARE.md) for the separate API container and production configuration.

## Run the full application locally

Use Node.js 24 and PostgreSQL 18. The project includes a local Node 24 runtime for npm scripts, but using Node 24 for installation is recommended too.

```sh
npm install
npm run setup
npm run dev
```

Open **http://localhost:5310** or **http://127.0.0.1:5310**. Development accepts both loopback hostnames on the configured web port; production accepts only `WEB_ORIGIN`. The API listens on **127.0.0.1:4310**. The local database uses **127.0.0.1:55432**, separate from the default PostgreSQL port.

`setup` creates a private `.env` with a random JWT secret, starts a project-owned database under `.local/postgres`, applies migrations, and seeds synthetic data. It does not overwrite an existing `.env` or existing employee/account data. PostgreSQL's `initdb`, `pg_ctl`, `psql`, and `createdb` must be on your PATH.

The current workspace is already installed, migrated, and seeded. To resume it later, run `npm run db:local` followed by `npm run dev`.

### Demo accounts

All three accounts use **`CrewX-demo-2026!`**. These accounts contain synthetic data only.

| Role          | Email                 |
| ------------- | --------------------- |
| Manager       | `manager@crewx.demo`  |
| System Admin  | `admin@crewx.demo`    |
| Employee      | `employee@crewx.demo` |

The seed creates 80 employees, four departments, a published current week, a draft following week, leave requests, an availability request, notifications, and shift templates. Some positions are intentionally unfilled to demonstrate review and publication. Seeding is disabled in production.

### Existing database or Docker

For an existing database, create `.env` from `.env.example`, set `DATABASE_URL` and a unique JWT secret, then run:

```sh
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

Alternatively, `docker compose up -d database` supplies PostgreSQL 18 on port 55432. Use that instead of `db:local`; do not run both on the same port. Docker is optional and was not available for container-build verification in the implementation environment.

## What is implemented

- JWT authentication with database sessions, role/department checks, profile editing, password changes, and single-use password reset links.
- Employee records, skills, department membership, availability patterns, date exceptions, and archival deactivation.
- Day/week/month roster generation, calendar/table views, manual edits, drag-to-propose moves, locked assignments, validation, and draft/published revisions.
- Leave and availability requests, impact previews, approval/rejection/cancellation, persistent history, and targeted replacement suggestions.
- A persistent notification inbox with authenticated Socket.IO updates and reconnect recovery.
- Dashboards and reports for coverage, scheduled hours, and leave usage by person, department, and type, including CSV exports.
- Shift templates, organisation rules, System Admin account management, audit records, health/metrics endpoints, and backup/restore utilities.

Employee users only see their own information. Managers are limited to their assigned departments. System Admins have organisation-wide access and manage employee records, user accounts and organisation rules. Nobody can approve their own request.

## Try the main workflow

1. Sign in as manager and open Schedule. The default view is next week's working roster.
2. Review or generate the draft. Open a shift to inspect candidates, change assignments, or lock someone in place.
3. Choose **Review & publish**. Hard conflicts block publication; coverage shortages require a recorded acknowledgement.
4. Sign in as employee to see the published roster and notifications. Draft assignments remain hidden.
5. Submit leave covering a future assigned shift. Sign in as a Manager or System Admin, review its impact, and approve it.
6. The invalid live assignment is removed and its owner notified. Replacement suggestions remain in a draft until a manager publishes them. Unrelated positions stay unchanged.

For a new employee, a System Admin first creates the record and submits initial availability through Requests; an authorised approver approves it. A System Admin creates the linked login under Settings → User accounts. Unconfigured availability makes the person ineligible for assignment.

## Scheduling policy

The engine is deterministic and rules-based. It fills the most constrained positions first, scores eligible people by contracted-hours balance and night/weekend distribution, and attempts bounded moves to improve coverage. It does not promise a globally optimal result or prove an incomplete roster is mathematically infeasible.

Hard rules cover active status, department membership, required skills, approved availability, approved leave, overlapping/duplicate shifts, maximum weekly hours, minimum rest, and consecutive shift-start days. Weekly hours are split at local week boundaries. Unpaid break minutes reduce planned hours, but not the shift's occupied interval or rest requirements. Skills use exact, case-sensitive names.

Availability is stored as versioned local-time patterns with an effective date. Positive date exceptions replace that day's recurring windows; negative exceptions remove unavailable intervals. Split overnight availability across two days. Scheduling supports overnight shifts and daylight-saving transitions; shifts are limited to 24 elapsed hours.

Started shifts cannot be edited, deleted, newly assigned, or changed by publishing an old draft. Historical records are retained. Approved leave or other eligibility changes can remove invalid ongoing/future assignments, with an audit entry. Their replacements are only proposed for future shifts.

Sample rules are 40 maximum hours per week, 12 hours of rest, and six consecutive shift-start days. They are demonstration policies, not statutory compliance presets. The initial timezone is `Asia/Colombo`; it is fixed once rosters exist. Weeks start Monday.

## Verification

```sh
npm run typecheck
npm test
npm run test:integration
npm run test:load
npm run test:restore
npm run build
npm run test:production
```

Integration, load, and browser tests create uniquely named disposable databases, start a separate API process, and remove those databases afterwards. The database role must be able to create/drop these test databases. They do not change the demo workspace. Restore verification reads a backup of the configured database and restores it into a disposable database.

For browser checks on a machine with Chromium available:

```sh
npx playwright install chromium
npm run test:browser
```

The browser command builds the app and runs it on port 4314 with fresh synthetic data; no development server is needed. It covers desktop/mobile navigation, all three roles, day/week/month and table roster views, keyboard dialog dismissal, request-impact screens, and System Admin settings. It also submits the complete generate → edit → publish → request leave → approve → republish workflow, checking draft privacy, notifications, replacement visibility, and preservation of unrelated shifts and gaps. **All twelve Chromium cases passed on 12 December 2026**, and the workflow screenshots were inspected. Screenshots and failure traces go to `test-results/browser`; the HTML report is in `playwright-report`. Safari, Firefox, and physical mobile devices remain unverified.

To keep the browser runtime inside the project, use `PLAYWRIGHT_BROWSERS_PATH="$PWD/.local/browsers"` before both the install and test commands. The current workspace's Chromium runtime is installed there.

See [verification results](docs/VERIFICATION.md), [requirement coverage](docs/REQUIREMENTS.md), [API reference](docs/API.md), and [deployment instructions](docs/DEPLOYMENT.md).

## Project structure

```text
frontend/               React, Vite, Tailwind, role-specific screens
backend/src/           Express routes, permissions, scheduling, notifications
database/prisma/        PostgreSQL schema, migration, synthetic seed
backend/shared/        Validation schemas and scheduling contracts
backend/tests/          Rules, API integration, load, and production checks
frontend/tests/         Browser checks and disposable-database setup
database/scripts/       Setup, backup, and restore verification
backend/scripts/        First System Admin setup
```

`npm run format` applies the repository's Prettier configuration. CI is configured to run type checks, scheduling tests, API integration tests, the production build, the compiled-server smoke test, and desktop/mobile Chromium checks, retaining browser reports as artifacts.

## Boundaries

This release is a prototype for one organisation. Payroll, actual attendance, employee shift exchanges, SMS, native mobile apps, multi-organisation tenancy, and demand forecasting are deferred. Public hosting, live SMTP delivery, hosted backups, and production uptime monitoring require deployment configuration and have not been activated.
