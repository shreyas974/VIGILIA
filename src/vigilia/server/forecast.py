"""Hourly place-and-time forecasts for the phone and the live forward test (protocol v1, section 9).

Features come from the closed calls (history) up to the first call in the archived real-time feed,
and from the real-time archive after it, so no call is counted twice. As in development, only
calls published at least 10 minutes before the forecast are used (the feature tables apply the
delay). The live test starts once the place model is frozen after the 2025 test-year evaluation,
so forecasting refuses to run until that opening is logged.

Weather for hours after the downloaded history is not fetched yet and is passed as missing, which
LightGBM handles; this is a stated limitation of live forecasts until a weather feed is added.

Usage::

    python -m vigilia.server.forecast --horizon 1      # forecast the next full UTC hour
"""

from __future__ import annotations

import argparse
import datetime as dt
import gzip
import hashlib
import json
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import numpy as np
import polars as pl

from vigilia.data import weather as weather_data
from vigilia.data.explore_sf import target_expr
from vigilia.data.opening import require_logged
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.data.recorder import DATASET_ID as REALTIME_ID
from vigilia.data.sf_dispatch import DATASET_ID
from vigilia.place import osm
from vigilia.place.cells import StudyArea
from vigilia.place.features import (
    CALL_COLUMNS,
    HOUR,
    LOCAL_ZONE,
    TEST_SPLIT,
    Grid,
    Tables,
    local_calendar,
    utc_seconds,
    weather_matrix,
)
from vigilia.place.models import PoissonGBM
from vigilia.place.run import CARD, Prepared
from vigilia.protocol import load_labels
from vigilia.server import tiles


def realtime_calls(root: Path) -> pl.DataFrame:
    """Calls in the archived real-time feed, latest snapshot per dispatch number."""
    folder = dataset_dir("live", REALTIME_ID, root=root)
    frames = []
    for path in sorted(folder.glob("*/*/*/*.csv.gz")):
        with gzip.open(path, "rb") as handle:
            frame = pl.read_csv(handle.read(), infer_schema=False)
        frames.append(frame.with_columns(pl.lit(path.name).alias("snapshot")))
    if not frames:
        return pl.DataFrame()
    calls = (
        pl.concat(frames, how="diagonal")
        .sort("snapshot")
        .unique(subset=["cad_number"], keep="last")
    )
    point = calls["intersection_point"].str.extract_groups(r"POINT \(([-0-9.]+) ([-0-9.]+)\)")
    calls = calls.with_columns(
        pl.col("received_datetime").str.to_datetime("%Y-%m-%dT%H:%M:%S%.f", strict=False),
        point.struct.field("1").cast(pl.Float64, strict=False).alias("lon"),
        point.struct.field("2").cast(pl.Float64, strict=False).alias("lat"),
    )
    return calls.select(CALL_COLUMNS).with_columns(
        utc_seconds(pl.col("received_datetime")).alias("utc_s")
    )


def closed_calls(root: Path, repo: Path, before_utc_s: int) -> pl.DataFrame:
    """Closed calls received before a time; needs the 2025 opening to be logged."""
    require_logged(DATASET_ID, TEST_SPLIT, repo=repo)
    folder = dataset_dir("interim", DATASET_ID, root=root)
    frames = [
        pl.read_parquet(p, columns=list(CALL_COLUMNS)) for p in sorted(folder.glob("*.parquet"))
    ]
    calls = pl.concat(frames).with_columns(utc_seconds(pl.col("received_datetime")).alias("utc_s"))
    return calls.filter(pl.col("utc_s") < before_utc_s)


def join_calls(closed: pl.DataFrame, recent: pl.DataFrame) -> pl.DataFrame:
    """The closed history, then live calls received after it ends.

    An older call can stay open in the live feed for months; it must not cut the history short.
    """
    if not recent.height:
        return closed
    if closed.height:
        recent = recent.filter(pl.col("utc_s") > closed["utc_s"].max())
    return pl.concat([closed, recent], how="vertical_relaxed")


def usual_rhythm(calls: pl.DataFrame, window_start: dt.datetime) -> dict[str, Any]:
    """Mean located target calls per local hour on the window's weekday, previous 52 weeks."""
    local = window_start.astimezone(ZoneInfo(LOCAL_ZONE)).replace(tzinfo=None)
    since = local - dt.timedelta(weeks=52)
    history = calls.filter(
        target_expr(load_labels().place_time)
        & pl.col("lat").is_not_null()
        & (pl.col("received_datetime") >= since)
        & (pl.col("received_datetime") < local)
        & (pl.col("received_datetime").dt.weekday() == local.isoweekday())
    )
    counts = history.group_by(pl.col("received_datetime").dt.hour().alias("h")).len()
    by_hour = dict(zip(counts["h"].to_list(), counts["len"].to_list(), strict=True))
    return {
        "weekday": local.strftime("%A"),
        "local_hour": local.hour,
        "weeks": 52,
        "calls_per_hour": [round(by_hour.get(h, 0) / 52, 3) for h in range(24)],
    }


def forecast(root: Path, repo: Path, window_start: dt.datetime, horizon: int) -> dict[str, Any]:
    """The tile set for the window starting at ``window_start`` (a UTC hour)."""
    card = json.loads((repo / CARD).read_text(encoding="utf-8"))
    entry = card["models"][f"primary_{horizon}h"]
    model_path = root / entry["gbm_file"]
    model_sha = hashlib.sha256(model_path.read_bytes()).hexdigest()
    if model_sha != entry["gbm_sha256"]:
        raise RuntimeError("the frozen place model has changed")
    area = StudyArea(
        resolution=card["resolution"],
        cells=tuple(card["cells"]),
        neighbourhood=tuple(card["neighbourhood"]),
    )
    calls = join_calls(
        closed_calls(root, repo, int(window_start.timestamp())), realtime_calls(root)
    )
    local_day = (window_start.astimezone(dt.UTC) + dt.timedelta(hours=horizon)).date()
    grid = Grid.covering(dt.date(2014, 12, 1), local_day + dt.timedelta(days=1))
    tables = Tables.build(calls, area, grid, load_labels().place_time, "primary")
    prepared = Prepared(
        tables=tables,
        weather=weather_matrix(weather_data.load(root, repo), grid),
        osm=osm.cell_counts(
            dataset_dir("raw", "openstreetmap", root=root) / "SanFrancisco.osm.pbf", area
        ),
        calendar=local_calendar(grid),
    )
    hour = (int(window_start.timestamp()) - grid.start) // HOUR
    cells = np.arange(len(area.cells))
    hours = np.full(cells.size, hour)
    expected = PoissonGBM.load(model_path).predict(prepared.features(hours, cells, horizon))
    return tiles.tile_set(
        usual=usual_rhythm(calls, window_start),
        window_start=window_start,
        horizon_h=horizon,
        resolution=area.resolution,
        cells=list(area.cells),
        expected=expected,
        model_sha256=model_sha,
        issued_at=dt.datetime.now(dt.UTC),
    )


def main(argv: list[str] | None = None) -> int:
    """Forecast the next full UTC hour and write the tile set."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--horizon", type=int, choices=(1, 3), default=1)
    args = parser.parse_args(argv)
    now = dt.datetime.now(dt.UTC)
    start = now.replace(minute=0, second=0, microsecond=0) + dt.timedelta(hours=1)
    root, repo = data_root(), repo_root()
    path = tiles.write(root, forecast(root, repo, start, args.horizon))
    print(path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
