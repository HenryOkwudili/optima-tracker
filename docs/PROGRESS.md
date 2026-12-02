# Progress

## Truth audit (2 December 2026)
Recomputed against the actual repository after VWS Must implementation: 26 Done, 64 Partial, 138 Missing, 0 Divergent. The gap register includes 171 functional requirements, 26 BRL rules, 12 NFR rows and T-01..T-19.

| Phase | Status | FRs completed | Notes |
|---|---|---:|---|
| Step 0: orientation | Complete | 0 | Baseline, gap and implementation documents |
| Phase 1: foundations | In progress (partial foundations implemented) | 0 | Workspace isolation is implemented for current task, subtask, assignee, option, project, status, label, comment, history and watcher routes; role gates, unavailable collaboration/file resources, workers and user-facing flows remain incomplete |
| Phase 2: core work management | In progress | 19 | PRJ, TSK and REL Must requirements plus FLD Must FR-FLD-03/05 complete. FR-FLD-01/02 are also implemented; FR-FLD-04 remains Partial, FR-FLD-06/07 and FR-TSK-07 remain incomplete. |
| Phase 3: views, collaboration and files | In progress | 4 | VWS Must FR-VWS-01/02/03/07 complete; remaining view, sprint lifecycle, collaboration and file work remains. |
| Phase 4: import, reporting and time | Pending | 0 | |
| Phase 5: integrations and automation | Pending | 0 | |
| Phase 6: security, administration, docs, AI and mobile | Pending | 0 | |

Baseline: 12 named tests on `backup/pre-copilot`. Current: 33 passing named `node:test` cases (31 real-PostgreSQL integration cases, 1 public API case, and 1 Vite proxy case), plus 52 Playwright cases and 58 axe scans. The full section 4.2 role matrix and unimplemented resource types remain uncovered.

The server structure refactor is committed separately and preserves all 15 tests present immediately before refactoring. PRJ and TSK Must APIs, UI states, permission gates, audit/outbox, task numbering, status/label operations, archive/restore and typed-name deletion are verified. TSK includes task fields, history, comments, watcher state, safe Markdown, keyboard/board creation and recent activity feed; file lifecycle remains Partial. See [QA_LOG.md](./QA_LOG.md) for the untested areas.

Frontend cleanup separated tracker data synchronization and mutations into a hook and project form/status/label controls into focused components. Theme selection now controls Tailwind dark variants explicitly; the current light/dark suite passes 52 browser cases and 58 axe scans, including custom-field controls, new VWS screens and persisted light mode while the OS prefers dark.

VWS Must work adds grouped/filterable tracker lists, position-persisted board interactions, project backlog foundations, My Tasks and Inbox. The browser suite verifies a 10,000-task first-page render below one second and explicit loading, empty, error and permission-denied states in light and dark themes. Sprint create/edit/delete lifecycle, start/complete snapshots, totals, full assignment options, and downstream VWS/SRC/COL/NTF modules remain incomplete.

Security gate: workspace backfill and route isolation tests pass. Requests from workspace B for workspace A's tasks, subtasks, relations, options, assignees, comments, task history/watch state, custom-field values, project field definitions/views and every implemented project/status/label route return the same 404 as unknown IDs. Attachment, link, sprint and general saved-view resources remain unimplemented.
