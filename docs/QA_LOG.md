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
