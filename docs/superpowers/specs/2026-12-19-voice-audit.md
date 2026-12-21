# VIGILIA voice and safety review

This is a task-based engineering score, not a survey, an estimate of safety effectiveness, an accessibility certification, or a count of every website feature. One point per criterion. The previous dashboard was scored by tracing its implementation. The redesigned build was checked in Chrome against the local Firebase emulator using synthetic accounts, transcripts and sensors. A real device/user test must pass before the tenth point can be awarded.

| Acceptance criterion | Previous | Redesigned | Evidence |
| --- | --- | --- | --- |
| On-device input gate, clear tap alternative and direct 112 | Pass | Pass | Guide speech tests and 360 px fallback run |
| Open an allowlisted screen by speaking, without selecting a card | Fail | Pass | “Show hospitals” opens Nearby Help |
| Change a content filter by voice | Fail | Pass | “Show police stations” changes the active filter |
| Change appearance by voice | Fail | Pass | Dark and light modes use the existing appearance control |
| Set a check-in time and open the plan by voice | Fail | Pass | “Check on me in five minutes”, then “Open it”; no sensor or walk starts |
| Hear the English guide when no system speech voice exists | Fail | Pass | Chrome played a bundled prompt with system voices disabled |
| Answer a live check-in by voice without feeding speech to the sound model | Fail | Pass | The capture track and worker are isolated while listening; a spoken reply rearms the reminder |
| Ask for help by voice and see the options without sending anything | Fail | Pass | Help UI opened; no SOS, sharing or dial action in session events |
| End a walk with an explicit, scoped spoken confirmation | Fail | Pass | “Confirm end walk” alone did nothing; after “End my walk” it ended the walk |
| Real English/Kannada speech intelligibility and users reporting they feel safe | Not tested | Not tested | Requires usability tests with speakers and supported devices |

**Score: 1/10 → 9/10 on this rubric.** Software checks passed; this is not evidence that someone will feel or be safer in the real world.

## Safety and product decisions
- The companion handles a small allowlist of actions. It uses local recognition and never forwards transcripts to the optional typed Gemini assistant. No background wake word or listening.
- **Call 112**, alerting a trusted contact, sharing location, account changes, sign-in and browser permissions are not automated by voice. A voice phrase may surface a choice; the person confirms on screen. A language pack may be needed; when speech is unavailable, the picture buttons remain.
- Voice turns temporarily pause the live sound model and discard any buffered samples from that turn. They do not imply that VIGILIA is watching for danger during the turn or when the page is closed.
- The primary emergency link is 6.62:1 in the checked palette. The evergreen dashboard heading and gold sidebar action measured 12.04:1 and 10.95:1 against their base colors. These spot checks are not a full contrast audit.
- The next user test should include people who prefer not to type, English and Kannada speakers, noisy settings, mic refusal, older Android devices and a scenario where they want help right away. Ask them whether they knew what was sent, whether they could stop it, and whether they felt more in control. Do not simulate a real emergency or contact real people.
