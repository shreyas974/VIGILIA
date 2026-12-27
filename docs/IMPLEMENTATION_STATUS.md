# Implementation status

27 December 2026, branch `feature/immersive-3d`. The website https://vigilia-skit.vercel.app still shows the **older**
version until this one is published.

| Asked for | State | Where |
| --- | --- | --- |
| Live journey with real sensors | Done | `web/session.html` |
| Short forecasts from real data | Done. Leaving a route at 30 and 60 s is marked "not validated" | [AI_MODEL_REPORT.md](AI_MODEL_REPORT.md) |
| Five-step help | Done | `web/src/session/intervention.js` |
| Contacts, delivery, seen, withdraw | Done | `web/src/backend.js`, `firebase/firestore.rules` |
| Local assistant with Qwen3 4B | Done in English | [VOICE_ASSISTANT.md](VOICE_ASSISTANT.md) |
| Assistant in Kannada and Hindi | **Not done** as a voice | |
| Ten screens, in English and Kannada | Done | `web/` |
| Glass design with street model, lantern and companion | Done, brought back on 27 December at the owner's wish | `web/src/ui/`, `web/src/three/` |
| Realistic street and dog in Blender | Made, not in use. Kept under the tag `before-glass-return` | `scripts/street/`, `scripts/blender/` |
| Bengaluru map, places, stops, walking routes | Done from OpenStreetMap | [BENGALURU_DATA.md](BENGALURU_DATA.md) |
| Official streetlight and police boundary files | **Not done.** The site must be opened by a person | |
| Volunteer recordings | Built and tested. Not to be used before an ethics review | Settings, Research |
| Start, stop and check files | Done | `START_VIGILIA.cmd`, `STOP_VIGILIA.cmd`, `CHECK_VIGILIA.cmd` |
| Tests | Done on this computer | [TEST_RESULTS.md](TEST_RESULTS.md) |
| Test on real phones and outdoors | **Not done** | |
| Published | **Not done** | |

**Tools.** The code was written with Claude Code; the realistic street that is no longer in use was made with Blender 5.2. Google Antigravity and
Google AI Studio were not used for this version.

**Older research** (`forecast_v2`, `engine_v1` evaluations, the San Francisco study) stays in the repository, apart from
the app's decisions.
