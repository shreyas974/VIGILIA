# VIGILIA 2.0 decision log

## 28 November 2026
- Use upgrade/vigilia-2 from 5173c73; do not commit or alter main without a new commit instruction.
- Treat the new master prompt as the product expansion brief; retain the two original research objectives and the software-only baseline.
- Preserve standalone HTML/CSS/SVG; expanded app is a separate surface.
- Prioritize correctness and privacy fixes before framework migration.
- Public-dashboard opt-in must not open the research workspace.
- Show forecast window and availability truthfully. Historical data is not live monitoring.
- Correct San Francisco emergency information to 911, explicitly scoped to that jurisdiction; elsewhere users use their local number.
- Real notification delivery stays disabled. No public registration or download CTA.
- Missing five mockups and separately named source text are unresolved; do not invent review evidence.
- The existing software-complete headline describes the earlier research milestone, not completed consumer software.

## 29 November 2026
- Preserve the dependency-free ES-module frontend and Python server for this local research release. Do not add Next.js, PostgreSQL or cloud services solely to match a suggested stack.
- Expanded explorer and simulator use same-origin assets; standalone remains inline/self-contained. Simulator inputs are explicitly synthetic and excluded from research results.
- Karnataka API reports unavailable until a real CSV validates. Download errors are documented, not replaced with invented data.
- Consumer routing, sensing, accounts and real alerts are not represented as functioning. The journey feature is labelled a private worksheet.
- Bound research telemetry to time/level/reason/optional probability. Arbitrary payloads and precise location are rejected. This intentionally breaks unbounded old payloads; clients must send the documented minimal schema.

## Daily-use audit correction, 29 November 2026
The default entry point redirects to /start; /dashboard preserves the standalone research presentation. The private plan adds opt-in browser storage and user-triggered copy/text download. No contacts, delivery service, timer or incident detector is introduced. This is an everyday utility, not a new primary research objective or a novelty claim. A frozen result is not modified when an audit discovers a limitation; it gains a visible caveat and a prospective remediation plan.

## 26 December 2026: the two objectives first
- The owner asked for the project's two objectives to be met in the app before any more design work. A check of the live walk found that it looked at sound (and a saved route) only, did not look ahead, and asked about six times an hour on a silent walk, because the experts it did not have widened the engine's interval.
- The engine is now told only about the experts a walk has. On the validation replays, sound alone asks 0.48 times an hour (it was 4.95) and misses 37% of the timed events.
- An early forecast (v2, exploratory) reads sound, movement, pace, route and darkness over time and may only decide to ask sooner: [ADR-0004](decisions/ADR-0004-early-forecast.md), [card](models/forecast_v2.md). The frozen experts, the engine's settings and every protocol result stay as they were.
- The motion sensor is allowed for VIGILIA's own pages, in `firebase.json` and `web/vercel.json`, and used only during a session.
