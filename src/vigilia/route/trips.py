"""From GeoLife points to stay points, places and trips.

- Points: every fix with its user and UTC time (GeoLife records GMT), the one impossible latitude
  removed (M1 validation), thinned to at most one fix every 5 seconds per user.
- Stay points (Li et al., 2008): a run of fixes that stays within 200 m of its first fix for at
  least 20 minutes, summarised by its mean position, arrival and departure time.
- Places: each user's stay points merged greedily within 200 m.
- Trips: the movement between two consecutive stay points, kept if it lasts at least 2 minutes, has
  at least 10 fixes, has no gap over 10 minutes, and lies inside the road extract.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.data.paths import dataset_dir
from vigilia.data.validate_geolife import DATA_DIR, read_points
from vigilia.route.geo import Projection

STAY_DISTANCE_M = 200.0
STAY_SECONDS = 20 * 60
PLACE_DISTANCE_M = 200.0
MIN_TRIP_SECONDS = 120
MIN_TRIP_FIXES = 10
MAX_GAP_SECONDS = 600
THIN_SECONDS = 5
BOUNDS = (39.68, 40.18, 116.08, 116.77)  # lat min, lat max, lon min, lon max of the road extract


def load_points(root: Path) -> pl.DataFrame:
    """All users' fixes, sorted by user and time, thinned to one per 5 s."""
    data = dataset_dir("interim", "geolife", root=root) / DATA_DIR
    frame = (
        read_points(data)
        .filter(pl.col("latitude").abs() <= 90)
        .select(
            pl.col("file").str.extract(r"Data/(\d{3})/Trajectory").alias("user"),
            (pl.col("date") + " " + pl.col("time"))
            .str.to_datetime("%Y-%m-%d %H:%M:%S", time_zone="UTC")
            .dt.epoch("s")
            .alias("t"),
            pl.col("latitude").alias("lat"),
            pl.col("longitude").alias("lon"),
        )
        .with_columns((pl.col("t") // THIN_SECONDS).alias("bucket"))
        .unique(subset=["user", "bucket"], keep="first")
        .drop("bucket")
        .sort("user", "t")
        .collect()
    )
    return frame


@dataclass
class Stay:
    """A stay point."""

    x: float
    y: float
    arrive: int
    leave: int
    first: int  # index of the first fix
    last: int  # index of the last fix


def stay_points(
    x: npt.NDArray[np.float64], y: npt.NDArray[np.float64], t: npt.NDArray[np.int64]
) -> list[Stay]:
    """Stay points of one user's time-ordered fixes (Li et al., 2008)."""
    xs, ys, ts = x.tolist(), y.tolist(), t.tolist()
    n = len(ts)
    limit2 = STAY_DISTANCE_M**2
    stays = []
    i = 0
    while i < n:
        j = i + 1
        while j < n and (xs[j] - xs[i]) ** 2 + (ys[j] - ys[i]) ** 2 <= limit2:
            j += 1
        if ts[j - 1] - ts[i] >= STAY_SECONDS:
            stays.append(
                Stay(
                    x=float(np.mean(x[i:j])),
                    y=float(np.mean(y[i:j])),
                    arrive=ts[i],
                    leave=ts[j - 1],
                    first=i,
                    last=j - 1,
                )
            )
            i = j
        else:
            i += 1
    return stays


def places(stays: list[Stay]) -> list[int]:
    """Place number of each stay: greedy merging within 200 m of a place's first stay."""
    centres: list[tuple[float, float]] = []
    labels = []
    for s in stays:
        found = -1
        for k, (cx, cy) in enumerate(centres):
            if (s.x - cx) ** 2 + (s.y - cy) ** 2 <= PLACE_DISTANCE_M**2:
                found = k
                break
        if found < 0:
            centres.append((s.x, s.y))
            found = len(centres) - 1
        labels.append(found)
    return labels


def _inside(lat: npt.NDArray[np.float64], lon: npt.NDArray[np.float64]) -> npt.NDArray[np.bool_]:
    lat_min, lat_max, lon_min, lon_max = BOUNDS
    return np.asarray((lat >= lat_min) & (lat <= lat_max) & (lon >= lon_min) & (lon <= lon_max))


def trips(points: pl.DataFrame, projection: Projection) -> tuple[pl.DataFrame, pl.DataFrame]:
    """Trips (one row each) and their fixes (one row per fix, with the trip id)."""
    trip_rows: list[dict[str, object]] = []
    fix_parts: list[pl.DataFrame] = []
    for (user,), group in points.group_by("user", maintain_order=True):
        lat, lon = group["lat"].to_numpy(), group["lon"].to_numpy()
        t = group["t"].to_numpy()
        x, y = projection.forward(lat, lon)
        stays = stay_points(x, y, t)
        labels = places(stays)
        for k in range(len(stays) - 1):
            a, b = stays[k].last, stays[k + 1].first
            if b - a + 1 < MIN_TRIP_FIXES or t[b] - t[a] < MIN_TRIP_SECONDS:
                continue
            if np.max(np.diff(t[a : b + 1])) > MAX_GAP_SECONDS:
                continue
            if not np.all(_inside(lat[a : b + 1], lon[a : b + 1])):
                continue
            trip_id = f"{user}-{len(trip_rows):05d}"
            trip_rows.append(
                {
                    "trip": trip_id,
                    "user": str(user),
                    "origin": labels[k],
                    "destination": labels[k + 1],
                    "start": int(t[a]),
                    "end": int(t[b]),
                    "fixes": int(b - a + 1),
                }
            )
            fix_parts.append(
                pl.DataFrame(
                    {
                        "trip": [trip_id] * (b - a + 1),
                        "t": t[a : b + 1],
                        "x": x[a : b + 1],
                        "y": y[a : b + 1],
                    }
                )
            )
    trips_frame = pl.DataFrame(trip_rows)
    fixes = pl.concat(fix_parts) if fix_parts else pl.DataFrame()
    return trips_frame, fixes
