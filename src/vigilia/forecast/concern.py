"""How often each sign of the concern rules appears in real, ordinary recordings.

The rules (``docs/models/browser/concern_rules_v1.json``) are engineering choices. No recording
holds sound, movement and positions of the same real incident, so the combination cannot be scored.
What can be measured is how often each sign turns up by itself where nothing is known to be wrong:

- stops and vehicle speeds: walks of GeoLife validation and test people;
- leaving the usual route: their later trips that have a corridor;
- distress-like sounds: TAU street recordings (the operating point of the sound model card).
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.data import splits
from vigilia.data.paths import data_root, repo_root
from vigilia.forecast.short import MAX_FIX_S, ON_FOOT
from vigilia.route import corridors as cor
from vigilia.route.run import prepare, scored_trips

Array = npt.NDArray[np.float64]
RULES = Path("docs") / "models" / "browser" / "concern_rules_v1.json"
CARD = Path("docs") / "models" / "concern_v1.json"
STEP_S = 5


def _runs(on: npt.NDArray[np.bool_]) -> list[int]:
    """How many steps each unbroken run of True lasts."""
    edges = np.flatnonzero(np.diff(np.r_[False, on, False].astype(np.int8)))
    return [int(b - a) for a, b in zip(edges[::2], edges[1::2], strict=True)]


def measure(root: Path, repo: Path) -> dict[str, Any]:
    """Signs an hour on walks and on usual routes."""
    rules = json.loads((repo / RULES).read_text(encoding="utf-8"))
    prepared = prepare(root)
    split = splits.load("geolife", repo)
    people = [*split["validation"], *split["test"]]
    corridor = {trip: c for trip, _, c in scored_trips(prepared, people)}
    fixes = prepared.fixes.join(prepared.trips.select("trip", "user"), on="trip")
    walk: dict[str, Any] = {
        "hours": 0.0,
        "stop": 0,
        "stop_strong": 0,
        "vehicle": 0,
        "people": set(),
    }
    route: dict[str, Any] = {"hours": 0.0, "route": 0, "route_strong": 0, "people": set()}
    for (trip, user), g in fixes.filter(pl.col("user").is_in(people)).group_by("trip", "user"):
        t, x, y = (g[c].to_numpy().astype(np.float64) for c in ("t", "x", "y"))
        if np.median(np.diff(t)) > MAX_FIX_S or np.max(np.diff(t)) > 60:
            continue
        grid = np.arange(t[0] + 15, t[-1], STEP_S)
        hours = grid.size * STEP_S / 3600
        dx = np.interp(grid, t, x) - np.interp(grid - 15, t, x)
        dy = np.interp(grid, t, y) - np.interp(grid - 15, t, y)
        speed = np.hypot(dx, dy) / 15
        if np.hypot(np.diff(x), np.diff(y)).sum() / (t[-1] - t[0]) < ON_FOOT:
            walk["hours"] += hours
            walk["people"].add(user)
            stops = [n * STEP_S for n in _runs(speed < rules["stop"]["speed"])]
            walk["stop"] += sum(s >= rules["stop"]["for_s"] for s in stops)
            walk["stop_strong"] += sum(s >= rules["stop"]["strong_s"] for s in stops)
            rides = [n * STEP_S for n in _runs(speed >= rules["vehicle"]["speed"])]
            walk["vehicle"] += sum(s >= rules["vehicle"]["for_s"] for s in rides)
        if (c := corridor.get(str(trip))) is not None:
            d = np.interp(grid, t, cor.corridor_distance(prepared.graph, x, y, c))
            away = [n * STEP_S for n in _runs(d > rules["route"]["metres"])]
            route["hours"] += hours
            route["people"].add(user)
            route["route"] += sum(s >= rules["route"]["for_s"] for s in away)
            route["route_strong"] += sum(s >= rules["route"]["strong_s"] for s in away)
    sound = json.loads((repo / "docs" / "models" / "sound_v1.json").read_text(encoding="utf-8"))
    point = sound["operating_point"]
    return {
        "version": 1,
        "about": "signs per hour in ordinary recordings; the rules as a whole cannot be scored",
        "walks": {k: len(v) if isinstance(v, set) else v for k, v in walk.items()},
        "walks_per_hour": {k: walk[k] / walk["hours"] for k in ("stop", "stop_strong", "vehicle")},
        "usual_routes": {k: len(v) if isinstance(v, set) else v for k, v in route.items()},
        "usual_routes_per_hour": {k: route[k] / route["hours"] for k in ("route", "route_strong")},
        "sound": {
            "false_alarms_per_hour": point["validation_false_alarms_per_hour"],
            "hours": point["validation_hours"],
        },
    }


def main() -> int:
    """Measure and write the card."""
    repo = repo_root()
    card = measure(data_root(), repo)
    (repo / CARD).write_text(json.dumps(card, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(card, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
