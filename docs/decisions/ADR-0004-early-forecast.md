# ADR-0004: An early forecast beside the engine

| Field | Value |
| --- | --- |
| Status | Accepted on 26 Dec 2026. Exploratory: made after the test splits were opened, so it changes no result of the protocol |
| Deciders | Project team, on the project lead's instruction to make the app meet its two objectives first |
| Related | [ADR-0001](ADR-0001-calibrated-evidence-architecture.md); [evaluation protocol v1](../protocol/evaluation_protocol_v1.md); [model card](../models/forecast_v2.md) |

## Context

The project has two objectives: forecast emerging risk before it becomes critical, from sound,
mobility, location, route and surroundings; and choose the right step from the risk, its
uncertainty, how long the evidence lasts and what the person answers, with few false alarms and
little delay. A check of the live walk on 26 December found two gaps.

1. **It did not look ahead.** A live walk used the sound expert, and the route expert if a usual
   route was saved. Movement, pace and surroundings were not used, and the number it showed was a
   belief about now.
2. **It asked for no reason.** The engine was tuned with all three experts present. With the
   microphone alone, the missing experts widened its interval so far that its upper end passed the
   limit on a silent walk: six "Are you okay?" questions an hour with no evidence at all, and 4.95 an
   hour on the validation replays. The budget is 0.67.

## Decision

**The engine is told only about the experts a walk has.** A sensor that stops on the way still
widens the interval (property P6). One that was never there is no reason to ask. On the validation
replays this gives 0.48 questions an hour and misses 37% of the timed events, against 0.55 and 38%
when it was tuned.

**A forecast runs beside the engine** ([code](../../src/vigilia/forecast/),
[browser port](../../web/src/forecast/)). Five signals are remembered over 15 seconds, one minute and
four minutes, and a logistic model with weights at or above zero gives the odds of a critical moment
within one, five and ten minutes, compared with a quiet walk.

| Signal | What the browser reads | Where its numbers come from |
| --- | --- | --- |
| Sound | the frozen sound expert, v1 | FSD50K and TAU Urban recordings |
| Movement | the phone's motion sensor: still, walking or running | WISDM 2019, 51 people |
| Pace and stops | positions, as speed over 15 seconds | GeoLife walks, 77 people |
| Route | the frozen route expert, v1 | GeoLife usual routes |
| Surroundings | whether the sun is down | San Francisco calls, 2015 to 2023: street robbery is 1.11 times as frequent in the dark at the same clock hour (95% interval 1.04 to 1.18) |

**The forecast decides one thing: whether to ask.** It takes the place of the upper end of the
engine's interval and can propose L1 and nothing else. Contact alerts, location sharing and 112 stay
with the engine's lower end, its guard and the person. No reason code is added and the database rules
do not change.

## Options not taken

- **One network trained end to end on all signals.** No dataset records the signals together during
  real incidents (ADR-0001).
- **A forecast that can alert contacts.** Its early signs are assumed, not observed. A wrong question
  costs a tap; a wrong alert costs trust.
- **Counting rain.** Robbery calls are fewer in the rain (0.82 times), most likely because fewer
  people are out. That is not safety, so rain is shown and not counted.
- **Recognising a fall.** There is still no fall data (H6 was not run).

## What it can and cannot claim

The checks use walks put together from real recordings, with people, places and clips that the fit
never saw. The critical moment and the signs before it are staged, because no public data, in India
or elsewhere, records them. So the numbers in the card say what the method would do *if* such signs
appear. They are estimates, not a measured benefit, and the app says so beside the forecast.
