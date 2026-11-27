# Data management plan: VIGILIA field pilot

> **Not in use.** The field pilot was withdrawn by [amendment v1.3](../protocol/amendment_v1_3.md) on 27 November 2026
> (software only, no phones). This draft is kept as the starting point for a revised application
> if people outside the team ever try the browser web app.

**The pilot keeps location and sound on the participant's phone, stores everything else under
pseudonymous codes on [college-controlled storage], and deletes it at the end of the retention
period.** This plan covers the field pilot (tier T5). Public datasets used for model development
follow the [licence register](../data/licence_register.md) and are never mixed with pilot data.

## 1. Data inventory

| Data | Collected how | Stored where | Identifiable? | Kept until |
| --- | --- | --- | --- | --- |
| Name, email, phone number | Onboarding form | Key file held by the principal investigator, encrypted, separate from research data | Yes | End of the pilot, then deleted |
| Participant code ↔ name key | Created at onboarding | Same key file | Yes | End of the pilot, then deleted; research data then becomes anonymous |
| Session times, expert scores (every 5 s), availability flags, decisions and reason codes, check times, replies, reply delays | Study app research log | Study server [location], encrypted | Pseudonymous | [Project end date], then deleted |
| Battery, app version, phone model, Android version | Study app research log | Study server | Pseudonymous | [Project end date] |
| Location history, routine routes | Phone sensors | **Phone only**, encrypted app storage | Yes, if read off the phone | Wiped at study exit or on withdrawal |
| Sound | Microphone, opt-in | **Not stored**: analysed in memory in one-second pieces | — | Never kept |
| Weekly questionnaires, usability survey | In-app forms | Study server | Pseudonymous | [Project end date] |
| Interview notes (optional) | Written by the researcher, no audio | Study server | Pseudonymous | [Project end date] |
| Consent forms | Paper or electronic | Locked cabinet or encrypted folder held by the supervisor | Yes | As the committee requires: [period] |

## 2. Minimisation

- No location coordinates, audio, contacts, messages or other apps' data leave the phone.
- The research log holds only numbers, flags and timestamps needed for the aims.
- Phone model and Android version are recorded; no device identifiers (IMEI, advertising ID) are
  collected.

## 3. Security

| Measure | Detail |
| --- | --- |
| In transit | TLS for every upload |
| At rest | Encrypted app storage on the phone; encrypted volume on the server |
| Access | Named investigators only, with individual accounts; access is logged |
| Separation | Key file kept apart from research data, by the principal investigator only |
| Devices | No study data on personal laptops or cloud drives outside [college-controlled storage] |
| Code | Secret scanning and dependency audit in CI; no credentials in the repository |

## 4. Participant rights

- **Access:** a participant can view their own research log in the app.
- **Withdrawal:** the "Leave study" button or an email ends participation. The participant chooses
  keep or delete. On "delete", the server records under their code are removed within 7 days and
  the deletion is confirmed by email.
- **Correction and grievance:** requests go to [principal investigator, email]. A reply is sent
  within [7] days.

## 5. Use and sharing

- Data is used only for the aims in the ethics application.
- Results are published only as group figures. Individual logs are never published.
- No data is shared outside the named investigators without a new approval and new consent.

## 6. Breach response

1. Contain the breach and preserve logs.
2. Within 24 hours, tell the supervisor and the principal investigator.
3. Tell affected participants and the ethics committee without delay, describing what happened,
   which data, the likely consequences and what was done.
4. Where the DPDP Rules require it, report to the Data Protection Board of India within the time
   they set (see [compliance_review.md](../legal/compliance_review.md)).
5. Record the breach and the lessons learned.

## 7. Responsibilities

| Role | Person | Duty |
| --- | --- | --- |
| Data Fiduciary (DPDP Act term) | [College], represented by [principal investigator] | Overall responsibility, key file, grievance contact |
| Supervisor | [Name] | Oversight, consent records, breach escalation |
| Investigators | [Names] | Follow this plan; report problems at once |

## 8. End of the study

At study exit the app wipes its on-phone study data (location history, routines, cached logs) and
the participant is shown how to uninstall it. The key file is deleted when the pilot ends. Server
data is deleted at [project end date], and the deletion is recorded.
