# Demo guide

## Before

1. Double-click `CHECK_VIGILIA.cmd`. Everything should say "ready".
2. Double-click `START_VIGILIA.cmd`. The browser opens http://127.0.0.1:5050.
3. Create two accounts with made-up emails, the second in a private window. "Check your inbox" has a button that
   verifies a practice account.

Everything stays on this computer. No message reaches a real person.

## Show it (about 6 minutes)

| Step | Do | Say |
| --- | --- | --- |
| 1 | Scroll through the front page | The street is an illustration. The seven stops show what VIGILIA pays attention to |
| 2 | Contacts: invite the second account, accept there | Only people who accepted can receive anything |
| 3 | Journey: choose a destination, look at the route | The route is worked out on the device. The app says how little is known about lighting |
| 4 | Start. Allow microphone and location | Sound and positions stay in the browser. Point at the sensors, the level and its reason |
| 5 | Ask VIGILIA: "Why did you ask me to check in?" or "Find a nearby hospital" | Whisper, Qwen3 4B and the voice run here, without internet |
| 6 | Press "I need help" | It appears in the other window. When it is opened there, "seen" appears here |
| 7 | Withdraw the request, end the journey, open Insights | Each signal of this journey, and what was missing |

A check-in needs real signs, such as standing still for 15 minutes or leaving the route **and** moving like a vehicle.
There is no button that fakes one. To show it live, run this from the `web` folder; it drives a test browser:

```powershell
node e2e/app.e2e.mjs --only journey --out result.json
```

**Do not press "Call 112" during a demo.** On a phone it opens the dialler.

## After

Double-click `STOP_VIGILIA.cmd`. The practice accounts are gone.

## Likely questions

- **Does it predict danger?** No. It notices unusual signs and forecasts small events such as stopping. No recordings
  of real incidents exist to test more.
- **Why no percentage?** Because nobody could check it.
- **How accurate is it?** See [AI_MODEL_REPORT.md](AI_MODEL_REPORT.md). Each part was tested; the combination was not.
