# Progress

## Truth audit (2 December 2026)
Recomputed against the actual repository after FIL Must implementation: 43 Done, 59 Partial, 126 Missing, 0 Divergent. The gap register includes 171 functional requirements, 26 BRL rules, 12 NFR rows and T-01..T-19.

| Phase | Status | FRs completed | Notes |
|---|---|---:|---|
| Step 0: orientation | Complete | 0 | Baseline, gap and implementation documents |
| Phase 1: foundations | In progress (partial foundations implemented) | 0 | Workspace isolation is implemented for current task, subtask, assignee, option, project, status, label, comment, history and watcher routes; role gates, unavailable collaboration/file resources, workers and user-facing flows remain incomplete |
| Phase 2: core work management | In progress | 19 | PRJ, TSK and REL Must requirements plus FLD Must FR-FLD-03/05 complete. FR-FLD-01/02 are also implemented; FR-FLD-04 remains Partial, FR-FLD-06/07 and FR-TSK-07 remain incomplete. |
| Phase 3: views, collaboration and files | In progress | 20 | VWS Must FR-VWS-01/02/03/07, SPR Must FR-SPR-01..05, SRC Must FR-SRC-01..03, COL Must FR-COL-01/02/04/05, NTF Must FR-NTF-01/02 and FIL Must FR-FIL-01/02 complete. FR-NTF-05 is Partial pending invitation routes and email; FR-FIL-03 and BRL-15 remain Partial pending attachment removal and direct tests for default quota/all inline types. |
| Phase 4: import, reporting and time | Pending | 0 | |
| Phase 5: integrations and automation | Pending | 0 | |
| Phase 6: security, administration, docs, AI and mobile | Pending | 0 | |

Baseline: 12 named tests on `backup/pre-copilot`. Current: 41 passing named `node:test` cases (38 real-PostgreSQL integration cases, 1 public API case, 1 Vite proxy case, and 1 React component regression case), plus 72 Playwright cases and 88 axe scans. The full section 4.2 role matrix and unimplemented resource types remain uncovered.

The server structure refactor is committed separately and preserves all 15 tests present immediately before refactoring. PRJ and TSK Must APIs, UI states, permission gates, audit/outbox, task numbering, status/label operations, archive/restore and typed-name deletion are verified. TSK includes task fields, history, comments, watcher state, safe Markdown, keyboard/board creation and recent activity feed; file lifecycle remains Partial. See [QA_LOG.md](./QA_LOG.md) for the untested areas.

Frontend cleanup separated tracker data synchronization and mutations into a hook and project form/status/label controls into focused components. Theme selection now controls Tailwind dark variants explicitly; the current light/dark suite passes 70 browser cases and 84 axe scans, including custom-field controls, VWS/SPR/SRC/NTF workflows and persisted light mode while the OS prefers dark.

VWS Must work adds grouped/filterable tracker lists, position-persisted board interactions, My Tasks and Inbox. SPR Must work adds sprint create/edit/delete, date defaults and one-active enforcement, assignment by drag/menu/new-task/bulk, subtask inheritance, totals, completion destinations/snapshots and read-only completed sprints. SRC Must adds project-scoped live title/key search, AND-combined task filters, all required grouping/sorting choices and per-project preference persistence. COL Must adds author-managed comments, mentions/notifications, workspace/project activity feeds and verified four-second project-task refresh; watcher automation beyond mentions remains Partial. NTF Must FR-NTF-01/02 adds event-backed notifications, recipient-scoped read state, a live-count bell and Inbox display, plus optional SMTP reset emails and a reset-link UI. FIL Must adds safe workspace-scoped upload/list/download, picker/drop UI, upload limits and sandboxed responses. FR-NTF-05 remains Partial until WSP invitation routes can send invite email; FR-FIL-03 remains Partial because attachment removal is absent. Browser and accessibility tests cover these flows in light and dark themes, including loading and denied states. The browser suite verifies a 10,000-task first-page render below one second; RPT and later modules remain.

Security gate: workspace backfill and route isolation tests pass. Requests from workspace B for workspace A's tasks, subtasks, relations, options, assignees, comments, task history/watch state, custom-field values, project field definitions/views, sprint lifecycle resources, task attachments, project task searches and every implemented project/status/label route return the same 404 as unknown IDs. Links and general saved-view resources remain unimplemented.
