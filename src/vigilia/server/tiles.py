"""Place-prior tiles: per-hexagon forecasts written hourly, hashed and chained.

A tile set holds, for one forecast window, each hexagon's expected number of target calls and its
relative risk: the expected count over the mean across hexagons, clipped so the place prior moves
the odds at most 3 times up or down (protocol v1, section 4). The phone downloads the whole set and
looks up its own hexagon, so its location never leaves the phone.

Each file's SHA-256 is appended to that day's ``manifest.jsonl`` together with the hash of the line
before it (protocol v1, section 9), so a missing or edited forecast is detectable.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt

from vigilia.data.paths import dataset_dir

FOLDER = "place_forecasts"
PLACE_CAP = 3.0
GENESIS = "0" * 64


def relative_risk(expected: npt.ArrayLike) -> npt.NDArray[np.float64]:
    """Expected count over the mean across hexagons, clipped to [1/3, 3]."""
    mu = np.asarray(expected, dtype=np.float64)
    mean = float(mu.mean()) if mu.size else 0.0
    if mean <= 0:
        return np.ones_like(mu)
    return np.asarray(np.clip(mu / mean, 1 / PLACE_CAP, PLACE_CAP), dtype=np.float64)


def tile_set(
    *,
    window_start: dt.datetime,
    horizon_h: int,
    resolution: int,
    cells: list[str],
    expected: npt.ArrayLike,
    model_sha256: str,
    issued_at: dt.datetime,
    usual: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """The JSON document for one forecast window.

    ``usual`` optionally carries the city's usual rhythm for the window's local weekday: mean
    calls per local hour over the previous 52 weeks, for the public dashboard.
    """
    mu = np.asarray(expected, dtype=np.float64)
    rr = relative_risk(mu)
    return {
        "version": 1,
        "issued_at": issued_at.astimezone(dt.UTC).isoformat(),
        "window_start": window_start.astimezone(dt.UTC).isoformat(),
        "horizon_hours": horizon_h,
        "h3_resolution": resolution,
        "model_sha256": model_sha256,
        "place_cap": PLACE_CAP,
        **({"usual": usual} if usual is not None else {}),
        "cells": [
            {"h3": c, "expected_calls": round(float(m), 6), "relative_risk": round(float(r), 6)}
            for c, m, r in zip(cells, mu, rr, strict=True)
        ],
    }


def _day(root: Path, moment: dt.datetime) -> Path:
    utc = moment.astimezone(dt.UTC)
    return dataset_dir("live", FOLDER, root=root) / f"{utc:%Y}" / f"{utc:%m}" / f"{utc:%d}"


def write(root: Path, tiles: dict[str, Any]) -> Path:
    """Save a tile set and chain its hash into the day's manifest."""
    window = dt.datetime.fromisoformat(tiles["window_start"])
    folder = _day(root, window)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{window:%Y%m%dT%H%M%SZ}_{tiles['horizon_hours']}h.json"
    data = (json.dumps(tiles, sort_keys=True) + "\n").encode()
    path.write_bytes(data)
    manifest = folder / "manifest.jsonl"
    lines = manifest.read_text(encoding="utf-8").splitlines() if manifest.exists() else []
    previous = hashlib.sha256(lines[-1].encode()).hexdigest() if lines else GENESIS
    entry = {"file": path.name, "sha256": hashlib.sha256(data).hexdigest(), "previous": previous}
    with manifest.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(entry, sort_keys=True) + "\n")
    return path


def verify(folder: Path) -> list[str]:
    """Problems in one day's chain: a changed or missing file, or a broken link."""
    manifest = folder / "manifest.jsonl"
    problems = []
    previous = GENESIS
    for line in manifest.read_text(encoding="utf-8").splitlines():
        entry = json.loads(line)
        if entry["previous"] != previous:
            problems.append(f"{entry['file']}: chain broken")
        path = folder / entry["file"]
        if not path.exists():
            problems.append(f"{entry['file']}: missing")
        elif hashlib.sha256(path.read_bytes()).hexdigest() != entry["sha256"]:
            problems.append(f"{entry['file']}: changed")
        previous = hashlib.sha256(line.encode()).hexdigest()
    return problems


def latest(root: Path, horizon_h: int) -> dict[str, Any] | None:
    """The most recent tile set for a horizon, if any."""
    base = dataset_dir("live", FOLDER, root=root)
    files = sorted(base.glob(f"*/*/*/*_{horizon_h}h.json"))
    if not files:
        return None
    result: dict[str, Any] = json.loads(files[-1].read_text(encoding="utf-8"))
    return result
