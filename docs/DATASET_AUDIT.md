# Dataset audit

> **The raw recordings are no longer on this computer.** They were deleted at the project owner's request on
> 26 December 2026, after the check below and after all training. Still here: YAMNet, the Bengaluru places, the
> finished walking map and every trained model. The app needs nothing else. To train or measure again, or to rebuild the
> map, download the files again from the sources in `configs/datasets.yaml`; `configs/data_locks/` holds the size and
> SHA-256 of each file.

Checked on 26 December 2026, before the deletion, with `scripts/verify_datasets.py`. All **201 of 201** files have the recorded size and
SHA-256, and every archive opened. Result: [data/verification.json](data/verification.json). Sources, owners and
licences: [data/licence_register.md](data/licence_register.md), made from `configs/datasets.yaml`.

| Dataset | Files | Size | Used for | What it cannot show |
| --- | --- | --- | --- | --- |
| FSD50K | 11 | 24.7 GB | Training the sound classifier | Clips from the internet. A scream in it is not an emergency |
| TAU Urban 2020 Mobile | 18 | 27.4 GB | Counting false alarms in ordinary city sound | European cities, no Indian streets |
| YAMNet | 5 | 15 MB | Sound features | Not trained here |
| GeoLife | 1 | 313 MB | Short forecasts and usual routes | Mostly Beijing, 2007 to 2012. Not Bengaluru |
| WISDM 2019 | 1 | 310 MB | The movement model in the app | 51 students doing set activities. No falls |
| ExtraSensory | 4 | 229 MB | Research on changes of activity | 60 people in the USA |
| UCI HAR | 1 | 61 MB | Research comparison | Laboratory recordings |
| Open-Meteo history | 13 | 5 MB | Research on weather | Weather is not danger |
| OpenStreetMap southern India | 1 | 561 MB | Bengaluru streets, stops and places | Volunteers' work, incomplete |
| OpenStreetMap (older extract) | 2 | 56 MB | Research routes | As above |
| Bengaluru places | 1 | 4 MB | Nearby hospitals, police, pharmacies | As above |
| San Francisco dispatch | 143 | 351 MB | Research only, kept apart | **Never used for Bengaluru** or in the app |

`ncrb_metro_2022` and `opencity_bengaluru_2023` are empty. Nothing uses them, and the app does not pretend to.

## Real data only

- The models in the app were trained and tested on real recordings only.
- Older research (`forecast_v2`, ADR-0004) used journeys put together from separate recordings. It is not in the
  app's decisions and must not be quoted as proof that danger can be noticed.
- `engine_v1` was tuned on replays of the same kind. In the app it keeps the alert rules. It does not decide when
  to ask; the concern rules do.
- `tests/reference_cases/` and the test positions in `web/e2e/` are made up. They check software, never results.

## Missing

No public Indian dataset has incidents with a time and a place. So there is no danger label, no "dangerous area"
and no danger percentage in VIGILIA. The optional volunteer recordings (Settings, Research) hold ordinary
journeys. They keep no sound, position or name, and stay in the volunteer's browser.
