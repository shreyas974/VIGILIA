# Evaluation protocol amendment v1.3 (software only: a browser web app, no phone phase)

| Field | Value |
| --- | --- |
| Status | **Approved** by SHREYAS on 27 November 2026 |
| Date | 27 November 2026 |
| Drafted by | Claude (AI assistant), for the VIGILIA team |
| Amends | [Evaluation protocol v1](evaluation_protocol_v1.md), sections 1 (SC6, SC8), 3 (field pilot), 6.6, 8, 11 and 14, as amended by [v1.1](amendment_v1_1.md) and [v1.2](amendment_v1_2.md) |
| Test data opened before this amendment | All confirmatory test splits, once each, on 23 November 2026 ([test opening log](test_opening_log.md)). This amendment changes no hypothesis, label, split, metric, operating point or result |

## 1. Decision and reason

VIGILIA is built as software only. It runs as a **browser web app** served by the VIGILIA server,
on a laptop's or phone's own browser. There is no Android app and no phase of building and testing
on phones. The team took this decision on 27 November 2026, after the software phase was complete,
to keep the whole project in software it can build and test itself.

The phone work done before this decision (the Kotlin engine, the TensorFlow Lite export and the
hardware handover) is kept unchanged in `archive/hardware/`. Nothing in the project depends on it.

## 2. Withdrawn

| Part of the protocol | v1 | v1.3 |
| --- | --- | --- |
| Field pilot (tier T5, sections 3 and 8) | Participants carry phones running VIGILIA; the only measured whole-chain burden | **Withdrawn.** There is no phone app, and a pilot with participants using the browser app would need a revised ethics application, which has not been made. The consent form, participant information sheet and the pilot parts of the ethics application are not used |
| SC6 burden (section 1) | T3 replay; measured again in T5 | T3 replay only, reported as *estimated*. The "measured again in T5" clause is withdrawn, and section 6.6's real session time per day is not measured |
| Compute per update (section 11) | 95th percentile at most 100 ms on the reference mid-range phone | Replaced (section 3 below) |
| Battery (section 11) | At most 8 percentage points of a full charge per session hour above idle | **Withdrawn.** The browser runs on the device's own power management, which the app does not control |
| End to end (SC8, section 11) | All flows pass on at least 2 phone models | Replaced (section 3 below) |
| Python–Kotlin conformance (section 11) | Every log-likelihood ratio and probability within 1e-6; identical levels | Replaced by Python–JavaScript conformance (section 3 below) |
| Open item: reference mid-range phone (section 14) | Named before M11 | Withdrawn; the reference laptop and browsers are named instead (section 3) |

## 3. Engineering targets for the browser web app (section 11)

| Measure | Target |
| --- | --- |
| Update interval | Every 5 s (unchanged) |
| Compute per update | 95th percentile at most 100 ms in the browser, on the reference laptop. The laptop, operating system, browser and version are named before the first measurement |
| Monitoring active (SC8) | At least 95% of session time. A page the browser pauses or hides, or a lost microphone or location permission, counts as monitoring loss and is reported to the user (property P7) |
| End to end (SC8) | All flows pass in two browser engines, Chromium (Chrome) and Gecko (Firefox), current stable versions |
| Python–JavaScript conformance | Every log-likelihood ratio and probability within 1e-6, and identical levels, reasons and actions, on `tests/reference_cases/engine.json.gz`; the temporal module within 1e-9 on `tests/reference_cases/temporal.json` |
| API | Unchanged: 95% of requests within 300 ms at 50 requests a second |

The safety properties P1–P9 and their property-based tests apply unchanged to the browser engine.

## 4. Privacy commitments carried over to the browser

- Sound is analysed in the browser in short pieces. It is never recorded and never uploaded: the
  page sends no audio, no audio features and no embeddings to any server.
- Location is used in the browser only. The place forecast is downloaded whole, and the browser
  looks up its own hexagon, so the position is never sent.
- Routes and corridors are stored only in that browser on that device.
- Contact alerts go only to contacts who accepted, and stay logged, not delivered, as in
  [ADR-0002](../decisions/ADR-0002-contact-alert-channel.md).

## 5. Who may use the browser app

Until a revised ethics application is approved, only members of the research team use the
browser app, on their own devices, for development and the engineering targets above. Nothing is
collected from anyone else, and no results about burden or benefit for other people are claimed.

## 6. Unchanged

Hypotheses H1–H7 and their reported results, labels, data splits, metrics, operating points, the
everyday and timed-event replays (T3, T4), the live forward test of the place forecasts (T2),
statistics, the safety properties and the reporting rules.
