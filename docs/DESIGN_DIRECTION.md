# VIGILIA design direction (Phase 1, 18 Dec 2026)

A refinement of the team's reference world (light frosted glass over a periwinkle sky, coral and
lime, royal-blue pill actions, heavy Inter, the glass V), not a replacement. The brief's look wins
over any skill's defaults; where a skill disagrees, the choice is written down here.

## Subject, audience, job

- **Subject:** a phone that listens with you on a walk home and asks "Are you okay?" only when
  sound or your route says something changed; help you ask for reaches only people you chose.
- **Audience:** students and commuters in the Bengaluru districts, on phones first; their trusted
  contacts; examiners reading the research.
- **Primary job of every screen:** make the next safe action obvious (start a session, answer a
  check-in, ask for help, call 112) and make what the app does with your data plain.

## Colour (light; dark keeps the same roles)

| Name | Hex | Role |
| --- | --- | --- |
| Night sky ink | `#0B1533` | All text and icons; 15:1 on the sky |
| Periwinkle sky | `#DDE7FB` | The page ground (a blue tint, hue 220; not violet) |
| Signal blue | `#1F4FE0` | The one action colour (primary buttons, links, focus, current nav) |
| Coral | `#FF8A78` ribbon / `#B3261E` text | Attention: alerts, help requests, L3 |
| Lime | `#E9F3A0` | Calm and confirmed: "I'm okay", passed results, L2 chip |
| Danger red | `#C8372B` | L4, "I need help", delete; nothing else |

Rules:
- Blue means "you can act". Coral means "look at this". Red means "emergency or destructive". Lime
  means "settled". A colour never changes meaning between screens.
- **Hover never lightens a filled button** (white on the lighter blue `#5580FF` is 3.5:1 and fails
  AA). Hover darkens: primary to `#1A44D1`, danger to `#A82A20`. Fixed in Phase 2.
- Text on any surface at least 4.5:1, large text and control borders at least 3:1.

## Type

- **One family, two voices:** Inter (self-hosted) and Lohit Kannada for Kannada.
  - *Display voice:* Inter 900, tracking −0.045em, line-height 0.98, set large and used as the
    image of the landing page (the headline is the hero's main visual weight).
  - *Reading voice:* Inter 400/600, 16 px base, line-height 1.55, lines under 72 characters.
- **Scale** (1.25, minor third steps rounded): 12, 14, 16, 20, 25, 31, 39, 49, 61, 76 px;
  display clamps from 49 (phone) to 76 (desktop).
- Numbers that change (clock, distances, LLR, results) use tabular figures.
- **Kannada:** line-height 1.42 on headings, 1.68 on text, no negative tracking (vowel signs reach
  below the baseline). Every screen is checked in both languages.
- **Banned tells:** one accented word in a headline; ALL-CAPS labels; eyebrow labels above
  headings; meta strings joined with middle dots; "→" appended to link and button text.

## Space, radius, elevation, grid

- **Space:** 4, 8, 12, 16, 24, 32, 48, 64, 96 px. Inside a card 24 (phone 16); between cards 16;
  between page sections 64 (phone 48).
- **Radius by level, not one radius everywhere:** page shell 28, card 20, field 14, chip and
  button pill. A card inside a shell is flat (no second shadow), at most two boxes deep.
- **Elevation (three levels only):**
  1. *Ground:* the sky with the slow coral and lime ribbons.
  2. *Chrome and shells (glass):* top bar, tab bar, page shell; blur 20 px, white 48-66%,
     a 1 px white top edge. Never behind long text, emergency controls or the check-in prompt.
  3. *Solid surfaces:* cards, forms, tables, the check-in prompt, dialogs; white 84-100%, one
     soft shadow token.
- **Grid:** content column 1180 px max, 12 columns, gutter 24 (phone 16), equal left and right
  edges everywhere; the landing page uses the same column inside a 1240 wrap.
- **Alignment:** left-aligned text everywhere (headings too); only the top bar's links are centred.

## The one bold thing

The glass V is the brand and the explanation: three ribbons for **sound, movement and route**, the
three experts that feed the engine. It gets one orchestrated moment on the landing page (it
assembles once on load, its three labels appear in turn). Everything around it stays quiet: no
fade-in on every section, no tilt on cards, no decorative pulses (a pulse only on data that is live
now: the listening bars, an incoming help request, the assistant typing).

## Landing page architecture

Each section one screen at 1440x900, the hero alone on the first screen.

```
1  HERO        [h1: Check-ins that listen with you. ]   [ glass V, assembling ]
               [ one hard fact line                  ]   [ labels: Sound      ]
               [ Create your account | See how it works]  [ Movement, Route    ]
               [ plain line: student research prototype, not an emergency service ]

2  THE MOMENT  [ the real check-in, as live HTML in an app frame: listening bars,   ]
               [ L0 -> L1, "Are you okay?" with "I'm okay" / "I need help"         ]
               [ left: three short lines on what just happened and why            ]

3  THE LADDER  L0 Monitor -> L1 Check in -> L2 Record -> L3 Ask to share -> L4 You call 112
               (a real sequence, so numbered; each step one line; the person decides at L3/L4)

4  YOUR DATA   two columns: "Stays on your phone" (audio, position) / "Leaves only if you
               choose" (saved record, help request, shared location)

5  THE RESEARCH  the H1-H7 table as it is, passes and failures, one line on what was tested

6  CLOSE       one line + Create your account; footer: no danger forecast for Bengaluru
```

- **Hero fact line (proposal):** "It asks only when the sound around you or your route changes,
  and your help request reaches only the people you chose."
- **Main action:** Create your account (signed in: Open your app).
- Copy: sentence case, verbs on buttons ("Create your account", "Start live session"), no "→".

## Decisions that differ from the skills' defaults

| Skill default | VIGILIA choice | Why |
| --- | --- | --- |
| design-taste: deal palette and hero at random, never violet | Keep the reference palette (periwinkle is a blue tint) | The team's reference screens are the brief |
| design-taste: real photographs on every screen | No stock photographs; the product's own UI and the V | A safety app showing staged people would mislead |
| design-taste: hover micro-motion on every linked card | Press and hover on controls only; tilt removed | frontend-design and impeccable: no decoration on cards |
| frontend-design: distinctive new typefaces | Keep Inter + Lohit Kannada | Reference type; Kannada coverage; self-hosted under the CSP |

## Phase 1 baseline (impeccable detector, 18 Dec 2026)

- **Fails AA:** filled button hover (white on `#5580FF`, 3.5:1) on every page; danger hover
  (white on `#E5473D`, 4.0:1) on session. Fix: darker hovers.
- **Pulsing dots:** the assistant's typing dots and the urgent help-request dot are tied to live
  state: kept, by rule above.
- **Rounded card with an 8 px accent border** (`layout.css` line 292): remove the border, use the
  tint.
- **Earlier inspection, already fixed (not deployed):** clipped V in page heads, text-only wordmark
  on public pages, stray research badge, Nearby distance alignment, Kannada heading crowding,
  untranslated placeholders.
- **Known from the layout audit:** no overlaps at 360-1440 px in English and Kannada.
