# Decisions

## Product owner decisions already made
- New workspaces may be created only by an Admin or Owner of an existing workspace. The creator becomes Owner.
- A person with no workspace must ask an Admin; the UI hides the create action and the API returns 403.
- Workspace deletion requires an Admin or Owner to type the exact name. Access ends immediately; an Owner may restore within 14 days; purge follows after 14 days, personal data within 30 days of purge request, and backups age out within 35 days.
- Admins may delete a workspace but may not remove an Owner. Deletion notifies Owners and creates an audit event.
- Admins remove non-owners. Only Owners remove or appoint Owners. Anyone except the last Owner may leave.
- West Africa Time (`Africa/Lagos`, UTC+1) is the default workspace time zone.
- Passwords require at least 12 characters and the configured strong-password rules. Strength UI and strong-password generation are required on every password field.
- Breach-list checks are provider-backed, off by default for self-hosted installs, k-anonymous, timeout-bound and fail-open with audit logging.
- `Shift+Left/Right` moves cards/bars and `Shift+Up/Down` changes bar length.
- `/api` is application-owned routes; `/api/v1` is the stable public API.

## Default open decisions
- Release model: self-hosted first.
- Primary domain: commercial-grade security and accessibility.
- Compliance tooling: GDPR and Nigeria NDPA.
- Mobile: installable PWA first.
- Integrations: Slack, GitHub and iCal feed first.
- App directory/third-party marketplace: not in this horizon.

## Stack decisions
- Node.js 22, Express, PostgreSQL 16, React 19, Vite, Tailwind.
- Do not add a queue, search service, object store or separate real-time service before the existing stack cannot satisfy the requirement.

## BRD implementation and quality-claim verification (2 December 2026)

The BRD's “Built” labels are planning metadata, not evidence. Each requirement is being reclassified from repository code and named tests in `docs/GAP_ANALYSIS.md`.

The BRD claims 77 API tests, 17 browser scenarios, automated accessibility scans, and a 20,000-task benchmark (a prior implementation request also specified 10,000). These claimed counts and performance assertions are **not verified by the repository's narrower assets**:

- API tests: 50 named `node:test` cases exist (47 PostgreSQL-backed cases, one legacy API case, one Vite proxy case, and one component regression case); the original baseline's 12 named tests are retained.
- Browser tests: 102 Playwright cases exist. They cover setup, sign-in, auth-service errors, tracker/project screens, home/custom reports, task and attachment workflows, subtasks/relations, custom fields, collaboration, notifications, password reset/change and account security; they are not the BRD's 17 end-to-end scenarios and most mock API responses.
- Accessibility: axe-core runs 126 WCAG 2.1 A/AA scans across setup, sign-in, auth-error, tracker, custom-field controls, home/custom dashboards, task attachments, task panel/activity feed, notifications, project task relations, project list/detail, audit log and password-change screens in light and dark themes. Serious/critical violations fail.
- Benchmark: a script and runs exist. A local 20,000-task `/api/sync` run measured 170.44 ms and 4,606,759 response bytes; a 10,000-task run measured 107.78 ms and 2,286,759 bytes. These are not UI-render benchmarks or evidence of the BRD's 0.3-second usability target.
- CI: `.github/workflows/quality.yml` runs PostgreSQL tests, build, browser/accessibility tests, and the 20,000-task benchmark.

## NTF Must module (2 December 2026)

The original implementation had an overdue-task popover and a password-reset API, but no persisted event-notification/read model, SMTP sender or reset-link UI. The notification migration adds assignment, mention, watched-task comment/status and accepted-invitation events; recipient-scoped read APIs and polling update the bell count and Inbox. Optional SMTP configuration is `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, and `APP_URL`; without it, the application stays usable and reset requests retain a generic response. Password-reset and invitation messages have HTML and text bodies. With workspace invitations implemented, FR-NTF-05 now meets its Must acceptance gate.

## FIL Must module

No attachment schema, upload/download API or task-panel UI existed in the original codebase. Migration `014_task_attachments.sql` adds workspace/project/task-owned PostgreSQL storage; uploads are limited to 10 MB per file and 25 per task, with a default workspace quota of 500 MB configurable via `ATTACHMENT_LIMIT_MB`. Content types are determined by file signatures, files download by default, only the approved raster/PDF types may display inline, and responses set `nosniff` plus a sandbox CSP. Attachment removal and named external links remain unimplemented; FR-FIL-03 is Partial and FR-FIL-04..07 are Missing. BRL-15 remains Partial until tests directly assert the default quota and each allowed inline content type.

## RPT Must module

The original code had a task completion/status strip but no home work summary, project progress, workload or recent-activity dashboard; no custom dashboard persistence or builder existed. The new workspace-scoped reports endpoint computes those aggregates and recent changes, while migration `015_reporting_dashboards.sql` stores owner-specific dashboard definitions with filters and widgets. Shared dashboards are visible to workspace members but only their creator can edit them. Dashboard writes participate in the audit log and transactional event/outbox.

## INT Must module

The original code had no API-token lifecycle, public `/api/v1` routes, webhook endpoint management or delivery worker. Migration `017_integrations_public_api.sql` adds token, idempotency, rate-limit and webhook delivery persistence. API tokens are random `ctx_` values; only their SHA-256 hashes are stored, and creation secrets are returned once. Public API writes use idempotency keys; multipart creates also supply a SHA-256 digest that the server verifies against uploaded file bytes. Pagination currently uses an offset encoded as a cursor, so it is not stable keyset pagination.

Webhook signing secrets are encrypted using `WEBHOOK_ENCRYPTION_KEY`, a base64-encoded 32-byte key. Delivery attempts require HTTPS, reject private IP literals and private DNS resolutions, and pin the resolved address for the request. Failed deliveries retry with backoff and pause after repeated failure; endpoint-owner notification and complete membership event coverage remain unimplemented. FR-INT-01/02 are Partial; the OpenAPI inventory and six-month deprecation/breaking-version policy need further work.

## AUTO Must module

Automation rules are project-scoped, editable by Admins/Owners, and limited to 50 per project. Domain events enqueue unique jobs; workers apply a bounded supported action set, record the automation actor in task history/audit, cap each rule at 100 runs per minute and stop chains at depth five. Run records are deleted after 30 days. FR-AUTO-03 is Done. FR-AUTO-01/02 are Partial: due-date schedules, templates, workspace scope, nested condition groups, and several specified actions remain unimplemented; FR-AUTO-04..06 remain Missing.

## ADM Must module

The shared append-only `audit_log` remains the system of record. Request IP and success/failure outcome are captured for new events; authentication, role changes, project imports/exports, token lifecycle and audit exports are logged. Admins/Owners can filter by actor/action/target/date, browse 200-row pages and export all matching records as CSV. Entries are retained indefinitely rather than purged; this exceeds the BRD's 12-month minimum without weakening append-only semantics.

## AUT Must module

The original code already had first-account setup, cookie authentication/logout, scrypt password verification, password-reset email/UI, hashed session tokens and Origin checks for cookie writes. New work adds dummy-hash verification for unknown users, measured login-failure timing, sliding session renewal, reset request throttling and one-time token consumption, session invalidation on reset, password-change API/UI, and Origin enforcement for unauthenticated writes. The prior 12 baseline tests remain intact. FR-AUT-02 is Partial because invitation-only signup is absent; FR-AUT-08 is Partial because throttles are process-local; Should/Could profile, 2FA, SSO and session-management requirements remain unimplemented.

## WSP Must module

The `backup/pre-copilot` tree had no workspace-route module or invitation-acceptance UI. This slice adds workspace administration and switching, 14-day hashed single-use invitations for new and existing accounts, optional SMTP invite delivery, member removal/leave with task unassignment, name-confirmed soft deletion, Owner restoration, and scheduled expired-workspace purge. Migration `020_retain_audit_on_workspace_purge.sql` removes the workspace foreign key from the append-only audit log so purge preserves audit history; associated outbox rows are removed before the deleted workspace's events.

Combined workspace settings writes now record separate rename and timezone audit events plus domain events, so each changed setting remains observable. WSP invitation and administration screens expose success, denied, retryable and recovery states; light/dark browser tests include axe scans. FR-WSP-03/04 and FR-NTF-05 are Done. FR-WSP-01/02/06/07/11 remain Partial for unimplemented links/general saved views, incomplete full role-matrix evidence, missing Owner deletion notification and personal-data/backup retention, and due/scheduled-time semantics. Placeholder claims, guest/private projects, custom roles and additional workspace settings remain missing.

## PRJ Must module (2 December 2026)

FR-PRJ-01 through FR-PRJ-06 were all missing from `backup/pre-copilot`: that baseline has no project route, project migration, or project UI/navigation. The current module adds workspace-scoped project and status/label persistence, project task numbering, lifecycle routes, and the Projects workspace UI. The `docs.project_id` column introduced as `text` by migration 003 is retained for compatibility; project UUIDs are stored there as text, while project/status/label relations use UUID columns. Queries explicitly cast project UUID parameters when comparing against that legacy text column.

## TSK Must module (2 December 2026)

TSK Must coverage adds validated dates, assignees, estimates and story points, append-only field history, comments, watcher state, labels, safe Markdown, keyboard/board/command-palette creation paths, and a workspace-scoped activity feed. Tests and migration `007_task_must_foundations.sql` cover the new persistence and UI behavior. `FR-TSK-07` remains Partial because attachment removal and cleanup on task deletion are not implemented; TSK Should/Could items remain deferred. The full build, all 29 node tests (27 PostgreSQL-backed), all 29 browser tests, and all 29 axe scans pass with no serious or critical accessibility findings.

## REL Must module (2 December 2026)

`FR-REL-01..03` were partially implemented or missing in the TSK baseline: tasks had only legacy free-text subtasks, with no persisted status/assignee roll-up or task relation graph. Migration `008_rel_must_foundations.sql` adds same-workspace task relations; scoped APIs now create/update/delete one-level subtasks and directional relations across projects, with transactional audit/outbox events and recursive blocking-cycle prevention serialized per workspace. The tracker task dialog and project task table expose the workflows with loading, empty, retryable error, and read-only states. Named PostgreSQL and browser tests cover each Must requirement; `BRL-10` and `T-05` are now test-backed. REL Should/Could requirements remain deferred.

## FLD Must module (2 December 2026)

No custom-field schema, server routes, or UI existed in `backup/pre-copilot`. Migration `009_custom_fields_foundations.sql` adds workspace/project-scoped field definitions, typed task values and private field views. The server validates text, number, date, choice and checkbox values, records transactional audit/outbox events, cleans invalid values and saved filters when choices or fields are removed, and returns identical 404s across workspaces. Tracker-list and project-table UIs provide field columns, filter/group/sort controls, task-panel editing/clearing, saved-filter views and loading/empty/error/read-only states. PostgreSQL, Playwright and axe checks cover the FLD gates; FR-FLD-04 remains Partial because value history presentation and Excel export are absent, while FR-FLD-06/07 remain Missing.

## Legacy workspace backfill

Migration 006 assigns legacy documents that have neither workspace nor project ownership to the oldest workspace's default Legacy Tracker project. Records with an existing valid project are assigned to that project's workspace, and subtasks inherit their parent task's project. This prevents unscoped access, but production operators should confirm the oldest workspace is the intended owner of genuinely unowned legacy records before applying the migration to a populated multi-workspace database.

## FR-BRN-01 branding and retained identifiers (2 December 2026)

The application title, metadata, sidebar, dashboard header, task/settings dialogs, README heading, package name/description, startup log and Excel export filename now use Cortex Tracker. The browser test checks `index.html`, email-template sources when present, page titles and rendered text. No email templates or web manifest currently exist.

The following legacy strings remain intentionally:

| Location | Retained string or content | Reason |
|---|---|---|
| `src/App.jsx` | `optima-` storage-key prefix | One-time migration reads old browser preferences, copies them to `cortex-*`, and removes the old keys. |
| `test/browser/accessibility.spec.js` | Old key fixtures and forbidden-brand assertions | Tests preference migration and ensures the old names do not appear in UI text. |
| `render.yaml` | `optima-tracker`, `optima-db`, database `optima`, and database user `optima` | Existing deployment identifiers are explicitly preserved. |
| `README.md` | Render service/database identifiers and local/test database names (`optima`, `optima_test`, `optima_benchmark`) | Existing deployment and database identifiers are explicitly preserved. The backup dump filename was changed to `cortex.sql`. |
| `.github/workflows/quality.yml` | `optima_test` and `optima_benchmark` | CI test and benchmark database identifiers are preserved. |
| `.github/copilot-instructions.md`, `test/api.test.js`, `docs/QA_LOG.md` | `optima_brd_test` and `optima_test` | PostgreSQL test database names are preserved. |
| All seven repository PDFs, including the three source PDFs under `RESOURCES/` | Historical requirements and project material | Moved outside the checkout to `optima-tracker-archive-pdfs/`; the app does not serve or link them. `*.pdf` is ignored. |
| `docs/files.zip` | Duplicate archived `BRD.md` and `requirements.csv` | Moved outside the checkout; `docs/BRD.md` and `docs/requirements.csv` are the sole requirements sources. |

No product page title, rendered text, or package metadata should use the former name.

## Open legal item
- A manual trademark clearance remains for the product owner. It blocks public launch, not implementation.
