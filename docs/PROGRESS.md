# Progress

## Truth audit (2 December 2026)
Recomputed against the actual repository after the project API slice: 0 Done, 57 Partial, 163 Missing, 8 Divergent. The gap register includes 171 functional requirements, 26 BRL rules, 12 NFR rows and T-01..T-19.

| Phase | Status | FRs completed | Notes |
|---|---|---:|---|
| Step 0: orientation | Complete | 0 | Baseline, gap and implementation documents |
| Phase 1: foundations | In progress (partial foundations implemented) | 0 | Auth/workspace and foundation primitives exist; complete authorization, workspace isolation, workers and user-facing flows remain incomplete |
| Phase 2: core work management | In progress | 0 | Partial FR-WSP-11 timezone, FR-PRJ-01 project-creation API, FR-TSK-10 assignee and FR-TSK-12 hierarchy foundations; project UI, scheduled-time semantics and full requirements are not Done |
| Phase 3: views, collaboration and files | Pending | 0 | |
| Phase 4: import, reporting and time | Pending | 0 | |
| Phase 5: integrations and automation | Pending | 0 | |
| Phase 6: security, administration, docs, AI and mobile | Pending | 0 | |

Baseline: 12 named tests on `backup/pre-copilot`. Current: 19 passing named `node:test` cases (18 real-PostgreSQL integration cases and 1 mock/public API case), plus six Playwright cases; the full BRD role matrix is not implemented or covered.

The server structure refactor is committed separately and preserves all 15 tests present immediately before refactoring. Current PostgreSQL verification covers workspace API role gates, outsider 404, role-change audit/outbox transactions, task trash restore/purge, validation and hierarchy boundaries. See [QA_LOG.md](./QA_LOG.md) for the untested areas.
