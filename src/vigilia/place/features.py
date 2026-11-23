"""Hour-by-hexagon targets and features for the place-and-time model.

A forecast is issued at the start of each UTC hour ``t`` for the window ``[t, t + H)`` with
H = 1 or 3 hours (label file). Features use only what was published before ``t``: calls are
published with a 10-minute delay (protocol v1, section 3), so call counts come from the "published
hour" ``[t - 70 min, t - 10 min)`` and earlier. Weather is the last observed hour.

To keep memory low, counts are held as cumulative sums along time; any row's features are read off
by index. Test-year calls can be loaded only after the opening is logged
(:mod:`vigilia.data.opening`).
"""

from __future__ import annotations

import datetime as dt
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.data.explore_sf import target_expr
from vigilia.data.opening import require_logged
from vigilia.data.paths import dataset_dir
from vigilia.data.periods import Month, is_held_out, month_range, period_of
from vigilia.data.sf_dispatch import DATASET_ID
from vigilia.place.cells import StudyArea, cells_of
from vigilia.place.solar import CIVIL_TWILIGHT_DEG, elevation_deg
from vigilia.protocol import PlaceTimeTarget

Purpose = Literal["develop", "test"]
Variant = Literal[
    "primary", "strict", "include_household_suffixes", "include_minor_public_disorder"
]

HOUR = 3_600
DELAY = 600  # the real-time feed's publication delay, seconds
HORIZONS = (1, 3)
WEEK_HOURS = 168
SEASON_WEEKS = 52
RATE_HOURS = SEASON_WEEKS * WEEK_HOURS
FEATURE_BLOCK = 1_000_000  # rows per block when building features, to bound temporary memory
FIRST_MONTH = Month(2014, 12)
TEST_SPLIT = "2025 test year"
LOCAL_ZONE = "America/Los_Angeles"
CALL_COLUMNS = (
    "received_datetime",
    "call_type_final",
    "priority_final",
    "onview_flag",
    "lat",
    "lon",
    "analysis_neighborhood",
)
WEATHER = (
    "temperature_2m",
    "precipitation",
    "cloud_cover",
    "wind_speed_10m",
    "relative_humidity_2m",
)


def utc_seconds(local: pl.Expr) -> pl.Expr:
    """Unix seconds from San Francisco local time without a zone (fall-back hour: earliest)."""
    return (
        local.dt.replace_time_zone(LOCAL_ZONE, ambiguous="earliest", non_existent="null")
        .dt.convert_time_zone("UTC")
        .dt.epoch("s")
    )


def load_calls(root: Path, repo: Path, *, through: Month, purpose: Purpose) -> pl.DataFrame:
    """Typed calls from December 2014 to ``through``, guarded by purpose.

    ``develop`` may read training and tuning months only. ``test`` may also read the 2025 test
    year, and only after its opening is logged. Live months are never read here.
    """
    months = month_range(FIRST_MONTH, through)
    periods = {period_of(m) for m in months}
    if "live" in periods:
        raise PermissionError("live months are scored by the live forward test, not here")
    if purpose == "develop" and "test" in periods:
        raise PermissionError("development may not read the 2025 test year")
    if purpose == "test":
        require_logged(DATASET_ID, TEST_SPLIT, repo=repo)
    folder = dataset_dir("interim", DATASET_ID, root=root)
    frames = [
        pl.read_parquet(folder / f"received_month={m}.parquet", columns=list(CALL_COLUMNS))
        for m in months
    ]
    return pl.concat(frames).with_columns(utc_seconds(pl.col("received_datetime")).alias("utc_s"))


def development_calls(calls: pl.DataFrame) -> pl.DataFrame:
    """Only calls from months that are not held out (for choosing the study area)."""
    local_month = pl.col("received_datetime").dt.strftime("%Y-%m")
    keep = [str(m) for m in month_range(FIRST_MONTH, Month(2023, 12)) if not is_held_out(m)]
    return calls.filter(local_month.is_in(keep))


@dataclass(frozen=True)
class Grid:
    """The hourly time axis: Unix seconds at the start of each hour (UTC)."""

    start: int
    hours: int

    @classmethod
    def covering(cls, first_local: dt.date, last_local: dt.date) -> Grid:
        """Hours from local midnight of ``first_local`` to local midnight after ``last_local``."""
        start = _local_midnight_utc(first_local)
        end = _local_midnight_utc(last_local + dt.timedelta(days=1))
        return cls(start=start, hours=(end - start) // HOUR)

    def times(self) -> npt.NDArray[np.int64]:
        """Start of every hour, Unix seconds."""
        return self.start + HOUR * np.arange(self.hours, dtype=np.int64)

    def hour_of(self, local_day: dt.date) -> int:
        """Index of the hour starting at local midnight of ``local_day``."""
        return (_local_midnight_utc(local_day) - self.start) // HOUR


def _local_midnight_utc(day: dt.date) -> int:
    frame = pl.DataFrame({"d": [dt.datetime.combine(day, dt.time())]})
    return int(frame.select(utc_seconds(pl.col("d"))).item())


def _cumulative(counts: npt.NDArray[np.int32]) -> npt.NDArray[np.int32]:
    """Cumulative sums along time with a leading zero row: sum of rows [a, b) = C[b] - C[a].

    Held as 32-bit integers to halve memory at resolution 9; no cell comes near 2**31 calls.
    """
    if counts.size and int(np.max(counts.sum(axis=0, dtype=np.int64))) >= 2**31:
        raise OverflowError("cumulative counts do not fit in 32 bits")
    out = np.zeros((counts.shape[0] + 1, counts.shape[1]), dtype=np.int32)
    np.cumsum(counts, axis=0, out=out[1:])
    return out


@dataclass
class Tables:
    """Counts for one study area on one grid, held as cumulative sums."""

    grid: Grid
    area: StudyArea
    counts: npt.NDArray[np.int32]  # targets received in [t, t + 1h)
    cum_published: npt.NDArray[np.int32] = field(repr=False)
    cum_ring: npt.NDArray[np.int32] = field(repr=False)
    cum_weekly: npt.NDArray[np.int32] = field(repr=False)  # counts summed along a 168-hour stride
    cum_city: npt.NDArray[np.int64] = field(repr=False)  # all cells, cumulative over time
    outside_study_area: int = 0
    nonexistent_local_time: int = 0

    @classmethod
    def build(
        cls,
        calls: pl.DataFrame,
        area: StudyArea,
        grid: Grid,
        target: PlaceTimeTarget,
        variant: Variant = "primary",
    ) -> Tables:
        """Count target calls per hour and cell (only calls with a location count)."""
        events = calls.filter(_variant_expr(target, variant) & pl.col("lat").is_not_null())
        timeless = int(events["utc_s"].null_count())  # local times that do not exist (DST gap)
        events = events.filter(pl.col("utc_s").is_not_null())
        events = events.with_columns(cells_of(events, area.resolution))
        index = area.index
        column = np.array([index.get(c, -1) for c in events["cell"].to_list()], dtype=np.int64)
        seconds = events["utc_s"].to_numpy().astype(np.int64)
        inside = column >= 0
        counts = _bin(seconds[inside], column[inside], grid, offset=0, cells=len(area.cells))
        published = _bin(seconds[inside], column[inside], grid, offset=DELAY, cells=len(area.cells))
        ring = (area.ring_matrix() @ published.T.astype(np.float32)).T.round().astype(np.int32)
        weekly = counts.copy()
        for h in range(WEEK_HOURS, grid.hours):  # cumulative along the weekly stride
            weekly[h] += weekly[h - WEEK_HOURS]
        cum_published = _cumulative(published)
        return cls(
            grid=grid,
            area=area,
            counts=counts,
            cum_published=cum_published,
            cum_city=cum_published.sum(axis=1, dtype=np.int64),
            cum_ring=_cumulative(ring),
            cum_weekly=weekly,
            outside_study_area=int(np.count_nonzero(~inside)),
            nonexistent_local_time=timeless,
        )

    def target(
        self, hours: npt.NDArray[np.int64], cells: npt.NDArray[np.int64], horizon: int
    ) -> npt.NDArray[np.float64]:
        """Calls in ``[t, t + horizon)`` for each row."""
        total = np.zeros(hours.size, dtype=np.float64)
        for k in range(horizon):
            total += self.counts[hours + k, cells]
        return total

    def _window(
        self,
        cum: npt.NDArray[np.int32],
        hours: npt.NDArray[np.int64],
        cells: npt.NDArray[np.int64],
        length: int,
    ) -> npt.NDArray[np.float64]:
        # Published hour j covers [j - 10 min, j + 50 min); the last complete one before t is t - 1.
        high = hours  # exclusive end in published-hour index: rows [t - length, t)
        low = np.maximum(hours - length, 0)
        return (cum[high, cells] - cum[low, cells]).astype(np.float64)

    def seasonal(
        self, hours: npt.NDArray[np.int64], cells: npt.NDArray[np.int64], horizon: int
    ) -> npt.NDArray[np.float64]:
        """Seasonal-history mean: same cell and hour of week over the previous 52 weeks."""
        total = np.zeros(hours.size, dtype=np.float64)
        for k in range(horizon):
            h = hours + k
            lags = np.minimum(h // WEEK_HOURS, SEASON_WEEKS)
            last = h - WEEK_HOURS  # the same hour one week earlier
            first = h - WEEK_HOURS * (SEASON_WEEKS + 1)  # 53 weeks earlier, excluded
            upper = np.where(last >= 0, self.cum_weekly[np.maximum(last, 0), cells], 0)
            lower = np.where(first >= 0, self.cum_weekly[np.maximum(first, 0), cells], 0)
            with np.errstate(invalid="ignore", divide="ignore"):
                total += np.where(lags > 0, (upper - lower) / np.maximum(lags, 1), 0.0)
        return total

    def features(
        self,
        hours: npt.NDArray[np.int64],
        cells: npt.NDArray[np.int64],
        horizon: int,
        *,
        weather: npt.NDArray[np.float32],
        osm: npt.NDArray[np.float32],
        local_calendar: npt.NDArray[np.int16],
    ) -> npt.NDArray[np.float32]:
        """Feature matrix for the given rows (see :data:`FEATURE_NAMES`), built in blocks."""
        out = np.empty((hours.size, len(FEATURE_NAMES)), dtype=np.float32)
        for start in range(0, hours.size, FEATURE_BLOCK):
            block = slice(start, start + FEATURE_BLOCK)
            out[block] = self._feature_block(
                hours[block], cells[block], horizon, weather, osm, local_calendar
            )
        return out

    def _feature_block(
        self,
        hours: npt.NDArray[np.int64],
        cells: npt.NDArray[np.int64],
        horizon: int,
        weather: npt.NDArray[np.float32],
        osm: npt.NDArray[np.float32],
        local_calendar: npt.NDArray[np.int16],
    ) -> npt.NDArray[np.float32]:
        self_1 = self._window(self.cum_published, hours, cells, 1)
        self_24 = self._window(self.cum_published, hours, cells, 24)
        self_168 = self._window(self.cum_published, hours, cells, WEEK_HOURS)
        ring_1 = self._window(self.cum_ring, hours, cells, 1)
        ring_24 = self._window(self.cum_ring, hours, cells, 24)
        ring_168 = self._window(self.cum_ring, hours, cells, WEEK_HOURS)
        city_24 = (self.cum_city[hours] - self.cum_city[np.maximum(hours - 24, 0)]).astype(
            np.float64
        )
        span = np.minimum(hours, RATE_HOURS)
        rate = self._window(self.cum_published, hours, cells, RATE_HOURS) / np.maximum(span, 1)
        lat, lon = self.area.centroids()
        middle = self.grid.start + HOUR * hours.astype(np.int64) + HOUR * horizon // 2
        sun = elevation_deg(middle, lat[cells], lon[cells])
        previous = np.maximum(hours - 1, 0)
        columns = [
            self.seasonal(hours, cells, horizon),
            rate * horizon,
            self_1,
            self_24,
            self_168,
            ring_1,
            ring_24,
            ring_168,
            city_24,
            sun,
            (sun < CIVIL_TWILIGHT_DEG).astype(np.float64),
            *(weather[previous, j] for j in range(weather.shape[1])),
            *(osm[cells, j] for j in range(osm.shape[1])),
            *(local_calendar[hours, j] for j in range(local_calendar.shape[1])),
        ]
        return np.column_stack(columns).astype(np.float32)


FEATURE_NAMES = (
    "seasonal",
    "rate_52w",
    "self_1h",
    "self_24h",
    "self_168h",
    "ring_1h",
    "ring_24h",
    "ring_168h",
    "city_24h",
    "sun_elevation",
    "dark",
    *(f"weather_{name}" for name in WEATHER),
    "osm_street_lamps",
    "osm_nightlife",
    "osm_transit_stops",
    "osm_shops",
    "osm_police",
    "local_hour",
    "local_weekday",
    "local_month",
)


def _variant_expr(target: PlaceTimeTarget, variant: Variant) -> pl.Expr:
    if variant == "primary":
        return target_expr(target)
    if variant == "strict":
        return target_expr(target, strict=True)
    return target_expr(target, variant=variant)


def _bin(
    seconds: npt.NDArray[np.int64],
    cells_index: npt.NDArray[np.int64],
    grid: Grid,
    *,
    offset: int,
    cells: int,
) -> npt.NDArray[np.int32]:
    hour = (seconds + offset - grid.start) // HOUR
    keep = (hour >= 0) & (hour < grid.hours)
    counts = np.zeros((grid.hours, cells), dtype=np.int32)
    np.add.at(counts, (hour[keep], cells_index[keep]), 1)
    return counts


def local_calendar(grid: Grid) -> npt.NDArray[np.int16]:
    """Local hour (0-23), weekday (1-7, Monday 1) and month (1-12) of each hour start."""
    frame = pl.DataFrame({"s": grid.times()}).with_columns(
        pl.from_epoch("s", time_unit="s")
        .dt.replace_time_zone("UTC")
        .dt.convert_time_zone(LOCAL_ZONE)
        .alias("local")
    )
    return np.column_stack(
        [
            frame["local"].dt.hour().to_numpy(),
            frame["local"].dt.weekday().to_numpy(),
            frame["local"].dt.month().to_numpy(),
        ]
    ).astype(np.int16)


def weather_matrix(weather: pl.DataFrame, grid: Grid) -> npt.NDArray[np.float32]:
    """Weather for each grid hour (NaN where missing), columns in :data:`WEATHER` order."""
    hours = pl.DataFrame({"s": grid.times()})
    joined = hours.join(
        weather.with_columns(pl.col("time").dt.epoch("s").alias("s")).select("s", *WEATHER),
        on="s",
        how="left",
    ).sort("s")
    return joined.select(WEATHER).to_numpy().astype(np.float32)
