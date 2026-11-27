---
version: 1
slug: "src-vigilia-server-dashboard-py"
primary_target: "src/vigilia/server/dashboard.py"
related_targets: []
---

# Surface: public VIGILIA dashboard (/dashboard)

Mode: Operate (everyday users read the current picture at a glance, laptop and phone).
Audience and job: everyday people who use VIGILIA for their own safety; understand what VIGILIA sees for the next hour and how it will respond. Research detail lives on /team.
Constraints: one server-rendered page; no external scripts or fonts; light and dark; no scary crime map, no research jargon, no hype, not cluttered. Places are never judged.

## Direction contract

THESIS: Risk read like the tide: the city's next hour shown as a calm rise or fall against the usual level, never a list of bad places. Refuses the red heat-map safety dashboard.
OWN-WORLD: harbour navy chart band and tabular figures; ground of pale chart blue (deep sea in dark); depth tints from sea teal (below average) through pale water to sand amber (above average, capped at 3x); thin rules like a tide table; one sans throughout, weight and space for hierarchy.
STORY: the visitor learns whether the next hour is quieter or busier than usual and where, sees how VIGILIA would respond step by step (emergency call apart, only after a person confirms), what never leaves the device, and what has and has not been proven.
FIRST VIEWPORT: navy band with VIGILIA, city and the next-hour window; left, the hexagon depth chart owning the field with its legend and a plain sentence; right, the usual-rhythm tide curve for today with a NOW mark and the plain verdict (quieter / about usual / busier).
FORM: assigned direction, candidate 7 of 7 (harbour tide table); seed:e663ac2a15b54c93. Signature move: today's usual rhythm drawn as a tide curve with the NOW mark; raises kept: emergency level set apart, one plot owns the field, one text size at a fixed measure, detail on focus.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
