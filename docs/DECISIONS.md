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

The BRD claims 77 API tests, 17 browser scenarios, automated accessibility scans, and a 20,000-task benchmark (a prior implementation request also specified 10,000). These claimed counts and performance assertions are **not verified by the smaller assets currently in this repository**:

- API tests: 17 named `node:test` cases exist (16 real-PostgreSQL integration cases and one mock API case); the original baseline's 12 named tests are retained.
- Browser tests: six Playwright cases exist. They cover setup, sign-in, and tracker screens; they are not the BRD's 17 end-to-end scenarios and mock API responses.
- Accessibility: axe-core runs 14 WCAG 2.1 A/AA scans across setup, sign-in, list, task dialog, board, overdue notifications, and options screens in light and dark themes. Serious/critical violations fail.
- Benchmark: a script and runs exist. A local 20,000-task `/api/sync` run measured 170.44 ms and 4,606,759 response bytes; a 10,000-task run measured 107.78 ms and 2,286,759 bytes. These are not UI-render benchmarks or evidence of the BRD's 0.3-second usability target.
- CI: `.github/workflows/quality.yml` runs PostgreSQL tests, build, browser/accessibility tests, and the 20,000-task benchmark.

The working product is still branded “Optima Close-out Tracker” in package metadata and UI text; the Cortex naming requirement is not met.

## Open legal item
- A manual trademark clearance remains for the product owner. It blocks public launch, not implementation.
