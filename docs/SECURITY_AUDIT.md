# Initial security audit

Scope: server/app.py, server/store.py, dashboard rendering and CI configuration, 28 November 2026. Not a penetration-test certification.

| Finding | Severity | Required action |
|---|---|---|
| Public flag exposes team operational page | High | Always guard team route |
| Shared API key lets holder choose arbitrary user_code | High | Keep research-only; implement authenticated principal ownership before consumer accounts |
| Decision payload accepts arbitrary nested dictionaries | High | Typed, bounded schema and data-minimization allowlist |
| No alert idempotency or rate limiting | High before delivery | Enforce before any external notification integration |
| Invitation has no expiry/revocation | Medium | Add lifecycle and consent tests |
| No server response security headers | Medium | Add CSP compatible with inline standalone build, nosniff, frame denial, referrer/permissions policy |
| No verified retention deletion workflow | Medium | Define retention then test deletion/restore interactions |
| Dependencies broad, lock present | Review pending | Scan locked environment; do not claim zero vulnerabilities |

Existing protections: constant-time API-key comparison; parameterized SQLite queries; invitation-token hashes; accepted-contact filtering; notification delivery always false. These do not constitute per-user authorization.

Threat actors: anonymous requester, holder of shared research key, malicious contact, compromised browser/dependency, stolen database. Assets: invitations, research logs, consent, future precise location. Data must cross only explicit trust boundaries. Public pages must never read operational counts. No analytics, advertising, location permission or notification delivery is added in takeover fixes.

Release blockers: identity/ownership, bounded input, rate limits, retention, audited dependency report, TLS deployment config, backup restore test, consent testing, public-map ethical review. CSP is defense in depth, not a substitute for escaping.
