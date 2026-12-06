# Blockers

No implementation blockers are currently preventing local verification.

Open Must conformance gaps (not environment blockers):
- FR-WSP-01/02: complete workspace isolation and the full section 4.2 role matrix are not verified for every resource.
- FR-WSP-06: Owner-removal and complete leave/removal role edge cases need focused tests.
- FR-WSP-07 / BRL-24: Owner deletion notification and personal-data/backup retention behavior remain unimplemented.
- FR-WSP-11: due-time, reminder, and scheduled-item behavior in the workspace timezone remains unimplemented.

Release-risk items:
- `npm audit` reports 4 dependency vulnerabilities (1 moderate, 3 high), including transitive Express dependencies. They were not changed as part of the test-tooling scope; review and upgrade before public deployment.
- The new GitHub Actions workflow has been validated locally by running its steps, but has not yet been executed by GitHub.

Deferred manual items:
- Independent penetration test
- Manual screen-reader audit
- Cross-browser verification
- Trademark clearance
- Production SMTP delivery verification and third-party credentials for external integrations
- Legal data-processing agreement
