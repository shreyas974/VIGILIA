# ADR-0005: Trend, confidence and five levels

| Field | Value |
| --- | --- |
| Status | Accepted on 27 Dec 2026. Engineering choices; no result of the protocol changes |
| Deciders | Project team, on the project lead's instruction |
| Related | [ADR-0004](ADR-0004-early-forecast.md); [concern v1](../models/concern_v1.md); [concern v2](../models/concern_v2.md) |

## Context

The rules of 26 December did not say whether things were getting better or worse. They waited a fixed 60 seconds, and
one loud sound could lead to a question through the older engine.

## Decision

**Concern v2 stands beside v1.** v1 and the old step table (`web/src/session/intervention.js`) stay for comparison.

**Five levels** (`web/src/session/decision.js`):

| Level | What happens |
| --- | --- |
| 0 Observing | Nothing |
| 1 Guidance | One quiet hint: at most 4 a journey, 10 minutes apart. Nothing is said where the map does not know the lighting |
| 2 Check-in | "Are you okay?" with the reasons |
| 3 Trusted contacts | Help is offered. It is sent on a press, or after the cancellable countdown switched on beforehand |
| 4 Emergency | The step of calling 112 comes first. It is always the person's own press |

**Waiting.** 30 to 120 seconds, starting from 60. Rising, lasting or strong signs of different causes halve the wait. Few or
easing signs double it; the question is then repeated once and dropped. After five answers it starts from twice the
person's usual reply time. Reply times stay in the browser and can be deleted in Settings.

**Cost table.** It chooses between waiting, asking and offering. The weight is not a chance of danger.

| Choice | Cost if nothing is wrong | Cost if help is needed |
| --- | --- | --- |
| Wait | 0 | 10 |
| Ask | 1 | 3 |
| Offer help | 4 | 1 |

The fixed rules win over it. Without signs, silence adds no weight. Offering help needs an unanswered question, and
nothing in the table can send anything.

**A question needs the concern rules.** The older engine alone can no longer ask. So one loud sound leads to no question.

**"Someone is following me"** opens the help options and sends nothing. **Confirming 112** opens the dialler and no longer
also sends a request: asking contacts is a press of its own on the same screen.

**Spoken check-in.** On the local copy only, in English. The page makes the words from its own state. The voice service only
writes the answer down, and the page matches it with fixed patterns, help first. An unclear answer is asked once more and is
never taken for "okay". Discreet mode is text and vibration.

## Consequences

- A single strong sign, such as ten minutes off the route, is now asked about twice before help is offered: after 120 s
  instead of 60 s. This is slower, on purpose, to interrupt less.
- Signs of different causes bring the offer after 30 s.
- Which numbers are right is unknown. It needs real journeys, and an ethics review first.
- The Firestore rules did not change. The reason of an "I'm okay" stays on the device.
