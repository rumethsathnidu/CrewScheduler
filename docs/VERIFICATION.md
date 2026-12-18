# Verification record

Initial verification was recorded on 6 December 2026 on macOS arm64 with Node 24.23.0 and a project-owned PostgreSQL 18 instance. TypeScript, all 16 scheduling rules tests, the production build, and browser acceptance were verified again on 12 December 2026. The expanded browser spec also passed a standalone strict TypeScript check. Other results below retain their original dates. All employee records are synthetic. The local tests do not establish production uptime or universal browser compatibility.

## Executed checks

| Check                       | Result                                                                                                                                                                              |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript                  | All three workspaces passed `npm run typecheck`.                                                                                                                                    |
| Scheduling rules            | 16 scheduling tests and six origin-policy tests passed with `npm test`.                                                                                                                                                    |
| API integration             | 16 workflow groups passed with `npm run test:integration`.                                                                                                                          |
| Production build            | Shared package, API, and web compilation passed with `npm run build`.                                                                                                               |
| Production smoke            | Compiled startup, database health, SPA deep links, JS/CSS assets, production CSP, JSON API 404, and Secure/HttpOnly/SameSite session cookies passed with `npm run test:production`. |
| Concurrent workload         | Passed with 100 authenticated users and 100 Socket.IO connections; details below.                                                                                                   |
| Backup and restore          | Custom-format backup restored into a disposable database and key record counts matched.                                                                                             |
| Chromium browser acceptance | Twelve cases passed on 12 December 2026 at 1440 × 1000 desktop and 390 × 844 emulated mobile viewports; complete write workflow screenshots inspected.                                 |

Rules checks cover active/department/skill eligibility, cross-department overlaps, duplicate/capacity constraints, overnight leave, approved availability versions and exceptions, adjacent-week rest, weekly hour splitting, consecutive shift-start days, breaks, fairness, locked assignments, repair, and daylight-saving spring/fall transitions.

API checks cover permission boundaries, CSRF, seeded generation, draft privacy, invalid manual assignments, concurrent stale writes, publication acknowledgement, personal roster privacy, targeted leave repair, unrelated-gap preservation, request decisions, availability approval, report reconciliation, employee/account/template setup, archival deactivation, audit/metrics endpoints, malformed input, live notifications, reconnect recovery, session revocation, and single-use password reset.

Integration, load, and browser checks use `backend/tests/harness.ts`: create a unique disposable database, apply migrations, seed data, start an isolated API process, and remove the process/database in cleanup. They do not modify the workspace's demo database.

## Browser result

On **12 December 2026**, all twelve cases passed in 37.7 seconds. The suite covers manager navigation (including the mobile menu), day/week/month and table roster views, employee access restrictions and leave-request preparation, HR impact review and access to decision controls, administrator rules/account screens, Escape dismissal, and page-width checks on the tested views. The original eight cases had passed on 8 December with screenshot inspection; the added workflow screenshots were inspected at both viewport sizes on 12 December.

The initial run exposed stale dates in the workspace's existing seed and an ambiguous decision-field test selector. Browser setup now seeds a fresh disposable database for each run, and the selector targets the decision combobox explicitly. Browser artifacts are stored beneath `test-results/browser` so Playwright cleanup preserves the separate load and restore results. CI is configured to execute the suite and retain reports; that hosted CI run has not been executed here.

The added desktop and mobile cases submit the complete generate → edit → publish → request → approve → republish sequence through browser controls. Each uses a separate future week in the disposable database. They generate 21 shifts, edit a shift name and an unrelated coverage requirement, acknowledge a vacancy, and publish. They verify that the employee cannot see the draft, can see the published assignment and notification, and retains the assignment while leave is pending.

The employee submits timed leave for the selected shift. A manager reviews the affected assignment and approves the request. Checks confirm live removal in the employee's already-open portal, the removal notification and approved request history, a replacement held in draft, and unchanged assignments and requirements on every unrelated shift, including the deliberate vacancy. The replacement logs in separately to confirm the assignment stays hidden until the manager republishes; the original employee still cannot see that assignment afterwards. Authenticated read-only API snapshots supplement the UI assertions; all workflow mutations use UI controls. No application-code fix was needed for that workflow. Physical-device and user acceptance remain to be performed.

### Local sign-in regression

A reported login failure at `http://127.0.0.1:5310/login` exposed a hostname mismatch: `.env` configured `WEB_ORIGIN=http://localhost:5310`, and the request-origin guard required an exact match. Development now accepts these two loopback hostnames on the configured HTTP port, using the same allowlist for API origin checks, CORS, and Socket.IO CORS. Production retains the exact configured origin. Six policy tests cover both aliases and rejected ports, schemes, unrelated hosts, and production aliases. Two browser cases verify numeric-loopback login and the live connection. The production smoke test verifies rejected origins and accepted configured-origin login. A direct check through the running Vite proxy on port 5310 returned HTTP 200 for employee login; the probe session was then logged out.

## Load result

Machine-local measurement at **09:20 Asia/Colombo on 6 December 2026**; raw output is generated in ignored `test-results/load.json`.

| Measurement                                 | Result   |
| ------------------------------------------- | -------- |
| Employees considered per generation         | 80       |
| Required positions per seven-day roster     | 252      |
| Distinct authenticated users                | 100      |
| Concurrent authenticated socket connections | 100      |
| Sequential generation requests during reads | 20       |
| Generation HTTP p95                         | 1,697 ms |
| Scheduling-engine p95                       | 1,199 ms |
| Mixed read requests                         | 980      |
| Read HTTP p95                               | 1,375 ms |
| Errors                                      | 0        |

Each user issued approximately one mixed API read every 1–1.3 seconds while roster generation ran. This meets the proposal's generation target for this defined local workload. It does not test 100 simultaneous generation writes, geographically distributed clients, slow mobile networks, or the future 250-employee target. The scheduling write lock deliberately limits concurrent mutation throughput to preserve consistency.

## Restore result

At **09:24 Asia/Colombo on 6 December 2026**, a 53,032-byte custom-format dump restored successfully. The restored counts matched 80 employees, eight rosters, 81 users, and one migration. Raw output is generated in ignored `test-results/restore.json`.

This check confirms that the migration/data dump is restorable and key counts match. It is not a full row-by-row comparison, recovery-time commitment, or test of a hosted disaster-recovery process. Run it against a quiet database to avoid record-count changes between backup and comparison.

## Checks not executed

- **Safari and Firefox:** not exercised. Chromium tests alone would not establish this coverage.
- **Docker images:** Docker was unavailable. Dockerfiles and Compose configuration are supplied, but image builds/startup need execution in a Docker-capable environment.
- **Live SMTP delivery, HTTPS edge, Redis with multiple API replicas, managed backups, and uptime monitoring:** not configured or verified against external services.
- **First administrator in a hosted empty database:** a guarded bootstrap command is provided; a hosted onboarding run remains to be performed.

## Browser acceptance procedure

With PostgreSQL available, install Chromium using `npx playwright install chromium`, then run `npm run test:browser`. The command builds the app, creates a disposable database, serves it on port 4314, and cleans up the database and API afterwards. Inspect screenshots in `test-results/browser` and the HTML report in `playwright-report`, not just the exit code. For this workspace's project-local runtime, prefix both commands with `PLAYWRIGHT_BROWSERS_PATH="$PWD/.local/browsers"`.

Additionally, review the application on physical desktop and mobile devices in Chrome, Firefox, and Safari: confirm readable roster text, no page-level horizontal overflow, keyboard focus and Escape dismissal, date/time entry, live notifications after reconnect, and error messages. Repeat the complete workflow on those browsers and devices; the automated Chromium suite already verifies it on desktop and emulated mobile viewports.

Repeat load checks on the actual hosting plan before claiming the same performance there. Set the organisation's business hours and measure the requested 99% availability target over a stated reporting window.
