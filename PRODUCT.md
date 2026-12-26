# Product

<!-- impeccable:product-schema 1 -->

## Platform
Web: everyday app on Firebase's free plan (Hosting, Auth, Firestore in asia-south1; backend in the app, enforced by security rules) for daily users in the Bengaluru districts, in English and Kannada. Sessions are live (microphone and GPS) and run the real decision engine in the browser; there is no demo mode. The team switched live sessions on, on 12 Dec 2026, before an ethics review. Warm, calm design with a voice-first Guide and a foreground walk companion (19 Dec 2026). Python is the research pipeline only.

## Users
Everyday users on phones and laptops, the trusted contacts who look out for them, and the research team. Nobody should infer that the software protects them: it checks on people and passes on help they ask for, inside the app only, and points to 112 for emergencies.

## Product Purpose
Preserve the two research objectives: temporal multimodal personal-safety forecasting and adaptive intervention. The current release runs the guarded response engine on live sound and route evidence, passes requested help to trusted contacts, and shows the recorded research results. It does not establish advance warning of real personal danger.

## Positioning
Calm, inspectable research tools. Explicit distinction between real benchmark data, synthetic simulation inputs, implementation status and unmeasured outcomes. No guaranteed safety, crime prediction or neighbourhood ranking.

## Operating Context
- Firebase Hosting, Auth (email and password) and Firestore on the free plan: no server code, no billing.
- Help requests reach accepted contacts only inside the app (no SMS, push or calls), only from live sessions and only when the person asked for help.
- Same-origin ES modules; self-hosted Inter and Lohit Kannada; OpenStreetMap tiles and Firebase AI Logic (the assistant) are the only outside services.
- No Indian data gives timed, located incidents, so the app makes no place forecast; the San Francisco results are research only.

## Capabilities and Constraints
Implemented: accounts (a session needs one); live sessions (five signals read on the device: the frozen v1 sound expert on the microphone, the phone's motion sensor, pace and stops, the route expert on saved usual routes, and daylight; an exploratory forecast of the next ten minutes that can only decide to ask "Are you okay?"; the engine's decisions every 5 s; 3-hour cap; no audio kept); check-ins, SOS, help and confirmed-emergency steps; help requests in contacts' inboxes, with location only when approved; trusted circle by one-time invitations; Activity; live street maps and nearby help from OpenStreetMap; the VIGILIA Guide (picture cards for six screens and a 112 card, push-to-talk in English or Kannada (India) only with on-device recognition, optional read-aloud via a local voice or bundled English prompts; it opens allowlisted screens and selects reversible views or preferences and never shares, calls, sends, deletes or grants anything; a separate push-to-talk control during live walks pauses sound sensing for the command, and can answer a check-in, show help choices without sending, or end the walk after a specific spoken confirmation; on the landing page without an account, and on every signed-in page); optional typed questions to Gemini (signed-in only, answers checked, never given anything the Guide heard); English and Kannada; per-person daily write budgets; account deletion.
The public and signed-in home open with the companion ready. People can opt in to one automatic voice turn on home entry in the same tab, only if on-device input and a previously granted browser microphone permission are available. The microphone stays off by default, on authentication pages, and when hidden. The walk companion can prefill a 5, 10 or 20 minute check-in by voice or tap, but it starts only with an explicit live session. It shows a local reminder with options to repeat or end the walk, and never treats no response as an alert. It cannot check in when the page is closed and can be delayed while the browser is in the background.

Not implemented: SMS, out-of-app push or calls to contacts; listening while the page is closed; a fall model; a place forecast for India; a native speaker's review of the Kannada.

## Brand Commitments
VIGILIA is a research prototype. It does not guarantee anyone's safety, it does not predict crime, and an AI score alone never contacts emergency services or delivers an alert.
The look (owner's redesign, 19 Dec 2026, replacing the periwinkle glass): warm, calm and safe. An interactive WebGL neighborhood with a still illustration fallback, parchment and soft peach, dark evergreen (light) or cream (dark) text, evergreen actions, clay emphasis, and an unmistakable emergency red used only for 112 and help. Controls are 44px or larger, motion is gentle and stops under reduced motion. VIGILIA behaves as a voice-first guide for people who cannot read well or type. No marketing hype or false emergency controls.

## Evidence on Hand
Frozen recorded evaluations: H1/H2 pass; H5 noninferiority passes; H3/H4 do not pass; H6/H7 not run. Failed sensor-dropout target preserved. No project dataset validates real incident sensitivity or effectiveness. Tests verify software properties, not safety outcomes.

## Product Principles
Plain language; context before detail; uncertainty and availability visible; no invented forecasts; minimum data collection; no account/download button for an absent product.

## Accessibility & Inclusion
Visible focus, keyboard-reachable controls, reduced motion, and English or Kannada with the page language set for screen readers. WCAG 2.2 AA is a target, not certified.
