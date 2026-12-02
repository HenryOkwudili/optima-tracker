# Blockers

No implementation blockers are currently preventing local verification.

Release-risk items:
- `npm audit` reports 4 dependency vulnerabilities (1 moderate, 3 high), including transitive Express dependencies. They were not changed as part of the test-tooling scope; review and upgrade before public deployment.
- The new GitHub Actions workflow has been validated locally by running its steps, but has not yet been executed by GitHub.

Deferred manual items:
- Independent penetration test
- Manual screen-reader audit
- Cross-browser verification
- Trademark clearance
- SMTP and third-party credentials for external integrations
- Legal data-processing agreement
