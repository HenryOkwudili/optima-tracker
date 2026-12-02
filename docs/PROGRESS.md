# Progress

## Truth audit (2 December 2026)
Recomputed against the actual repository after workspace isolation fixes: 6 Done, 62 Partial, 154 Missing, 6 Divergent. The gap register includes 171 functional requirements, 26 BRL rules, 12 NFR rows and T-01..T-19.

| Phase | Status | FRs completed | Notes |
|---|---|---:|---|
| Step 0: orientation | Complete | 0 | Baseline, gap and implementation documents |
| Phase 1: foundations | In progress (partial foundations implemented) | 0 | Workspace isolation is implemented for current task, subtask, assignee, option, project, status and label routes; role gates, unavailable collaboration/file resources, workers and user-facing flows remain incomplete |
| Phase 2: core work management | In progress | 6 | FR-PRJ-01..06 Must complete; Should/Could deferred. Continue with TSK Must per global module order. |
| Phase 3: views, collaboration and files | Pending | 0 | |
| Phase 4: import, reporting and time | Pending | 0 | |
| Phase 5: integrations and automation | Pending | 0 | |
| Phase 6: security, administration, docs, AI and mobile | Pending | 0 | |

Baseline: 12 named tests on `backup/pre-copilot`. Current: 25 passing named `node:test` cases (23 real-PostgreSQL integration cases, 1 public API case, and 1 Vite proxy case), plus 21 Playwright cases and 21 axe scans. Full legacy task role permissions and unimplemented resource types remain uncovered.

The server structure refactor is committed separately and preserves all 15 tests present immediately before refactoring. PRJ Must APIs, UI states, permission gates, audit/outbox, task numbering, status and label operations, archive/restore and typed-name deletion are verified. See [QA_LOG.md](./QA_LOG.md) for the untested areas.

Frontend cleanup separated tracker data synchronization and mutations into a hook and project form/status/label controls into focused components. Theme selection now controls Tailwind dark variants explicitly; light and dark screens pass 21 browser cases and axe scans, including persisted light mode while the OS prefers dark.

Security gate: workspace backfill and route isolation tests pass. Requests from workspace B for workspace A's tasks, subtasks, options, assignees and every implemented project/status/label route return the same 404 as unknown IDs. Comment, attachment, link, relation, saved-view, sprint and custom-field-value APIs do not exist yet; their isolation remains unverified until implementation.
