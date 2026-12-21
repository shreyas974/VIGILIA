# Evaluation for everyday users — 8 December 2026

Scope: the frontend (colour, typography, glassmorphism fit, features, ease of use), whether the
two fixed objectives are met, the backend, the AI, and the data's fit for India. Evidence: the
running app at desktop and phone width, the design tokens, `docs/results/summary.md` and the
browser measurements of 8 December. Scores are judgements out of 5, not measurements.

## Frontend

| Area | Score | Finding |
| --- | --- | --- |
| Colour | 3/5 | Harbour navy, teal and amber read calmly and text contrast is good: 13.1:1 body text, 5.4-6.4:1 secondary text, buttons and SOS in light mode, 8-14:1 in dark mode. Borders of inputs and panels are 1.3-1.6:1, below the 3:1 WCAG asks for controls, so fields are hard to find. The amber SOS and amber "warning" border share one colour, so an emergency control does not stand apart. |
| Typography | 2/5 | One `system-ui` stack, no named fonts: the look changes by device, and on this laptop it falls to a handwriting font. Sizes are sensible (16 px body, 2 rem headings), but no scale or weights are defined, Kannada text has no font named for it, and there are no tabular figures outside the map. |
| Glassmorphism | 0/5 (not used) | The interface is flat, solid panels. Glass layers fit an everyday safety app if they stay readable: frosted panels over a calm, slowly changing backdrop, solid fallbacks where `backdrop-filter` is missing, and never glass behind the SOS button, the check dialog or long text. |
| Features for a daily user | 2/5 | Before 8 December the start page offered only a written check-in plan and labelled live monitoring "not available"; the new session at `/app` sits on a separate page with its own navigation. Most screens (map, timeline, evidence, simulator) are research views of San Francisco call data, which a person in Bengaluru cannot use. There is no sign-in, no nearby help (police, hospitals, pharmacies), and no Kannada beyond test strings. |
| Ease of use | 2/5 | Two apps with two menus; research language ("log-likelihood", "H3 cells") on everyday screens; the session's first screen asks about sensors, routes and a team key before anything happens; contacts need a team key and a pasted code. Good: big SOS, a check dialog with two clear answers, honest status lines, keyboard focus styles, dark mode. |

## Objectives

| Objective | Met? | Evidence |
| --- | --- | --- |
| 1. Forecast emerging personal-safety risk from acoustic, mobility, location, route and environmental context | **Partly.** | Place and time beats seasonal history (H1) and the sound expert beats raw YAMNet (H2); fusion is non-inferior to a joint model (H5). Movement (H3) and route (H4a/b) did not beat simple baselines, falls (H6) were never tested (no KFall access), and no data links these signals to real danger before it happens. All of it was trained and tested outside India (San Francisco calls, Beijing trips, European audio). |
| 2. Choose the intervention level from risk, uncertainty, persistence and the person's reply, with few false alarms and little delay | **Partly.** | The engine and guard are built and hold properties P1-P9; in validation replays it kept within the check budget but missed 38% of timed events within 60 s. The reply curve is assumed (no reply data), and the comparison with fixed rules (H7) was never run. |

Neither objective is "solved". Software cannot make up for the missing data: synchronised real
events, Indian incident data with times and places, fall recordings and real reply delays.

## Backend and AI

- **Backend:** a local FastAPI service with one shared team key, an in-memory or SQLite store,
  no user accounts, and alerts logged but never delivered. It suits a research team, not daily
  users. Decision on 8 December: move the everyday app to Firebase (Auth, Firestore, Cloud
  Functions, Hosting). On 9 December the Cloud Functions were replaced by Firestore security
  rules, with the backend running in the app, so the project runs on the free plan.
- **AI:** the frozen sound and route experts and the engine run in the browser and match Python
  (sound within 8.1e-5 on fixed signals). Sound compute is about 0.96 s per 5-second update in a
  worker, above the 100 ms target. Nothing was retrained on Indian data, and none can be without
  Indian training data.

## India

| Data | Country | Can it be replaced with Indian data? |
| --- | --- | --- |
| San Francisco dispatch calls (place forecast) | USA | No public Indian source has timed, located incidents. NCRB and Karnataka police publish annual city or district totals; they can give context, not an hourly forecast. |
| GeoLife trips (route) | China | No public Indian trip dataset; the browser already uses the person's own remembered routes. |
| FSD50K, TAU (sound) | Global, Europe | No Indian distress-sound corpus was found. The everyday-noise false-alarm rate was measured on European streets and buses; Indian traffic noise may differ, and this is untested. |
| ExtraSensory, WISDM, UCI HAR (movement) | USA | Phone movement is not country-specific, but no fall model exists either way. |
| OpenStreetMap | Bengaluru (downloaded 8 Dec) | Yes, for help places: 149 police stations, 1,158 hospitals, 1,054 clinics, 1,032 pharmacies, 750 fuel stations, 97 metro entrances and 3,881 bus stops in the Bengaluru area. |

The everyday app will therefore be built for Bengaluru: nearby help from OpenStreetMap (looked up
on the phone), 112 as the emergency number, annual NCRB city figures as clearly labelled context
once the CSV is obtained (data.gov.in needs a registered key or a download form the user must fill
in; OpenCity refused the download with HTTP 403), and no Indian place forecast, because no data
supports one. The research results and their datasets stay, because the recorded evidence depends
on them.

## Redesign of 9 December 2026

The everyday app was rebuilt to the team's reference screens: a light frosted-glass interface over a
periwinkle sky with coral and lime accents, heavy Inter display type (self-hosted), royal-blue pill
actions, a glass "V" illustration, a sidebar app shell with a phone tab bar, and every screen of
the references (landing, log in, create account, check your inbox, reset, set up your demo,
overview, demo inputs, active session, discreet check-in, why this check-in, the next step is yours,
session ended, trusted circle, invitation, alert history, nearby help, research results, settings,
delete account, help). Following the references, sessions became a **synthetic demo**; the
references' "Live sensing: Disabled" matches the project's ethics position. Differences on purpose:
the invitation form asks only for a name (VIGILIA never emails or texts anyone), the nearby-help
map draws real OpenStreetMap places at their true bearing and distance, and the confirmed L4 step
offers a separate, clearly labelled real 112 button.

## Changes of 12 December 2026

At the team's direction, the features the redesign had left unfinished were completed:

- **Live sessions:** the microphone feeds the frozen v1 sound expert and, on a saved usual route,
  GPS feeds the route expert; the demo stays. They were switched on before an ethics review, which
  the session page states, so the references' "Live sensing: Disabled" no longer describes the app.
- **Help reaches contacts:** in live sessions, help the person asks for (SOS, "I need help", a
  confirmed emergency) is delivered to accepted contacts inside VIGILIA, with the location only
  when approved. Alerts the engine raises from the evidence alone, and demos, are still only
  recorded.
- **Kannada:** the whole interface in English or Kannada, not yet reviewed by a native speaker.
- **Navigation:** the app's sidebar became a top bar with its links in the middle, the home page's
  links are centred too, and phones keep the bottom tab bar.
- **Sign-in:** the unfinished Google button was removed; accounts use email and password.
- **No demo mode:** the guest demo, the "Demo / Live" switch and the simulated soundtrack and walk were removed, because the app is being tested for real. A session needs an account; signed-out visitors are sent to log in.
