# Test results

26 December 2026, on Windows 11, on the local practice copy (`demo-vigilia`). No real person or emergency service was
contacted. Positions and microphone in the browser tests are test inputs: they check the software, not how well
VIGILIA notices danger.

## Automatic tests

| Tests | Result |
| --- | --- |
| Web app, units | 253 of 253 |
| Backend against the Firestore emulator | 19 of 19 |
| Database rules | 10 of 10 |
| Python | 250 of 250, one of which runs the backend and browser tests |
| Voice rules and voice start | 7 of 7 |
| Ruff, format, mypy (strict) | No findings |
| Known faults in the app's packages (`npm audit`) | 0 |
| Secrets in the code and its history | 0 found |

## The whole app in a real browser

`web/e2e/app.e2e.mjs`. Any console error or blocked content fails the run.

| Part | What it goes through | Chrome | Edge |
| --- | --- | --- | --- |
| Account | Sign-up, email check, first steps, Kannada, signing out, Back | Pass | Pass |
| Journey | Route, Routine → Monitor → check-in with both reasons, answer, summary, saved without positions | Pass | Pass |
| Help | Two people: invitation, offline, exactly one request, seen, withdrawn, removed | Pass | Pass |
| Pages | Ten pages at 1440, 768 and 360 px, the last in Kannada | Pass | Pass |
| Voice | Fixed and open requests, typed, with the real Qwen3 4B | Pass | Pass |
| Research | Agreement, keep, download, contents of the file, delete | Pass | Pass |

## The 3D front page

| Measure | Result |
| --- | --- |
| Text on the screen | 0.5 s |
| Street moving | 2.3 s |
| Download | 4.0 MB in 38 files |
| Time for one picture, RTX 5060 Ti | 16.7 ms (60 a second) |
| Time for one picture, small AMD graphics built into the processor | 50 ms (20 a second), not smooth |
| Switched off, without WebGL, reduced motion on a phone | Works; no 3D files when switched off |

## Lighthouse

| Page | Speed | Accessibility | Best practice | Search |
| --- | --- | --- | --- | --- |
| Front page, desktop | 98 (was 82) | 100 | 100 | 100 |
| Front page, phone | 79 (was 55) | 100 | 100 | 100 |
| Log in, phone | 100 (was 71) | 100 | 100 | 100 |
| Questions, phone | 90 | 100 | 100 | 100 |

The "was" numbers are from the version before the redesign.

## Faults the tests found, now fixed

- Every press inside the help window was cancelled, **"Call 112" included**.
- The assistant spoke its private thinking aloud.
- The front page was wider than a phone, and the top bar was too wide in Kannada.

## Not tested

- Real phones, real voices, a real walk outdoors, and slow computers.
- Real emergencies. This cannot and must not be tried.
- The Kannada text by a native speaker.
