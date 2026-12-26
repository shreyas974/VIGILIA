"""What darkness and rain change, measured rather than guessed.

There is no public record of timed, located street incidents for Bengaluru, so the size of these
effects comes from San Francisco police calls of 2015 to 2023, the training years of the frozen
place-and-time expert. The comparison uses the turning of the year: the same clock hour (5 to 8 in
the morning, 4 to 9 in the evening) is dark in some months and light in others. A Poisson
regression of the hourly number of calls on *dark* and *rain*, with an effect for every hour of
day on weekdays and weekends and one for every calendar month, gives the ratio of calls when it is
dark to when it is light at the same hour.

Two groups are counted: every call of the place-and-time label (mostly fights and threats) and
street robbery alone (codes 211, 212 and 213). Robbery was chosen beforehand because a published
study of the same kind, on daylight saving time, found that robbery is what light changes
(Doleac and Sanders, 2015, doi:10.1162/REST_a_00547).

The effect only moves the starting point of the forecast, and by no more than the engine's cap for
places. It is a borrowed number, and the app says so.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.data import weather as weather_data
from vigilia.data.explore_sf import target_expr
from vigilia.data.periods import Month
from vigilia.place.features import Grid, load_calls, local_calendar, weather_matrix
from vigilia.place.solar import CIVIL_TWILIGHT_DEG, elevation_deg
from vigilia.protocol import load_labels

Array = npt.NDArray[np.float64]

SAN_FRANCISCO = (37.7749, -122.4194)
HOURS = (5, 6, 7, 8, 16, 17, 18, 19, 20, 21)  # dark in some months, light in others
RAIN_MM = 0.2  # in the hour
WEEK = 24 * 7
STREET_ROBBERY = ("211", "212", "213")


def _poisson(x: Array, y: Array, weight: Array, start: Array, rounds: int) -> Array:
    """Weighted Poisson regression by iteratively reweighted least squares."""
    beta = start
    for _ in range(rounds):
        mu = np.exp(np.clip(x @ beta, -20, 20))
        gram = x.T @ (x * (weight * mu)[:, np.newaxis]) + 1e-6 * np.eye(x.shape[1])
        step = np.linalg.solve(gram, x.T @ (weight * (y - mu)))
        beta = beta + step
        if float(np.abs(step).max()) < 1e-8:
            break
    return beta


def measure(root: Path, repo: Path, *, draws: int = 200, seed: int = 20_261_226) -> dict[str, Any]:
    """Ratio of calls in the dark and in the rain, with 95% intervals from resampled weeks."""
    import datetime as dt

    calls = load_calls(root, repo, through=Month(2023, 12), purpose="develop")
    grid = Grid.covering(dt.date(2015, 1, 1), dt.date(2023, 12, 31))
    events = calls.filter(target_expr(load_labels().place_time) & pl.col("utc_s").is_not_null())
    groups = {
        "all_calls": events,
        "street_robbery": events.filter(pl.col("call_type_final").is_in(STREET_ROBBERY)),
    }
    middle = grid.times() + 1800
    dark = (elevation_deg(middle, *SAN_FRANCISCO) < CIVIL_TWILIGHT_DEG).astype(float)
    rain_mm = weather_matrix(weather_data.load(root, repo), grid)[:, 1]
    calendar = local_calendar(grid)
    keep = np.isin(calendar[:, 0], HOURS) & np.isfinite(rain_mm)
    rain = (rain_mm >= RAIN_MM).astype(float)

    weekend = calendar[:, 1] >= 6
    month = np.r_[0, np.cumsum(np.diff(calendar[:, 2]) != 0)]
    slot = calendar[:, 0] * 2 + weekend
    slots, slot_index = np.unique(slot[keep], return_inverse=True)
    months, month_index = np.unique(month[keep], return_inverse=True)
    n = int(keep.sum())
    columns = [np.ones(n), dark[keep], rain[keep]]
    design = np.zeros((n, 1 + slots.size + months.size))
    design[:, :3] = np.column_stack(columns)
    rows = np.arange(n)
    inside = slot_index > 0
    design[rows[inside], 2 + slot_index[inside]] = 1.0
    inside = month_index > 0
    design[rows[inside], 1 + slots.size + month_index[inside]] = 1.0
    names, week = np.unique(np.flatnonzero(keep) // WEEK, return_inverse=True)
    out: dict[str, Any] = {
        "source": "San Francisco police calls, 2015-2023 (training years)",
        "hours_compared": n,
    }
    for name, chosen in groups.items():
        hour = (chosen["utc_s"].to_numpy().astype(np.int64) - grid.start) // 3600
        inside = (hour >= 0) & (hour < grid.hours)
        y = np.bincount(hour[inside], minlength=grid.hours).astype(float)[keep]
        start = np.zeros(design.shape[1])
        start[0] = np.log(y.mean())
        whole = _poisson(design, y, np.ones(n), start, 25)
        point = whole[1:3]
        rng = np.random.default_rng(seed)
        found = []
        for _ in range(draws):  # a week drawn twice counts twice
            drawn = np.bincount(rng.integers(len(names), size=len(names)), minlength=len(names))
            found.append(_poisson(design, y, drawn[week].astype(float), whole, 3)[1:3])
        low, high = np.quantile(np.exp(np.array(found)), [0.025, 0.975], axis=0)
        out[name] = {
            "calls": float(y.sum()),
            **{
                effect: {
                    "ratio": float(np.exp(point[k])),
                    "low": float(low[k]),
                    "high": float(high[k]),
                }
                for k, effect in enumerate(("dark", "rain"))
            },
        }
    return out
