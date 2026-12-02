# Implementation plan

## Sequencing

The source of truth is `docs/BRD.md`, and BRL rules override module requirements. Work in the v2.2 dependency order:

1. Foundations
2. Accounts and workspaces
3. Core work management
4. Views, search, collaboration, notifications and files
5. Import/export, reporting and time tracking
6. Integrations, automation and public API
7. Security, administration, docs, AI and mobile
8. Brand housekeeping and manual launch checks

Within each module: Must, then Should, then Could.

## Phase 1 — Foundations

1. Replace the anonymous generic `docs` write model with typed Cortex Tracker entities and authorization.
2. Implement central workspace membership and role checks.
3. Add the domain event bus and transactional outbox.
4. Add a PostgreSQL job queue using `SKIP LOCKED`, retries and unique keys.
5. Add append-only audit-log protection and audit events.
6. Add workspace time zones and due-time semantics.
7. Add task trash and soft-delete/restore/purge behavior.
8. Implement notification preferences.
9. Finish strong-password requirements, breach provider, reuse warning and policy controls.
10. Add Playwright and axe to CI and establish lint/format scripts.

Exit gate: authentication/workspace isolation works; foundations have real-PostgreSQL tests; T-17, T-18 and T-19 are covered or implemented as applicable.

## Phase 2 — Core work management

The prior Phase 2 list skipped the Must-have project foundation (PRJ-01..06), even though the BRD dependency map puts projects before tasks, fields, and per-project guest/private access. Add these prerequisites before the dependent slices.

1. Must-have project foundations FR-PRJ-01..06 are implemented and pass PostgreSQL, browser, permission-state and accessibility gates.
2. The agreed module order through TSK, REL, FLD, VWS, SPR, SRC, COL, NTF, FIL, RPT, IMP, INT, AUTO, ADM and AUT has been worked through.
3. WSP is the final module in the agreed Must sequence. WSP-03/04 and NTF-05 now pass; WSP-01/02/06/07/11 remain Partial pending the documented role-matrix, retention/notification and timezone gaps. Defer Should/Could work until the remaining Must gaps are closed. PRJ-07 is Should; PRJ-08..09 are Could.

Work from the existing task/subtask behavior but migrate it into project/workspace entities without losing legacy close-out data.

Exit gate: targeted API/UI tests pass for richer tasks, fields and project templates.

## Phase 3 — Views, search, collaboration, notifications and files

Build VWS-08..13, SRC-06..09, COL-05..07, NTF-06..08 and FIL-05..07, and sprint reporting requirements SPR-07..10.
Use WebSocket push with polling fallback. Preserve the one-service architecture.

Exit gate: keyboard routes, pagination, comments/presence fallback and file sandboxing pass their acceptance criteria.

## Phase 4 — Import/export, reporting and time

RPT Must FR-RPT-01/03 are implemented. After the global Must sequence, complete RPT Should/Could FR-RPT-02/04..06 alongside IMP-03..06 and TIM-01..04.
Import must have field mapping, dry run and undo. Reporting must have exports and scheduled delivery.

Exit gate: 1,000-row import test and reporting/time entry tests pass.

## Phase 5 — Integrations and automation

Build INT-01..06 and AUTO-01..06. Use provider interfaces and fakes.
API tokens, scopes, signed webhooks, retry/sequence behavior and rate limits follow BRL-25 and T-14/T-15.

Exit gate: public API, automation, webhook retry and Slack/GitHub/iCal provider surfaces pass tests.

## Phase 6 — Security, administration, docs, AI and mobile

Complete AUT Must FR-AUT-01..09 before proceeding to Should/Could auth work. AUT Must is now implemented with FR-AUT-02 and FR-AUT-08 recorded Partial; ADM-01..06, DOC-01..04, AI-01..05 and MOB-01..05 remain in the broader phase plan.
AI remains administrator-controlled and off by default. PWA precedes native clients.

Exit gate: 2FA/SSO/SCIM or explicitly deferred items, docs/forms, PWA and AI feature tests pass.

## Deferred items

No requirement may be silently omitted. A skipped/deferred requirement must include a reason in this document or `docs/BLOCKERS.md`.

Current manual/dependency deferrals:
- Trademark clearance
- Independent penetration test
- Manual screen-reader audit
- Cross-browser audit
- Production SMTP delivery verification and third-party credentials
- Legal data-processing agreement
