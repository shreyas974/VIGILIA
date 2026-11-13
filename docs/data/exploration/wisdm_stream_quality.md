# Stream quality: WISDM 2019 under the temporal rules

**Real phone and watch streams are irregular but almost gap-free: on the 20 Hz common clock with a 200 ms interpolation limit, nearly every grid point is present.** All numbers are *measured* by `python -m vigilia.temporal.quality`.

Data version: WISDM 2019 lock digest `d8c73f8cb8c1e4849b8fbe0af1d9dc2d583851bf774d64112f05d8bb5c92f6d4`. Segments are one subject doing one activity (about 3 minutes each).

| Stream | Readings | Segments | Interval ms (1st / median / 99th percentile) | Out of order | Duplicates | Gaps > 200 ms | Grid points present | Usable windows (2s / 10s / 60s) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| phone/accel | 4,804,403 | 910 | 19.7 / 39.7 / 50.4 | 18 | 69,673 | 12 | 100.00% | 100.0% / 100.0% / 100.0% |
| phone/gyro | 3,608,635 | 908 | 37.7 / 50.4 / 50.4 | 18 | 64,250 | 12 | 100.00% | 100.0% / 100.0% / 100.0% |
| watch/accel | 3,777,046 | 912 | 9.9 / 49.9 / 50.0 | 18 | 64,904 | 375 | 99.85% | 99.8% / 99.8% / 99.8% |
| watch/gyro | 3,440,342 | 907 | 9.9 / 49.9 / 50.0 | 18 | 64,869 | 371 | 99.85% | 99.8% / 99.8% / 99.8% |

A window is usable when at least 80% of its 20 Hz grid points are present in every channel. Out-of-order readings are sorted and duplicates merged by mean before resampling. In WISDM every duplicate is an exact copy of a whole line: subject 1629 has each reading recorded twice in all 18 activities and all four streams, which also explains the 18 out-of-order jumps per stream (where each copied block restarts).
