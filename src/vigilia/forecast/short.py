"""Short forecasts of events that real recordings contain (v1, exploratory).

What happens in the next 10, 30 and 60 seconds, learned only from positions people really recorded:

- ``stop``: somebody moving on foot comes to a standstill;
- ``stay``: somebody standing still is still standing at the end of the window, without a break;
- ``leave``: somebody on their usual route leaves it (protocol v1: over 100 m away for a minute).

And from what ExtraSensory volunteers reported each minute:

- ``change``: the activity (lying, sitting, standing, walking, running) differs a minute later.

None of these is danger, and none is a label of it: no public recording marks the start of a real
incident. Nothing here is simulated. GeoLife was recorded mostly in Beijing, not in Bengaluru.

People are split as in the protocol: training people fit the models, validation people calibrate
them, test people are scored once. Features use only positions up to the moment of the forecast; a
corridor comes from a person's earlier trips and is used on later ones. A moment whose future is not
fully recorded is left out. The test people were already opened for protocol v1, so this is
exploratory.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
from dataclasses import asdict
from pathlib import Path
from typing import Any

import lightgbm as lgb
import numpy as np
import numpy.typing as npt
import polars as pl
from sklearn.linear_model import LogisticRegression

from vigilia.data import splits
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.evaluation import binary
from vigilia.evaluation.bootstrap import unit_bootstrap
from vigilia.route import corridors as cor
from vigilia.route.run import Prepared, prepare, scored_trips

Array = npt.NDArray[np.float64]
SEED = 20_261_227
HORIZONS_S = (10, 30, 60)
EVERY_S = 10  # one forecast at most every ten seconds
LAG_S = 15  # the pace is a straight line over 15 seconds, as in the browser
STANDING = 0.35  # metres per second
MAX_GAP_S = 20  # a longer silence of the GPS says nothing about standing or walking
ON_FOOT = 2.2  # mean metres per second of a trip taken as a walk
MAX_FIX_S = 10  # the usual time between positions of a trip that is used
CORRIDOR_M = 100.0
MIN_GAIN = 0.01  # average precision that trees must add to be worth their size
CARD = Path("docs") / "models" / "short_forecast_v1.json"
WEB = Path("docs") / "models" / "browser" / "short_forecast_v1.json"
CASES = Path("tests") / "reference_cases" / "short_forecast.json"

PACE_FEATURES = ("v15", "v30", "v60", "v120", "slowing", "still_for", "moving_for")
ROUTE_FEATURES = ("near", "far", "beyond50", "away30", "away60", "v15", "v60")
TASKS = {"stop": PACE_FEATURES, "stay": PACE_FEATURES, "leave": ROUTE_FEATURES}
ACTIVITIES = ("LYING_DOWN", "SITTING", "OR_standing", "FIX_walking", "FIX_running")
SEEN_S = 300.0  # how long a state has lasted is counted up to here


def _pace(t: Array, x: Array, y: Array, at: Array, lag: float) -> Array:
    """Straight-line speed over the last ``lag`` seconds at each time in ``at``."""
    dx = np.interp(at, t, x) - np.interp(at - lag, t, x)
    dy = np.interp(at, t, y) - np.interp(at - lag, t, y)
    return np.asarray(np.hypot(dx, dy) / lag, dtype=np.float64)


def pace_features(t: Array, x: Array, y: Array, now: int) -> list[float] | None:
    """The numbers of ``PACE_FEATURES`` at fix ``now``, or None before a minute of positions."""
    at = t[now]
    past = slice(None, now + 1)
    if at - t[0] < 60:
        return None
    v15, v30, v60 = (
        float(_pace(t[past], x[past], y[past], np.array([at]), lag)[0])
        for lag in (15.0, 30.0, 60.0)
    )
    v120 = float(_pace(t[past], x[past], y[past], np.array([at]), min(120.0, at - t[0]))[0])
    back = np.arange(at, max(t[0] + LAG_S, at - SEEN_S) - 1e-9, -5.0)
    still = _pace(t[past], x[past], y[past], back, LAG_S) < STANDING
    same = np.flatnonzero(still != still[0])
    lasted = 5.0 * float(same[0] if same.size else still.size)
    return [
        float(np.log1p(v15)),
        float(np.log1p(v30)),
        float(np.log1p(v60)),
        float(np.log1p(v120)),
        max(v60 - v15, 0.0),
        float(np.log1p(lasted)) if still[0] else 0.0,
        0.0 if still[0] else float(np.log1p(lasted)),
    ]


def route_features(t: Array, x: Array, y: Array, d: Array, now: int) -> list[float] | None:
    """The numbers of ``ROUTE_FEATURES`` at fix ``now``; ``d`` is the distance to the route."""
    pace = pace_features(t, x, y, now)
    if pace is None or d[now] > CORRIDOR_M:
        return None
    before = [float(np.interp(t[now] - lag, t[: now + 1], d[: now + 1])) for lag in (30, 60)]
    here = float(d[now])
    return [
        float(np.log1p(here)),
        here / CORRIDOR_M,
        max(here - 50, 0.0) / 50,
        float(np.clip((here - before[0]) / 50, -2, 2)),
        float(np.clip((here - before[1]) / 50, -2, 2)),
        pace[0],
        pace[2],
    ]


def _stretches(t: Array, max_gap: float) -> list[npt.NDArray[np.int64]]:
    """Runs of positions with no long silence between them."""
    return [
        p
        for p in np.split(np.arange(t.size), np.flatnonzero(np.diff(t) > max_gap) + 1)
        if p.size > 6
    ]


def pace_rows(trip: str, user: str, t: Array, x: Array, y: Array) -> list[dict[str, Any]]:
    """Every moment of a trip with its features and what happened next."""
    rows = []
    for part in _stretches(t, MAX_GAP_S):
        tt, xx, yy = t[part], x[part], y[part]
        due = -np.inf
        for now in range(tt.size):
            if tt[now] < due or (f := pace_features(tt, xx, yy, now)) is None:
                continue
            due = tt[now] + EVERY_S
            still = f[5] > 0
            row: dict[str, Any] = {
                "trip": trip,
                "user": user,
                "task": "stay" if still else "stop",
                "x": f,
            }
            for h in HORIZONS_S:
                if tt[now] + h > tt[-1]:
                    row[f"y{h}"] = None
                    continue
                ahead = _pace(tt, xx, yy, tt[now] + np.arange(5.0, h + 1, 5.0), LAG_S) < STANDING
                row[f"y{h}"] = int(ahead.all() if still else ahead.any())
            rows.append(row)
    return rows


def route_rows(
    trip: str, user: str, t: Array, x: Array, y: Array, d: Array
) -> list[dict[str, Any]]:
    """Every moment on the usual route with its features and whether it was left."""
    rows = []
    starts = np.asarray(cor.departures(t.astype(np.int64), d, CORRIDOR_M), dtype=np.float64)
    for part in _stretches(t, cor.STALE_S):
        tt, xx, yy, dd = t[part], x[part], y[part], d[part]
        due = -np.inf
        for now in range(tt.size):
            if tt[now] < due or (f := route_features(tt, xx, yy, dd, now)) is None:
                continue
            due = tt[now] + EVERY_S
            row: dict[str, Any] = {"trip": trip, "user": user, "task": "leave", "x": f}
            for h in HORIZONS_S:
                seen = tt[now] + h + cor.DEPARTURE_HOLD_S <= tt[-1]
                left = bool(np.any((starts > tt[now]) & (starts <= tt[now] + h)))
                row[f"y{h}"] = int(left) if seen or left else None
            rows.append(row)
    return rows


def build_rows(prepared: Prepared, people: list[str]) -> pl.DataFrame:
    """Rows of all three tasks for these people."""
    corridor_of = {trip: c for trip, _, c in scored_trips(prepared, people)}
    rows: list[dict[str, Any]] = []
    fixes = prepared.fixes.join(prepared.trips.select("trip", "user"), on="trip").filter(
        pl.col("user").is_in(people)
    )
    for (trip, user), g in fixes.group_by("trip", "user", maintain_order=True):
        t, x, y = (g[c].to_numpy().astype(np.float64) for c in ("t", "x", "y"))
        if np.median(np.diff(t)) > MAX_FIX_S:
            continue
        t = t - t[0]
        if np.hypot(np.diff(x), np.diff(y)).sum() / t[-1] < ON_FOOT:
            rows += pace_rows(str(trip), str(user), t, x, y)
        if (c := corridor_of.get(str(trip))) is not None:
            d = cor.corridor_distance(prepared.graph, x, y, c)
            rows += route_rows(str(trip), str(user), t, x, y, d)
    schema: dict[str, Any] = {
        "trip": pl.String,
        "user": pl.String,
        "task": pl.String,
        "x": pl.List(pl.Float64),
    }
    return pl.DataFrame(rows, schema=schema | {f"y{h}": pl.Int8 for h in HORIZONS_S})


def _even(users: npt.NDArray[Any]) -> Array:
    """Weights so that one keen volunteer cannot decide the model: each counts as a square root."""
    _, inverse, count = np.unique(users, return_inverse=True, return_counts=True)
    w = 1 / np.sqrt(count[inverse])
    return np.asarray(w / w.mean(), dtype=np.float64)


def _line(x: Array, y: Array, w: Array) -> tuple[Array, float, Array, Array]:
    mean, sd = x.mean(axis=0), np.maximum(x.std(axis=0), 1e-6)
    m = LogisticRegression(C=1.0, max_iter=2000).fit((x - mean) / sd, y, sample_weight=w)
    return m.coef_[0], float(m.intercept_[0]), mean, sd


def _trees(x: Array, y: Array, w: Array) -> lgb.Booster:
    params = {
        "objective": "binary", "num_leaves": 8, "learning_rate": 0.05, "min_data_in_leaf": 200,
        "verbosity": -1, "seed": SEED, "deterministic": True, "num_threads": 8,
    }  # fmt: skip
    return lgb.train(params, lgb.Dataset(x, y, weight=w), num_boost_round=150)


def _compact(node: dict[str, Any]) -> Any:
    """A LightGBM tree as nested lists: [feature, threshold, at or below, above] or a leaf."""
    if "leaf_value" in node:
        return node["leaf_value"]
    below, above = _compact(node["left_child"]), _compact(node["right_child"])
    return [node["split_feature"], node["threshold"], below, above]


def tree_margin(trees: list[Any], x: Array) -> float:
    """The sum of the leaves one row of features falls into."""
    total = 0.0
    for tree in trees:
        node = tree
        while isinstance(node, list):
            node = node[2] if x[node[0]] <= node[1] else node[3]
        total += node
    return total


def chance(settings: dict[str, Any], x: Array) -> float:
    """The calibrated chance from one row of features, as the browser computes it."""
    if "trees" in settings:
        z = settings["slope"] * tree_margin(settings["trees"], x) + settings["bias"]
    else:
        z = float(np.dot(x, settings["weights"])) + settings["bias"]
    return float(binary.sigmoid(z))


def _parts(rows: pl.DataFrame, task: str, h: int) -> tuple[Array, Array, npt.NDArray[Any]]:
    r = rows.filter((pl.col("task") == task) & pl.col(f"y{h}").is_not_null())
    return (
        np.array(r["x"].to_list()),
        r[f"y{h}"].to_numpy().astype(np.float64),
        r["user"].to_numpy(),
    )


def _compare(x: Array, y: Array, users: npt.NDArray[Any]) -> dict[str, float]:
    """Average precision of lines and trees on training people they were not fitted on."""
    people = np.unique(users)
    fold_of = dict(
        zip(
            np.random.default_rng(SEED).permutation(people), np.arange(people.size) % 5, strict=True
        )
    )
    fold = np.array([fold_of[u] for u in users])
    held: dict[str, Array] = {"line": np.empty(y.size), "trees": np.empty(y.size)}
    for k in range(5):
        fit, out = fold != k, fold == k
        w = _even(users[fit])
        a, b, mean, sd = _line(x[fit], y[fit], w)
        held["line"][out] = (x[out] - mean) / sd @ a + b
        held["trees"][out] = np.asarray(_trees(x[fit], y[fit], w).predict(x[out], raw_score=True))
    return {name: binary.average_precision(y, s) for name, s in held.items()}


def _platt(z: Array, y: Array) -> tuple[float, float]:
    m = LogisticRegression(C=1e6, max_iter=2000).fit(z[:, None], y)
    return float(m.coef_[0, 0]), float(m.intercept_[0])


def _judge(y: Array, p: Array, simple: Array, users: npt.NDArray[Any]) -> dict[str, Any]:
    """Scores on people the model has never seen, beside a one-number rule."""
    base = float(y.mean())

    def ap(w: Array) -> float:
        return binary.average_precision(y, p, w)

    def skill(w: Array) -> float:
        rate = float(np.average(y, weights=w))
        return 1 - binary.brier(y, p, w) / max(rate * (1 - rate), 1e-9)

    out = {
        "moments": int(y.size),
        "events": int(y.sum()),
        "people": int(np.unique(users).size),
        "base_rate": base,
        "average_precision": asdict(unit_bootstrap(users, ap, resamples=500)),
        "average_precision_simple_rule": binary.average_precision(y, simple),
        "roc_auc": binary.roc_auc(y, p),
        "brier_skill": asdict(unit_bootstrap(users, skill, resamples=500)),
        "calibration_error": binary.expected_calibration_error(y, p)[0],
    }
    return out


def _activity(root: Path, repo: Path) -> tuple[dict[str, Any], dict[str, Any]]:
    """Whether the reported activity is another one a minute later (ExtraSensory)."""
    path = dataset_dir("processed", "extrasensory", root=root) / "examples.parquet"
    names = [f"label:{a}" for a in ACTIVITIES]
    e = pl.read_parquet(path, columns=["person", "timestamp", *names]).sort("person", "timestamp")
    e = e.filter(pl.sum_horizontal(pl.col(n).fill_null(0) for n in names) == 1)
    flags = e.select(names).fill_null(0).to_numpy()
    e = e.select("person", "timestamp").with_columns(pl.Series("now", flags.argmax(axis=1)))
    who, when, now = (e[c].to_numpy() for c in ("person", "timestamp", "now"))
    joined = np.r_[False, (who[1:] == who[:-1]) & (np.diff(when) <= 90)]
    lasted = np.ones(now.size)
    for i in range(1, now.size):
        if joined[i] and now[i] == now[i - 1]:
            lasted[i] = min(lasted[i - 1] + 1, 60)
    known = np.r_[joined[1:], False]
    changed = np.r_[now[1:] != now[:-1], False].astype(np.float64)
    x = np.column_stack([now == k for k in range(len(ACTIVITIES))]).astype(np.float64)
    x = np.column_stack([x, x * np.log(lasted)[:, None]])
    fold = splits.load("extrasensory", repo)["folds"][0]  # the publisher's first split by person
    test, inner = np.isin(who, fold["test"]), np.isin(who, fold["inner_validation"])
    at = {"train": known & ~test & ~inner, "validation": known & inner, "test": known & test}
    m = LogisticRegression(C=1.0, max_iter=5000).fit(
        x[at["train"]], changed[at["train"]], sample_weight=_even(who[at["train"]])
    )
    z = x @ m.coef_[0] + m.intercept_[0]
    a, b = _platt(z[at["validation"]], changed[at["validation"]])
    p = binary.sigmoid(a * z + b)
    rate = np.array([changed[at["train"] & (now == k)].mean() for k in range(len(ACTIVITIES))])
    t = at["test"]
    settings = {
        "activities": list(ACTIVITIES),
        "horizon_s": 60,
        "weights": (a * m.coef_[0]).tolist(),
        "bias": float(a * m.intercept_[0] + b),
    }
    return settings, _judge(changed[t], p[t], rate[now[t]], who[t])


def develop(root: Path, repo: Path) -> dict[str, Any]:
    """Fit on training people, calibrate on validation people, score test people once."""
    split = splits.load("geolife", repo)
    cache = dataset_dir("processed", "geolife", root=root) / "short_rows_v1.parquet"
    if cache.exists():
        rows = pl.read_parquet(cache)
    else:
        prepared = prepare(root)
        parts = [
            build_rows(prepared, split[k]).with_columns(pl.lit(k).alias("part"))
            for k in split_names
        ]
        rows = pl.concat(parts)
        rows.write_parquet(cache)
    part = {k: rows.filter(pl.col("part") == k) for k in split_names}
    simple_at = {"stop": (0, -1.0), "stay": (5, 1.0), "leave": (0, 1.0)}
    results: dict[str, Any] = {}
    web: dict[str, Any] = {}
    for task, names in TASKS.items():
        results[task], web[task] = {}, {"features": list(names), "horizons": {}}
        for h in HORIZONS_S:
            x, y, users = _parts(part["train"], task, h)
            compared = _compare(x, y, users)
            use_trees = (
                compared["trees"] - compared["line"] > MIN_GAIN
            )  # decided on training people
            xv, yv, _ = _parts(part["validation"], task, h)
            xt, yt, ut = _parts(part["test"], task, h)
            if use_trees:
                forest = _trees(x, y, _even(users))
                slope, shift = _platt(np.asarray(forest.predict(xv, raw_score=True)), yv)
                p = binary.sigmoid(slope * np.asarray(forest.predict(xt, raw_score=True)) + shift)
                trees = [_compact(t["tree_structure"]) for t in forest.dump_model()["tree_info"]]
                fitted: dict[str, Any] = {"trees": trees, "slope": slope, "bias": shift}
            else:
                a, b, mean, sd = _line(x, y, _even(users))
                slope, shift = _platt((xv - mean) / sd @ a + b, yv)
                weights = slope * a / sd
                bias = slope * (b - float((mean / sd) @ a)) + shift
                p = binary.sigmoid(xt @ weights + bias)
                fitted = {"weights": weights.tolist(), "bias": bias}
            column, sign = simple_at[task]
            judged = _judge(yt, p, sign * xt[:, column], ut)
            judged["cross_validation_on_training_people"] = compared
            judged["model"] = "boosted trees" if use_trees else "logistic regression"
            judged["train_people"] = int(np.unique(users).size)
            results[task][str(h)] = judged
            web[task]["horizons"][str(h)] = {
                **fitted, "base_rate": float(yv.mean()),
                "skill": judged["brier_skill"]["low"] > 0,
            }  # fmt: skip
    web["change"], results["change"] = _activity(root, repo)
    web["change"]["skill"] = results["change"]["brier_skill"]["low"] > 0
    built = dt.datetime.now(dt.UTC).replace(microsecond=0).isoformat()
    card = {
        "version": 1, "status": "exploratory; real recordings only; not a forecast of danger",
        "built_at": built, "horizons_s": list(HORIZONS_S), "results": results,
    }  # fmt: skip
    (repo / CARD).write_text(json.dumps(card, indent=1) + "\n", encoding="utf-8")
    settings = {
        "version": 1, "horizons_s": list(HORIZONS_S), "lag_s": LAG_S, "standing": STANDING,
        "max_gap_s": MAX_GAP_S, "corridor_m": CORRIDOR_M, "seen_s": SEEN_S, "tasks": web,
    }  # fmt: skip
    (repo / WEB).write_text(json.dumps(settings) + "\n", encoding="utf-8")
    _write_cases(repo, settings)
    return card


split_names = ("train", "validation", "test")


def _write_cases(repo: Path, settings: dict[str, Any]) -> None:
    """Made-up paths that check that the browser computes the same (no result uses them)."""
    rng = np.random.default_rng(SEED)
    cases = []
    for k in range(12):
        t = np.cumsum(rng.integers(3, 9, 40)).astype(np.float64)
        speed = np.where((np.arange(40) // 8 + k) % 3 == 0, 0.05, 1.3)
        x = np.cumsum(speed * np.diff(t, prepend=t[0]))
        y = np.cumsum(rng.normal(0, 0.6, 40))
        d = np.abs(np.cumsum(rng.normal(0.8, 3, 40)))
        now = 39
        cases.append({
            "t": t.tolist(), "x": x.tolist(), "y": y.tolist(), "d": d.tolist(),
            "pace": pace_features(t, x, y, now), "route": route_features(t, x, y, d, now),
        })  # fmt: skip
    for c in cases:
        for task in TASKS:
            f = c["route"] if task == "leave" else c["pace"]
            horizons = settings["tasks"][task]["horizons"]
            c[task] = None if f is None else [
                chance(horizons[str(h)], np.asarray(f)) for h in HORIZONS_S
            ]  # fmt: skip
    (repo / CASES).write_text(json.dumps(cases) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("command", choices=("develop",))
    parser.parse_args(argv)
    card = develop(data_root(), repo_root())
    for task, per in card["results"].items():
        for h, r in per.items() if task != "change" else [("60", per)]:
            cv = r.get("cross_validation_on_training_people", {})
            ap = r["average_precision"]
            print(
                f"{task:7s}{h:>3s}s n={r['moments']:7d} base={r['base_rate']:.3f} "
                f"AP={ap['estimate']:.3f} [{ap['low']:.3f},{ap['high']:.3f}] "
                f"simple={r['average_precision_simple_rule']:.3f} AUC={r['roc_auc']:.3f} "
                f"{r.get('model', '')[:4]} skill={r['brier_skill']['estimate']:.3f} "
                f"low={r['brier_skill']['low']:.3f} "
                f"ECE={r['calibration_error']:.3f} cv={cv}"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
