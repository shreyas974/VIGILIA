# Upgrade roadmap and acceptance gates

| Milestone | Scope | Acceptance gate |
|---|---|---|
| 0 Takeover | Audit, preserve baseline, source/evidence inventory | All missing inputs and findings documented; existing regressions pass; backup limits explicit |
| 1 Foundation | Harbour tokens, accessible shell, standalone separation | Keyboard navigation, themes, reduced motion; no external requests in standalone |
| 2 Dashboard | Freshness, H3 interaction, timeline/table | Missing/stale/future/zero baselines tested; all requested viewport widths verified |
| 3 APIs/storage | Public schemas, PostgreSQL migration, restricted boundaries | Contract tests, migration/restore tests, no operational-data leakage |
| 4 Real data | Ingestion worker, deduplication, forecast publication | Recorded source cutoff, atomic output, retry/failure tests; no fabricated fallback |
| 5 Consumer tools | Local simulator, privacy centre, journey context | Simulator matches engine; no dispatch; routing unavailable unless consented provider exists |
| 6 Device integration | Explicit sensing sessions | Permission/loss tests, no hidden-background guarantees, no unapproved delivery |
| 7 Research | Evidence traceability and novelty analysis | Preserve negative results; no repeat test tuning; new hypotheses require protocol amendment |
| 8 Quality | Security, accessibility, performance | Measured results; WCAG testing; auth/abuse tests; consented usability remains external gate |
| 9 Readiness | Windows guide, deployment config, release review | Reproducible builds, staging approval, backup restore, explicit production authorization |

No deadline changes these gates. User approval authorizes implementation, not account creation, billing, public deployment or real notifications. Framework changes must justify their migration cost. Consumer release remains blocked while unimplemented behavior is described as working.
