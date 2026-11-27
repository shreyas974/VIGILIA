# Ethics application: VIGILIA field pilot (draft for submission)

> **Not in use.** The field pilot was withdrawn by [amendment v1.3](../protocol/amendment_v1_3.md) on 27 November 2026
> (software only, no phones). This draft is kept as the starting point for a revised application
> if people outside the team ever try the browser web app.

**This draft asks the college's ethics committee to approve a 4-week, phone-only pilot in which 12
adult volunteers use the VIGILIA prototype in ordinary life. The pilot measures how often the app
interrupts people, how quickly they reply, battery use and how often monitoring stays on. It never
stages or simulates an incident, and the app contacts no one for help during the pilot.**

Fields in [square brackets] are for the team to complete. The team submits the application; this
repository only prepares it. Attachments: [participant information sheet](participant_information_sheet.md),
[consent form](consent_form.md), [data management plan](data_management_plan.md), and the
questionnaire and recruitment text in appendices A and B.

## 1. Administrative details

| Field | Entry |
| --- | --- |
| Study title | VIGILIA field pilot: everyday interruption burden and reply behaviour of a phone-based personal-safety prototype |
| Committee | [Name of the college's institutional ethics committee] |
| Principal investigator | [Name, department, college email] |
| Supervisor | [Name, designation, department] |
| Other investigators | [Names] |
| Planned dates | Pilot in project weeks 24–27, only after approval; participants take part for up to 4 weeks |
| Funding | [None / source] |
| Conflicts of interest | [None declared] |

## 2. Summary in plain language

VIGILIA is a research prototype of a phone app. During a journey that the user chooses to start,
it reads the phone's movement and location sensors and, if the user agrees, sound features worked
out on the phone. It estimates whether a situation may be becoming unsafe. When unsure, it can show
a discreet check: a quiet notification asking "Are you OK?".

Before such an app could ever be offered, we need to know how often it would bother people in
everyday life, and how quickly people answer its checks. Public datasets cannot answer this for
our app on real phones. The pilot asks 12 adults to use it for up to 4 weeks and records these
numbers.

## 3. Aims

1. Measure discreet checks per hour of session time and per day in ordinary use.
2. Measure how often the app's decision rules would have alerted a trusted contact, if that were
   switched on.
3. Measure how quickly participants reply to checks, and how often they do not.
4. Measure battery use and the share of session time during which monitoring was really active.
5. Hear from participants about burden and ease of use.

The pilot does **not** test whether VIGILIA detects real danger. That cannot be measured ethically
in a pilot, and the study reports it as not measured.

## 4. Design

Prospective, observational, single group. Each participant uses the app for up to 4 weeks and
starts sessions whenever they choose, for example on a commute. There is no minimum number of
sessions, so that no one feels pressed to travel or to use the app.

## 5. Participants

**Number.** 12 participants, a common size for a feasibility pilot
([Julious, 2005](https://doi.org/10.1002/pst.185)). The pilot estimates rates; it is not powered to
test hypotheses.

**Inclusion.** Aged 18 or over; a student or staff member of [college]; owns and alone uses an
Android phone running Android [10] or later; able to give informed consent in English [or the
other language offered].

**Exclusion.**

- Anyone who currently fears violence, stalking or monitoring from a person who has access to
  their phone. A visible safety app could put them at risk, and the prototype must not be relied
  on.
- Anyone who shares their phone with another person.
- Members of the project team. They may test the app, but their data is not part of the study.

**Recruitment.** Posters and an email circulated in [college] (appendix B). Interested people
contact the team. No one is approached by a person who teaches, grades or supervises them. Each
person receives the information sheet at least 24 hours before being asked to consent.

## 6. What participants do

1. A 20-minute onboarding meeting: the study is explained, questions are answered, consent is
   taken, and the study app is installed from [the college-controlled distribution channel].
2. During the study, participants start and stop sessions themselves. They can pause monitoring at
   any time.
3. The app may show discreet checks. Participants answer if and when it suits them; not answering
   is fine and is never followed up by the team.
4. A 2-minute questionnaire at the end of each week (appendix A).
5. An optional 15-minute interview at the end.

## 7. What the app does and does not do in the pilot

- **Contacts no one.** Any decision to alert a contact, or above, is written to the research log
  only. No message goes to friends, family, the team, police or emergency services. The team does
  not watch logs in real time.
- **Says so plainly.** Every session screen shows: "This is a research prototype. It does not call
  for help. In an emergency, call 112."
- **SOS opens the dialler.** The SOS button opens the phone's dialler with 112 filled in; the
  participant decides whether to call.
- **Caps interruptions.** At most 6 discreet checks per day are shown. A check the app would have
  shown beyond the cap is logged but not shown, so the burden is still measured.
- **Keeps location on the phone.** Location is used on the phone to learn the participant's usual
  routes. It is never uploaded.
- **Records no sound.** If the participant opts in, sound is analysed in memory in one-second
  pieces and immediately discarded. Only a number per second (the evidence score) is kept. No
  recording is made, and speech is not transcribed.

## 8. Data collected

| Data | Purpose | Leaves the phone? |
| --- | --- | --- |
| Session start and end times | Session time, monitoring share | Yes, in the research log |
| Evidence score of each expert every 5 seconds, sensor availability, decisions and reason codes | Burden and decision analysis | Yes, in the research log |
| Check times, replies and reply delays | Reply behaviour | Yes, in the research log |
| Battery level, app version, phone model, Android version | Battery use and reliability | Yes, in the research log |
| Location and routine routes | Route evidence on the phone | **No** |
| Sound (opt-in) | Sound evidence on the phone | **No; never stored** |
| Weekly questionnaire and optional interview notes | Burden and usability | Yes, linked to a participant code |
| Name and contact details | Study communication only | Kept by the principal investigator, separate from all research data |

No contacts, messages, photos or other apps' data are accessed. Details are in the
[data management plan](data_management_plan.md).

## 9. Risks and how they are reduced

| Risk | How it is reduced |
| --- | --- |
| A participant relies on the prototype for safety | Clear statements in the information sheet, consent form and on every session screen; SOS opens the 112 dialler; a consent item confirms understanding |
| Checks are annoying or come at bad times | Hard cap of 6 a day; checks are silent or vibrate only; monitoring can be paused; withdrawal at any time |
| Privacy of location | Location never leaves the phone and is deleted at the end of the study |
| Privacy of sound, including of bystanders | Opt-in only; analysed in memory and discarded; no recording; no speech recognition |
| Someone else learns that the participant uses a safety app | Exclusion criteria above; neutral notification text ("VIGILIA study session active") |
| Data breach | Minimal data, pseudonymous codes, encryption in transit and at rest, access limited to named investigators, a breach plan (data management plan, section 6) |
| Battery drain | Measured; participants may stop sessions at any time |
| Distress when thinking about personal safety | Information about [college counselling service]; withdrawal at any time without giving a reason |

## 10. Benefits and compensation

There is no direct benefit to participants. The study helps judge whether such an app would be
acceptable in everyday life. Compensation: [none / a token of value set by the committee], not
dependent on how much the app is used.

## 11. Consent and withdrawal

Written (or electronic) consent is taken at the onboarding meeting after questions are answered.
Optional items (sound, interview, contact about later studies) are consented separately. A
participant may withdraw at any time without giving a reason, through a button in the app or by
email. On withdrawal they choose whether data collected so far is kept or deleted. Deletion is
possible until results are published in aggregate.

## 12. Data protection

The study follows the Digital Personal Data Protection Act, 2023 and the DPDP Rules, 2025 in full,
even where obligations have not yet commenced: notice, specific consent, use only for the stated
purpose, minimum data, security safeguards, breach handling, deletion on withdrawal, and a named
grievance contact ([principal investigator, email]). See
[compliance_review.md](../legal/compliance_review.md).

## 13. Adverse events and stopping rules

Any adverse event connected with the study, including a complaint, distress or a data breach, is
reported to the supervisor and the committee within [3] working days. The study stops if data is
breached, if a participant is harmed in connection with the app, or if the committee asks.

## 14. Timeline

| When | Step |
| --- | --- |
| Project weeks 1–3 | Application submitted |
| Before week 24 | Approval, and any changes the committee asks for |
| Weeks 24–27 | Pilot |
| After the pilot | Location and sound data never left the phones; on-phone study data wiped at exit; analysis of pseudonymous logs |

## Appendix A: weekly questionnaire

Answer each item from 1 (strongly disagree) to 5 (strongly agree).

1. The checks came too often.
2. I could answer the checks when they came.
3. The app used noticeably more battery than I expected.
4. Starting and stopping sessions was easy.
5. I understood that the app does not call for help.

Free text: anything else about this week?

At the end of the study, participants also complete the 10-item System Usability Scale
([Brooke, 1996](https://doi.org/10.1201/9781498710411-35)).

## Appendix B: recruitment text

> **Volunteers wanted: try a phone safety research prototype for up to 4 weeks.**
> We are [team], [department], [college]. We are testing how often a research app would interrupt
> people in everyday life. You need to be 18 or over and use your own Android phone. You start
> the app yourself when you travel; it may sometimes ask "Are you OK?". It never contacts anyone
> and is not a safety service. Your location never leaves your phone, and no sound is recorded.
> You can stop at any time. Contact: [email]. Approved by [committee, reference number].
