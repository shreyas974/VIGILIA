# Route expert (M06)

**Purpose.** Chance a departure from the routine corridor starts in 5 or 10 min (H4a, H4b).

Frozen 2026-11-15T14:39:34+00:00; code SHA-256 `3eb1a5477982d0bd…`.

## Data and licences

| Dataset | Owner | Licence | Commercial use | Redistribution |
| --- | --- | --- | --- | --- |
| GeoLife GPS Trajectories 1.3 | Microsoft Research Asia | [MSR-LA-non-commercial](https://www.microsoft.com/en-us/download/details.aspx?id=52367) | no | no |
| OpenStreetMap | OpenStreetMap Foundation and contributors | [ODbL-1.0](https://opendatacommons.org/licenses/odbl/1-0/) | yes | yes |

## Development results (validation data only)

| Item | Value |
| --- | --- |
| `d_metres` | 100 |
| `counts.trips_in_road_extract` | 9554 |
| `counts.people_with_a_corridor.train` | 43 |
| `counts.people_with_a_corridor.validation` | 10 |
| `counts.people_with_a_corridor.test` | 13 |
| `counts.corridors` | 469 |
| `counts.train_rows` | 18072 |
| `counts.validation_rows` | 2858 |
| `validation.departs_5min.positives` | 323 |
| `validation.departs_5min.rows` | 2858 |
| `validation.departs_5min.auprc.model` | 0.2213 |
| `validation.departs_5min.auprc.base_rate` | 0.113 |
| `validation.departs_5min.auprc.distance` | 0.2383 |
| `validation.departs_5min.auprc.markov` | 0.1568 |
| `validation.departs_10min.positives` | 441 |
| `validation.departs_10min.rows` | 2858 |
| `validation.departs_10min.auprc.model` | 0.2386 |
| `validation.departs_10min.auprc.base_rate` | 0.1543 |
| `validation.departs_10min.auprc.distance` | 0.2622 |
| `validation.departs_10min.auprc.markov` | 0.205 |

## Test results

Not yet: the test split has not been opened (see the test opening log).
