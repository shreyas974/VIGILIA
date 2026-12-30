# VIGILIA Research Mode: data collection guide

For the study lead and volunteers. Written 31 December 2026. **No participant may be recorded before the college
gives its approval**: the approval reference is typed into the phone before each person's first journey. Until
then, only developer self-tests are allowed, and they are never used in results.

## 1. What is collected, and what is not

| Kept on the phone, then exported by cable | Never kept or exported |
| --- | --- |
| Movement: every motion event (about 50 to 60 a second on Android Chrome): acceleration with gravity x/y/z and rotation rate x/y/z | Recorded sound, words, conversations |
| Route: per GPS fix, accuracy, speed, heading, step length, total distance, distance from the start, distance from the person's own usual route, turn angle, time stopped | Exported positions. Exact positions are encrypted on the phone (AES-GCM, a key that cannot leave the browser) and deleted with the journey |
| Sound: per half second, the level (dB), the background level, a "sudden change" flag, and the app's own sound model score | Names, phone numbers, emails |
| The ward (from the GBA ward map on the phone), the planned area, the kind of place, the period of the day | Anything about bystanders |
| The person's own marks: activity start and end, "I feel uncomfortable" | |
| Study check-ins: delivery time, answer time, delay, answer, levels shown, language | |
| The questionnaire after each journey | |

## 2. Setting up a phone (Android, Chrome)

Phones block motion, GPS and microphone on plain network addresses (`http://192.168…`). The page must open as
`http://127.0.0.1:5050/study`, which counts as secure. A USB cable makes the laptop's site appear there:

1. On the phone: Settings → About phone → tap "Build number" 7 times → Developer options → turn on **USB debugging**.
2. Connect the cable and allow the laptop on the phone.
3. On the laptop, start the site (`npm start` in `web/`), then:

```bash
adb devices
```

```bash
adb reverse tcp:5050 tcp:5050
```

4. On the phone, open Chrome at `http://127.0.0.1:5050/study`.
5. The page loads once with the cable. For the walk itself the cable can be removed only after the page and its
   sound model have loaded; reloading needs the cable again.

**Screen:** keep the screen on and the page in front. A browser stops the sensors when the screen locks or another
app comes to the front; those minutes are marked as missing in the file. Background recording in a browser is
**not** supported and has **not** been tested on a physical phone yet. If a long pocket recording is needed, an
Android companion app with native sensor services is the next step (see `docs/PROGRESS.md`).

## 3. One session, step by step

1. **Information**: the volunteer reads the page.
2. **Consent**: five boxes, and the researcher types the approval reference. The phone makes a random code such as
   `P-7KQ2MX`. Write the code, never the name, on the paper consent form, which the college keeps.
3. **Checks**: movement (phone flat on a table, 10 s; it shows readings per second and whether a gyroscope exists),
   GPS (outside, up to 30 s; ±25 m or better is good), sound (5 s; it loads the sound model and shows the level).
4. **Journey plan**: area, kind of place, 10 or 15 minutes, the activities from the checklist below, an optional
   rehearsal scenario (the page suggests the next one in this person's random order), and 0 to 3 study check-ins
   at random times (never in the first or last 2 minutes, at least 90 s apart).
5. **Recording**: a large **Stop recording** button stays at the bottom of the screen the whole time. The person
   presses **Starts now / Ends now** for each planned activity, and may press **I feel uncomfortable** at any time.
6. **Check-ins**: the phone vibrates and asks "Are you all right?". Answers: *I am fine*, *Not sure*, *I want help
   (practice)*. Help leads to two practice screens (offer to tell a study contact; emergency options that need a
   confirmation). **Nothing is ever sent.** No answer within 60 s is recorded as "no answer", nothing more.
7. **Questions** after the journey: comfort, what happened, unnecessary check-ins, satisfaction, where the phone was.
8. **Researcher review**: accept or exclude the journey (with a reason), then **Export all accepted journeys**.

## 4. Activity checklist (each with its ground truth, written before the walk)

| Code | Activity | Ground truth | Kind |
| --- | --- | --- | --- |
| A01 | Normal walking | Walking at your usual pace on a footpath | ordinary |
| A02 | Standing still for a short period | About 30 s still | ordinary |
| A03 | Walking slightly faster on a safe path | About 30 s faster on a clear footpath; never running into a road | unusual but harmless |
| A04 | A planned route deviation | Leave the usual route on purpose for one block | unusual but harmless |
| A05 | Taking a different permitted route | A different public route chosen before the start | unusual but harmless |
| A06 | Stopping to check the phone | About 20 s | ordinary |
| A07 | Walking in a normal commercial environment | Shops or offices during opening hours | ordinary |
| A08 | Walking in a quiet residential environment | A quiet residential street in daylight | ordinary |
| A09 | Waiting at a safe designated location | About 1 minute at a public place chosen in advance | ordinary |
| A10 | Returning to the original route | Back on the usual route after a deviation | ordinary |
| A11 | Voluntary assistance request (rehearsal) | Press the practice help button at the planned minute | rehearsal |
| A12 | Planned non-response to a study check-in | Do not answer one check-in, while safe, with a supervisor nearby | rehearsal |

Rules: unusual movement is never labelled danger by itself; rehearsals are always labelled rehearsals; no staged
assaults, harassment, chasing, falls, road hazards or emergencies; no late-night or isolated walks; a supervisor is
nearby for A11 and A12.

## 5. Objective 2 rehearsal scenarios

S01 to S20 (shown on the phone): immediate and delayed response, a check-in that does not arrive, GPS loss,
microphone denied, a planned deviation, walking faster, "I am comfortable", asking for help, cancelling, refusing a
contact, an ambiguous answer, help in Kannada, help in English, a mixed answer, contradictory speech, planned
silence, several harmless sensor oddities, repeated requests, help without sharing the location. Each person gets
their own random order; the phone keeps it.

Two reviewers label the acceptable decision of each rehearsal **before** seeing anything VIGILIA did, on `/annotate`.
Agreement is reported as Cohen's kappa; disagreements are settled in a short meeting and the reason is written down.
More than one decision may be acceptable.

## 6. On the laptop

```bash
.venv/bin/python -m vigilia.data.fieldwork
```

```bash
.venv/bin/python -m vigilia.data.fieldwork --write
```

The first command checks every file in `data/raw/consented_sessions/`. The second writes `data/processed/`,
`data/annotations/`, `data/splits/` and `data/metadata/` (manifest, quality report, coverage matrix, data dictionary).
Withdrawn codes, self-tests, journeys not accepted, invalid files and duplicates are left out and counted. None of
this enters Git.

## 7. Stages

| Stage | People | Journeys | Purpose |
| --- | --- | --- | --- |
| 1. Engineering pilot | 5 to 10 | 3 to 5 each, 10 to 15 min | Check timing, sensors, instructions and annotation |
| 2. Mini-project follow-up | aim 30 to 50 | about 5 each | Different phones and places; intervention rehearsals |
| 3. Extended research | aim 100 or more | as feasible | Enough independent events for confidence intervals |

These are recruitment targets, not promises. The final size follows from the precision needed: a recall of about 0.9
measured to ±0.05 needs about 140 independent events, and to ±0.10 about 35, before allowing for several events per
person (the design effect 1 + (m − 1) × ICC). Overlapping windows are not independent events.

## 8. Withdrawal

On the phone: **Withdraw this participant and delete their data** removes every journey of that code and its key,
and keeps only the code and date in a withdrawal list. Export that list to the laptop; the importer then leaves those
journeys out, and the study lead deletes any copies.
