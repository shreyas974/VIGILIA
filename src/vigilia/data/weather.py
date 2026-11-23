"""Hourly weather for San Francisco from the Open-Meteo historical archive (non-commercial use).

One request per calendar year, at the city's centre, in UTC. Each response is stored as
``raw/open_meteo_historical/sf_<year>.json`` and recorded in the lock with its SHA-256 and the
number of hours it holds. Validation checks that every hour is present once and that values lie
in physically plausible ranges.

Usage::

    python -m vigilia.data.weather fetch --start-year 2014 --end 2026-10-31
    python -m vigilia.data.weather validate
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
from collections.abc import Callable
from pathlib import Path

import httpx
import polars as pl

from vigilia.data.guard import require_downloadable
from vigilia.data.http import get_with_retries, make_client
from vigilia.data.lock import LockedFile, read_lock, sha256_file, verify_lock, write_lock
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.data.report import Check, DatasetReport, write
from vigilia.registry import load_manifest

DATASET_ID = "open_meteo_historical"
ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
SF_LATITUDE, SF_LONGITUDE = 37.7749, -122.4194
VARIABLES = (
    "temperature_2m",
    "precipitation",
    "cloud_cover",
    "wind_speed_10m",
    "relative_humidity_2m",
)
# Plausible ranges, for validation only.
RANGES = {
    "temperature_2m": (-15.0, 50.0),
    "precipitation": (0.0, 100.0),
    "cloud_cover": (0.0, 100.0),
    "wind_speed_10m": (0.0, 200.0),
    "relative_humidity_2m": (0.0, 100.0),
}


def _utc_now() -> dt.datetime:
    return dt.datetime.now(dt.UTC).replace(microsecond=0)


def year_params(year: int, end: dt.date) -> dict[str, str]:
    """Query parameters for one year, cut at ``end``."""
    last = min(dt.date(year, 12, 31), end)
    return {
        "latitude": str(SF_LATITUDE),
        "longitude": str(SF_LONGITUDE),
        "start_date": f"{year}-01-01",
        "end_date": last.isoformat(),
        "hourly": ",".join(VARIABLES),
        "timezone": "UTC",
    }


def fetch(
    start_year: int,
    end: dt.date,
    *,
    client: httpx.Client,
    root: Path,
    repo: Path,
    now: Callable[[], dt.datetime] = _utc_now,
    log: Callable[[str], None] = print,
) -> None:
    """Download one file per year and record each in the lock."""
    require_downloadable(DATASET_ID, load_manifest(repo / "configs" / "datasets.yaml"))
    lock = read_lock(DATASET_ID, repo=repo)
    folder = dataset_dir("raw", DATASET_ID, root=root)
    folder.mkdir(parents=True, exist_ok=True)
    for year in range(start_year, end.year + 1):
        params = year_params(year, end)
        response = get_with_retries(client, ARCHIVE_URL, params=params)
        payload = response.json()
        hours = len(payload.get("hourly", {}).get("time", []))
        path = folder / f"sf_{year}.json"
        path.write_text(json.dumps(payload, sort_keys=True) + "\n", encoding="utf-8")
        lock = lock.with_file(
            LockedFile(
                path=f"raw/{DATASET_ID}/sf_{year}.json",
                url=ARCHIVE_URL,
                params=params,
                retrieved_at=now(),
                size_bytes=path.stat().st_size,
                sha256=sha256_file(path),
                rows=hours,
            )
        )
        write_lock(lock, repo=repo)
        log(f"{year}: {hours:,} hours")


def load(root: Path, repo: Path) -> pl.DataFrame:
    """Every locked hour as one table, UTC times."""
    frames = []
    for entry in read_lock(DATASET_ID, repo=repo).files:
        hourly = json.loads((root / entry.path).read_text(encoding="utf-8"))["hourly"]
        frames.append(pl.DataFrame({name: hourly[name] for name in ("time", *VARIABLES)}))
    frame = pl.concat(frames) if frames else pl.DataFrame({"time": []})
    return frame.with_columns(
        pl.col("time").str.to_datetime("%Y-%m-%dT%H:%M", time_zone="UTC"),
        *(pl.col(v).cast(pl.Float64) for v in VARIABLES if v in frame.columns),
    ).sort("time")


def validate(*, root: Path, repo: Path, now: Callable[[], dt.datetime] = _utc_now) -> DatasetReport:
    """Every hour present once, values in plausible ranges."""
    lock = read_lock(DATASET_ID, repo=repo)
    checks = [
        Check(
            name="Files match the lock",
            passed=not verify_lock(lock, root=root) and bool(lock.files),
            detail=f"{len(lock.files)} files",
        )
    ]
    frame = load(root, repo)
    times: list[dt.datetime] = frame["time"].to_list()
    expected = int((times[-1] - times[0]).total_seconds() // 3600) + 1 if times else 0
    span = f"{times[0]:%Y-%m-%d %H:%M} to {times[-1]:%Y-%m-%d %H:%M} UTC" if times else "no hours"
    checks.append(
        Check(
            name="Every hour present exactly once",
            passed=bool(times) and len(times) == expected and len(set(times)) == len(times),
            detail=f"{len(times):,} hours, {span}; expected {expected:,}",
        )
    )
    facts: list[tuple[str, str]] = [("Hours", f"{frame.height:,}")]
    for name, (low, high) in RANGES.items():
        column = frame[name]
        missing = int(column.is_null().sum())
        outside = int((~column.drop_nulls().is_between(low, high)).sum())
        checks.append(
            Check(
                name=f"{name} in {low:g} to {high:g}",
                passed=outside == 0,
                detail=f"{outside} hours outside; {missing} missing",
            )
        )
        facts.append((f"{name}: missing hours", f"{missing:,}"))
    return DatasetReport(
        dataset_id=DATASET_ID,
        validated_at=now(),
        lock_digest=lock.digest(),
        command="python -m vigilia.data.weather validate",
        checks=tuple(checks),
        facts=tuple(facts),
    )


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    commands = parser.add_subparsers(dest="command", required=True)
    fetch_cmd = commands.add_parser("fetch")
    fetch_cmd.add_argument("--start-year", type=int, required=True)
    fetch_cmd.add_argument("--end", type=dt.date.fromisoformat, required=True)
    commands.add_parser("validate")
    args = parser.parse_args(argv)
    repo, root = repo_root(), data_root()
    if args.command == "fetch":
        with make_client() as client:
            fetch(args.start_year, args.end, client=client, root=root, repo=repo)
        return 0
    report = validate(root=root, repo=repo)
    path = write(report, repo=repo)
    print(f"{'passed' if report.passed else 'FAILED'}: report written to {path}")
    return 0 if report.passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
