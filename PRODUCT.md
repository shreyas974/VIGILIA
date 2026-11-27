# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Everyday people who use VIGILIA for their own personal safety while travelling (confirmed, 23 Nov
2026). They open the dashboard on a laptop browser or a phone (confirmed) to understand, at a
glance, what VIGILIA sees right now and what it will do. The research team has a separate team
page with test results, frozen models and server activity.

## Product Purpose
VIGILIA is research software for context-aware personal-safety risk forecasting and adaptive
intervention. It combines evidence from sound, movement, route and place-and-time forecasts into
one calibrated risk, and a decision engine chooses the lightest helpful response: keep
monitoring, a discreet check to the user, notifying the user's accepted trusted contacts, asking
the user to approve sharing their location, or (only after a human confirms) the emergency
dialler. Success for the dashboard: an everyday user understands the current place-and-time
picture and how VIGILIA protects them, without statistics jargon.

## Positioning
Separate, calibrated experts whose evidence is added up and checked by a hard safety guard
(alerts only to contacts who accepted; emergency calls only after a human confirms; silence alone
never alerts contacts; sound is analysed on the device and never recorded; location stays on the
device). Every claim was tested once on held-out data under a pre-registered protocol.

## Operating Context
- A FastAPI server renders the dashboard as one HTML page. VIGILIA is software only (amendment
  v1.3, 27 Nov 2026): a browser web app downloads the place-prior tiles and runs the decision
  engine in the browser. Until a revised ethics application is approved, only team members use it.
- Place-and-time forecasts cover San Francisco, where open dispatch-call data exists; they are
  refreshed hourly from the archived real-time feed.
- Contact alerts are logged but never delivered (ADR-0002). The field pilot was withdrawn.

## Capabilities and Constraints
- Single server-rendered page, no external scripts or fonts, light and dark themes (stated by the
  team for this surface).
- The place map shows expected calls for help about assaults, robberies, threats and similar
  incidents in each hexagon over the next hour, as a multiple of the city average, capped at 1/3x
  and 3x. It is built from past calls; it is not a prediction of crime and not a judgement of any
  neighbourhood or its residents.
- Open: whether a public place map passes the project's ethics review (to raise with the team).

## Brand Commitments
- Name: VIGILIA.
- "VIGILIA is a research prototype. It does not guarantee anyone's safety, it does not predict
  crime, and an AI score alone never contacts emergency services." (README; binding.)

## Evidence on Hand
- Confirmatory results in `docs/results/summary.md`: place-and-time forecasts beat seasonal
  history; the sound expert beats raw YAMNet (8 of 15 target sounds); combining experts is as good
  as one joint model; the movement and route experts did not beat simple baselines; fall warnings
  and the engine-versus-fixed-rules test have not been run.
- No real-incident data exists: sensitivity to real incidents is not measured. No user counts,
  testimonials or deployment claims exist; never invent them.

## Product Principles
1. Plain language first: say what the user can rely on and what they cannot.
2. Never overclaim: research prototype, tested limits stated next to results.
3. Privacy is visible: show what never leaves the device.
4. The lightest helpful response: explain each level and when it happens.
5. Places are not judged: risk is relative to the city average, never a label on a neighbourhood.

## Accessibility & Inclusion
Readable on phones; works in light and dark; colour is never the only carrier of meaning on the
map (a text summary accompanies it).
