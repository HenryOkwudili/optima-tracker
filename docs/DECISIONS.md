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

The BRD claims 77 API tests, 17 browser scenarios, automated accessibility scans, and a 10,000-task benchmark. These claims are **unverified and not present in this repository**:

- API tests: the repository currently has 15 named `node:test` cases in `test/api.test.js` and `test/public-api.test.js` combined. The original baseline's 12 named tests are retained. The API tests require a local PostgreSQL test database.
- Browser scenarios: no Playwright dependency, config, or browser tests exist.
- Accessibility scans: no axe dependency or scan exists.
- 10,000-task benchmark: no benchmark script or recorded run exists; the existing DB test exercises 100 tasks and 300 subtasks.
- CI workflow: no `.github/workflows` files exist.

The working product is still branded “Optima Close-out Tracker” in package metadata and UI text; the Cortex naming requirement is not met.

## Open legal item
- A manual trademark clearance remains for the product owner. It blocks public launch, not implementation.
