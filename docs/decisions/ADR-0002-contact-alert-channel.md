# ADR-0002: How alerts reach trusted contacts

> **27 November 2026:** VIGILIA is now software only, a browser web app with no Android app
> ([amendment v1.3](../protocol/amendment_v1_3.md)). The Android-specific parts below are
> historical. What still holds: alerts go only to contacts who accepted, and contact alerts are
> logged, never delivered, until a delivery channel is chosen for the browser app.

| Field | Value |
| --- | --- |
| Status | Proposed in M0; becomes accepted when the team confirms it (plan, decision 7) |
| Deciders | Project team |
| Related | [Compliance review](../legal/compliance_review.md), section 3; [ethics application](../ethics/ethics_application.md), section 7 |

## Context

- Google Play limits `SEND_SMS` to default SMS, phone and assistant apps. A temporary exception for
  "physical safety/emergency alerts" may be granted case by case, only when no alternative method
  exists ([Play Console Help](https://support.google.com/googleplay/android-developer/answer/10208820?hl=en)).
  VIGILIA cannot count on it.
- Android's dialler intent (`ACTION_DIAL`) shows a number and waits for the user to tap Call; it
  needs no permission. Direct calling (`ACTION_CALL`) needs `CALL_PHONE`. An SMS intent
  (`ACTION_SENDTO` with `smsto:` and an `sms_body` extra) opens the user's own SMS app with the text
  filled in ([Android common intents](https://developer.android.com/guide/components/intents-common)).
- Level L2 ("notify an authorised trusted contact") must work without the user acting, because the
  user may be unable to act. L3 and L4 involve the user or a confirming person by design.
- Contacts must consent to receive alerts (safety property P9).

## Decision

| Level | Channel | User action needed |
| --- | --- | --- |
| L2 notify a trusted contact | Push notification through the project server to the contact's VIGILIA companion app (Firebase Cloud Messaging). Minimal content: who, that a check went unanswered or evidence persisted, and the time; no location | None |
| L3 user-approved location sharing or assistance request | After the user approves: location shared to accepted contacts through the companion app. Fallback: the SMS intent, with a prepared message and location link, which the user sends from their own SMS app | Approve (and tap Send for the fallback) |
| L4 emergency escalation | After human confirmation: the dialler intent with 112 filled in | Tap Call |
| Manual SOS | L2 push to all accepted contacts at once, plus the dialler with 112 | Tap Call for 112 |

- **No automatic SMS.** VIGILIA does not request `SEND_SMS` or `CALL_PHONE`. The Play exception is
  reconsidered only after the pilot, with evidence that no alternative method works.
- **Contacts opt in.** A contact receives alerts only after accepting an invitation in the
  companion app.
- **No connectivity.** The phone retries; the user is told the alert has not been delivered and is
  offered the SMS fallback.
- **During the field pilot, nothing is delivered to anyone.** L2 and above are logged only, as the
  ethics application states. The delivery path is tested end to end with team members' phones as
  test contacts.

## Alternatives considered

| Alternative | Why not chosen |
| --- | --- |
| Automatic SMS with `SEND_SMS` | Restricted by Play; the exception is discretionary and requires that no alternative exists |
| SMS intent for L2 | Needs the user to tap Send, which defeats L2 when the user cannot act |
| Messaging-app links (for example click-to-chat) | Also need the user to tap Send; depend on a third-party app |
| Email | Slow to be noticed; needs credentials or a mail service |

## Consequences

- Contacts must install the companion app, which adds friction. Android only in this phase, so
  contacts with iPhones get only the L3 SMS fallback.
- The server becomes part of the alert path; its availability is tested in M10 (API targets).
- Push payloads pass through Google's messaging service. Content is kept minimal; end-to-end
  encryption of payloads is a candidate improvement for M10.
- No sensitive permissions are requested, which keeps the Play review simpler.
