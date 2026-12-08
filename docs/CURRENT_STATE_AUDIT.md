# VIGILIA 2.0 takeover — 28 November 2026

Baseline: `5173c73`; upgrade branch: `upgrade/vigilia-2`. The worktree was clean before takeover. This is an initial source-based audit, not a completed production certification.

## Material availability
The new master prompt was read completely. The separately named `Pasted text(1).txt` and five Harbour PNG files were not found among the accessible attachments or Downloads. Existing dashboard source, PRODUCT.md and surface brief provide the available design evidence. Missing material remains a review dependency, not a reason to invent its contents.

## Verified implementation
236 tracked files. Python/FastAPI server, SQLite operational storage, file-backed forecast snapshots, plain ES-module browser engine. No Next.js application or PostgreSQL migrations currently exist. The latest commits implement W1 browser-engine conformance and archive earlier hardware work. Do not revive hardware implicitly.

Existing server/browser tests were rerun: 7 passed, with one Starlette/httpx deprecation warning. These are regression tests, not evidence of consumer safety effectiveness. Research model training and held-out evaluations were not rerun: their frozen evidence must remain unchanged.

## Immediate defects
- Public-dashboard flag also opened the research workspace, including operational counts.
- Dashboard claimed working browser sound processing and delivered SOS notifications, contradicting software_plan.md.
- San Francisco dashboard displayed 112 rather than the local emergency number.
- Old forecast windows were presented as the next hour; tide marker said NOW.
- software_status.md says software complete although browser W2–W6 remain planned and some waiting items are already completed.

## Audit still required
Full dependency advisory scan; complete source review of training/ingestion; malformed snapshot recovery; actual Windows/PowerShell execution; browser accessibility/performance checks; independent consumer usability; threat-model verification. Environment variable names may be inventoried; secret values must never enter reports.

## Upgrade verification
After the first fixes and public read API additions: 11 targeted tests passed (server, browser engine and new public API contracts); strict mypy passed across 8 server files; Ruff and git diff whitespace checks passed. The browser rendered the real latest archived snapshot on localhost:8010 and visibly showed Forecast expired. This is not a complete responsive/accessibility audit.

New read-only endpoints: cities, city details, forecast, baseline, research claims and status under /api/v1. Missing forecast data is explicit; no synthetic fallback or invented prediction interval is supplied. A separate in-memory operational database is used for the local verification server.
