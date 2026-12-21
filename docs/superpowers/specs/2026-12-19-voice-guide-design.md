# VIGILIA Guide: warm redesign and voice-first guide (19 Dec 2026)

## Intent
The owner asked for a complete visual redesign: warm, calm and safe, with VIGILIA acting as an
interactive voice-first guide for people who cannot read well or type. This replaces the
periwinkle/glass direction. The research and safety limits stay as they are.

## Goals
- Warm tokens: parchment and soft peach surfaces, dark evergreen/chestnut text, clay emphasis,
  unmistakable emergency red. A dark theme keeps AA contrast. Controls are 44px or larger. Feedback
  is gentle. Reduced motion is respected. The visual anchor is a quiet layered "soft hills" shape,
  not blue glass.
- The Guide is primary. On the landing page and on every signed-in page, a large voice-or-tap
  entry opens tappable picture cards (Home, Walk/check-in, Trusted contacts, Nearby help,
  Activity, Settings) and a separate 112 card.
- Voice: push-to-talk only, in English (India) or Kannada (India), and only with on-device
  recognition (`processLocally = true` after `SpeechRecognition.available()` says "available").
  A language pack is installed only on an explicit tap. There is never a silent cloud fallback.
  Without on-device support, the Guide works by tapping.
- Spoken output: `speechSynthesis` only with a local voice for the locale, an explicit toggle
  (off by default), and Stop. Emergency text is never spoken automatically.
- Deterministic local intent routing with English and Kannada synonyms and a route allowlist.
  Unknown phrases get the choices again, never a guess.

## Non-goals and anti-goals
- Voice never shares location, sends SOS, calls, deletes, or grants permissions. Those happen on
  their own screens, where the person confirms them. 112 is a link the person taps.
- No transcript or audio is sent to Gemini, Firebase or logs. Speech never asks for passwords,
  numbers or personal details.
- No listening while a live monitoring session is active or starting. The session page disables
  voice entirely.
- The public Guide asks for no personal information and is not called a "demo" (the E2E test
  forbids the word).

## Approaches
1. **Chosen:** new pure modules in `web/src/guide/` (intents, speech, strings, controller), a thin
   DOM panel, and the existing assistant reshaped so the Guide is primary and typed Gemini help is
   an optional, separately labelled section. Pure modules can be unit-tested with `node --test`.
2. Rewrite into a framework: rejected (the owner said no framework rewrite).
3. Extend `assistant.js` in place only: rejected, because it is not testable without a DOM and
   mixes the Gemini path with voice.

## Constraints honoured
- Do not edit `session.js`, `help-request.js`, `i18n-kn.js` or their tests. Guide text lives in
  its own dictionary (`guide/strings.js`) and renders with `translate="no"`. New static page text
  is kept out of HTML so the Kannada coverage test is unaffected.
- CSP `style-src 'self'`: no inline style attributes. CSSOM changes from JS are allowed.
- Preserve the E2E ids `#hero-start`, `#nav-start`, `#nav-login`, `#close-start`,
  `#research-table`, `.lang-switch` and `#assistant`.
