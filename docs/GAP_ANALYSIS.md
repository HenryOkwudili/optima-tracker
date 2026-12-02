# Gap Analysis

Recomputed after INT Must implementation from the current `feature/brd-conformance` tree. A requirement is **Done** only when its implementation, user-facing states, permission behavior, and named automated test meet the acceptance gate.
Current ACTUAL totals across 228 requirement rows: 49 Done, 61 Partial, 118 Missing, 0 Divergent.

## Functional requirements (171 rows from requirements.csv)

| ID | BRD status | ACTUAL status | Code evidence and gap | Test evidence |
|---|---|---|---|---|
| FR-AUT-01 | Built | Partial | Auth routes use scrypt, but credential timing and abuse controls lack acceptance tests. | server/routes/auth.js; no auth-specific assertions |
| FR-AUT-02 | Built | Partial | One-time setup creates owner/workspace; invitation-only account creation is absent. | /api/auth/setup; no invitation routes |
| FR-AUT-03 | Built | Partial | Random hashed session token and logout exist; sliding renewal/expiry assertions absent. | sessions migration and auth handlers |
| FR-AUT-04 | Built | Partial | SMTP reset email, generic request response, reset UI and session revocation exist; reset rate limits and once-only submission tests are absent. | `password reset requests send tokenized mail when configured and preserve generic responses`; `password reset request gives a generic confirmation and reset link returns to sign in` |
| FR-AUT-05 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AUT-06 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AUT-07 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AUT-08 | Built | Partial | In-memory sign-in and setup throttles exist; reset limits and persistence are missing. | server/routes/auth.js signInAttempts/registrationAttempts |
| FR-AUT-09 | Built | Partial | Cookie writes with an Origin are checked; missing-Origin policy is permissive and no origin test exists. | cookieWriteAllowed middleware |
| FR-AUT-10 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AUT-11 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AUT-12 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AUT-13 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AUT-14 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AUT-15 | Partial | Partial | Server rejects some weak patterns and setup UI suggests a password; breach/reuse/policy controls and full password-field coverage are absent. | validatePassword; AuthGate.jsx |
| FR-WSP-01 | Built | Partial | Workspace switching, creation gates, and isolation for implemented task, subtask, assignee, relation, option, project, status, label, comment, history, watcher, and attachment routes exist. Invitations, links, and general saved views remain absent, so full BRD workspace isolation is not yet demonstrated. | `006_workspace_project_scope.sql`; `workspace migration assigns unscoped legacy tasks and placeholders to the default project`; `workspace B receives the same 404 for workspace A data across every implemented route`; `task attachments enforce upload limits, safe download headers, and workspace isolation` |
| FR-WSP-02 | Built | Partial | Owner/Admin/Member/Viewer gates now protect workspace, project and task operations; the complete section 4.2 permission matrix is not yet verified. | `workspace APIs enforce implemented role access and emit transactional audit/outbox events`; `task comments and deletion enforce roles and workspace-scoped 404s` |
| FR-WSP-03 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-WSP-04 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-WSP-05 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-WSP-06 | Built | Partial | Member change/remove and leave exist; task unassignment and full role matrix are missing. | workspace member routes |
| FR-WSP-07 | Partial | Partial | Name-confirmed deletion and owner restore exist; purge job, notification, and restore tests are absent. | workspace deleted_at/purge_at and routes |
| FR-WSP-08 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-WSP-09 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-WSP-10 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-WSP-11 | Planned | Partial | Africa/Lagos default and validated IANA timezone setting updates exist; due/scheduled semantics remain absent. | `workspace timezone defaults to Lagos, validates updates, and records changes`; migration 001 and `server/routes/workspaces.js` |
| FR-WSP-12 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-PRJ-01 | Built | Done | Workspace-scoped project creation, validation, lead selection and default statuses are exposed in the project UI; loading, empty, error and role-denied states are present. Missing from `backup/pre-copilot`. | `project creation applies workspace permissions, creates default statuses, and rejects duplicate keys`; `project owners can create a project, manage statuses and labels, and add numbered tasks`; `project list displays loading and permission-denied states`; project axe scans |
| FR-PRJ-02 | Built | Done | Server allocates unique, non-reused sequential KEY-n values transactionally; UI lists and creates numbered project tasks. Missing from `backup/pre-copilot`. | `project tasks receive unique sequential keys under concurrent creates and never reuse deleted numbers`; browser project task creation |
| FR-PRJ-03 | Built | Done | Statuses can be added, renamed, recoloured, categorized, reordered and deleted with reassignment; server preserves at least one open and done status. Missing from `backup/pre-copilot`. | `project status and label management enforce roles, reassignment, uniqueness, and event recording`; browser status creation; project axe scans |
| FR-PRJ-04 | Built | Done | Members create labels; Admins/Owners rename, recolour and delete; case-insensitive uniqueness and task-link cascade are enforced. Missing from `backup/pre-copilot`. | `project status and label management enforce roles, reassignment, uniqueness, and event recording`; browser label/task creation; project axe scans |
| FR-PRJ-05 | Built | Done | Archive/restore is role-protected; archived projects show read-only state and server rejects project, task, status and label writes. Missing from `backup/pre-copilot`. | `projects archive read-only, restore, enforce cross-workspace 404, and require a typed delete name`; `project UI makes archived projects read-only and requires the exact name to delete`; project detail axe scans |
| FR-PRJ-06 | Built | Done | UI requires the exact project name; server refuses mismatches and deletes tasks, subtasks, statuses and labels with the project. Missing from `backup/pre-copilot`. | `projects archive read-only, restore, enforce cross-workspace 404, and require a typed delete name`; `project UI makes archived projects read-only and requires the exact name to delete` |
| FR-PRJ-07 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-PRJ-08 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-PRJ-09 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-TSK-01 | Built | Done | Dialog, list quick-add, N shortcut, command palette, and status-aware board creation use the current date/status; quick-add errors retain the input and surface the server message. | `list quick-add persists the current task date and N and board buttons select their status`; `task panel markdown, comments, and controls work without serious axe findings in light theme`; same browser test in dark theme |
| FR-TSK-02 | Built | Done | Task panel edits title, description, status, priority, assignee, labels, start/due date and time, estimate and story points; reporter is set to the authenticated creator and read-only. | `task fields validate dates and assignees and retain history, labels, comments, and watch state`; task-panel browser tests |
| FR-TSK-03 | Built | Done | Server validates start/due ordering, due-time dependency, estimate/points and workspace membership for assignees; errors are returned explicitly. | `task fields validate dates and assignees and retain history, labels, comments, and watch state` |
| FR-TSK-04 | Built | Done | Shareable `?task=` URL opens the panel; Escape closes it; controls copy the link, toggle watching, save and delete. | `task panel markdown, comments, and controls work without serious axe findings in light theme`; same browser test in dark theme; `task comments and deletion enforce roles and workspace-scoped 404s` |
| FR-TSK-05 | Built | Done | Safe Markdown renders headings, lists, code, quotes, checklists and only http/https/mailto links; HTML is escaped and unsafe links are rendered as text. Checklist toggles in place. | `task panel markdown, comments, and controls work without serious axe findings in light theme`; same browser test in dark theme |
| FR-TSK-06 | Built | Partial | Legacy implementation exists but does not meet the full BRD acceptance criterion; no named complete acceptance test. | src/ and server/routes/legacy.js close-out behavior |
| FR-TSK-07 | Built | Partial | Members may delete their own tasks and Admins any task; subtasks are soft-deleted with the parent. Attachments now upload/download safely with workspace scoping, but attachment removal and cleanup are not implemented. | `task comments and deletion enforce roles and workspace-scoped 404s`; `task attachments enforce upload limits, safe download headers, and workspace isolation` |
| FR-TSK-08 | Built | Partial | Legacy implementation exists but does not meet the full BRD acceptance criterion; no named complete acceptance test. | src/ and server/routes/legacy.js close-out behavior |
| FR-TSK-09 | Built | Done | Append-only task history captures actor and field before/after values; the task panel and workspace-scoped recent-activity feed resolve assignee/label names for display. | `task fields validate dates and assignees and retain history, labels, comments, and watch state`; `recent activity feed displays task field history using member names`; task-panel browser tests |
| FR-TSK-10 | Planned | Partial | Assignees must be workspace members and the endpoint verifies the task belongs to that workspace; assignment UI, notifications, and My Tasks/workload views remain absent. | migration 003/006; `first-account setup creates owner and workspace with a secure session`; `workspace B receives the same 404 for workspace A data across every implemented route` |
| FR-TSK-11 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-TSK-12 | Planned | Partial | Parent-task validation rejects cross-project parents, cycles, and depth beyond five; descendant progress, estimate/story-point roll-ups remain absent. | `task hierarchy rejects self-parent, cycles and levels deeper than five`; `workspace B receives the same 404 for workspace A data across every implemented route` |
| FR-TSK-13 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-TSK-14 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-TSK-15 | Planned | Partial | Task/subtask soft-delete, restore and scheduled expiry purge exist; author/Admin permission checks and associated-record restoration remain absent. | `deleting a task removes its subtasks`; `expired task trash is purged and can no longer be restored` |
| FR-TSK-16 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-REL-01 | Built | Done | One-level subtasks persist status and workspace-member assignees; parent progress is displayed in tracker and project task views with empty/loading/error/read-only states. | `subtasks support status, workspace-member assignees, progress rollup, and scoped access`; `task subtasks have status, assignee, rollup progress, and workspace relations`; `task relationship load errors are visible and retryable` |
| FR-REL-02 | Built | Done | Same-workspace relations work across projects, display direction from either task, and can be created or removed; foreign-workspace resources return the same 404 as unknown IDs. | `relations work across same-workspace projects, display direction, and reject every blocking cycle`; `task subtasks have status, assignee, rollup progress, and workspace relations` |
| FR-REL-03 | Built | Done | Blocking edges are serialized per workspace and recursive traversal refuses both three-task and longer cycles without storing the rejected relation. | `relations work across same-workspace projects, display direction, and reject every blocking cycle` |
| FR-REL-04 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-REL-05 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-REL-06 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-REL-07 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-REL-08 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-FLD-01 | Built | Done | Project Owners/Admins can define text, number, date, choice and checkbox fields with case-insensitive unique names; basic definitions were missing from `backup/pre-copilot`. | `custom fields validate task values, clean removed choices, and enforce workspace roles`; `custom fields support saved filters and axe checks in light theme`; project custom-field manager error and viewer tests |
| FR-FLD-02 | Built | Done | Members can set and clear typed task values; server validation, scoped reads/writes, audit/outbox, and task-panel loading/empty/error/read-only states are implemented. Missing from `backup/pre-copilot`. | `custom fields validate task values, clean removed choices, and enforce workspace roles`; `custom task fields can be saved without serious axe findings in light theme`; `viewer custom task fields are read-only and loading errors can be retried` |
| FR-FLD-03 | Built | Done | Removed choices clear task values and dependent saved-view filters; deleting a field cascades its values and clears saved-view references. Missing from `backup/pre-copilot`. | `custom fields validate task values, clean removed choices, and enforce workspace roles` |
| FR-FLD-04 | Built | Partial | Value changes are audit/outbox events, but task history presentation and Excel export columns are not implemented. | `custom fields validate task values, clean removed choices, and enforce workspace roles`; no history/export acceptance test |
| FR-FLD-05 | Planned | Done | Custom-field columns, filters, grouping and sorting are available in the tracker list and project task table; private project field views can save/apply filters. Missing from `backup/pre-copilot`. | `custom fields appear and can be filtered, grouped and sorted in the tracker list in light theme`; same browser test in dark theme; `custom fields support saved filters and axe checks in light theme`; same browser test in dark theme |
| FR-FLD-06 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-FLD-07 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-VWS-01 | Built | Done | List groups by status/assignee/priority/label/none, sorts, collapses groups, supports quick-add, inline status/assignee, selection, and 100-row windows. A 10,000-task render meets the under-one-second acceptance threshold. | `list groups, selects, edits assignees, and renders tasks in 100-row windows`; `a 10,000-task tracker renders its first 100 rows in under one second`; list axe checks |
| FR-VWS-02 | Built | Done | Board columns follow project statuses; exact-position drag/drop works within and between columns, and Shift+Arrow moves announce the change. | `board task positioning persists exact order and enforces writer permissions and workspace 404s`; `board cards can be dragged to an exact position within their status column`; `board cards can be dragged between status columns`; `board keyboard moves persist status and announce the change` |
| FR-VWS-03 | Built | Done | Backlog and sprint sections support task drag/drop, a per-row sprint selector, inline story points, sprint creation, and explicit loading/empty/error/permission-denied states. | `project backlog creates scoped sprints, assigns tasks, validates points, and enforces roles`; `project backlog supports sprint assignment and story points without serious light-theme axe findings` (light/dark); permission/loading/empty-state browser test (light/dark) |
| FR-VWS-04 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-VWS-05 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-VWS-06 | Built | Partial | Daily checklist screen exists; full BRD workflow and behavior test absent. | App.jsx daily view |
| FR-VWS-07 | Built | Done | My Tasks lists caller-assigned tasks across projects in the required date groups; Inbox derives due/overdue reminders. Completing a task updates its project. Loading, empty, error, and denied states are present. | `My Tasks and Inbox aggregate assigned work only across the caller membership scope`; `My Tasks completes assigned work and Inbox shows due reminders` (light/dark); empty/loading/permission/axe browser tests |
| FR-VWS-08 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-VWS-09 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-VWS-10 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-VWS-11 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-VWS-12 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-VWS-13 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-SPR-01 | Built | Done | Sprint create, edit and delete support name, goal and optional dates; invalid date ordering is rejected. | `sprint lifecycle defaults dates, inherits assignments, snapshots completion, and records scoped events`; `sprints support editing, task creation, bulk assignment, completion snapshots and deletion` (light/dark) |
| FR-SPR-02 | Built | Done | Starting a sprint defaults missing dates to a 14-day interval and refuses a second active sprint in the project. | `sprint lifecycle defaults dates, inherits assignments, snapshots completion, and records scoped events`; lifecycle browser test (light/dark) |
| FR-SPR-03 | Built | Done | Tasks can be assigned by drag/drop, sprint selector, task creation and bulk action; subtasks inherit parent sprint; only planned/active sprints accept tasks. | lifecycle PostgreSQL test; `project backlog supports sprint assignment and story points` and `tasks can be assigned to a sprint using the keyboard` (light/dark) |
| FR-SPR-04 | Built | Done | Sprint sections display task, done-task, total-point and done-point totals; story points validate and update those totals. | `sprint lifecycle defaults dates, inherits assignments, snapshots completion, and records scoped events`; sprint lifecycle browser test (light/dark) |
| FR-SPR-05 | Built | Done | Completion moves unfinished tasks to backlog or a planned sprint, retains a snapshot, and makes completed work read-only. | lifecycle PostgreSQL test; `sprints support editing, task creation, bulk assignment, completion snapshots and deletion` (light/dark) |
| FR-SPR-06 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-SPR-07 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-SPR-08 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-SPR-09 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-SPR-10 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-SRC-01 | Built | Done | The original tracker had broad client-side title/key-ish matching. Project task search now queries the caller-authorized project's task list by title or key as input changes, with query validation and visible search/denied/empty states. | `project task search matches titles and keys within the authorized project`; `project task search, filters, grouping, and saved sort choices work` (light/dark); `project task search shows a permission error` (light/dark) |
| FR-SRC-02 | Built | Done | The original tracker had workstream, owner, status, and text filters only. Project tasks now support AND-combined status, assignee (Me/unassigned/member), priority, label, due-date category, sprint, hide-done and show-subtasks filters with an active count and clear action. | `project task search, filters, grouping, and saved sort choices work` (light/dark); `workspace B receives the same 404 for workspace A data across every implemented route` |
| FR-SRC-03 | Built | Done | Basic tracker sorting/grouping existed, but project task grouping and per-project preference persistence did not. Project task views now group by status, assignee, priority, label or none; sort by key, title, priority, due, status, created or updated in either direction; and persist those choices under the workspace/project-specific browser key. | `project task search, filters, grouping, and saved sort choices work` (light/dark) |
| FR-SRC-04 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-SRC-05 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-SRC-06 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-SRC-07 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-SRC-08 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-SRC-09 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-COL-01 | Built | Done | Basic comments and Markdown display existed; author edit, author/Admin delete, and edited markers are implemented. | `comments edit by authors, notify exact mentions, start watching, and scope activity feeds`; `comment mentions autocomplete and authors can edit or delete comments` (light/dark) |
| FR-COL-02 | Built | Done | Mention autocomplete, exact longest-name matching, persistent notifications, and automatic watching for mentioned members are implemented. | `comments edit by authors, notify exact mentions, start watching, and scope activity feeds`; `comment mentions autocomplete and authors can edit or delete comments` (light/dark) |
| FR-COL-03 | Built | Partial | Manual watch/unwatch existed and mention recipients now start watching; automatic watch on create/assignment and notifications to watchers for comments/status changes remain incomplete. | Task watch state API test; mention watcher assertions in collaboration API test |
| FR-COL-04 | Built | Done | Task history existed; workspace and project activity feeds now include actors, actions, context, and task links. | `comments edit by authors, notify exact mentions, start watching, and scope activity feeds`; `workspace and project activity is contextual and links to tasks` (light/dark) |
| FR-COL-05 | Partial | Done | Four-second synchronization now covers project tasks, comments/history, and activity; a browser test verifies a remote project-task change appears without reload within the five-second assertion window. | `project task changes from another session appear without reloading`; project ActivityPage and TaskDialog refresh intervals |
| FR-COL-06 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-COL-07 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-NTF-01 | Built | Done | An overdue-task popover existed; assignment, mention, watched-task comment/status and accepted-invitation notifications are now persisted, and a live-count bell and Inbox list them. Actors are excluded. | `notification inbox covers assignment, watched task changes, invitation acceptance, and read state`; `comments edit by authors, notify exact mentions, start watching, and scope activity feeds`; `notification bell stays available from Inbox and shows errors` (light/dark) |
| FR-NTF-02 | Built | Done | No persisted read state existed; recipient-scoped individual/read-all endpoints now update unread counts optimistically and restore state on API failure. | `notification inbox covers assignment, watched task changes, invitation acceptance, and read state`; `My Tasks completes assigned work and Inbox shows due reminders` (light/dark) |
| FR-NTF-03 | Built | Partial | Overdue reminders are derived in the UI; due-today/Inbox semantics and tests absent. | Notifications.jsx; utils.js |
| FR-NTF-04 | Built | Partial | Legacy implementation exists but does not meet the full BRD acceptance criterion; no named complete acceptance test. | src/ and server/routes/legacy.js close-out behavior |
| FR-NTF-05 | Built | Partial | Password-reset API existed without email; SMTP-configurable password-reset mail and request/reset UI are now implemented. Invitations cannot send email because invitation create/accept routes are not implemented yet. SMTP is optional and reset requests retain a generic response when unconfigured. | `password reset requests send tokenized mail when configured and preserve generic responses`; `SMTP email service builds reset links and remains usable without SMTP configuration`; `password reset request gives a generic confirmation and reset link returns to sign in` |
| FR-NTF-06 | Planned | Partial | Basic email enabled/digest-minute preferences exist; per-event/channel settings and tests are incomplete. | notification_preferences migration and endpoints |
| FR-NTF-07 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-NTF-08 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-FIL-01 | Built | Done | PostgreSQL-backed upload/list routes and task-panel picker/drop UI enforce 10 MB per file, 25 files per task, and a configurable 500 MB default workspace quota. Members/Owners can upload; Viewer denial, errors, empty/loading and read-only states are explicit. | `task attachments enforce upload limits, safe download headers, and workspace isolation`; `task attachments support picker and drop upload with read-only viewer state` (light/dark) |
| FR-FIL-02 | Built | Done | Content type is sniffed from file signatures; downloads default to attachment, and only PNG/JPEG/GIF/WebP/PDF can be inline. Responses set `nosniff` and a sandbox CSP. | `task attachments enforce upload limits, safe download headers, and workspace isolation`; HTML is returned as `application/octet-stream` and cannot be made inline |
| FR-FIL-03 | Built | Partial | Uploads create task history entries and workspace audit/outbox records. Attachment removal by uploader/Admin/Owner is not implemented. | `task attachments enforce upload limits, safe download headers, and workspace isolation`; removal route/UI absent |
| FR-FIL-04 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-FIL-05 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-FIL-06 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-FIL-07 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-RPT-01 | Built | Done | The original tracker had a task-completion/status summary only. The new workspace dashboard provides assigned open/due/overdue/done-this-week counts, project progress, member workload, unassigned work and recent task activity; aggregates match My Tasks. | `workspace reports reconcile task data and shared dashboards stay read-only and scoped`; `home reports and shared custom dashboards work` (light/dark) |
| FR-RPT-02 | Built | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-RPT-03 | Planned | Done | No custom dashboard model or UI existed in the original code. Members can create and edit dashboards with count/status/assignee/priority/time widgets and status/priority/assignee/date filters; sharing makes the saved dashboard visible read-only to workspace members. | `workspace reports reconcile task data and shared dashboards stay read-only and scoped`; `home reports and shared custom dashboards work`; reports axe scans (light/dark) |
| FR-RPT-04 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-RPT-05 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-RPT-06 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-IMP-01 | Built | Done | Project export provides Excel Tasks/Summary/Subtasks sheets and a CSV with task key, all required task fields, sprint, points, repeat rule, subtasks and custom-field values. | `CSV import previews, dry-runs, batches, and safely undoes project tasks`; `project CSV import mapping and exports are accessible` (light/dark) |
| FR-IMP-02 | Built | Partial | Generic CSV import, history, progress and undo exist, but the original close-out source dataset is absent and imported people remain owner-name text rather than claimable placeholders. | `CSV import previews, dry-runs, batches, and safely undoes project tasks`; original source dataset/claimable-placeholder support unavailable |
| FR-IMP-03 | Planned | Done | CSV export uses the same columns the importer reads; import covers task key, status, date, notes, owner, labels, sprint, points, repeat rule, subtasks and custom fields. | `CSV import previews, dry-runs, batches, and safely undoes project tasks`; `project CSV import mapping and exports are accessible` (light/dark) |
| FR-IMP-04 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-IMP-05 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-IMP-06 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AUTO-01 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AUTO-02 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AUTO-03 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AUTO-04 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AUTO-05 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AUTO-06 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-TIM-01 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-TIM-02 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-TIM-03 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-TIM-04 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-DOC-01 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-DOC-02 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-DOC-03 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-DOC-04 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-INT-01 | Planned | Partial | Personal/service tokens, workspace/project scopes, bearer auth, role limits, persistent 600/min rate limit, idempotency, version-prefix routing and OpenAPI docs exist. The OpenAPI inventory is incomplete, cursors are offset-based rather than stable keysets, and version/deprecation policy is not implemented. | `public API tokens enforce workspace/project scopes, idempotency, rate headers, and immediate revocation`; `workspace integrations create tokens and webhooks with one-time secret states` (light/dark) |
| FR-INT-02 | Planned | Partial | Signed webhook deliveries, durable retry logs, resend and auto-pause exist. Owner notification on pause and all member add/remove events are not implemented. | `webhook endpoints sign events, record retries, pause after failure, and support resend`; `workspace integrations create tokens and webhooks with one-time secret states` (light/dark) |
| FR-INT-03 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-INT-04 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-INT-05 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-INT-06 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-ADM-01 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-ADM-02 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-ADM-03 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-ADM-04 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-ADM-05 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-ADM-06 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AI-01 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AI-02 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AI-03 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AI-04 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-AI-05 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-MOB-01 | Partial | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-MOB-02 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-MOB-03 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-MOB-04 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-MOB-05 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |
| FR-BRN-01 | Built | Partial | App/package/browser surfaces use Cortex Tracker; old branding remains only in unlinked historical PDFs and legacy preference migration keys. | `legacy branding is absent from page titles and visible text in light/dark theme`; `legacy browser preferences migrate to Cortex keys in light/dark theme` |
| FR-BRN-02 | Planned | Missing | No implementation for this capability was found in the repository. | No route/component/schema or named test identified |

## Business rules (BRL-01 to BRL-26)

| ID | ACTUAL status | Code evidence and gap | Test evidence |
|---|---|---|---|
| BRL-01 | Partial | Some password pattern checks and in-memory sign-in throttling; common-password coverage, all rate limits and tests incomplete. | No named rule-complete acceptance test |
| BRL-02 | Partial | 30-day session created, but sliding renewal is absent. | No named rule-complete acceptance test |
| BRL-03 | Partial | Password reset token expiry exists; invitations absent and reset expiry/one-use not tested. | No named rule-complete acceptance test |
| BRL-04 | Partial | Workspace name has length check; other entity limits cannot be applied without those entities. | No named rule-complete acceptance test |
| BRL-05 | Partial | Project keys are constrained to 2-8 uppercase alphanumerics and unique per workspace; sequential task numbers are transactional and never reused. | `project creation applies workspace permissions, creates default statuses, and rejects duplicate keys`; `project tasks receive unique sequential keys under concurrent creates and never reuse deleted numbers` |
| BRL-06 | Partial | Title has basic validation; BRD estimate, points, comments and mentions rules absent. | No named rule-complete acceptance test |
| BRL-07 | Partial | Legacy date/time fields; timezone setting validation exists but full date/time validation remains absent. | `workspace timezone defaults to Lagos, validates updates, and records changes`; no rule-complete date/time acceptance test |
| BRL-08 | Partial | Project status entities enforce categories and at least one open/done status; remaining BRD-wide status rules are not fully covered. | `project status and label management enforce roles, reassignment, uniqueness, and event recording` |
| BRL-09 | Partial | Project status and label entities plus typed project custom fields exist; broader BRD-wide entity rules and complete permission coverage remain incomplete. | `project status and label management enforce roles, reassignment, uniqueness, and event recording`; `custom fields validate task values, clean removed choices, and enforce workspace roles` |
| BRL-10 | Done | Workspace-scoped task relations enforce valid endpoints, self-link rejection, duplicate protection, and blocking-cycle prevention at arbitrary chain lengths. | `relations work across same-workspace projects, display direction, and reject every blocking cycle` |
| BRL-11 | Done | One active sprint per project; task assignments are limited to planned/active sprints; completion moves unfinished work to a planned sprint or backlog, snapshots the final scope, and freezes completed work. | `sprint lifecycle defaults dates, inherits assignments, snapshots completion, and records scoped events`; `sprints support editing, task creation, bulk assignment, completion snapshots and deletion` (light/dark) |
| BRL-12 | Partial | Project archive/restore and read-only writes are implemented; broader archived-entity behavior remains incomplete. | `projects archive read-only, restore, enforce cross-workspace 404, and require a typed delete name` |
| BRL-13 | Partial | Last-owner checks and typed workspace-delete name exist; transactional concurrency/test coverage incomplete. | No named rule-complete acceptance test |
| BRL-14 | Partial | Member-created-task and Admin deletion rules are enforced; comments are hidden with their task and comment author/Admin rules exist. Relation deletion exists; file lifecycle and relation handling when a task is trashed remain unverified. | `task comments and deletion enforce roles and workspace-scoped 404s`; `relations work across same-workspace projects, display direction, and reject every blocking cycle` |
| BRL-15 | Partial | Attachment size/count limits, configurable workspace quota, signature sniffing, safe disposition, `nosniff` and sandbox CSP are implemented. The 500 MB default and every permitted inline type lack direct assertions. | `task attachments enforce upload limits, safe download headers, and workspace isolation` |
| BRL-16 | Done | Markdown is rendered without interpreting HTML; http/https/mailto links stay active and unsafe schemes render as text. | `task panel markdown, comments, and controls work without serious axe findings in light theme`; same browser test in dark theme |
| BRL-17 | Done | Cookie-authenticated cross-origin writes are rejected; bearer-token requests work without an Origin header. | `public API tokens enforce workspace/project scopes, idempotency, rate headers, and immediate revocation` |
| BRL-18 | Partial | Implemented task, subtask, relation, comment, attachment, custom-field, field-view, sprint, project, status and label routes return workspace-scoped 404s; links and general saved views remain absent. | `workspace B receives the same 404 for workspace A data across every implemented route`; `task attachments enforce upload limits, safe download headers, and workspace isolation`; `project backlog creates scoped sprints, assigns tasks, validates points, and enforces roles`; `task comments and deletion enforce roles and workspace-scoped 404s`; relation/custom-field scope tests |
| BRL-19 | Missing | No field-level optimistic conflict checks. | No named rule-complete acceptance test |
| BRL-20 | Missing | No recurrence engine. | No named rule-complete acceptance test |
| BRL-21 | Missing | No all-or-nothing bulk API. | No named rule-complete acceptance test |
| BRL-22 | Missing | No cursor pagination. | No named rule-complete acceptance test |
| BRL-23 | Partial | All implemented task/sync and project routes require workspace membership; invitation, link and general saved-view resources remain absent. Attachments, field values and project field views are workspace-scoped. | `tracker data and writes require sign-in and a workspace`; `workspace B receives the same 404 for workspace A data across every implemented route`; `task attachments enforce upload limits, safe download headers, and workspace isolation`; `custom fields validate task values, clean removed choices, and enforce workspace roles` |
| BRL-24 | Partial | Workspace soft-delete and owner restore exist; purge scheduling and deadlines do not. | No named rule-complete acceptance test |
| BRL-25 | Partial | The 600/min token limit, CSV 20 MB/50,000-row limits and five-level subtask limit are implemented; other listed limits remain absent or unverified. | `public API tokens enforce workspace/project scopes, idempotency, rate headers, and immediate revocation`; CSV import and subtask tests |
| BRL-26 | Missing | No policy model that can tighten defaults. | No named rule-complete acceptance test |

## Non-functional requirements

| ID | ACTUAL status | Evidence and gap | Test evidence |
|---|---|---|---|
| NFR-PERF | Partial | A 20,000-task `/api/sync` benchmark measured 170.44 ms once; the 10,000-task first-page browser render is under one second. Production-load p95 and full browser interaction performance remain unverified. | `scripts/benchmark-tasks.js`; `a 10,000-task tracker renders its first 100 rows in under one second` |
| NFR-SCALE | Missing | No load test or shared distributed rate/session store. | No qualifying named acceptance test |
| NFR-AVAIL | Partial | Health route exists; no backup/recovery verification. | No qualifying named acceptance test |
| NFR-SEC | Partial | Workspace-scoped membership, role gates, task deletion permissions, secure Markdown and cross-workspace 404s are tested; a complete ASVS review is not complete. | `workspace B receives the same 404 for workspace A data across every implemented route`; task permissions and Markdown browser tests |
| NFR-PRIV | Missing | No export/deletion/retention tooling. | No qualifying named acceptance test |
| NFR-A11Y | Partial | axe WCAG 2.1 A/AA scans cover setup, sign-in, auth-error, list, board, backlog and sprint lifecycle, My Tasks/Inbox, task dialog, activity feed, custom fields, project screens, SRC project-task filters/grouping and INT integration controls in both themes; manual review and complete interaction/state coverage are absent. | `test/browser/accessibility.spec.js` and `test/browser/tasks.spec.js` (110 scans) |
| NFR-BROWSER | Missing | No cross-browser automation. | No qualifying named acceptance test |
| NFR-I18N | Missing | No localization infrastructure. | No qualifying named acceptance test |
| NFR-DATA | Partial | Postgres transaction wrapper exists; generic JSONB data lacks domain integrity constraints. | No qualifying named acceptance test |
| NFR-OBS | Partial | Health endpoint and console logging only. | No qualifying named acceptance test |
| NFR-MAINT | Partial | node:test, Vite build, and a GitHub Actions workflow exist; hosted workflow execution and lint/type checks remain unverified/unavailable. | `docs/QA_LOG.md`; hosted workflow has not run |
| NFR-USAB | Missing | No pilot/user evidence. | No qualifying named acceptance test |

## Acceptance scenarios (T-01 to T-19)

| ID | ACTUAL status | Evidence and gap | Test evidence |
|---|---|---|---|
| T-01 | Partial | Setup API tested; second visitor invitation refusal not covered. | No named end-to-end scenario |
| T-02 | Partial | Same wrong-password message implemented; rate-limit/timing scenario absent. | No named end-to-end scenario |
| T-03 | Missing | No complete implementation/scenario matching the acceptance criterion. | No named end-to-end scenario |
| T-04 | Missing | No complete implementation/scenario matching the acceptance criterion. | No named end-to-end scenario |
| T-05 | Done | A→B→C→A is refused with a clear cycle error and no rejected edge is stored; longer cycles are also covered. | `relations work across same-workspace projects, display direction, and reject every blocking cycle` |
| T-06 | Missing | No complete implementation/scenario matching the acceptance criterion. | No named end-to-end scenario |
| T-07 | Missing | No complete implementation/scenario matching the acceptance criterion. | No named end-to-end scenario |
| T-08 | Missing | No complete implementation/scenario matching the acceptance criterion. | No named end-to-end scenario |
| T-09 | Missing | No complete implementation/scenario matching the acceptance criterion. | No named end-to-end scenario |
| T-10 | Missing | No complete implementation/scenario matching the acceptance criterion. | No named end-to-end scenario |
| T-11 | Partial | A 20,000-task sync benchmark is measured once, and the 10,000-task list renders its first 100 rows in under one second; the board scroll/frame-stall criteria and broader browser performance are not measured. | `scripts/benchmark-tasks.js`; `a 10,000-task tracker renders its first 100 rows in under one second` |
| T-12 | Missing | No complete implementation/scenario matching the acceptance criterion. | No named end-to-end scenario |
| T-13 | Partial | Workspace delete routes exist; scenario not tested. | No named end-to-end scenario |
| T-14 | Missing | No complete implementation/scenario matching the acceptance criterion. | No named end-to-end scenario |
| T-15 | Partial | Failures retry with backoff, pause after repeated failures, log attempts, and support resend; owner notification and a full-day outage scenario are absent. | `webhook endpoints sign events, record retries, pause after failure, and support resend` |
| T-16 | Missing | No complete implementation/scenario matching the acceptance criterion. | No named end-to-end scenario |
| T-17 | Partial | Named PostgreSQL test checks owner/admin/member/viewer on implemented workspace routes and outsider 404; the broader project/task permission matrix is not implemented. | `workspace APIs enforce implemented role access and emit transactional audit/outbox events` |
| T-18 | Partial | Member removal and last-owner leave paths are tested, and implemented workspace role gates are covered; removing Owners as Admin and all leave-role cases remain untested. | `first-account setup creates owner and workspace with a secure session`; role-access test |
| T-19 | Done | A bearer-token request without Origin succeeds and a cookie-authenticated cross-origin write is refused. | `public API tokens enforce workspace/project scopes, idempotency, rate headers, and immediate revocation` |

## Recomputed totals

| Status | Count |
|---|---:|
| Done | 49 |
| Partial | 61 |
| Missing | 118 |
| Divergent | 0 |
| **Total rows** | **228** |

The BRD labels 75 of 171 functional requirements Built (44%). Actual fully complete and named-test-backed rows: **49 of 228** overall; BRD labels are retained per row but not treated as evidence.

## Extra / undocumented behavior (preserve)

- Daily close-out checklist fields and workstream/owner option lists.
- Local theme/view/sidebar preferences, polling and legacy task number behavior.
- Placeholder cleanup and browser-generated Excel export.
- Global generic JSONB collections retained for compatibility; they are not workspace-safe.
