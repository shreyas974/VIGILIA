# Implementation status

28 December 2026, branch `feature/clay-redesign`. The version of 27 December, with the trend and the
five levels, is live at https://vigilia-skit.vercel.app. The rows marked **new** are on this computer only and not yet published.

| Asked for | State | Where |
| --- | --- | --- |
| Live journey with real sensors | Done | `web/session.html` |
| Short forecasts from real data | Done. Leaving a route at 30 and 60 s is marked "not validated" | [AI_MODEL_REPORT.md](AI_MODEL_REPORT.md) |
| Trend, ordered patterns, confidence with reasons | Done | `web/src/forecast/concern-v2.js`, [card](models/concern_v2.md) |
| Five levels, bounded waiting, cost table, reasons for "I'm okay" | Done | `web/src/session/decision.js`, [ADR-0005](decisions/ADR-0005-trend-and-five-levels.md) |
| Quiet hints | Done. Lighting is known for few streets | `web/src/session/hints.js` |
| Spoken check-in and discreet mode | Done in English, on the local copy | `web/src/session/spoken-check.js` |
| Measures and made-up journeys on the Research page | Done. No measure of either objective itself exists yet | `web/src/measures.js` |
| Surfaces, shade and leaves in the small street | Done | `web/src/three/street-scene.js` |
| Fall detection | **Not available.** No licensed data | |
| Contacts, delivery, seen, withdraw | Done | `web/src/backend.js`, `firebase/firestore.rules` |
| **New:** companion: "Hey Vigilia", awareness, checked steps, speaking first, memory | Done in English. Tested with computer voices only | [VOICE_ASSISTANT.md](VOICE_ASSISTANT.md) |
| **New:** a journey keeps listening when the loudspeaker goes away | Done. Before, the page could crash | `web/src/session/sensors.js` |
| Local assistant with Qwen3 4B | Done in English | [VOICE_ASSISTANT.md](VOICE_ASSISTANT.md) |
| Assistant in Kannada and Hindi | **Not done** as a voice | |
| Ten screens, in English and Kannada | Done | `web/` |
| **New:** clay redesign of every page, light and dark | Done. Replaces the glass design, which is still the published one | [Design system](3d/DESIGN_SYSTEM.md) |
| **New:** five clay pets that act: laugh, cry, sneeze, joke, answer a press | Done. Live 3D on three pages, moving pictures on the others. Not tested on a real phone | `web/src/three/acts.js`, `web/src/ui/pet-life.js` |
| **New:** a tour of the website by what somebody needs | Done in English and Kannada. The Kannada is not reviewed | `web/src/ui/tours.js`, `web/src/ui/guide.js` |
| **New:** motion between pages, on scrolling, and in the pictures of the front page | Done, stands still on request | `web/src/ui/motion.css` |
| Realistic street and dog in Blender | Made, not in use. Kept under the tag `before-glass-return` | `scripts/street/`, `scripts/blender/` |
| Bengaluru map, places, stops, walking routes | Done from OpenStreetMap | [BENGALURU_DATA.md](BENGALURU_DATA.md) |
| Official streetlight and police boundary files | **Not done.** The site must be opened by a person | |
| Volunteer recordings | Built and tested. Not to be used before an ethics review | Settings, Research |
| Start, stop and check files | Done | `START_VIGILIA.cmd`, `STOP_VIGILIA.cmd`, `CHECK_VIGILIA.cmd` |
| Tests | Done on this computer | [TEST_RESULTS.md](TEST_RESULTS.md) |
| Test on real phones and outdoors | **Not done** | |
| Published | Done, 27 December 2026 | https://vigilia-skit.vercel.app |

**Tools.** The code was written with Claude Code; the realistic street that is no longer in use was made with Blender 5.2. Google Antigravity and
Google AI Studio were not used for this version.

**Older research** (`forecast_v2`, `engine_v1` evaluations, the San Francisco study) stays in the repository, apart from
the app's decisions.
