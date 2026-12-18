# API reference

Base path: `/api/v1`. Requests and responses use JSON unless `format=csv` is requested. Timestamps use ISO 8601 UTC; date-only query fields are organisation-local `YYYY-MM-DD`. Interval ends are exclusive.

## Authentication and errors

`POST /auth/login` accepts `{email,password}`, sets an HttpOnly `crewx_session` cookie, and returns `{user,csrf}`. Send credentials with requests and include the returned token in `X-CSRF-Token` on every authenticated mutation. `GET /auth/me` restores the current user and token after reload. Tokens expire after eight hours; logout, account deactivation, account access changes, and password changes revoke database sessions. Production cookies require HTTPS.

Errors use `{error,details?}`: 400 invalid input, 401 missing/expired session, 403 forbidden action or CSRF failure, 404 missing record, 409 stale revision/duplicate/conflicting state, 422 scheduling-rule violation. A scheduling conflict includes `shiftId`, `employeeId`, `code`, and `message`.

## Endpoints

| Method             | Path                                                           | Purpose / access                                                                                                                              |
| ------------------ | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| POST               | `/auth/login`, `/auth/forgot-password`, `/auth/reset-password` | Public authentication flows, rate limited                                                                                                     |
| GET                | `/auth/me`                                                     | Current session                                                                                                                               |
| POST               | `/auth/logout`, `/auth/change-password`                        | Current account                                                                                                                               |
| PATCH              | `/auth/profile`                                                | Display name                                                                                                                                  |
| GET                | `/bootstrap`                                                   | Organisation, visible departments, server time                                                                                                |
| GET                | `/employees`                                                   | Records visible to the caller                                                                                                                 |
| POST / PATCH       | `/employees`, `/employees/:id`                                 | System Admin; `active:false` archives a record                                                                                                |
| GET / POST         | `/templates`                                                   | Staff; writes scoped to accessible departments                                                                                                |
| PATCH / DELETE     | `/templates/:id`                                               | Edit/remove a pattern without rewriting existing shifts                                                                                       |
| POST               | `/departments`                                                 | System Admin creates a department                                                                                                             |
| PATCH              | `/settings`                                                    | System Admin changes organisation policies                                                                                                    |
| GET / POST / PATCH | `/users`, `/users/:id`                                         | System Admin account management                                                                                                               |
| GET                | `/rosters?start=&end=&departmentId=&view=draft`                | Working revisions, falling back to published; employees always receive only personal published assignments                                    |
| POST               | `/rosters/draft`                                               | `{departmentId,date}` creates/opens a weekly draft                                                                                            |
| POST               | `/rosters/:id/draft`                                           | Clone the published revision, or return the existing draft                                                                                    |
| POST               | `/rosters/generate`                                            | `{departmentId,start,end}`, inclusive range up to 31 days; creates/fills templates and returns revision IDs, gaps, conflicts, engine duration |
| GET                | `/revisions/:id/validate`                                      | Upcoming conflicts and shortages                                                                                                              |
| GET                | `/shifts/:id/candidates`                                       | Eligible/ineligible employees, reasons, ranking                                                                                               |
| POST               | `/revisions/:id/shifts`                                        | Add a custom future shift                                                                                                                     |
| PATCH / DELETE     | `/shifts/:id`                                                  | Edit/delete a draft's future shift                                                                                                            |
| POST               | `/revisions/:id/publish`                                       | `{version,acknowledgement?}` revalidates and publishes atomically                                                                             |
| DELETE             | `/revisions/:id`                                               | `{version}` discards a draft                                                                                                                  |
| GET                | `/requests`                                                    | Visible leave and availability history                                                                                                        |
| POST               | `/leave`, `/availability`                                      | Submit a request for an accessible employee                                                                                                   |
| GET                | `/requests/:kind/:id/impact`                                   | Staff preview of published assignments affected; `kind` is `leave` or `availability`                                                          |
| POST               | `/requests/:kind/:id/decision`                                 | `{version,status,note}`; status APPROVED or REJECTED; staff, no self approval                                                                 |
| POST               | `/requests/:kind/:id/cancel`                                   | `{version}`; pending requests or unexpired approved leave                                                                                     |
| GET                | `/notifications`                                               | Latest 100 personal notifications                                                                                                             |
| POST               | `/notifications/read`                                          | `{id?}` marks one or all personal notifications read                                                                                          |
| GET                | `/reports?start=&end=&departmentId=&format=json&kind=shifts`   | Staff reports; `kind=shifts                                                                                                                   | coverage | leave`, `format=json | csv` |
| GET                | `/audit`                                                       | Latest 200 accessible audit events                                                                                                            |
| GET                | `/metrics`                                                     | System Admin-only process counters and pending delivery count                                                                                 |

`GET /api/health` is outside the versioned prefix and is public. It checks the database and returns 200 or 503.

## Editing a shift

```json
{
  "version": 2,
  "name": "Morning",
  "start": "2026-12-07T00:30:00.000Z",
  "end": "2026-12-07T08:30:00.000Z",
  "breakMinutes": 0,
  "requiredCount": 2,
  "requiredSkills": ["General"],
  "assignments": [{ "employeeId": "employee-002", "locked": true }]
}
```

The `version` belongs to the draft revision, not the shift. Any successful change increments it. A stale write returns 409; refetch/reopen the draft before retrying. Publication uses the same version check and validates against current published rosters in other departments. A database advisory transaction lock serialises scheduling-changing operations across processes.

## Availability and leave

Availability accepts `{employeeId,effectiveFrom,weekly,exceptions,note}`. Weekly windows are `{day,start,end}`, with Monday=1 and Sunday=7. Exceptions are `{date,start,end,available}`. Times use 24-hour notation; `24:00` is accepted as the end of a day. Changes take effect tomorrow or later when submitted and remain pending until approved.

Leave accepts `{employeeId,type,start,end,allDay,note}`. Full-day leave requires local-midnight boundaries and an exclusive end date. Pending leave does not block assignment. Approved leave does. Overlapping pending/approved requests are rejected.

## Live events

Socket.IO authenticates the same session cookie and joins a server-controlled `user:<id>` room. Clients receive `notification` and `refresh` events with an `eventId`; no client-selected room subscription is exposed. Notifications are persisted in the same transaction as business changes, with a delivery queue. Delivery is at least once: clients should refetch/deduplicate using the notification ID. Reconnect recovery uses the database inbox, not assumptions about socket delivery. Revoked sockets are disconnected within 30 seconds.

## Reports and policy details

Reports use published assignments, never drafts. Hours are clipped to the requested range, with unpaid breaks apportioned over the interval. Coverage counts required/assigned positions for shifts overlapping the range. These are planned hours, not payroll or attendance. Full-day approved leave is reported as calendar days; timed leave is reported separately in hours. Department leave totals include each member of that department, so cross-department employees can appear in more than one department total.

Database migrations enforce valid shift/leave intervals, unique employee-per-shift assignments, and at most one draft and one published revision per roster. Application rules additionally enforce eligibility, rest, hours, concurrency, and department scope.
