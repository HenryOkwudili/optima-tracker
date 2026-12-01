# Cortex Tracker repository conventions

## Architecture
- Node.js 22 and Express serve JSON under `/api` and the built React application.
- PostgreSQL 16 is the system of record. Use forward-only versioned migrations and parameterized SQL.
- React 19 uses the existing Vite/Tailwind custom state and routing patterns.
- `/api` is the application route set; `/api/v1` is reserved for the stable public API.
- Preserve the single-service/single-database model unless a decision is recorded.

## Authorization
- Every workspace endpoint verifies membership in the workspace owning the resource.
- Apply the effective workspace/project role server-side; never trust `canWrite` or a hidden menu item.
- Unknown and forbidden resources are indistinguishable where BRD BRL-18 requires it.
- Public API token calls skip origin checks. Cookie writes require same-origin JSON; file uploads are the only cookie-write exception.

## API conventions
- Reject unknown fields and validate against an allow-list.
- Return consistent JSON errors: `{ "error": "plain-language message", "code": "optional-code" }`.
- Use cursor pagination for lists over 500 rows.
- Bump the workspace revision on successful writes.
- Return 403 for an authenticated caller with too little permission and 404 for unknown or inaccessible resources as required.

## Data conventions
- Store system timestamps in UTC. Due dates and times follow BRD BRL-07 and the workspace time zone.
- Use transactions for writes that update multiple tables.
- Never edit an applied migration. Add a new forward-only migration.
- Password/session/reset tokens are random and stored only as hashes.

## UI conventions
- Preserve existing Tailwind design patterns, light/dark themes, and 360 px layouts.
- Every destructive action requires confirmation; workspace deletion requires exact-name typing.
- Loading, empty, error/retry, permission-denied, and archived states must be explicit.
- Keyboard alternatives must exist for pointer-only interactions.
- Use live-region announcements and visible focus.
- New UI must not introduce serious or critical axe findings.

## Test conventions
- Use `node:test` for API and logic tests on a throwaway PostgreSQL database.
- Use Playwright and axe for browser and accessibility tests; providers and external services remain faked.
- Test success, validation, every role, cross-workspace isolation, archived refusal, concurrency and idempotency.
- Baseline command: `npm run build`.
- API command: `TEST_DATABASE_URL=postgres://localhost/optima_brd_test npm test`.
- Never run tests against a production or shared database.

## Commits
- Commit after each completed requirement.
- Use conventional commits and cite BRD IDs, for example `feat(FR-TSK-10): multiple assignees`.
- A commit must contain passing build and targeted tests.
