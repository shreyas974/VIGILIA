# VIGILIA quality gates — 29 November 2026

A perfect score is not an acceptance criterion. Each gate needs reproducible evidence. No composite percentage is assigned while essential user-study and scientific gates are unmeasured.

| Gate | Required evidence | Current disposition |
|---|---|---|
| Everyday purpose | A visitor can identify and finish a useful task | Private plan create/review/save/recover/delete verified in browser; usefulness with real users unmeasured |
| Information architecture | Planning and research clearly distinguished | Start page and navigation implemented; standalone map preserved |
| Privacy default | No plan sent or stored without explicit choice | Planning is local-only; saving opt-in; tests cover storage failures |
| Recovery | Invalid input never loses work; corrupt optional model data gives a recoverable state | Input tests and API 503 regression checks pass |
| Scientific honesty | Positive, failed and not-run results retained, data provenance stated | Recorded results unchanged; temporal-provenance caveat added |
| Forecast validity | Leakage-controlled prospective performance against strong baselines | NOT MET: historical OSM/weather availability provenance incomplete |
| Personal forecasting | Synchronized real events with pre-onset labels and lead-time CI | NOT MET: project lacks appropriate evidence |
| Adaptive response | Real response data and utility vs fixed policy at matched alert burden | NOT MET: assumed reply curves and partial replay evidence |
| Karnataka relevance | Licensed usable local records and appropriate evaluation | BLOCKED: identified annual totals, acquisition failed; no hourly evidence |
| Accessibility | Keyboard, responsive, contrast, screen-reader and zoom checks | Partial; functional checks and viewport captures, no certification |
| Consumer security | Per-user authorization, revocation, audit, advisory scan, external review | NOT MET: research shared-key API, not consumer account infrastructure |
| Live assistance | Delivery acknowledgement, failure notices, jurisdictional integration | NOT IMPLEMENTED; sessions record alerts (pilot mode) and show a 112 dialler button the person must press; no dispatch represented as active |
| Browser session | Engine, sound and route in the browser; conformance; flows in two browser engines | Built 8 Dec 2026; conformance passes; flows pass in Chrome; Firefox NOT TESTED; sound compute per 5-s update about 0.96 s in a worker (100 ms target not met) |
| Adoption | Non-leading task study with target segment, willingness-to-use evidence | NOT MEASURED |

## Product decision
Keep the two research objectives unchanged. A planning worksheet is a modest user utility, not the scientific contribution. The research map belongs under research, not a personal safety verdict. Do not sell this as a protection service or start a safety-critical hardware pilot on the strength of UI test passes.

## Thesis contribution to investigate
A defensible candidate is a calibrated, missing-modality-aware sequential policy evaluated at a matched false-intervention budget, with explicit abstention and real user-response costs. Its novelty is a hypothesis pending closest-prior-art comparison and a synchronized, ethically collected evaluation. Existing LLR fusion, temporal classifiers, check-ins and SOS controls are not new algorithms.

## Reproducible checks
Run `uv run pytest`, `uv run ruff check src tests`, `uv run mypy`, and `cd web && npm test`. Do not count synthetic unit tests as model-performance evidence. UI smoke data such as Test College and ಮನೆ are disposable test inputs, not user-study results.

## Next externally dependent gates
Obtain ethics approval and participants before human safety studies; acquire a suitable lawful dataset before local incident claims; authorize a delivery channel before contacting anyone; establish consumer identity and operations before public release. None can be honestly marked complete merely by adding screens.
