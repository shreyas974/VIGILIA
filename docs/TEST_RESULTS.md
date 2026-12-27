# Test results

27 December 2026, after the return to the glass design, on Windows 11, on the local practice copy (`demo-vigilia`). No real person or emergency service was
contacted. Positions and microphone in the browser tests are test inputs: they check the software, not how well
VIGILIA notices danger.

## Automatic tests

| Tests | Result |
| --- | --- |
| Web app, units | 262 of 262 |
| Backend against the Firestore emulator | 19 of 19 |
| Database rules (26 December, rules not changed since) | 10 of 10 |
| Python | 249 of 249. The one that starts its own emulators was left out; its backend and browser tests were run directly |
| Voice rules and voice start (26 December, not changed since) | 7 of 7 |
| Ruff | No findings |
| Format, mypy (strict) (26 December, Python not changed since) | No findings |
| Known faults in the app's packages (`npm audit`, 26 December) | 0 |
| Secrets in the code and its history (26 December) | 0 found |

## The whole app in a real browser

`web/e2e/app.e2e.mjs`. Any console error or blocked content fails the run.

| Part | What it goes through | Chrome | Edge |
| --- | --- | --- | --- |
| Account | Sign-up, email check, first steps, Kannada, signing out, Back | Pass | Pass |
| Journey | Route, Routine → Monitor → check-in with both reasons, answer, summary, saved without positions | Pass | Pass |
| Help | Two people: invitation, offline, exactly one request, seen, withdrawn, removed | Pass | Pass |
| Pages | Ten pages at 1440, 768 and 360 px, the last in Kannada | Pass | Pass |
| Voice | Fixed and open requests, typed, with the real Qwen3 4B | Pass | Not repeated |
| Research | Agreement, keep, download, contents of the file, delete | Pass | Not repeated |
| Companion | Choose and name it, follow to other pages, drag, open the assistant, none on a journey, 3D off | Pass | Pass |

## Pictures in 3D and moving lights

| Measure, on the small AMD graphics built into the processor | Result |
| --- | --- |
| Text on the front page | 1.0 s |
| 3D street in place of the drawn one | 5.1 s: it waits until the page has shown that it keeps up |
| Download for 3D | 147 KB in 1 file |
| Time for one picture, front page | 17 ms, the slowest twentieth 100 ms |
| Longest pause while the Overview opens | 0.7 s (3.5 s before the change below) |
| No graphics chip, 3D off, no WebGL, reduced motion | The drawn pictures stay; no 3D file is loaded |

Layout check of 15 pages at up to five widths in both languages: no overlaps, no cut-off text, no sideways scrolling.

## Lighthouse

Measured on 26 December on the design before this one, **not yet repeated** for the glass design.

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
