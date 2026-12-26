# Early forecast v2 (exploratory)

What it is, why it exists and what it may decide: [ADR-0004](../decisions/ADR-0004-early-forecast.md).
All numbers here are written by `python -m vigilia.forecast.run develop` into
[`forecast_v2.json`](forecast_v2.json).

**Status: exploratory.** It was made after the protocol's test splits were opened. It uses training and
validation data only, and it changes no confirmatory result.

## How it was checked

One half of the people, places and clips fits the model and sets its limits; the other half checks it.
A walk is put together from real parts: positions of GeoLife walks, accelerometer windows of one WISDM
person doing the same thing, TAU street recordings through the sound expert, and route evidence of
GeoLife trips. People start to run 0.13 times and get into a vehicle 0.39 times per walking hour, as measured in
ExtraSensory (344 hours, 60 people).

Half of the walks get a **staged** critical moment: a distress sound. Before it, each of three kinds of
early sign appears with a chosen chance: the body (hurrying, stopping, a vehicle), the path (leaving a
usual route) and the voice (a weaker distress sound), typically 75 seconds ahead. How often real incidents
show such signs is not known, so every chance from none to all is reported.

## Results on the unseen half

Share of staged walks in which VIGILIA asked **before** the critical moment, by the chance of each sign.
Limits were set so that everyday walks of the first half had 0.67 questions an hour.

| What is used | Questions per everyday hour | 0 | 0.25 | 0.5 | 0.75 | 1 | Asked by one minute after, at 0.5 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Engine v1, sound only (before) | 0.13 | 0% | 7% | 15% | 21% | 31% | 61% |
| Engine v1, sound and route (before) | 0.45 | 0% | 9% | 20% | 29% | 41% | 63% |
| Forecast, sound only | 0.34 | 0% | 8% | 17% | 24% | 36% | 65% |
| Forecast, sound and movement | 0.30 | 0% | 16% | 38% | 51% | 66% | 71% |
| Forecast, sound, movement, pace | 0.32 | 0% | 16% | 39% | 52% | 68% | 72% |
| **Forecast, all signals** | 0.32 | 0% | 16% | 41% | 53% | 70% | 73% |
| Forecast, all signals, 15-second memory only | 0.27 | 0% | 15% | 38% | 51% | 66% | 71% |

- **With no early sign there is no gain.** The forecast cannot see what gives no sign.
- **Movement brings most of the gain.** Tested one sign at a time, the question came in time for
  97% (93% to 98%) of hurried walks and 35% (31% to 40%) of weaker distress sounds, but only 4% (2% to 8%) of
  stops and 2% (1% to 3%) of departures, and none of the 52 vehicle rides. Those three are too common on ordinary walks to ask
  about on their own.
- **Remembering helps a little.** Without the longer memories the share at 0.5 falls from 41% to 38%.
- **The number of false questions is not settled.** With the two halves swapped, the same recipe asks 0.98
  times an hour, above the budget (engine v1: 0.68), so a new place can bring more of them.
- **Telling the last five minutes apart from ordinary ones is hard**: area under the ROC curve 0.63 with
  all signals and 0.57 with sound only, at a chance of 0.5. Most of those minutes hold no sign at all.

## Movement model

Still, walking or running from 5 seconds of a phone's accelerometer. On 20 people it never saw (3,470
windows): macro-F1 0.989; walking taken for running 0.4%; running recognised 98%; 13 other activities taken for
running 1.0%. It does not recognise a fall.

## Surroundings

At the same clock hour, San Francisco street robbery calls are 1.11 times as frequent in the dark (95% interval
1.04 to 1.18; 11,046 calls, 2015 to 2023). All calls of the place-and-time label do not change (1.00, 0.99 to 1.01).
Robbery was chosen beforehand, after [Doleac and Sanders (2015)](https://doi.org/10.1162/REST_a_00547). This is a borrowed number: no
public data gives timed, located street incidents for Bengaluru.

## Limits

- The critical moments and the signs are staged. Nothing here shows a benefit in real incidents.
- No recording comes from India, and the phones in WISDM and ExtraSensory are older models.
- Replies to questions follow an assumed model, as in the engine.
- Someone who runs for exercise will be asked. One tap on "I'm okay" stops it for ten minutes.
