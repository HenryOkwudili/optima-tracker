# Gap Analysis

Generated 1 December 2026 from `docs/BRD.md` and `docs/requirements.csv`. “Divergent” is used only when current behavior conflicts with an explicit BRD rule.

## Functional requirements

| ID | BRD status | ACTUAL status | Evidence | Gap | Phase | Effort |
|---|---|---|---|---|---|---|
| FR-AUT-01 | Built | Partial | server.js setup/login routes use scrypt and constant-time password verification | Complete breach/reuse/admin policy and lockout behavior | Phase 1 | M |
| FR-AUT-02 | Built | Partial | server.js first-account setup creates owner/workspace; setup is single-run | Invitation-only account creation remains to build | Phase 1 | M |
| FR-AUT-03 | Built | Done | server.js creates a random hashed 30-day sliding session and revokes it on logout | Verify sliding renewal and session-list UI | Phase 1 | M |
| FR-AUT-04 | Built | Partial | Password-reset request and submit routes create 1-hour reset rows and revoke sessions | Add email delivery and full retry/rate-limit behavior | Phase 1 | M |
| FR-AUT-05 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUT-06 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUT-07 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUT-08 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUT-09 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUT-10 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUT-11 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUT-12 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUT-13 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUT-14 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUT-15 | Partial | Partial | server.js: no password policy UI or authentication; no password code | Missing password breach/reuse policy and authenticated password flows | Phase 1 | M |
| FR-WSP-01 | Built | Partial | server.js workspace switch/list/create routes and workspace_members exist | Complete workspace switch UI and cross-workspace isolation tests | Phase 1 | M |
| FR-WSP-02 | Built | Partial | workspace_members and requireWorkspaceRole cover owner/admin/member/viewer | Apply the matrix to every project/task/workspace endpoint | Phase 1 | L |
| FR-WSP-03 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-WSP-04 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-WSP-05 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-WSP-06 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-WSP-07 | Partial | Partial | BRD and README diverge: no workspace model; server has no workspace deletion | Missing workspace restore/purge model and authorization | Phase 1 | L |
| FR-WSP-08 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-WSP-09 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-WSP-10 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-WSP-11 | Planned | Partial | workspaces.timezone defaults to Africa/Lagos and settings endpoint updates it | Add due-time semantics and scheduled-job timezone execution | Phase 1 | M |
| FR-WSP-12 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-PRJ-01 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-PRJ-02 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-PRJ-03 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-PRJ-04 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-PRJ-05 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-PRJ-06 | Built | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-PRJ-07 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-PRJ-08 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-PRJ-09 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-TSK-01 | Built | Partial | server.js generic tasks/subtasks collections; src/App.jsx and TaskDialog.jsx implement task CRUD fields | Missing authentication/workspace/project boundaries, history, server conflict detection and complete built behavior | Phase 2 | M |
| FR-TSK-02 | Built | Partial | server.js generic tasks/subtasks collections; src/App.jsx and TaskDialog.jsx implement task CRUD fields | Missing authentication/workspace/project boundaries, history, server conflict detection and complete built behavior | Phase 2 | M |
| FR-TSK-03 | Built | Partial | server.js generic tasks/subtasks collections; src/App.jsx and TaskDialog.jsx implement task CRUD fields | Missing authentication/workspace/project boundaries, history, server conflict detection and complete built behavior | Phase 2 | M |
| FR-TSK-04 | Built | Partial | server.js generic tasks/subtasks collections; src/App.jsx and TaskDialog.jsx implement task CRUD fields | Missing authentication/workspace/project boundaries, history, server conflict detection and complete built behavior | Phase 2 | M |
| FR-TSK-05 | Built | Partial | server.js generic tasks/subtasks collections; src/App.jsx and TaskDialog.jsx implement task CRUD fields | Missing authentication/workspace/project boundaries, history, server conflict detection and complete built behavior | Phase 2 | M |
| FR-TSK-06 | Built | Partial | server.js generic tasks/subtasks collections; src/App.jsx and TaskDialog.jsx implement task CRUD fields | Missing authentication/workspace/project boundaries, history, server conflict detection and complete built behavior | Phase 2 | M |
| FR-TSK-07 | Built | Partial | server.js generic tasks/subtasks collections; src/App.jsx and TaskDialog.jsx implement task CRUD fields | Missing authentication/workspace/project boundaries, history, server conflict detection and complete built behavior | Phase 2 | M |
| FR-TSK-08 | Built | Partial | server.js generic tasks/subtasks collections; src/App.jsx and TaskDialog.jsx implement task CRUD fields | Missing authentication/workspace/project boundaries, history, server conflict detection and complete built behavior | Phase 2 | M |
| FR-TSK-09 | Built | Partial | server.js generic tasks/subtasks collections; src/App.jsx and TaskDialog.jsx implement task CRUD fields | Missing authentication/workspace/project boundaries, history, server conflict detection and complete built behavior | Phase 2 | M |
| FR-TSK-10 | Planned | Missing | No matching richer task implementation | Implement per BRD acceptance criteria | Phase 2 | L |
| FR-TSK-11 | Planned | Missing | No matching richer task implementation | Implement per BRD acceptance criteria | Phase 2 | L |
| FR-TSK-12 | Planned | Missing | No matching richer task implementation | Implement per BRD acceptance criteria | Phase 2 | L |
| FR-TSK-13 | Planned | Missing | No matching richer task implementation | Implement per BRD acceptance criteria | Phase 2 | L |
| FR-TSK-14 | Planned | Missing | No matching richer task implementation | Implement per BRD acceptance criteria | Phase 2 | L |
| FR-TSK-15 | Planned | Partial | migration 002 adds deleted/purge timestamps; delete hides task/subtasks and restore brings them back | Add purge worker and Admin/person-who-deleted restore permissions | Phase 1 | M |
| FR-TSK-16 | Planned | Missing | No matching richer task implementation | Implement per BRD acceptance criteria | Phase 2 | L |
| FR-REL-01 | Built | Partial | TaskDialog.jsx and server.js implement one-level subtasks and progress UI | Missing nesting limits/relational integrity and full recurrence behavior | Phase 2 | M |
| FR-REL-02 | Built | Missing | No relation or recurrence implementation in server.js | Implement loop-safe relations and recurrence | Phase 2 | L |
| FR-REL-03 | Built | Missing | No relation or recurrence implementation in server.js | Implement loop-safe relations and recurrence | Phase 2 | L |
| FR-REL-04 | Built | Missing | No relation or recurrence implementation in server.js | Implement loop-safe relations and recurrence | Phase 2 | L |
| FR-REL-05 | Built | Missing | No relation or recurrence implementation in server.js | Implement loop-safe relations and recurrence | Phase 2 | L |
| FR-REL-06 | Planned | Missing | No custom recurrence or dependency scheduling implementation | Implement per BRD acceptance criteria | Phase 2 | L |
| FR-REL-07 | Planned | Missing | No custom recurrence or dependency scheduling implementation | Implement per BRD acceptance criteria | Phase 2 | L |
| FR-REL-08 | Planned | Missing | No custom recurrence or dependency scheduling implementation | Implement per BRD acceptance criteria | Phase 2 | L |
| FR-FLD-01 | Built | Missing | No custom field tables or task-field APIs | Implement field definitions and values | Phase 2 | M |
| FR-FLD-02 | Built | Missing | No custom field tables or task-field APIs | Implement field definitions and values | Phase 2 | M |
| FR-FLD-03 | Built | Missing | No custom field tables or task-field APIs | Implement field definitions and values | Phase 2 | M |
| FR-FLD-04 | Built | Missing | No custom field tables or task-field APIs | Implement field definitions and values | Phase 2 | M |
| FR-FLD-05 | Planned | Missing | No custom field tables or task-field APIs | Implement field definitions and values | Phase 2 | M |
| FR-FLD-06 | Planned | Missing | No custom field tables or task-field APIs | Implement field definitions and values | Phase 2 | M |
| FR-FLD-07 | Planned | Missing | No custom field tables or task-field APIs | Implement field definitions and values | Phase 2 | M |
| FR-VWS-01 | Built | Partial | src/App.jsx, KanbanBoard.jsx and list UI implement basic list/board/daily-like behavior | Missing backlog/timeline/calendar parity and BRD keyboard/filter semantics | Phase 3 | M |
| FR-VWS-02 | Built | Partial | src/App.jsx, KanbanBoard.jsx and list UI implement basic list/board/daily-like behavior | Missing backlog/timeline/calendar parity and BRD keyboard/filter semantics | Phase 3 | M |
| FR-VWS-03 | Built | Partial | src/App.jsx, KanbanBoard.jsx and list UI implement basic list/board/daily-like behavior | Missing backlog/timeline/calendar parity and BRD keyboard/filter semantics | Phase 3 | M |
| FR-VWS-04 | Built | Partial | src/App.jsx, KanbanBoard.jsx and list UI implement basic list/board/daily-like behavior | Missing backlog/timeline/calendar parity and BRD keyboard/filter semantics | Phase 3 | M |
| FR-VWS-05 | Built | Partial | src/App.jsx, KanbanBoard.jsx and list UI implement basic list/board/daily-like behavior | Missing backlog/timeline/calendar parity and BRD keyboard/filter semantics | Phase 3 | M |
| FR-VWS-06 | Built | Partial | src/App.jsx, KanbanBoard.jsx and list UI implement basic list/board/daily-like behavior | Missing backlog/timeline/calendar parity and BRD keyboard/filter semantics | Phase 3 | M |
| FR-VWS-07 | Built | Partial | src/App.jsx, KanbanBoard.jsx and list UI implement basic list/board/daily-like behavior | Missing backlog/timeline/calendar parity and BRD keyboard/filter semantics | Phase 3 | M |
| FR-VWS-08 | Planned | Missing | No table, swimlane, workload, Gantt, share or M-menu implementation | Implement after core and time tracking | Phase 3 | L |
| FR-VWS-09 | Planned | Missing | No table, swimlane, workload, Gantt, share or M-menu implementation | Implement after core and time tracking | Phase 3 | L |
| FR-VWS-10 | Planned | Missing | No table, swimlane, workload, Gantt, share or M-menu implementation | Implement after core and time tracking | Phase 3 | L |
| FR-VWS-11 | Planned | Missing | No table, swimlane, workload, Gantt, share or M-menu implementation | Implement after core and time tracking | Phase 3 | L |
| FR-VWS-12 | Planned | Missing | No table, swimlane, workload, Gantt, share or M-menu implementation | Implement after core and time tracking | Phase 3 | L |
| FR-VWS-13 | Planned | Missing | No table, swimlane, workload, Gantt, share or M-menu implementation | Implement after core and time tracking | Phase 3 | L |
| FR-SPR-01 | Built | Missing | No sprint entities or sprint APIs | Implement sprint lifecycle and reporting | Phase 3 | L |
| FR-SPR-02 | Built | Missing | No sprint entities or sprint APIs | Implement sprint lifecycle and reporting | Phase 3 | L |
| FR-SPR-03 | Built | Missing | No sprint entities or sprint APIs | Implement sprint lifecycle and reporting | Phase 3 | L |
| FR-SPR-04 | Built | Missing | No sprint entities or sprint APIs | Implement sprint lifecycle and reporting | Phase 3 | L |
| FR-SPR-05 | Built | Missing | No sprint entities or sprint APIs | Implement sprint lifecycle and reporting | Phase 3 | L |
| FR-SPR-06 | Built | Missing | No sprint entities or sprint APIs | Implement sprint lifecycle and reporting | Phase 3 | L |
| FR-SPR-07 | Planned | Missing | No sprint entities or sprint APIs | Implement sprint lifecycle and reporting | Phase 3 | L |
| FR-SPR-08 | Planned | Missing | No sprint entities or sprint APIs | Implement sprint lifecycle and reporting | Phase 3 | L |
| FR-SPR-09 | Planned | Missing | No sprint entities or sprint APIs | Implement sprint lifecycle and reporting | Phase 3 | L |
| FR-SPR-10 | Planned | Missing | No sprint entities or sprint APIs | Implement sprint lifecycle and reporting | Phase 3 | L |
| FR-SRC-01 | Built | Partial | src/App.jsx performs title/filter/sort matching locally | Missing server filtering, cursor pagination, saved/shared views and workspace search | Phase 3 | M |
| FR-SRC-02 | Built | Partial | src/App.jsx performs title/filter/sort matching locally | Missing server filtering, cursor pagination, saved/shared views and workspace search | Phase 3 | M |
| FR-SRC-03 | Built | Partial | src/App.jsx performs title/filter/sort matching locally | Missing server filtering, cursor pagination, saved/shared views and workspace search | Phase 3 | M |
| FR-SRC-04 | Built | Partial | src/App.jsx performs title/filter/sort matching locally | Missing server filtering, cursor pagination, saved/shared views and workspace search | Phase 3 | M |
| FR-SRC-05 | Built | Partial | src/App.jsx performs title/filter/sort matching locally | Missing server filtering, cursor pagination, saved/shared views and workspace search | Phase 3 | M |
| FR-SRC-06 | Planned | Missing | No workspace full-text search/query language | Implement search and saved view module | Phase 3 | L |
| FR-SRC-07 | Planned | Missing | No workspace full-text search/query language | Implement search and saved view module | Phase 3 | L |
| FR-SRC-08 | Planned | Missing | No workspace full-text search/query language | Implement search and saved view module | Phase 3 | L |
| FR-SRC-09 | Planned | Missing | No workspace full-text search/query language | Implement search and saved view module | Phase 3 | L |
| FR-COL-01 | Built | Missing | No comment or activity implementation | Implement collaboration and real-time fallback | Phase 3 | L |
| FR-COL-02 | Built | Missing | No comment or activity implementation | Implement collaboration and real-time fallback | Phase 3 | L |
| FR-COL-03 | Built | Missing | No comment or activity implementation | Implement collaboration and real-time fallback | Phase 3 | L |
| FR-COL-04 | Built | Missing | No comment or activity implementation | Implement collaboration and real-time fallback | Phase 3 | L |
| FR-COL-05 | Partial | Missing | No comment or activity implementation | Implement collaboration and real-time fallback | Phase 3 | L |
| FR-COL-06 | Planned | Missing | No comment or activity implementation | Implement collaboration and real-time fallback | Phase 3 | L |
| FR-COL-07 | Planned | Missing | No comment or activity implementation | Implement collaboration and real-time fallback | Phase 3 | L |
| FR-NTF-01 | Built | Partial | src/components/Notifications.jsx exists and src/App.jsx has notification UI state | No server notification records, preferences or digest worker | Phase 3 | M |
| FR-NTF-02 | Built | Partial | src/components/Notifications.jsx exists and src/App.jsx has notification UI state | No server notification records, preferences or digest worker | Phase 3 | M |
| FR-NTF-03 | Built | Partial | src/components/Notifications.jsx exists and src/App.jsx has notification UI state | No server notification records, preferences or digest worker | Phase 3 | M |
| FR-NTF-04 | Built | Partial | src/components/Notifications.jsx exists and src/App.jsx has notification UI state | No server notification records, preferences or digest worker | Phase 3 | M |
| FR-NTF-05 | Built | Partial | src/components/Notifications.jsx exists and src/App.jsx has notification UI state | No server notification records, preferences or digest worker | Phase 3 | M |
| FR-NTF-06 | Planned | Missing | No due/email/digest preference implementation | Implement notification module | Phase 3 | M |
| FR-NTF-07 | Planned | Missing | No due/email/digest preference implementation | Implement notification module | Phase 3 | M |
| FR-NTF-08 | Planned | Missing | No due/email/digest preference implementation | Implement notification module | Phase 3 | M |
| FR-FIL-01 | Built | Missing | No upload, attachment quota or sandboxed file serving | Implement attachment module | Phase 3 | M |
| FR-FIL-02 | Built | Missing | No upload, attachment quota or sandboxed file serving | Implement attachment module | Phase 3 | M |
| FR-FIL-03 | Built | Missing | No upload, attachment quota or sandboxed file serving | Implement attachment module | Phase 3 | M |
| FR-FIL-04 | Built | Missing | No upload, attachment quota or sandboxed file serving | Implement attachment module | Phase 3 | M |
| FR-FIL-05 | Planned | Missing | No upload, attachment quota or sandboxed file serving | Implement attachment module | Phase 3 | M |
| FR-FIL-06 | Planned | Missing | No upload, attachment quota or sandboxed file serving | Implement attachment module | Phase 3 | M |
| FR-FIL-07 | Planned | Missing | No upload, attachment quota or sandboxed file serving | Implement attachment module | Phase 3 | M |
| FR-RPT-01 | Built | Partial | src/components/Overview.jsx and DashboardHeader.jsx implement project/close-out dashboard UI | No custom dashboard widgets or server reporting | Phase 4 | M |
| FR-RPT-02 | Built | Partial | src/components/Overview.jsx and DashboardHeader.jsx implement project/close-out dashboard UI | No custom dashboard widgets or server reporting | Phase 4 | M |
| FR-RPT-03 | Planned | Missing | No reporting, scheduling or time widgets | Implement reporting after time tracking | Phase 4 | L |
| FR-RPT-04 | Planned | Missing | No reporting, scheduling or time widgets | Implement reporting after time tracking | Phase 4 | L |
| FR-RPT-05 | Planned | Missing | No reporting, scheduling or time widgets | Implement reporting after time tracking | Phase 4 | L |
| FR-RPT-06 | Planned | Missing | No reporting, scheduling or time widgets | Implement reporting after time tracking | Phase 4 | L |
| FR-IMP-01 | Built | Partial | Excel export vendor and UI exist | Missing CSV/tool-specific import, dry run, full export and undo | Phase 4 | M |
| FR-IMP-02 | Built | Missing | No import/export portability implementation | Implement import/export module | Phase 4 | L |
| FR-IMP-03 | Planned | Missing | No import/export portability implementation | Implement import/export module | Phase 4 | L |
| FR-IMP-04 | Planned | Missing | No import/export portability implementation | Implement import/export module | Phase 4 | L |
| FR-IMP-05 | Planned | Missing | No import/export portability implementation | Implement import/export module | Phase 4 | L |
| FR-IMP-06 | Planned | Missing | No import/export portability implementation | Implement import/export module | Phase 4 | L |
| FR-AUTO-01 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUTO-02 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUTO-03 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUTO-04 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUTO-05 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AUTO-06 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-TIM-01 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-TIM-02 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-TIM-03 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-TIM-04 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-DOC-01 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-DOC-02 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-DOC-03 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-DOC-04 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-INT-01 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-INT-02 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-INT-03 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-INT-04 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-INT-05 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-INT-06 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-ADM-01 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-ADM-02 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-ADM-03 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-ADM-04 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-ADM-05 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-ADM-06 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AI-01 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AI-02 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AI-03 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AI-04 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-AI-05 | Planned | Missing | No implementation matching this requirement in server.js or src/ | Build full module per BRD | Phase 1 | L |
| FR-MOB-01 | Partial | Missing | No PWA manifest/service worker/offline module | Implement installable PWA/mobile experience | Phase 6 | M |
| FR-MOB-02 | Planned | Missing | No PWA manifest/service worker/offline module | Implement installable PWA/mobile experience | Phase 6 | M |
| FR-MOB-03 | Planned | Missing | No PWA manifest/service worker/offline module | Implement installable PWA/mobile experience | Phase 6 | M |
| FR-MOB-04 | Planned | Missing | No PWA manifest/service worker/offline module | Implement installable PWA/mobile experience | Phase 6 | M |
| FR-MOB-05 | Planned | Missing | No PWA manifest/service worker/offline module | Implement installable PWA/mobile experience | Phase 6 | M |
| FR-BRN-01 | Built | Done | Cortex Tracker name appears in existing UI and README | Confirm ongoing renaming consistency | Phase 6 | S |
| FR-BRN-02 | Planned | Missing | No trademark clearance audit in repository | Requires manual legal/trademark review | Phase 6 | S |

## Business rules

| ID | BRD status | ACTUAL status | Evidence | Gap | Phase | Effort |
|---|---|---|---|---|---|---|
| BRL-01 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-02 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-03 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-04 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-05 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-06 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-07 | Planned/required | Partial | Task due date/time fields exist; no workspace zone model | Add zone semantics and UTC timestamp boundaries | Phase 1 | M |
| BRL-08 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-09 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-10 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-11 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-12 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-13 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-14 | Planned/required | Partial | Generic task CRUD/subtask deletion exists | Map rule to conforming task state and authorization behavior | Phase 1 | M |
| BRL-15 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-16 | Planned/required | Partial | CSP and generic fields exist; markdown rendering must be verified | Complete and test inert markdown rendering | Phase 1 | M |
| BRL-17 | Planned/required | Partial | Cookie/public API behavior is not implemented as separate server classes | Separate cookie and bearer-token write policy | Phase 1 | M |
| BRL-18 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-19 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-20 | Planned/required | Partial | Generic task CRUD/subtask deletion exists | Map rule to conforming task state and authorization behavior | Phase 1 | M |
| BRL-21 | Planned/required | Partial | Generic task CRUD/subtask deletion exists | Map rule to conforming task state and authorization behavior | Phase 1 | M |
| BRL-23 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-24 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-25 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-26 | Planned/required | Missing | Rule not found as a centralized server or database policy | Implement and test rule server-side | Phase 1 | M |
| BRL-22 | Planned/required | Missing | Sync endpoint is revision-based, not cursor-paged | Add cursor pagination and stable ordering | Phase 3 | M |

## Non-functional requirements

| ID | BRD status | ACTUAL status | Evidence | Gap | Phase | Effort |
|---|---|---|---|---|---|---|
| NFR-PERF (Performance) | Partly verified | Partial | Capacity test only for 100 tasks/300 subtasks | Run 10,000/20,000-task benchmarks and production-like load tests | Phase 1 | M |
| NFR-SCALE (Scalability) | Target | Missing | No shared session/rate-limit store | Add scale-out-safe session and rate-limit infrastructure | Phase 1 | L |
| NFR-AVAIL (Availability and recovery) | Target | Partial | Health endpoint exists; backup schedule depends on hosting | Document backup/restore and RTO evidence | Phase 6 | M |
| NFR-SEC (Security) | Partly verified | Missing | Origin protection absent from account model; no auth implementation | Implement ASVS L2 controls and security review | Phase 1 | L |
| NFR-PRIV (Privacy and compliance) | Planned | Missing | No export/deletion/retention tooling | Implement data portability and retention | Phase 4 | L |
| NFR-A11Y (Accessibility) | Partly verified | Missing | No Playwright/axe pipeline | Add automated axe scans and manual audit plan | Phase 1 | M |
| NFR-BROWSER (Browser and device) | Partly verified | Partial | Chromium UI only | Test latest supported browsers | Phase 6 | M |
| NFR-I18N (Localisation) | Planned | Partial | Browser locale only | Add locale/time-zone architecture | Phase 6 | L |
| NFR-DATA (Data integrity) | Verified | Partial | Postgres transactions and 12 real-DB tests exist | Preserve through migrations and richer modules | Phase 1 | M |
| NFR-OBS (Observability) | Planned | Partial | Basic logs and health check | Add structured logs, metrics and tracing | Phase 6 | M |
| NFR-MAINT (Maintainability) | Verified | Partial | Node test suite and build exist | Extend CI, lint and browser suites | Phase 1 | M |
| NFR-USAB (Usability) | Target | Missing | No user measurement | Run pilot and activation measurement | Phase 6 | M |

## Acceptance scenarios

| ID | BRD status | ACTUAL status | Evidence | Gap | Phase | Effort |
|---|---|---|---|---|---|---|
| T-01 | Scenario | Missing | No matching automated scenario | Add API and/or Playwright scenario | Phase 1+ | M |
| T-02 | Scenario | Missing | No matching automated scenario | Add API and/or Playwright scenario | Phase 1+ | M |
| T-03 | Scenario | Missing | No matching automated scenario | Add API and/or Playwright scenario | Phase 1+ | M |
| T-04 | Scenario | Missing | No matching automated scenario | Add API and/or Playwright scenario | Phase 1+ | M |
| T-05 | Scenario | Missing | No matching automated scenario | Add API and/or Playwright scenario | Phase 1+ | M |
| T-06 | Scenario | Missing | No matching automated scenario | Add API and/or Playwright scenario | Phase 1+ | M |
| T-07 | Scenario | Missing | No matching automated scenario | Add API and/or Playwright scenario | Phase 1+ | M |
| T-08 | Scenario | Missing | No matching automated scenario | Add scenario and verify code implementation | Phase 1+ | M |
| T-09 | Scenario | Missing | No matching automated scenario | Add API and/or Playwright scenario | Phase 1+ | M |
| T-10 | Scenario | Missing | No matching automated scenario | Add API and/or Playwright scenario | Phase 1+ | M |
| T-11 | Scenario | Missing | No matching automated scenario | Add scenario and verify code implementation | Phase 1+ | M |
| T-12 | Scenario | Missing | No matching automated scenario | Add scenario and verify code implementation | Phase 1+ | M |
| T-13 | Scenario | Missing | No matching automated scenario | Add API and/or Playwright scenario | Phase 1+ | M |
| T-14 | Scenario | Missing | No matching automated scenario | Implement dependency module, then add planned scenario | Later phase | M |
| T-15 | Scenario | Missing | No matching automated scenario | Implement dependency module, then add planned scenario | Later phase | M |
| T-16 | Scenario | Missing | No matching automated scenario | Implement dependency module, then add planned scenario | Later phase | M |
| T-17 | Scenario | Missing | No matching automated scenario | Add API and/or Playwright scenario | Phase 1 | M |
| T-18 | Scenario | Missing | No matching automated scenario | Add API and/or Playwright scenario | Phase 1 | M |
| T-19 | Scenario | Missing | No matching automated scenario | Add API and/or Playwright scenario | Phase 1 | M |

## Extra / undocumented behavior (keep)

- Close-out daily checklist fields and workstream/owner option lists.
- Local theme/view/sidebar persistence.
- Polling sync every four seconds.
- Anonymous legacy tracker behavior (must be removed or migrated to BRD identity model).
- Placeholder task cleanup and legacy task numbering behavior.
- Excel export in the browser.
