# Requirements and product decisions

The source is **Group 02 — Project Proposal**, supplied by the user. Its requirements inform the application; its academic timeline, team assignments, and document instructions are not instructions to the coding agent. This implementation targets the proposed working prototype for one organisation.

## Research that shaped the product

Reviewed against official product documentation on 6 December 2026. These are workflow comparisons, not claims of feature parity or recommendations to buy a subscription.

| Product evidence                                                                                                                                                                                                    | Decision for CrewX                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Deputy auto-scheduling](https://www.deputy.com/features/auto-scheduling) describes availability, training, hour distribution, configurable rest and hour limits, and required staffing.                            | Represent staffing demand explicitly with position counts and skills. Validate hard eligibility rules before balancing hours. Explain unfilled positions instead of implying a complete roster is always possible. |
| [When I Work scheduling basics](https://help.wheniwork.com/articles/scheduling-basics/) describes templates and shifts that remain hidden from employees until publication.                                         | Separate editable drafts from the live roster. Keep generation and publication separate, and notify affected employees only when live assignments change.                                                          |
| [Planday scheduling](https://help.planday.com/en/articles/30153-scheduling-explained) provides department schedules, multiple time periods, templates, and filters.                                                 | Provide department-scoped day/week/month views, a table alternative, reusable shift templates, and employee filters.                                                                                               |
| [Planday availability guidance](https://help.planday.com/en/articles/30427-schedule-based-on-employee-availability) treats availability as scheduling guidance that can be locked, rather than guaranteed time off. | CrewX deliberately uses an approved availability version as a hard constraint, reflecting the user's selected policy. Pending changes remain proposals; approval shows their impact on published work.             |

## Needs, useful additions, and deferred work

**Core needs:** secure roles, employee records, explicit availability, leave approvals, validated scheduling, a clear publish boundary, reliable notifications, and accurate reports. Managers need to understand why a candidate cannot work; employees need an unambiguous published schedule and request status.

**Included additions:** required staffing and skills, reusable templates, locked assignments, fairness scores, targeted repair, immutable revision history, audit records, CSV exports, and mobile-oriented layouts. These support the core workflow without requiring payroll or attendance data.

**Deferred:** payroll, actual attendance, shift swaps, demand forecasting, SMS, native mobile applications, multi-organisation tenancy, and the proposal's future 300-user/250-employee target. No AI service is needed by the deterministic scheduling engine.

The uploaded image informs the charcoal surfaces, warm amber emphasis, rounded cards, and type hierarchy. Its portrait, portfolio content, and decorative density do not belong in a workforce application. The app uses task-focused navigation and roster controls with the reference's palette.

## Functional requirement coverage

Implementation exists for all 25 functional requirements. “API” and “rules” below refer to executed automated checks. Twelve desktop/mobile Chromium cases passed on 12 December 2026, including the full generate → edit → publish → request leave → approve → republish workflow with screenshot inspection. This adds browser evidence for weekly generation, draft edits, publication privacy, timed leave submission and approval, request history, live assignment removal, notifications, replacement publication, and preservation of unrelated shifts and gaps. Browser evidence is limited to those tested interactions.

| ID   | Proposal requirement               | Implementation and verification                                                                                                                                                |
| ---- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR1  | JWT login                          | Signed session JWT, HttpOnly cookie, salted scrypt passwords; API login/session checks.                                                                                        |
| FR2  | Three roles                        | Server-side ADMIN/MANAGER/EMPLOYEE checks and manager department scope; API positive/negative permission checks.                                                               |
| FR3  | Profile                            | Profile page and current-user update endpoint; API checks.                                                                                                                     |
| FR4  | Change/reset password              | Session revocation, single-use expiring reset token, SMTP or private local mail sink; API checks. Live SMTP pending.                                                           |
| FR5  | Add/edit/remove employees          | System Admin CRUD with archival deactivation preserving history; API creation/deactivation checks.                                                                             |
| FR6  | Department assignment              | Multiple department memberships and scoped access; API checks.                                                                                                                 |
| FR7  | Update availability                | Staff/employee submissions, effective dates, recurring windows, dated exceptions, approval and impact review; API and rules checks.                                            |
| FR8  | Search/filter employees            | Name/email search, department and active-status filters in People; Chromium name-search and navigation checks passed. Filter combinations remain untested in the browser.      |
| FR9  | Daily/weekly/monthly generation    | Inclusive date ranges up to 31 days, departmental templates, weekly revision storage; API weekly generation and 80-employee load check.                                        |
| FR10 | Rule-based assignment              | Availability, approved leave, workload, skills, active status, rest, weekly hours, consecutive days, fairness; rules and API checks.                                           |
| FR11 | Manual edits before/after publish  | Validated draft edits, assignment locks, drag-to-propose moves, clone live roster into a draft, revalidation on publication; API checks. Started shifts are read-only.         |
| FR12 | Calendar/table views               | Day/week/month calendar, table, and mobile agenda; desktop/mobile Chromium view-switching checks passed and roster screenshots inspected.                                      |
| FR13 | Conflict prevention                | Shared validator for generation, candidates, manual saves, and publication; cross-department context, uniqueness constraints, transactional writes; rules and API checks.      |
| FR14 | Recalculate affected work          | Approval/eligibility changes remove invalid live assignments and suggest replacements in a draft only for affected shift keys; API preservation of unrelated gaps/history.     |
| FR15 | Submit leave                       | Configurable types, full-day or timed ranges, notes, own/scoped employee selection; API checks.                                                                                |
| FR16 | Approve/reject leave               | Scoped decisions, impact review, optimistic version checks, no self approval; API stale/self/permission checks.                                                                |
| FR17 | Leave history                      | Persistent pending/approved/rejected/cancelled requests and audit details; API checks.                                                                                         |
| FR18 | Prevent approved-leave assignments | Hard overlap constraint including overnight shifts; rules and API checks.                                                                                                      |
| FR19 | Publication notifications          | Transactional inbox/outbox, authenticated Socket.IO rooms, reconnect refetch; API live delivery and disconnected inbox recovery.                                               |
| FR20 | Change notifications               | Only affected assignment owners receive live-change messages; draft edits stay private; API checks.                                                                            |
| FR21 | Leave decision notifications       | Persistent approval/rejection messages and live events; API checks.                                                                                                            |
| FR22 | Workforce dashboard                | Current coverage, staffing, upcoming shifts, and pending requests, with an employee-specific dashboard; data APIs exercised, Chromium login and dashboard screenshots checked. |
| FR23 | Employee shift reports             | Published hours clipped to selected dates, per-employee totals and CSV; API reconciliation.                                                                                    |
| FR24 | Leave statistics                   | Approved full-day calendar days and timed hours by employee, department, and leave type, plus request status totals; API checks.                                               |
| FR25 | Coverage reports                   | Required/assigned/unfilled positions by department and selected date range, CSV; API reconciliation.                                                                           |

## Agreed scheduling decisions

- Drafts are private to staff. Employees see their own published assignments.
- Hard conflicts block publication. A staffing shortage can be published only with a meaningful acknowledgement stored in the revision and audit history.
- Availability changes require approval and have an effective date. There is no inferred availability when a record is missing.
- Approved leave or an eligibility change removes invalid ongoing/future live assignments immediately. Suggested replacements stay in a draft until a manager publishes them.
- Targeted repair preserves unrelated work and gaps. A manager can deliberately regenerate a broader date range.
- Deactivation archives an employee and revokes linked sessions. Past assignment and request history remains available to authorised staff.
- Employee limits and organisation rules are demonstration policies, not legal compliance presets. The initial organisation timezone is Asia/Colombo; Monday starts the scheduling week.

## Non-functional requirements

| Requirement                                            | Current evidence and remaining acceptance                                                                                                                                                                                                                      |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 100 concurrent users; 70+ employees under five seconds | Local load: 100 authenticated users, 100 sockets, 80 eligible employees, 252 weekly positions, 20 generation requests. Generation HTTP p95 1.697 seconds with zero errors. This is a measured workload, not a hosting-capacity guarantee.                      |
| Security                                               | Salted scrypt, session revocation, CSRF/origin checks, rate limits, role/department permissions, private reset sink. TLS is required at the production edge; local development uses loopback HTTP. Hosted TLS/SMTP not tested.                                 |
| Usability                                              | Clear draft/live stages, explanations, native modal focus handling, keyboard actions, labels, alternate roster views, responsive CSS. Chromium navigation, modal dismissal, full write workflow, and screenshots checked. User acceptance remains pending.     |
| Horizontal scaling                                     | Shared database sessions and durable outbox, optional Redis Socket.IO adapter. Scheduling mutations serialise with a database advisory lock. Multi-replica load, distributed rate limiting, and hosted transport routing still need validation before scaling. |
| 99% business-hours uptime and backups                  | Health endpoint, structured logs, process metrics, backup/restore scripts, CI and deployment runbook. Local backup restoration passed. Hosted schedules, alerts, and uptime measurement are not active.                                                        |
| Maintainability                                        | React/Express/Prisma layers, shared validation types, migrations, rules/integration tests, CI configuration, API documentation.                                                                                                                                |
| Major desktop/mobile browsers                          | Twelve desktop/mobile Chromium cases passed, including the complete write workflow with screenshot inspection. Safari, Firefox, and physical mobile-device acceptance remain pending.                                                                          |
| Data privacy                                           | Minimal scheduling/contact fields, personal employee views, department-scoped management, admin-only accounts. No payroll, biometrics, or identity documents are collected.                                                                                    |

See [verification evidence](VERIFICATION.md) and [deployment setup](DEPLOYMENT.md).
