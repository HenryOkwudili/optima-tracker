# QA log

## Baseline 1 December 2026
- Repository branch: `feature/brd-conformance`
- Build: PASS (`npm run build`)
- API logic suite without real PostgreSQL: PASS (2 tests; API suite skipped because `TEST_DATABASE_URL` was unset)
- Real PostgreSQL API suite: PASS (12 tests) against local throwaway database `optima_brd_test`
- Browser suite: unavailable; no Playwright suite or dependency exists
- Accessibility suite: unavailable; no axe suite or dependency exists
- Lint/format/type-check scripts: unavailable
- Dependency audit: not yet run
- 10,000-task benchmark: not yet run

## Truth audit 2 December 2026
- Recomputed all 171 functional requirements, 26 business rules, 12 NFR rows and 19 acceptance scenarios from the current source.
- Initial truth-audit totals: 0 Done, 55 Partial, 165 Missing, 8 Divergent. After adding and testing the accessibility tooling, current totals are 0 Done, 56 Partial, 164 Missing, 8 Divergent (228 rows); no requirement is counted Done without its full criterion being covered by a named test.
- Before workspace-isolation fixes, the row-by-row status count was 6 Done, 61 Partial, 154 Missing, 7 Divergent (228 rows); FR-PRJ-01..06 are Done and Should/Could project work remains.
- After workspace-isolation fixes, the current row-by-row count is 6 Done, 62 Partial, 154 Missing, 6 Divergent (228 rows). FR-WSP-01 changed from Divergent to Partial; full BRD workspace features are still incomplete.
- At truth audit time there were 15 repository `node:test` cases; browser tests, axe, benchmark, and CI were absent. BRD claims of 77 API tests and 17 full browser scenarios remain unverified.
- Verified `backup/pre-copilot` had 12 named tests; all remain present.

## Phase 1
- Foundation migration and auth slice: PASS build and 13 real-PostgreSQL tests.
- Verified: first-account setup, hashed-session login/logout, workspace creation, password rejection and migration bootstrap.
- Role slice: PASS; member removal, last-owner leave protection and workspace settings were tested.
- Trash slice: PASS; task and subtask soft-delete/restore now pass real-PostgreSQL tests.
- Password-reset slice: PASS; reset submission updates the password and revokes sessions.
- Reconciliation: PASS against `backup/pre-copilot`; no original files deleted; 12 original named tests preserved and suite expanded to 14.
- Foundation outbox/job/audit/preferences slice: PASS; one transactional domain event/outbox, SKIP LOCKED claim and append-only audit test.
- Phase 2 assignee slice: PASS; real-PostgreSQL test validates workspace-member assignee assignment and sync.
- Phase 2 hierarchy slice: PASS; real-PostgreSQL test validates five-level depth and cycle protection.
- Phase 2 workspace timezone slice: PASS; real-PostgreSQL test checks Africa/Lagos default, trimmed and validated IANA update, rejection without mutation, and transactional audit/outbox evidence. Due-time and scheduled-time semantics remain unimplemented.
- PRJ Must module: PASS; six Must requirements have server/UI coverage, PostgreSQL tests, project loading/empty/error/permission states, and no new axe findings. Project Should/Could requirements remain deferred.
- TSK Must module: PASS for task creation, core fields, validation, task panel, Markdown, workspace-scoped activity history and Must delete permissions. `FR-TSK-07` remains Partial because files are not implemented; `FR-TSK-06` and `FR-TSK-08` are Should and remain deferred.
- TSK API tests cover valid and invalid fields, workspace-member assignees, labels, comments, watcher state, before/after history, reader/writer denial, creator/Admin deletion, and same-404 cross-workspace behavior for task/comment resources.
- TSK browser tests cover deep links, Escape, task editing, quick-add, N shortcut, status-aware board creation, comments, safe Markdown, checklist toggling, copy/watch controls, viewer-denied UI, error state and activity feed. Both themes pass axe scans with no serious/critical findings.
- REL Must module: PASS for FR-REL-01..03. PostgreSQL coverage verifies subtask status/assignees/progress, directional cross-project relations, duplicate and self-link validation, 3-task and 7-task blocking-cycle rejection, permissions, workspace-scoped 404 equivalence, and audit/outbox evidence.
- REL browser coverage verifies subtask creation/status/assignee and progress roll-up, relation search/add, read-only viewer controls, empty states, retryable load errors, and axe results in light and dark themes.
- FLD Must module: PASS. Project-scoped text/number/date/choice/checkbox definitions, typed task values, clearing, removed-choice/field cleanup, list/table columns, filtering, grouping, sorting and private saved field views are implemented. The original code had no custom-field schema, route, or UI.
- FLD PostgreSQL evidence: `custom fields validate task values, clean removed choices, and enforce workspace roles` verifies type validation, invalid choice/date/number/checkbox rejection, value clearing, audit/outbox, saved-view cleanup, role denial, sync projection and cross-workspace 404 equivalence for task values, field definitions and field views.
- FLD browser evidence: `custom fields appear and can be filtered, grouped and sorted in the tracker list in light theme` (and dark); `custom fields support saved filters and axe checks in light theme` (and dark); `custom task fields can be saved without serious axe findings in light theme` (and dark); `viewer custom task fields are read-only and loading errors can be retried`; `task custom fields show loading and empty states`; `project viewers can read custom fields but cannot manage them`; `custom field manager surfaces server failures`.
- FLD axe gate: both tracker-list and project-table custom-field workflows pass in light and dark themes; no serious or critical findings.
- VWS Must module: PASS for FR-VWS-01/02/03/07. The tracker list covers all required grouping modes, sorting, collapsible groups, quick-add, inline status/assignee, selection and 100-row windows. A named Playwright test measures the 10,000-task first-page render below one second. Board drag/drop persists exact order within and between status columns; Shift+Arrow moves status and announces the change. The project backlog supports sprint creation, drag/menu assignment and inline story points. My Tasks aggregates caller-assigned work across projects, and Inbox derives due/overdue reminders; checking off work updates the project.
- VWS PostgreSQL evidence: `board task positioning persists exact order and enforces writer permissions and workspace 404s`; `project backlog creates scoped sprints, assigns tasks, validates points, and enforces roles`; `My Tasks and Inbox aggregate assigned work only across the caller membership scope`.
- VWS browser/axe evidence: `list groups, selects, edits assignees, and renders tasks in 100-row windows`; `a 10,000-task tracker renders its first 100 rows in under one second`; both board drag tests and the keyboard announcement test; backlog assignment/story points; My Tasks completion and Inbox reminders. Light/dark scenarios verify loading, empty, API-error, permission-denied and successful states; no serious or critical axe findings.
- SPR Must module: PASS for FR-SPR-01..05 and BRL-11. Sprint creation/edit/delete, one-active enforcement and 14-day defaults, drag/menu/new-task/bulk assignment, subtask inheritance, story-point totals, completion destinations/snapshots and completed-sprint immutability are implemented.
- SPR PostgreSQL evidence: `sprint lifecycle defaults dates, inherits assignments, snapshots completion, and records scoped events` verifies lifecycle validation and dates, assignment restrictions, bulk assignment, subtask inheritance, completion snapshot/totals, read-only behavior, Viewer denial, cross-workspace 404 equivalence, audit rows and transactional outbox events.
- SPR component/browser evidence: `an empty backlog does not treat undefined sprint IDs as a match` guards the undefined-ID render regression. `project backlog supports sprint assignment and story points`, `tasks can be assigned to a sprint using the keyboard`, `sprints support editing, task creation, bulk assignment, completion snapshots and deletion`, and `backlog permission failures and My Tasks/Inbox errors are explicit` all pass in light and dark themes. Denied sprint loading shows an explicit permission alert and suppresses misleading empty backlog sections; no serious/critical axe findings.
- SPR drag QA: `locator.dragTo()` is the correct Playwright API for the native HTML drag events used by the backlog. The prior failures were a test race with task/sprint async refresh; the browser test now waits for the created row/section and saving state to settle before dragging.
- SRC Must module: PASS for FR-SRC-01..03. The project task API performs bounded, case-insensitive title/key search within the caller-authorized project and returns timestamps/subtasks used by the project view. The UI provides live search, AND-combined status/assignee/priority/label/due-date/sprint/hide-done/show-subtasks filters, active count/clear, all required grouping and sorting modes, and workspace/project-specific persisted view choices.
- SRC API evidence: `project task search matches titles and keys within the authorized project` verifies title/key matching, no-match behavior, bounded query validation, login requirement and response metadata. `workspace B receives the same 404 for workspace A data across every implemented route` verifies the query endpoint returns the same 404 for foreign and unknown projects.
- SRC browser/axe evidence: `project task search, filters, grouping, and saved sort choices work` verifies key search, Me/unassigned, all due-date categories, combined filters, subtasks, grouping, sorting, preference persistence and filter clearing in light/dark themes. `project task search shows a permission error` verifies denied state in both themes. All SRC axe scans pass without serious/critical findings.

## Server structure refactor
- Before refactor: PASS, all 15 named tests against `optima_brd_test` and `npm run build`.
- After refactor: PASS, all 15 named tests against `optima_brd_test` and `npm run build`.
- Extracted routing, session/authorization middleware, domain validation, DB operations, and security/foundation services from `server.js` into `server/`; retained the `server.js` public exports and startup entry point.
- `server.js` is now an 8-line bootstrap. Tests cover the legacy anonymous API, auth setup/login/logout, workspace and notification flows, and foundation utilities.

## PostgreSQL API coverage expansion
- Current result: PASS, 36 named tests (33 real-PostgreSQL integration tests, 1 public API test, 1 Vite proxy test, and 1 component regression test); verified with `TEST_DATABASE_URL=postgresql:///optima_brd_test npm test`.
- Added `workspace APIs enforce implemented role access and emit transactional audit/outbox events`: checks Owner, Admin, Member, and Viewer on implemented workspace routes, outsider 404, audit rows, and outbox events created with role changes.
- Added `expired task trash is purged and can no longer be restored`; purge runs at startup and hourly, and the test verifies the task and its subtask are physically removed after expiry.
- Existing named tests cover validation failures, hierarchy self-parent/cycle/depth limits, and trash restore.
- Added `workspace timezone defaults to Lagos, validates updates, and records changes`, covering the timezone setup/update validation, unchanged storage on rejection, and audit/outbox records.
- Added `project creation applies workspace permissions, creates default statuses, and rejects duplicate keys`, covering implemented workspace roles, invalid input, lead membership, default statuses, key uniqueness, cross-workspace 404, audit and outbox records.
- Added `project tasks receive unique sequential keys under concurrent creates and never reuse deleted numbers`, covering concurrent task numbers, list access, Viewer denial and non-reuse after deletion.
- Added `project task search matches titles and keys within the authorized project`, covering case-insensitive title/key search, empty matches, input bounds, authentication and project task metadata.
- Added `project status and label management enforce roles, reassignment, uniqueness, and event recording`, covering status operations, label role restrictions, case-insensitive uniqueness, task reassignment, label unlinking, audit and domain events.
- Added `projects archive read-only, restore, enforce cross-workspace 404, and require a typed delete name`, covering archive write rejection, role denial, restore, cross-workspace 404, typed-name deletion, child cleanup, audit and outbox events.
- Added `workspace migration assigns unscoped legacy tasks and placeholders to the default project`, verifying migration backfill, task numbering/status assignment, placeholder cleanup and the project/workspace database guard.
- Added `workspace B receives the same 404 for workspace A data across every implemented route`, covering sync/options, task/subtask CRUD and restore, assignee updates, parent references, and every implemented project/status/label route. Cross-workspace task creation and project-task parent references are rejected with the same 404 as unknown parents.
- Added `sprint lifecycle defaults dates, inherits assignments, snapshots completion, and records scoped events`, covering real-PostgreSQL sprint lifecycle, bulk/new-task assignment, subtask inheritance, dates/totals/snapshots, permission and cross-workspace 404 behavior, and audit/outbox records.
- Added `an empty backlog does not treat undefined sprint IDs as a match`, a Vite-loaded React component regression test for the no-sprint backlog state.
- Added `subtasks support status, workspace-member assignees, progress rollup, and scoped access`, covering subtask validation, status/assignee updates, parent progress, role denial and cross-workspace 404 equivalence.
- Added `relations work across same-workspace projects, display direction, and reject every blocking cycle`, covering cross-project directional reads, duplicate/self/unknown relation validation, 3-task and longer cycle refusal with no stored edge, viewer denial, audit/outbox records, and cross-workspace source/target 404 equivalence.
- Untested/incomplete: the full section 4.2 role matrix across every endpoint; file cleanup with task deletion; relation behavior when a task is trashed; task bulk changes and edit-conflict resolution (Should); workspace restore/purge lifecycle and scheduled purge timing; outbox delivery/retry worker; invitation and role-removal edge cases; audit filtering/export/retention. SPR burndown/velocity/reporting and other Should/Could requirements remain unimplemented. General saved views, links and files remain unimplemented; field-specific views and custom-field values do have route-level isolation tests. The current matrix tests are explicitly limited to implemented APIs and do not establish full BRL/FR conformance.

## Quality tooling
- Playwright: PASS, 60 Chromium UI cases, including sprint drag and keyboard assignment, full sprint lifecycle, backlog permission denial, SRC search/filter/group/sort flows, task fields, deep links, list and board workflows, My Tasks/Inbox, comments, activity feed, project flows, custom fields, branding, auth states and theme persistence.
- axe: PASS, 72 WCAG 2.1 A/AA scans across setup, sign-in, auth-error, tracker, custom-field list/table controls, SRC project task filters/grouping, board, backlog and sprint lifecycle, My Tasks/Inbox, task panel, activity feed, project relations and project list/detail screens in both themes; no serious or critical findings.
- Branding gate: PASS; page titles and rendered text are checked in both themes, along with `index.html`, available email-template sources, and old-to-new browser preference migration.
- Frontend cleanup and reliability: PASS; tracker synchronization/mutations and project editor controls are separated into focused modules. Explicit class-based dark variants make light/dark selection work independently of OS preference; contrast checks pass. API mutations without explicit payloads send JSON, and auth bootstrap failures show a retryable error. Vite proxy origin preservation is covered by a named test.
- Production build: PASS after the accessibility fixes.
- 20,000-task local sync benchmark: PASS; one run measured 170.44 ms and 4,606,759 response bytes. This measures `/api/sync`, not browser render time.
- 10,000-task local sync benchmark: PASS; one run measured 107.78 ms and 2,286,759 response bytes.
- GitHub Actions workflow added for PostgreSQL tests, build, Playwright/axe, and the 20,000-task benchmark; workflow execution on GitHub remains unverified.
- `npm audit` reports 4 dependency vulnerabilities (1 moderate, 3 high) in the current dependency tree, including Express transitive dependencies; not remediated in this scoped tooling change.
