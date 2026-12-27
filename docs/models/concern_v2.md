# Card: concern rules v2

**What it does.** Keeps the levels of [v1](concern_v1.md) and adds a trend, ordered patterns and a confidence with its
reason. Settings: [browser/concern_rules_v2.json](browser/concern_rules_v2.json). Code:
`web/src/forecast/concern-v2.js` and its Python twin `src/vigilia/forecast/concern_v2.py`.

**All numbers are engineering choices, not measured results.**

| Added | How |
| --- | --- |
| Trend | The amount, strength and duration of signs in the last 30 s, against the two minutes before. Rising, steady, easing or unknown. A change must hold for 10 s |
| Lost sensor | The trend becomes unknown, never easing |
| New sign | "Stopped suddenly after running". It is never called a fall |
| Patterns | For example: left the route, ran, stopped suddenly. Signs of one cause count once |
| Confidence | High, medium or low. Lowered by a missing sensor, a rough position, movement and position that disagree, or less than a minute of readings |
| Answers | Bus, exercise, another way, waiting. Each quiets only the signs it explains, for a limited time |

**Tested.** Python and the browser agree on 18 made-up cases with 2,928 readings
(`tests/reference_cases/concern_v2.json.gz`).

**Not tested.** Whether it notices real danger. No recordings of that exist. Falls are not detected: there is no licensed
data to build that from.
