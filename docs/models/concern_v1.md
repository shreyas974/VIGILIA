# Card: concern rules v1

**What it does.** Puts the signs together into Insufficient information, Routine, Monitor or Check-in recommended,
and gives the reason. The settings are in [browser/concern_rules_v1.json](browser/concern_rules_v1.json).

**These are engineering choices, not learned weights.**

| Sign | Begins | Strong |
| --- | --- | --- |
| Distress-like sound | Above the sound model's threshold; remembered 60 s | Heard twice |
| Running | Chance 0.8 or more for 15 s | - |
| Standing still | Under 0.35 m/s for 3 minutes, after moving | 15 minutes |
| Moving like a vehicle on a walk | 4.5 m/s or more for 60 s | - |
| Off the route | Over 100 m for 1 minute | 10 minutes |

- One sign: Monitor. A strong sign, or two different signs for 10 s: Check-in recommended.
- After "I'm okay" the same signs stay quiet for 10 minutes.
- A missing sensor lowers the stated reliability and is never read as safety.

**Tested.** How often each sign appears in ordinary recordings: [concern_v1.json](concern_v1.json).

**Not tested.** The combination, and whether it notices real danger. No real recordings of that exist.
