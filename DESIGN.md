---
name: "VIGILIA Harbour"
description: "Harbour Tide: calm, inspectable local research tools."
colors:
  bg: "#f5f9fa"
  panel: "#fff"
  ink: "#0f2f45"
  soft: "#3f5f73"
  line: "#cfdfe5"
  teal: "#1f6c79"
  amber: "#8f5a12"
  band: "#0f2f45"
  focus: "#965c10"
  wash: "#e5f0f2"
  dark-bg: "#0b1f2c"
  dark-panel: "#10283a"
  dark-ink: "#e3eef1"
  dark-soft: "#a9c2cc"
  dark-line: "#23425a"
  dark-teal: "#6cc0cc"
  dark-amber: "#e8a84f"
  dark-band: "#071a26"
  dark-focus: "#e8a84f"
  dark-wash: "#163a4f"
  band-ink: "#eaf2f4"
  band-line: "#315268"
  identity-stroke: "#8ac8cc"
  theme-line: "#466478"
  activity-low: "#2b7d8c"
  activity-mean: "#eaf2f4"
  activity-high: "#d9922e"
typography:
  headline:
    fontFamily: "system-ui,-apple-system,\"Segoe UI\",sans-serif"
    fontSize: "2rem"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-.03em"
  headline-mobile-intro:
    fontFamily: "system-ui,-apple-system,\"Segoe UI\",sans-serif"
    fontSize: "1.4rem"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-.03em"
  title:
    fontFamily: "system-ui,-apple-system,\"Segoe UI\",sans-serif"
    fontSize: "1.3rem"
    fontWeight: 700
    lineHeight: 1.35
  title-summary:
    fontFamily: "system-ui,-apple-system,\"Segoe UI\",sans-serif"
    fontSize: "1.35rem"
    fontWeight: 700
    lineHeight: 1.35
  subheading:
    fontFamily: "system-ui,-apple-system,\"Segoe UI\",sans-serif"
    fontSize: "1.05rem"
    fontWeight: 700
    lineHeight: 1.55
  body:
    fontFamily: "system-ui,-apple-system,\"Segoe UI\",sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "system-ui,-apple-system,\"Segoe UI\",sans-serif"
    fontSize: ".9rem"
    fontWeight: 400
    lineHeight: 1.55
  support:
    fontFamily: "system-ui,-apple-system,\"Segoe UI\",sans-serif"
    fontSize: ".875rem"
    fontWeight: 400
    lineHeight: 1.55
  metadata:
    fontFamily: "system-ui,-apple-system,\"Segoe UI\",sans-serif"
    fontSize: ".8rem"
    fontWeight: 400
    lineHeight: 1.55
  chart-axis:
    fontFamily: "system-ui"
    fontSize: "12px"
    fontWeight: 400
  identity:
    fontFamily: "system-ui,-apple-system,\"Segoe UI\",sans-serif"
    fontSize: "16px"
    fontWeight: 750
    lineHeight: 1.55
    letterSpacing: ".13em"
rounded:
  control: "6px"
  map-panel: "8px"
spacing:
  half: ".5rem"
  three-quarter: ".75rem"
  unit: "1rem"
  one-half: "1.5rem"
  double: "2rem"
  triple: "3rem"
components:
  button:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: ".5rem .75rem"
  button-hover:
    backgroundColor: "{colors.wash}"
  button-primary:
    backgroundColor: "{colors.teal}"
    textColor: "{colors.bg}"
    rounded: "{rounded.control}"
    padding: ".5rem .75rem"
  button-primary-hover:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.bg}"
  input:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: ".5rem .75rem"
  navigation:
    backgroundColor: "{colors.band}"
    textColor: "{colors.band-ink}"
  notice:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "1rem"
  map-panel:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.map-panel}"
    padding: "1rem"
  map-panel-mobile:
    padding: ".65rem"
---

# Design System: VIGILIA Harbour

## Overview

**Creative North Star: "Harbour Tide"**

Harbour Tide gives VIGILIA a navy frame and a quiet chart ground, with teal, water and amber carrying measured activity. The expanded application is a local research explorer in Operate mode: controls, comparisons and their limitations remain readable before decoration.

The material is code-led: real model-cell geometry and a historical SVG tide, bordered surfaces and plain text. There are no raster assets or third-party maps. The system font deliberately follows the user’s OS preference, including an OS alias to Shantell Sans; the application does not bundle or force that face.

**Key Characteristics:**

- Navy framing with theme-aware chart surfaces.
- Actual H3 model cells and historical tide data.
- Independent summary, map, tide and publication-details regions.
- System typography, visible focus and restrained state transitions.

This record describes the expanded app in `web/index.html`, `web/src/app.css`, `web/src/app.js` and its colour helper in `web/src/ui-model.js`, informed by `PRODUCT.md`. It is a source-derived record, not a rendered accessibility certification. The standalone `src/vigilia/server/dashboard.py` remains a separate preserved implementation; its differing font stack, focus and selection values are not merged into expanded-app tokens.

## Colors

Navy frames the workspace; pale chart surfaces and muted text support teal information and amber qualifications. Frontmatter records light values under CSS property names and dark overrides with a `dark-` prefix; it does not imply new CSS variable names.

### Primary

- **Harbour teal** (`teal`): links, primary actions, range accents and the historical tide line; theme-aware.
- **Deep harbour navy** (`band`): header framing; `ink` supplies text and primary-button hover.

### Secondary

- **Activity water** (`activity-mean`): the average cell colour and middle of the legend.
- **Activity teal** (`activity-low`): below-average model-cell activity.

### Tertiary

- **Activity amber** (`activity-high`): above-average model-cell activity.
- **Qualified amber** (`amber`): forecast marker, selected-hour dashed line and error border. This is distinct from map amber.
- **Focus amber** (`focus`): keyboard outline, independently selected for each theme.

### Neutral

- `bg` is the page ground; `panel` is the control and map surface.
- `ink`, `soft` and `line` separate primary text, supporting text and boundaries.
- `wash` supplies hover, notices, selected simulation steps and text selection.
- `band-ink`, `band-line`, `identity-stroke` and `theme-line` are fixed header details in both themes.

**The Measured Colour Rule.** Teal–water–amber encodes relative call activity, never a neighbourhood safety grade. Preserve the same data ramp in both themes.

The map helper interpolates RGB between the three activity stops, capped from one-third to three times the model-cell mean, with the water stop at one. The legend uses those same endpoints. These are data colours, not a synthesized theme ramp. System dark preference applies unless light is explicitly chosen; explicit dark uses the same dark overrides. The unused `--tide` declaration is not a reusable token in this expanded app.

## Typography

**Display and body font:** the system stack in frontmatter. There is no separately loaded display font. **Chart axes:** system-ui. Fingerprint code uses the browser monospace default at .85em, without a named custom family.

The type is compact and operational, with tabular numerals inherited from the root. The ramp is role-based rather than a geometric scale. Headline, title, body, label, support and metadata values are normative in frontmatter; h2/h3 bold weights follow browser heading defaults because the stylesheet does not override them.

### Hierarchy

- Headline: page h1; the mobile intro uses `headline-mobile-intro`. Non-intro mobile h1 remains 1.7rem.
- Title: section h2; summary verdict uses `title-summary`.
- Subheading: h3, including the tide title.
- Body: paragraph and inherited control text; ordinary paragraphs cap at 72ch, intro at 66ch.
- Label: form labels, tables and desktop navigation; metadata and supporting text use smaller roles.
- Chart axis: SVG time labels. Mobile legend and map count reach .7rem; these compact annotations are not promoted as a general-purpose small-text scale.
- Identity: the actual tracked VIGILIA wordmark, not a reusable eyebrow or kicker treatment.

**The OS Voice Rule.** Keep the shipped system stack and user OS font preference. Do not introduce a separate display face.

## Layout

The shell is capped at 1360px with 24px side padding and 2rem vertical padding. The navy header is at least 80px high, with centered-shell alignment. Reading blocks cap at 80ch; the journey form caps at 650px. Repeated spacing follows half, three-quarter, one, one-and-a-half and two rem increments; the response lab uses a 3rem column gap.

The effective desktop explorer is a two-column grid (`minmax(0,1.6fr) minmax(270px,1fr)`): map spans the first two rows, summary sits above tide, and publication details spans both columns. Column gap is 2rem and row gap 1rem. The map SVG is 380px tall. These final stylesheet declarations supersede the earlier 500/420/370px heights and older summary layout.

At 1050px and below the header wraps and navigation gaps shrink. At 760px and below, main gutters become 12px (footer remains 16px), the header becomes a compact three-column grid with a 64px minimum height, navigation uses a native disclosure, and the explorer becomes one column in the order **summary → map → tide → details**. The map is 200px tall (160px at widths up to 360px), with .65rem panel padding and .75rem dashboard gaps. The intro description is hidden. The summary title is 1.15rem, its supporting paragraphs .8rem, and the tide title 1rem. The mobile wordmark is .9rem with .08em tracking and a 24px SVG mark. Metadata shifts from four columns to two. The toolbar becomes a two-column grid with its first label spanning both; the lab toolbar remains flex. Other lab/two-column content stacks.

This is the shipped explorer arrangement, not a mandate to force every future research screen into the same composition. Separate task regions and readable source details are the transferable rules.

## Elevation & Depth

**The Bordered Surface Rule.** Use surface tone and thin rules for separation; the expanded app has no box shadows.

Panels and controls use one-pixel borders. Section dividers and the tide's top rule establish hierarchy without floating cards. The skip link alone uses fixed positioning and z-index 5 to become visible on focus. No hard offset or ambient shadows are shipped.

## Shapes

Controls, notices and response steps use the control radius; the map container uses the slightly larger map-panel radius. Research tables remain border-collapsed, with bottom rules. H3 polygons derive from actual geometry, not decorative hexagon tiles. The identity mark is inline stroked SVG. Do not turn geographic geometry into a general card silhouette.

## Components

### Buttons

Quiet bordered controls use panel and ink; hover uses wash. The primary response-lab action uses teal with page-ground text and changes to ink on hover. Both use the control radius and frontmatter padding. The shared button, select and non-checkbox input rule has a **44px minimum height**, not a fixed universal height. Mobile map controls retain the same 44px minimum. Disabled buttons have opacity .5 and a wait cursor. The theme control is transparent with fixed header ink and a separate border.

Background and opacity transition for 150ms using CSS's default ease; map polygons also declare an opacity transition for 150ms. Reduced-motion preference removes all transitions and restores automatic scrolling. No decorative entrance animation is implemented.

### Inputs / Fields

Native inputs and selects share the bordered control surface and font. Labels sit above full-width fields with .35rem top spacing. Ranges and carets use teal. Simulator checkboxes are 18px squares inside labels: the 44px rule does not apply to every checkbox, link or disclosure in the build.

Global keyboard focus is a 3px solid focus-colour outline with 4px offset; the map SVG overrides the offset to zero. The skip link becomes visible on focus. Preserve native keyboard operation and text labels.

### Navigation

Header links use band ink without resting underlines; the current route is underlined with .5rem offset. Link hover thickens existing underlines. Desktop links wrap; mobile navigation is a native details/summary disclosure with a 44px minimum summary height. Theme cycles through system, light and dark (displayed as Auto, Light, Dark) and stores only the preference. Forecast filters use a separate disclosure, initially closed on mobile and open on desktop; its summary is hidden above 760px.

### Cards / Containers

The map panel is the principal bordered panel. Notices use wash and the smaller radius. Summary and tide remain independent regions, not nested cards. Response steps are bordered rows; the active step gains wash and a teal border. Tables wrap long content and sit in horizontal overflow containers where implemented.

### Geographic forecast and tide

Actual H3 cells use panel-colour strokes (.4 SVG units); the selected cell uses ink at 2 units. Click, cell selector and Left/Right/Home/End update selection; Up/Down pans. Zoom and reset controls are explicit text/symbol buttons. The readout and selector live in a closed-by-default selected-area disclosure, which opens on explicit selection. Each polygon also has a text title. The readout identifies expected calls and relative activity without claiming personal risk.

The tide is a historical line in teal (2 SVG units); amber marks the selected forecast with a dashed vertical line (4 3) and a circle (radius 5). It is not a future daily forecast. Its text explanation and native disclosure containing hourly data remain adjacent. Publication metadata uses a separate native disclosure. Loading, unavailable and error states retain plain text rather than fabricated visuals.

## Do's and Don'ts

### Do:

- Do preserve system, light and dark theme choices and tabular numerals.
- Do keep the map selector, keyboard controls and tide data table alongside the graphics.
- Do keep forecast age, missing intervals and unavailable data explicit.
- Do retain the effective mobile order: summary, map, tide, publication details.
- Do preserve visible focus and the reduced-motion override.

### Don't:

- Don't interpret call activity as personal harm probability or neighbourhood safety.
- Don't replace missing data with invented forecasts or a simulated map.
- Don't replace the user-preferred system font or introduce raster decoration.
- Don't imply emergency delivery or monitoring through visual controls.

Not canonized or repaired: hidden mobile intro descriptions require content review, not a system-wide permission to hide context. Superseded map sizes, unused tide/status styling and compact mobile annotations are not a reusable token scale; standalone-dashboard differences and Impeccable setup drift remain outside this documentation-only scope. The system font is an explicit user preference, not a defect.

## Everyday planning extension
The start screen gives one primary action and an adjacent capability list. Research links are ruled rows, not equal-size promotional cards. The private plan uses two columns (form and preview) on desktop, one column on phones. Native inputs are at least 16px on phones. Explicit local saving is unchecked by default; no timer or monitoring animation is shown. The existing Harbour palette and user-preferred system fonts are preserved.
