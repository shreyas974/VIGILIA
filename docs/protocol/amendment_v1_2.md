# Evaluation protocol amendment v1.2 (replay details)

| Field | Value |
| --- | --- |
| Status | **Proposed.** Must be approved before any replay uses test people (protocol v1, section 8) |
| Date | 14 November 2026 |
| Drafted by | Claude (AI assistant), for the VIGILIA team |
| Amends | [Evaluation protocol v1](evaluation_protocol_v1.md), section 8, as amended by [v1.1](amendment_v1_1.md) |
| Test data opened before this amendment | **None** |

Section 8 left three details to an amendment: the context-to-scene table, the GeoLife mode pairing,
and how ExtraSensory's intermittent sampling is advanced without inventing sensor values. This
draft also records the replay changes that follow from data access (AudioSet, KFall and reply
data are unavailable).

## 1. Context-to-scene table (sound channel)

TAU Urban Acoustic Scenes 2020 Mobile has ten scenes. Real devices A, B and C only.

| ExtraSensory session context | TAU scenes drawn from | Notes |
| --- | --- | --- |
| `OR_outside` | street_pedestrian, street_traffic, public_square, park | Outdoor scenes |
| `ON_A_BUS` | bus | |
| `IN_A_CAR` | none | No car-interior scene in TAU: the sound channel is unavailable, and the share of session time this affects is reported |

A scene recording is 10 s; consecutive recordings of the same scene and location are joined in
time order, and a session's sound stream cycles through recordings of its scene drawn at random
(seeded) without reusing a recording within a session.

## 2. GeoLife mode pairing (route channel)

| ExtraSensory state during the session | GeoLife trips drawn from |
| --- | --- |
| `FIX_walking` (or no movement label) | Trips labelled walk |
| `BICYCLING` | Trips labelled bike |
| `ON_A_BUS` | Trips labelled bus |
| `IN_A_CAR` | Trips labelled car or taxi |

Only GeoLife people with transport-mode labels can be paired by mode. Where no labelled trip of a
mode exists among the replay's GeoLife people, the route channel is unavailable for that session,
and the share is reported. Only trips with a corridor are used (the route expert is silent
elsewhere). Route evidence is reported every 30 s, as the route expert forecasts.

## 3. Intermittent sampling (movement channel)

ExtraSensory records about 20 s of sensor data each minute, giving one example per minute.

- The movement expert's log-likelihood ratio for a minute is reported **once**, at the engine
  update when that minute's example ends; the other updates of that minute report the expert as
  available with a log-likelihood ratio of 0 (no new evidence).
- Nothing is interpolated or repeated: repeating a minute's evidence at every 5-second update would
  count it twelve times.
- A minute with no example (the phone recorded nothing) marks the expert unavailable for that
  minute, so property P7 (monitoring loss) applies as it would on a phone.

## 4. Changes that follow from data access

| Part of section 8 | v1 | v1.2 |
| --- | --- | --- |
| Timed sound events (T4) | AudioSet clips containing a target event | FSD50K clips containing a target sound: evaluation-split clips for test replays (after the FSD50K opening in v1.1), development "val" clips for validation tuning |
| Timed falls (T4) | KFall fall trials | Not run while KFall access is not granted |
| Replies | Drawn from the response model of held-out people | Not available (StudentLife unreachable, K-EmoPhone not granted). Everyday replays use the engine's assumed reply curve and are labelled as such; H7 stays deferred (v1.1, section 5) |
| Place prior | 2025 test-year forecast for a hexagon drawn from those with a 2024 dispatch record | Unchanged; needs the 2025 opening first |

## 5. Tuning on validation people (section 7)

The cost table and persistence threshold are chosen on validation people only: ExtraSensory inner
validation people for movement, GeoLife validation people for routes, TAU development-fold
training recordings for sound, FSD50K development "val" clips for timed sound events, and the 2024
tuning-year forecast for place. The chosen values are frozen in the engine configuration before
any test replay.
