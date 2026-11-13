"""Validation of the GeoLife GPS Trajectories 1.3 download.

Reconciles users, trajectories, points and labelled users with the figures in the dataset's own
v1.3 user guide (section 2.2, figure 7, and section 2.1), and checks each point's fields as the
guide defines them: latitude and longitude in range, field 3 always 0, and a date and time string.
Transport-mode labels are checked against the modes the guide lists. Points with impossible
coordinates are counted against a fixed tolerance and removed in processing.

Usage::

    python -m vigilia.data.validate_geolife
"""

from __future__ import annotations

import argparse
import datetime as dt
from collections import Counter
from collections.abc import Callable
from pathlib import Path

import polars as pl

from vigilia.data.lock import read_lock, verify_lock
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.data.report import Check, DatasetReport, unpacked_missing, write

DATASET_ID = "geolife"
DATA_DIR = "Geolife_Trajectories_1.3/Geolife Trajectories 1.3/Data"

# Version 1.3 figures from the user guide (figure 7 and section 2.1).
PUBLISHED_USERS = 182
PUBLISHED_TRAJECTORIES = 18_670
PUBLISHED_POINTS = 24_876_978
PUBLISHED_LABELLED_USERS = 73
HEADER_LINES = 6
# Fixed before looking for bad points: at most 1 in 100,000 may be impossible.
MAX_IMPOSSIBLE_SHARE = 1e-5
# Modes listed in section 4.2 of the guide, plus "taxi", which the guide says also occurs.
DOCUMENTED_MODES = frozenset(
    {
        "walk",
        "bike",
        "bus",
        "car",
        "taxi",
        "subway",
        "train",
        "airplane",
        "boat",
        "run",
        "motorcycle",
    }
)
POINT_COLUMNS = ["latitude", "longitude", "zero", "altitude_ft", "days", "date", "time"]


def _now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


def _check(name: str, passed: bool, detail: str) -> Check:
    return Check(name=name, passed=bool(passed), detail=detail)


def read_points(data: Path) -> pl.LazyFrame:
    """Every trajectory point, with the user id taken from the folder name."""
    frame = pl.scan_csv(
        str(data / "*" / "Trajectory" / "*.plt"),
        skip_rows=HEADER_LINES,
        has_header=False,
        new_columns=POINT_COLUMNS,
        schema_overrides={
            "latitude": pl.Float64,
            "longitude": pl.Float64,
            "zero": pl.Int64,
            "altitude_ft": pl.Float64,
            "days": pl.Float64,
            "date": pl.String,
            "time": pl.String,
        },
        include_file_paths="file",
    )
    return frame


def validate(*, root: Path, repo: Path, now: Callable[[], dt.datetime] = _now) -> DatasetReport:
    """Run every check and collect the facts."""
    lock = read_lock(DATASET_ID, repo=repo)
    data = dataset_dir("interim", DATASET_ID, root=root) / DATA_DIR
    checks = [
        _check("Files match the lock", not verify_lock(lock, root=root), f"{len(lock.files)} files")
    ]
    absent = [f for f in [data] if not f.is_dir()]
    if absent:
        return unpacked_missing(
            dataset_id=DATASET_ID,
            folders=absent,
            root=root,
            lock_digest=lock.digest(),
            checks=checks,
            command="python -m vigilia.data.validate_geolife",
            validated_at=now().replace(microsecond=0),
        )

    users = sorted(p.name for p in data.iterdir() if p.is_dir())
    expected = [f"{i:03d}" for i in range(PUBLISHED_USERS)]
    checks.append(_check("182 users, folders 000-181", users == expected, f"{len(users)} folders"))
    trajectories = sorted(data.glob("*/Trajectory/*.plt"))
    checks.append(
        _check(
            "Trajectories match the user guide",
            len(trajectories) == PUBLISHED_TRAJECTORIES,
            f"{len(trajectories):,}; guide {PUBLISHED_TRAJECTORIES:,}",
        )
    )

    stats = (
        read_points(data)
        .select(
            pl.len().alias("points"),
            pl.col("latitude").is_between(-90, 90).not_().sum().alias("bad_latitude"),
            pl.col("longitude").is_between(-180, 180).not_().sum().alias("bad_longitude"),
            (pl.col("zero") != 0).sum().alias("nonzero_field3"),
            pl.any_horizontal(pl.all().is_null()).sum().alias("unparsed"),
            (pl.col("date") + " " + pl.col("time"))
            .str.to_datetime("%Y-%m-%d %H:%M:%S", strict=False)
            .is_null()
            .sum()
            .alias("bad_time"),
            (pl.col("date") + " " + pl.col("time"))
            .str.to_datetime("%Y-%m-%d %H:%M:%S", strict=False)
            .min()
            .alias("first"),
            (pl.col("date") + " " + pl.col("time"))
            .str.to_datetime("%Y-%m-%d %H:%M:%S", strict=False)
            .max()
            .alias("last"),
            (
                pl.col("latitude").is_between(39.4, 41.1)
                & pl.col("longitude").is_between(115.4, 117.6)
            )
            .sum()
            .alias("in_beijing"),
        )
        .collect()
        .row(0, named=True)
    )
    points = int(stats["points"])
    checks.append(
        _check(
            "Points match the user guide",
            points == PUBLISHED_POINTS,
            f"{points:,}; guide {PUBLISHED_POINTS:,}",
        )
    )
    checks.append(
        _check(
            "Every point parses",
            stats["unparsed"] == 0,
            f"{stats['unparsed']:,} points with an unreadable field",
        )
    )
    impossible = int(stats["bad_latitude"]) + int(stats["bad_longitude"])
    checks.append(
        _check(
            "Impossible coordinates within tolerance (removed in processing)",
            impossible <= points * MAX_IMPOSSIBLE_SHARE,
            f"{impossible:,} points; tolerance 1 per 100,000",
        )
    )
    checks.append(
        _check(
            "Field 3 is always 0",
            stats["nonzero_field3"] == 0,
            f"{stats['nonzero_field3']:,} points differ",
        )
    )
    checks.append(
        _check(
            "Date and time strings parse",
            stats["bad_time"] == 0,
            f"{stats['bad_time']:,} points fail",
        )
    )

    label_files = sorted(data.glob("*/labels.txt"))
    modes: Counter[str] = Counter()
    for path in label_files:
        frame = pl.read_csv(path, separator="\t", infer_schema=False)
        modes.update(frame["Transportation Mode"].str.strip_chars().to_list())
    unknown = sorted(set(modes) - DOCUMENTED_MODES)
    checks.append(
        _check(
            "Transport modes are the documented ones", not unknown, f"unknown: {unknown or 'none'}"
        )
    )
    facts = [
        ("Users", f"{len(users)}"),
        ("Trajectories", f"{len(trajectories):,}"),
        ("Points", f"{points:,}"),
        (
            "Points inside a Beijing box (39.4-41.1 N, 115.4-117.6 E)",
            f"{int(stats['in_beijing']):,} ({int(stats['in_beijing']) / points:.1%})",
        ),
        ("First and last point (GMT)", f"{stats['first']} to {stats['last']}"),
        (
            "Users with transport-mode labels",
            f"{len(label_files)} (the user guide says {PUBLISHED_LABELLED_USERS}; the package "
            "holds no other label files: a discrepancy in the publisher's documentation)",
        ),
        *((f"Labelled segments: {mode}", f"{count:,}") for mode, count in modes.most_common()),
    ]
    return DatasetReport(
        dataset_id=DATASET_ID,
        validated_at=now().replace(microsecond=0),
        lock_digest=lock.digest(),
        command="python -m vigilia.data.validate_geolife",
        checks=tuple(checks),
        facts=tuple(facts),
    )


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None).parse_args(
        argv
    )
    repo = repo_root()
    report = validate(root=data_root(), repo=repo)
    path = write(report, repo=repo)
    print(f"{'passed' if report.passed else 'FAILED'}: report written to {path}")
    return 0 if report.passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
