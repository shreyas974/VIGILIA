# Test results

28 December 2026, after the clay redesign and the acting pets, on Windows 11, on the local practice copy (`demo-vigilia`). No real person or emergency service was
contacted. Positions and microphone in the browser tests are test inputs: they check the software, not how well
VIGILIA notices danger.

## Automatic tests

| Tests | Result |
| --- | --- |
| Web app, units | 348 of 348 |
| Backend against the Firestore emulator | 19 of 19 |
| Database rules | 10 of 10 |
| Python | 269 of 269. The one that starts its own emulators was left out; its backend and browser tests were run directly |
| Voice rules, voice start, "Hey Vigilia" | 17 of 17 |
| Ruff | No findings |
| Format, mypy (strict) | No findings |
| Known faults in the app's packages (`npm audit`, 26 December) | 0 |
| Secrets in the code and its history (26 December) | 0 found |

## The whole app in a real browser

`web/e2e/app.e2e.mjs`. Any console error or blocked content fails the run.

| Part | What it goes through | Chrome | Edge |
| --- | --- | --- | --- |
| Account | Sign-up, email check, first steps, Kannada, signing out, Back | Pass | Pass |
| Journey | Route, Routine → Monitor → check-in with both reasons, answer, summary, saved without positions | Pass | Pass |
| Decision | The five levels with made-up readings and a wound-on clock: reasons, "following", offer, sent, unseen, failed, countdown cancelled. At 1440, 1024, 768 and 360 px | Pass | Pass |
| Spoken check-in | Real local service, answers spoken by a computer voice: "I'm okay", "Someone is following me", and something unclear | Pass | Not repeated |
| Companion requests | Typed: two steps over two pages, memory, a press needed, no pet on a journey, nothing over the help buttons (360 px) | Pass | Pass |
| Hands-free | "Hey Vigilia" from a recording: another sentence dropped, the request answered, one press switches the microphone off | Pass | Pass |
| Help | Two people: invitation, offline, exactly one request, seen, withdrawn, removed | Pass | Pass |
| Pages | Ten pages at 1440, 768 and 360 px, the last in Kannada | Pass | Pass |
| Voice | Fixed and open requests, typed, with the real Qwen3 4B | Pass | Not repeated |
| Research | Agreement, keep, download, contents of the file, delete | Pass | Pass |
| Pet | Choose and name it, follow to other pages, drag, open the assistant, none on a journey, 3D off | Pass | Not repeated |
| Tour | The pet offers what is needed first, goes over seven pages, jokes, stops joking, answers a press, Escape ends it; no help button is ever covered; none on a journey or Help; also on a phone in Kannada with reduced motion | Pass | Pass |

After the acting pets, everything was repeated in Chrome except the spoken check-in, and in Edge only Account, Pages and Tour.

Found on 28 December: with no loudspeaker (monitor asleep) the journey page crashed in both browsers, in the published
version too. Listening no longer needs a loudspeaker; the journey then passed in both.

## Old and new rules on made-up journeys

Made-up inputs: they check the software and are **not research results**. All details:
[decision_scripted_2026_12_27.json](results/decision_scripted_2026_12_27.json).

| Journey | Old fixed 60 s rule | New rules |
| --- | --- | --- |
| Normal walk; unlit street; phone in a bag; microphone lost | No question | No question. A hint on the unlit street |
| Film scream heard once | 1 question | No question |
| Running for a bus, with that answer | 2 questions | 1 question |
| Route change alone | Help offered after 60 s | Asked twice, help offered after 120 s |
| Brief signs, then none, no answer | Help offered after 60 s | Asked twice, then dropped |
| Running, distress sound, sudden stop, no answer | Never offered: the signs had left its memory | Help offered after 30 s |
| The same, countdown on | Nothing sent | Sent 30 s after the offer |
| Countdown cancelled | Nothing sent | Nothing sent |
| Someone is following me | A request at once | Help options, nothing sent |
| Offline when asking for help | Not sent, said so | Not sent, said so, 112 first |

Repeat: `node web/scripts/compare-decisions.mjs`

## Pictures in 3D and moving lights

| Measure, on the small AMD graphics built into the processor | Result |
| --- | --- |
| Text on the front page | 0.6 s |
| Live pet in place of its picture | 3.4 s: it waits until the page has shown that it keeps up |
| 3D code, all files | 156 KB as the website sends it (brotli), 186 KB with the older gzip |
| Pictures on the first load of the front page | 161 KB |
| Layout jumps on the front page (CLS) | under 0.001 |
| "I need help" opens with a live pet beside it | 16 ms at the slowest of 24 presses |
| Time for one picture, live pet or street | 17 ms, the slowest twentieth under 18 ms |
| No graphics chip, 3D off, no WebGL, reduced motion | The drawn pictures stay; no 3D file is loaded |

The new surfaces of the street: a press takes as long as before (16 ms to the next picture), and the longest pause while loading is no
longer than before. A sky reflection that once caused a pause of 245 ms was taken out again.

Layout check of all pages at 360, 768 and 1440 px in both languages: no
overlaps, no cut-off text, no sideways scrolling.

## Lighthouse

Measured on 26 December on the design before this one, **not yet repeated** for the clay design.

| Page | Speed | Accessibility | Best practice | Search |
| --- | --- | --- | --- | --- |
| Front page, desktop | 98 (was 82) | 100 | 100 | 100 |
| Front page, phone | 79 (was 55) | 100 | 100 | 100 |
| Log in, phone | 100 (was 71) | 100 | 100 | 100 |
| Questions, phone | 90 | 100 | 100 | 100 |

The "was" numbers are from the version before the redesign.

## Faults the tests found, now fixed

- On a busy computer the 3D lantern could hold up every button, **"I need help" included**. Now 3D waits, blur is
  switched off on slow graphics, and nothing moves when that is not enough.
- Every press inside the help window was cancelled, **"Call 112" included**.
- The assistant spoke its private thinking aloud.
- The front page was wider than a phone, and the top bar was too wide in Kannada.

## Not tested

- Real phones, real voices, a real walk outdoors, and slow computers.
- Real emergencies. This cannot and must not be tried.
- The Kannada text by a native speaker.
