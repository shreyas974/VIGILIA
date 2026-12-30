# Research Mode data dictionary (schema vigilia-fieldwork-1)

Written 31 December 2026. Exported by the phone page `/study`; read by `src/vigilia/data/fieldwork.py`.
Times are seconds from the start of the journey, with pauses removed. A missing reading is missing (null, mask 0),
never zero.

## Session (JSON, one per journey)

| Field | Type | Meaning |
| --- | --- | --- |
| schema | text | `vigilia-fieldwork-1` |
| session | text | participant code + start time, e.g. `P-7KQ2MX-20270110T043000` |
| participant | text | random anonymous code made on the phone |
| selfTest | bool | developer self-test: never used in results |
| approval | text | the college approval reference typed by the researcher |
| startedAt, weekday, period | text, 0–6, text | start (UTC), day of week, morning / afternoon / early-evening |
| plannedMin, durationS | number | planned and actual length |
| region, area, environment | text | plan region, planned locality, kind of place |
| ward | object | `corporation`, `ward`, `wardName` from the GBA ward map on the phone |
| activities | list | planned activity codes (A01–A12) |
| scenario | text or null | Objective 2 rehearsal scenario (S01–S20) |
| checkInPlan | list | planned check-in times |
| usualRoute | bool | whether distance from the person's usual route was measured |
| device | object | readings per second, gyroscope present, gravity, still noise, best GPS accuracy, platform |
| pauses, hidden | lists | times paused by the person, and times the page was not in front (sensors stopped) |
| movement | columns | `t, ax, ay, az` (m/s², with gravity), `gx, gy, gz` (deg/s), every motion event |
| route | rows | `t, accuracyM, reliable (≤ 25 m), speed, heading, stepM, totalM, fromStartM, routeM, turnDeg, stoppedS` |
| sound | rows | `t, db` (dB full scale), `floorDb` (10th percentile of 20 s), `sudden` (≥ 12 dB over the floor) |
| soundModel | rows | `t, llr`: the app's sound model score per 0.96 s frame |
| marks | rows | the person's own marks: `activity, edge (start/end)` or `kind: discomfort`, `t` |
| checkins | rows | `n, plannedS, source, deliveredS, visible, levels, steps, answer, answeredS, delayS, language, sent (always false)` |
| questionnaire | object | `comfort` 1–5, `outcome`, `unneededCheckIns`, `satisfaction` 1–5, `carried`, `note` |
| review, quality | objects | researcher's decision; coverage and quality score |

Forbidden anywhere in an export (the phone and the importer both refuse): `lat`, `lon`, `latitude`, `longitude`,
`coords`, `position`, `audio`, `wave`, `samples`, `name`, `email`, `phone`.

## Processed files

| Path | Format | Content |
| --- | --- | --- |
| processed/movement/{session}.parquet | Parquet | movement columns as recorded |
| processed/route/{session}.parquet | Parquet | route rows |
| processed/acoustic/{session}.levels.parquet, .model.parquet | Parquet | sound levels; sound model scores |
| processed/multimodal/{session}.parquet | Parquet | one row per second: `acc_mag, acc_sd, turn_rate, motion_n, motion_ok, gps_ok, gps_accuracy_m, speed, route_m, from_start_m, turn_deg, stopped_s, sound_ok, sound_db, sound_floor_db, sound_sudden, sound_llr, paused_or_hidden` |
| processed/environmental/{session}.json | JSON | ward, weekday, period, kind of place (ward-level context only) |
| processed/intervention/checkins.csv | CSV | every check-in with its timing, answer and the questionnaire answers |
| annotations/events/participant_marks.csv | CSV | the participants' own marks (one source of truth, kept apart) |
| annotations/intervention_labels/, reviewer_agreement/ | CSV | blind reviewer labels from `/annotate` and their agreement |
| splits/{train,validation,calibration,test}/sessions.txt | text | participant-grouped split (60/15/10/15 by a hash of the code) |
| metadata/dataset_manifest.json | JSON | version, counts, splits, windows, horizons, and the SHA-256 of every file |
| metadata/quality_report.json | JSON | what was kept and dropped (and why), and each session's quality |
| metadata/coverage_matrix.csv | CSV | the coverage matrix of `docs/research/collection_plan.md` |

## Windows for Objective 1

Observation windows of 10, 20, 30 or 60 s; a 1 s stride; horizons of 5, 10, 15 or 30 s. Features at time t use only
rows at or before t (mean, maximum, last value and trend of each signal, plus the share of each sensor present). The
label is 1 if an independently annotated onset falls in (t, t + horizon]. Steps inside an onset's horizon after it
began are dropped. The main horizon is chosen on the validation group before the test group is opened.
