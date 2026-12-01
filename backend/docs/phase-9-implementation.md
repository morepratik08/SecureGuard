# Phase 9: Role dashboards, analytics, and reports

## Dashboard endpoints and access

All endpoints require a valid access token and are role-specific:

- `GET /api/dashboard/super-admin` — SUPER_ADMIN executive dashboard, including organization totals and recent system audit activity.
- `GET /api/dashboard/admin` — ADMIN operational dashboard and employee/site activity summaries.
- `GET /api/dashboard/supervisor` — SUPERVISOR assigned-site operations only.
- `GET /api/dashboard/guard` — GUARD own profile, assignments, attendance, leaves, salaries, and notifications.
- `GET /api/dashboard/client` — CLIENT own organization, sites, deployment, invoices, payments, and site incidents.

Each accepts optional `from=YYYY-MM-DD` and `to=YYYY-MM-DD`, with a maximum 366-day range. The frontend uses a rolling date window and sends the selected dates. UTC date boundaries are used. Guard monthly attendance remains anchored to the current UTC month. Empty aggregates are returned as zero or empty lists.

## Metrics and calculations

- Workforce and client/site counts use existing profile/account states. Guard employment status includes ACTIVE, INACTIVE, ON_LEAVE, and TERMINATED where available.
- Active assignments are filtered by assignment status and date overlap. Supervisor upcoming shifts are restricted to currently assigned sites and active guards.
- Attendance counts and daily trends use the existing status enum and selected date range. Supervisor pending verification uses `verified_by IS NULL` within assigned sites.
- Leave reports count requests by status/date. No leave balance is shown because the schema has no leave balance field.
- Payroll uses APPROVED, PARTIALLY_PAID, and PAID salary rows. Amounts and paid/outstanding calculations use Prisma Decimal.
- Invoice totals use stored totals and successful payment rows. Outstanding invoice estimates include ISSUED, PARTIALLY_PAID, and OVERDUE invoices; drafts and cancelled invoices do not inflate the balance.
- Incident counts by severity/status and recent rows are filtered to the selected time range.
- Client-facing site assignment and incident queries are constrained by the authenticated client profile. Guard rows expose only the current guard’s profile and records.

Charts currently include daily attendance status trends, incident counts by severity, supervisor attendance status, and site coverage cards. Empty chart data is shown as an explicit empty state; the UI does not derive percentages with a zero denominator.

## Report endpoints

`GET /api/reports/:reportType` returns paginated records (`page`, `pageSize`, maximum 100 rows per page). Report types are:

`employees`, `attendance`, `sites`, `assignments`, `leaves`, `payroll`, `invoices`, `payments`, and `incidents`.

Supported filters are report-specific:

- `from`, `to`: date range, at most 366 days.
- `search`: up to 100 characters.
- `status`: only the status enum for that report.
- `role`: employees only (SUPERVISOR or GUARD).
- `severity`: incidents only (LOW, MEDIUM, HIGH, CRITICAL).
- `employeeId`: authenticated-system user ID for employee-related reports.
- `clientId`: client profile ID for client/site-related reports.
- `siteId`: site ID for site-related reports.

Unsupported filters are rejected. For a non-admin, optional IDs are intersected with the authenticated user’s scope; they cannot widen it. Supervisor reports use the supervisor’s assigned site IDs and related guards. Guard reports use the guard profile linked to the authenticated user. Client reports use the client profile linked to the authenticated user and its sites/invoices.

## CSV export and privacy

`GET /api/reports/:reportType/export` exports the complete filtered result only when it is at most 5,000 rows; larger results return HTTP 413 and require more filters. CSV cells are quoted with doubled quotes and CRLF row separators. Values beginning with spreadsheet formula characters (including after leading whitespace) are prefixed with an apostrophe. Exported fields are fixed safe selections: no password hashes, tokens, provider transaction identifiers, webhook payloads, leave reasons, incident descriptions, or unnecessary account fields are selected/exported. Export audit records contain only the report type and row count, not the report contents.

SUPER_ADMIN and ADMIN can run organization-wide reports. SUPERVISOR can run employee, attendance, site, assignment, leave, and incident reports scoped to assigned sites. GUARD can run own employee, attendance, assignment, leave, payroll, and reported-incident reports. CLIENT can run attendance, site, assignment, invoice, payment, and incident reports for its organization. Backend authorization and service-level scopes enforce these restrictions; frontend visibility is not the security boundary.

## Performance and limitations

- Summary values use Prisma count/groupBy/aggregate queries; lists use selected fields, bounded relation includes, pagination, and capped exports.
- Attendance trends are limited to 5,000 grouped date/status rows; report exports are capped at 5,000 records.
- The schema does not have a separate report snapshot or site activity feed. Site activity is derived only from audit rows that reference scoped site, assignment, attendance, or incident IDs.
- Dashboard payroll figures are operational estimates over existing approved salary records and completed salary payments. They are not accounting statements.
- The user schema’s `is_active` and profile-specific employment states are separate signals; dashboard active/inactive employee totals use account activation, with guard and supervisor profile status shown separately.
- No database integration test was executed unless `SECUREGUARD_TEST_DATABASE_URL` targets exactly `secureguard_test`. The opt-in suite creates synthetic fixture records and deletes only run-scoped IDs. It never migrates or resets the database.

## Tests

- `npm test` includes analytics/report filter, role denial, ownership-scope, and CSV safety unit tests.
- `npm run test:integration:safety` checks database URL rejection before Prisma/application imports.
- `npm run test:phase9:integration` runs the live suite only with the dedicated `SECUREGUARD_TEST_DATABASE_URL` set to MySQL database `secureguard_test`.

No browser workflows or live MySQL analytics were claimed as tested unless they were actually run.
