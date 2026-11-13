# M2 notes: temporal processing

**Module M03 is built and its completion test passes: every property test holds, and the shared
reference cases for the phone port are generated and checked by the test suite.** Its rules were
set from measured behaviour of real phone and watch streams (WISDM 2019), reported in
[wisdm_stream_quality.md](../data/exploration/wisdm_stream_quality.md). Written 13 November 2026.

## Decisions

| Rule | Value | Why |
| --- | --- | --- |
| Common clock | 20 Hz, grid points at absolute multiples of 50 ms | Every stream sampled at the same period shares the same grid points. 20 Hz is the nominal rate of the slowest phone streams; the measured median interval was 39.7 ms (phone accelerometer) to 50.4 ms (phone gyroscope) |
| Cleaning | Drop non-finite readings, sort by time, merge readings that share a timestamp by their mean, and count what was changed | Real streams contain backwards jumps and repeated readings (below) |
| Gap policy | Interpolate linearly between two readings only if they are at most 200 ms apart (four 20 Hz periods); otherwise the grid points between them stay missing | No reading is ever invented across a real dropout. On WISDM, 99% of intervals are at most 50.4 ms and gaps over 200 ms are rare (12 per phone stream, about 370 per watch stream), so 99.85-100% of grid points are present |
| Filters | Running median and Hampel filter (3 robust sigmas), centred windows of odd length, missing points ignored and kept missing | Hampel removes isolated spikes while leaving real steps; near the ends a window holds only the points that exist |
| Windows | 2 s every 1 s; 10 s and 60 s every 5 s; ending at absolute multiples of the hop; usable when at least 80% of grid points are present | The plan's three lengths; the 5 s hop matches the engine's update interval (protocol v1, section 11). On WISDM 99.8-100% of windows are usable |
| Scaling | Mean and standard deviation per channel, fitted only when the split is `train`; a channel with no spread beyond floating-point noise gets scale 1 | Protocol v1: settings are fitted on training data only. The noise rule fixes a real bug a property test found: a constant channel's standard deviation can be about 1e-12 instead of 0, and dividing by it turned rounding error into values near 1 |

## Findings in real data

- **WISDM subject 1629 is recorded twice.** Every line of all 18 activities in all four streams
  appears twice, as exact copies (64,250 to 69,673 extra lines per stream). This explains each
  stream's 18 backwards jumps, where each copied block restarts. The published total of
  15,630,426 readings includes the copies. Merging by mean leaves exact copies unchanged.
- **The phone accelerometer is not a steady 20 Hz**: its intervals range from 19.7 ms (1st
  percentile) to 50.4 ms (99th), so resampling to a common clock is necessary, not cosmetic.

## For the phone port (M11)

[`tests/reference_cases/temporal.json`](../../tests/reference_cases/temporal.json) holds inputs,
parameters and expected outputs for cleaning, resampling (including a gap left missing),
the median and Hampel filters, windows with partial coverage, and the scaler. The Kotlin port
must reproduce each case to within 1e-9. The file is regenerated with
`python -m vigilia.temporal.reference --write tests/reference_cases/temporal.json` and checked by
the test suite.

## Not yet covered

- Long phone sessions with real clock drift: ExtraSensory's raw sensor archives (6.1 GB and up)
  were not downloaded; WISDM segments last about 3 minutes.
- 100 Hz falls: KFall, once access is granted.
