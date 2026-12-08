# Independent research-style assessment of VIGILIA

**29 November 2026. AI-assisted critical review, not an MIT assessment, affiliation, endorsement or peer-review acceptance.** Sources: frozen result files, protocol, code and current primary-source related work. Original test splits were not reopened or retuned for this product upgrade.

## Verdict
**Conditional go as a research software platform; reject the strong claim that useful advance personal-danger prediction has already been demonstrated.** No established scientific novelty can yet be assigned to the entire safety system. There are measured component improvements and substantial engineering work worth reporting honestly.

## Objectives preserved, achievement bounded
1. Develop a temporal multimodal AI model to forecast emerging personal-safety risks before critical escalation, using acoustic, mobility, location, route, and environmental context.
   **Partially supported only.** Aggregate call forecasting and component classification are implemented. No synchronized incident-level multimodal dataset demonstrates advance warning of personal danger.
2. Develop an adaptive decision engine to select the appropriate intervention level based on predicted risk, uncertainty, persistence of evidence, and user response, while minimizing false alarms and delayed intervention.
   **Engine implemented, comparative effectiveness unproven.** Deterministic guards and cross-language conformance are engineering evidence; real response-delay data and H7 are missing.

## Recorded real-data results
| Test | Recorded result | Reviewer interpretation |
|---|---|---|
| SF 2025, 997 cells, 8,733,720 cell-hours, 57,148 target calls | Poisson deviance 0.051428 vs seasonal 0.058048; absolute gain 0.006620 | Approximately 11.4% relative reduction, not 11.4% fewer incidents. Against stronger self-exciting baseline 0.052324, gain is only about 1.7%; paired significance for this stronger comparison must not be assumed |
| FSD50K, 10,231 clips | AUPRC 0.622737 vs raw YAMNet 0.422920; difference 0.199817, reported interval 0.167039–0.232952 | Meaningful target-specific clip-classification improvement for 8 tested labels; does not establish pre-event forecasting |
| ExtraSensory, 60 people | Movement macro-F1 0.423533 vs rule 0.432243 | Negative main result; avoid claims of superior movement detection |
| GeoLife, 11 held-out eligible people | Route AUPRC gains 0.002882/0.005728; intervals cross zero | No established improvement; narrow validation pool and historic map mismatch weaken generality |
| Fusion | H5 noninferiority passes; mean AUPRC difference 0.020120 | Supports that benchmark comparison, not independence of separately collected safety signals or incident-level calibration |
| TAU | 3 detections / 2.744444 hours = 1.093117/hour; location-bootstrap interval 0–2.997826 | Short exposure, device/scene variation; cannot claim dependable all-day false-alert performance |
| H6/H7 | Not run | No demonstrated fall lead time or real-response adaptive-policy superiority |

These are repository-recorded evaluations. This review cross-checked arithmetic and source-file consistency; it did not independently retrain every model or certify dataset provenance. Synthetic unit tests and the interactive simulator are excluded from all real-data performance claims. Replay events spliced from independent sources and assumed replies remain estimated experiments, not real incidents.

## What is and is not novel
| Candidate | Existing related work / gap | Evidence required | Current judgement |
|---|---|---|---|
| Safety Tide visualization | Geospatial forecasts and public safety maps pre-exist | Compare comprehension, uncertainty understanding and stigmatization against fixed map/table baseline; consented study | Engineering/HCI candidate, not established scientific novelty |
| Missing-signal calibrated fusion | [Robust Multimodal Fusion for HAR, 2023](https://arxiv.org/abs/2303.04636); [LLR score fusion, 2023](https://arxiv.org/abs/2311.01237) | Stronger baselines; missingness mechanisms; grouped calibration; aligned modalities; failed dropout target analyzed | Known methods applied; limited benchmark contribution |
| Graduated response / asking | Existing prior-art report; Apple/Google check-ins; decision-theoretic notification literature | Real reply data and cost-sensitive baseline comparison at matched false-alert budgets | Guard implementation is useful, novelty unproven |
| Explainable assistance | Explanations of decisions are established | Comprehension/appropriate reliance study; measure overtrust | Product feature until evaluated |
| Journey context | Routing and area context already exist | Legal routing data, time alignment and user benefit without safe-route claims | Not implemented as routing; planning worksheet only |
| Counterfactual simulator | What-if tools are established | Formal response guard/conformance checks and measured user learning | Working engineering tool, not new AI |
| Claim-to-model evidence registry | Model cards and reproducibility records pre-exist | Traceability accuracy and reproducibility audit | Valuable research hygiene, not algorithm novelty |

## Competitive capability check
Primary product documentation accessed 29 November 2026; vendor capabilities are not efficacy trials.
- [Google Personal Safety](https://support.google.com/pixelphone/answer/7055029?hl=en): Safety Check and Emergency Sharing already exist.
- [Apple Check In](https://support.apple.com/en-lamr/guide/iphone/iphc143bb7e9/27/ios/27): arrival/timed check-in and selectable information sharing.
- [Life360 SOS](https://support.life360.com/hc/en-us/articles/23053474049687-SOS-Alerts): silent help alert with location to Circle and emergency contacts.
- [Noonlight button](https://help.noonlight.com/en/articles/2114600-how-does-the-button-work): user button, PIN cancellation and dispatcher contact.
- [Safetipin methodology](https://safetipin.com/wp-content/uploads/2022/09/using-data-to-create-safer-public-spaces-in-durban-safetipin-2022.pdf): environmental safety audits already combine contextual factors.
- Citizen: current primary documentation not verified in this pass; no comparative performance claim made.

VIGILIA's possible differentiator is inspectable, locally simulated evidence and response rules with explicit limitations. Current users should use it to explore research, not replace established emergency services or assume safety protection.

## Reviewer scores (subjective rubric, not experimental measurements)
| Dimension | /10 | Reason |
|---|---|---|
| Problem importance | 9 | Strong social need, not proof of solution |
| Demonstrated scientific novelty | 3 | Established methods; main integrated claim untested |
| Component evaluation quality | 6 | Baselines, held-out data and negative results; surrogate labels and limited exposure |
| Reproducibility engineering | 7 | Frozen cards, splits, reference cases; independent reproduction pending |
| Objective 1 achieved | 3 | Area forecasts/classification, not real personal-danger lead time |
| Objective 2 achieved | 4 | Guarded engine; real response comparison absent |
| Consumer deployment readiness | 2 | No live delivery, identity system, validated sensing or user study |
| Karnataka forecasting readiness | 1 | Aggregate catalogue only; no acquired time/location event feed |

No average is presented because these dimensions are not interchangeable. A 10/10 rating cannot be honestly manufactured by adding features.

## Publication decision and next experiments
A transparent systems/benchmark paper may be feasible after reproducibility and stronger-baseline review. A paper claiming validated anticipatory personal safety is not supported. Candidate title: *Calibrated Evidence and Guarded Responses for Personal-Safety Research: A Reproducible Prototype and Its Limits*.

Before stronger claims: (1) full-text prior-art review; (2) pre-register the stronger SF baseline comparison on a new future window; (3) complete target-sound timing annotations with annotator agreement; (4) acquire consented synchronized evidence and real reply delays without staging danger; (5) validate calibration and false-alert burden with exposure-based intervals; (6) obtain ethical review and independently test user understanding. Freeze hypotheses before any new confirmatory test. Do not optimize on already opened held-out splits.

Stop investment in broad prediction claims if the necessary data cannot be obtained or prospective performance fails the predefined burden/lead-time gates. Keep the explorer and simulator as research tools rather than selling an unsupported protection guarantee.

## Additional temporal-provenance audit
`place/run.py` reads one downloaded SanFrancisco.osm.pbf snapshot for the historical study. `place/features.py` uses the previous-hour archived weather values, which avoids direct future-hour weather but does not establish their publication latency or revision vintage. A later map can contain POIs absent at the historical forecast origin. These are as-of-time provenance concerns, not a newly measured estimate of bias. The frozen H1 score remains a retrospective component result. It cannot establish leakage-free live effectiveness.

Required remediation for a new prospective study: freeze a training-end OSM snapshot (or omit OSM), log weather observation availability and dispatch arrival/revision timestamps, freeze models before new evaluation dates, compare a no-external-context ablation, and report all failures. Do not tune against or replace the already opened 2025 confirmatory result.
