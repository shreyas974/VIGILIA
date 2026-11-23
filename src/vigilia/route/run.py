"""Route expert: choose d on validation people, train, freeze, then test H4a and H4b once.

``develop`` builds trips, map-matches them, builds each person's corridors from their earlier
trips, chooses the departure distance d on validation people only (label file rule), trains one
LightGBM per horizon on the training people's forecast rows, fits Platt scaling on the
validation people, and freezes the models. ``test`` records the opening of the GeoLife test
people in the log first, then scores their later trips once.

Usage::

    python -m vigilia.route.run develop
    python -m vigilia.route.run test --opened-by "Name, role"
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, ClassVar

import numpy as np
import polars as pl

from vigilia.data import splits
from vigilia.data.lock import read_lock
from vigilia.data.opening import is_logged, record
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.evaluation import binary
from vigilia.evaluation.bootstrap import unit_bootstrap
from vigilia.movement.experts import Booster
from vigilia.protocol import load_labels
from vigilia.route import corridors as cor
from vigilia.route import matching, trips
from vigilia.route.geo import BEIJING
from vigilia.route.roads import RoadGraph, from_osm

DATASET_ID = "geolife"
CARD = Path("docs") / "models" / "route_v1.json"
TEST_SPLIT = "test people (H4a, H4b)"
FOLLOW_SHARE = 0.9
MAX_FOLLOWING_DEPARTURE_SHARE = 0.05
# The model sees the distance to the person's own corridor and how it changes, and its risk may
# only rise with them (monotone constraints). Chosen by 5-fold cross-validation grouped by person
# within the training people, before any test opening; the comparison is in the card's
# ``design_history``. Features that identify a corridor or a habit memorised people, and no
# learned design beat the plain distance score there.
MODEL_FEATURES = ("dist_now", "dist_mean_60", "dist_max_60", "dist_change_60", "dist_change_120")


class RouteBooster(Booster):
    """Smaller trees and more data per leaf than the sensor experts: fewer people to learn from."""

    PARAMS: ClassVar[dict[str, object]] = {
        **Booster.PARAMS,
        "num_leaves": 15,
        "min_data_in_leaf": 200,
        "feature_fraction": 1.0,
        "monotone_constraints": [1] * len(MODEL_FEATURES),
        "monotone_constraints_method": "advanced",
    }
    ROUNDS: ClassVar[int] = 200


def _code_digest(repo: Path) -> str:
    digest = hashlib.sha256()
    files = [
        *sorted((repo / "src/vigilia/route").glob("*.py")),
        *sorted((repo / "src/vigilia/evaluation").glob("*.py")),
        repo / "src/vigilia/movement/experts.py",
    ]
    for path in files:
        digest.update(path.relative_to(repo).as_posix().encode())
        digest.update(path.read_bytes())
    return digest.hexdigest()


@dataclass
class Prepared:
    """Everything the route expert needs, built once and cached."""

    graph: RoadGraph
    trips: pl.DataFrame
    fixes: pl.DataFrame
    sequences: dict[str, list[int]]
    corridors: dict[tuple[str, int, int], cor.Corridor]
    transitions: dict[str, cor.Transitions]

    def trip_fixes(self, trip: str) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Times, x and y of one trip's fixes."""
        f = self.fixes.filter(pl.col("trip") == trip)
        return f["t"].to_numpy(), f["x"].to_numpy(), f["y"].to_numpy()


def prepare(root: Path) -> Prepared:
    """Trips, the road graph, matched edge sequences, corridors and transitions (cached)."""
    folder = dataset_dir("processed", DATASET_ID, root=root)
    folder.mkdir(parents=True, exist_ok=True)
    graph_file = folder / "beijing_roads.npz"
    if graph_file.exists():
        graph = RoadGraph.load(graph_file)
    else:
        graph = from_osm(
            dataset_dir("raw", "openstreetmap", root=root) / "Beijing.osm.pbf", BEIJING
        )
        graph.save(graph_file)
    if not (folder / "trips.parquet").exists():
        trip_frame, fixes = trips.trips(trips.load_points(root), BEIJING)
        trip_frame.write_parquet(folder / "trips.parquet")
        fixes.write_parquet(folder / "trip_fixes.parquet")
    trip_frame = pl.read_parquet(folder / "trips.parquet")
    fixes = pl.read_parquet(folder / "trip_fixes.parquet").sort("trip", "t")
    matched_file = folder / "matched_edges.parquet"
    if matched_file.exists():
        matched = pl.read_parquet(matched_file)
    else:
        parts = []
        for number, ((trip,), group) in enumerate(fixes.group_by("trip", maintain_order=True)):
            if number % 500 == 0:
                print(f"map matching trip {number:,}", flush=True)
            x, y = group["x"].to_numpy(), group["y"].to_numpy()
            keep = matching.thin(x, y)
            sequence = matching.edge_sequence(matching.match(graph, x[keep], y[keep]))
            parts.append(pl.DataFrame({"trip": [trip] * len(sequence), "edge": sequence}))
        matched = pl.concat(parts)
        matched.write_parquet(matched_file)
    sequences = {
        str(trip): group["edge"].to_list()
        for (trip,), group in matched.group_by("trip", maintain_order=True)
    }
    trip_frame = cor.halves(trip_frame)
    corridors, transitions = cor.build(trip_frame, sequences)
    return Prepared(graph, trip_frame, fixes, sequences, corridors, transitions)


def scored_trips(prepared: Prepared, people: list[str]) -> list[tuple[str, str, cor.Corridor]]:
    """Later trips of these people between two places that have a corridor."""
    later = prepared.trips.filter(pl.col("later") & pl.col("user").is_in(people))
    out = []
    for trip, user, origin, destination in later.select(
        "trip", "user", "origin", "destination"
    ).iter_rows():
        corridor = prepared.corridors.get((user, origin, destination))
        if corridor is not None:
            out.append((trip, user, corridor))
    return out


def choose_d(prepared: Prepared, people: list[str]) -> tuple[float, list[dict[str, Any]]]:
    """Smallest d at which under 5% of corridor-following validation trips register a departure."""
    candidates = load_labels().route.d_metres_candidates
    following = [
        (trip, corridor)
        for trip, _, corridor in scored_trips(prepared, people)
        if cor.follows_corridor(prepared.sequences.get(trip, []), corridor, FOLLOW_SHARE)
    ]
    table = []
    for d in candidates:
        departed = 0
        for trip, corridor in following:
            t, x, y = prepared.trip_fixes(trip)
            distance = cor.corridor_distance(prepared.graph, x, y, corridor)
            departed += bool(cor.departures(t, distance, float(d)))
        share = departed / len(following) if following else float("nan")
        table.append(
            {"d": d, "following_trips": len(following), "departed": departed, "share": share}
        )
    passing = [row["d"] for row in table if row["share"] < MAX_FOLLOWING_DEPARTURE_SHARE]
    return float(min(passing) if passing else max(candidates)), table


def forecast_rows(prepared: Prepared, people: list[str], d: float) -> pl.DataFrame:
    """Every forecast row of these people's scored trips."""
    rows: list[dict[str, object]] = []
    for trip, user, corridor in scored_trips(prepared, people):
        t, x, y = prepared.trip_fixes(trip)
        rows += cor.forecast_rows(
            graph=prepared.graph,
            trip=trip,
            user=user,
            t=t,
            x=x,
            y=y,
            corridor=corridor,
            transitions=prepared.transitions[user],
            d=d,
        )
    schema = (
        {"trip": pl.String, "user": pl.String, "t": pl.Int64}
        | {f: pl.Float64 for f in cor.FEATURES}
        | {f"departs_{h // 60}min": pl.Int64 for h in cor.HORIZONS_S}
    )
    return pl.DataFrame(rows, schema=schema)


def _matrix(rows: pl.DataFrame) -> np.ndarray:
    return rows.select(MODEL_FEATURES).to_numpy().astype(np.float32)


def baselines(rows: pl.DataFrame, d: float) -> dict[str, np.ndarray]:
    """Scores of the simple baselines and the transition model."""
    markov = rows["markov_off"].to_numpy()
    fallback = float(np.nanmean(markov)) if np.isfinite(markov).any() else 0.0
    return {
        "base_rate": np.zeros(rows.height),
        "distance": rows["dist_now"].to_numpy() / d,
        "markov": np.where(np.isfinite(markov), markov, fallback),
    }


def _people_with_corridors(prepared: Prepared, people: list[str]) -> int:
    return len({user for user, _, _ in prepared.corridors if user in set(people)})


def develop(root: Path, repo: Path) -> dict[str, Any]:
    """Choose d, train and calibrate per horizon, freeze."""
    prepared = prepare(root)
    split = splits.load(DATASET_ID, repo)
    d, d_table = choose_d(prepared, split["validation"])
    train_rows = forecast_rows(prepared, split["train"], d)
    valid_rows = forecast_rows(prepared, split["validation"], d)
    folder = dataset_dir("processed", DATASET_ID, root=root) / "models"
    card: dict[str, Any] = {
        "version": 1,
        "frozen_at": dt.datetime.now(dt.UTC).replace(microsecond=0).isoformat(),
        "code_sha256": _code_digest(repo),
        "data_lock_sha256": {
            "geolife": read_lock("geolife", repo=repo).digest(),
            "openstreetmap": read_lock("openstreetmap", repo=repo).digest(),
        },
        "split_sha256": splits.read_digests(repo)[DATASET_ID],
        "d_metres": d,
        "d_selection": d_table,
        "counts": {
            "trips_in_road_extract": prepared.trips.height,
            "people_with_a_corridor": {
                part: _people_with_corridors(prepared, split[part])
                for part in ("train", "validation", "test")
            },
            "corridors": len(prepared.corridors),
            "train_rows": train_rows.height,
            "validation_rows": valid_rows.height,
        },
        "features": list(MODEL_FEATURES),
        "design_history": [
            {
                "design": "all 15 features, sensor-expert LightGBM settings",
                "validation_auprc": {"5min": 0.150, "10min": 0.164},
                "outcome": "below the distance score on validation (0.238, 0.262): replaced",
            },
            {
                "design": "9 corridor-relative features, smaller trees",
                "validation_auprc": {"5min": 0.154, "10min": 0.193},
                "outcome": "still below the distance score: compared by grouped CV instead",
            },
            {
                "design": "grouped 5-fold CV on training people (AUPRC 5 min / 10 min)",
                "distance_score": [0.262, 0.350],
                "model_distance_and_trend": [0.240, 0.315],
                "model_9_features": [0.237, 0.304],
                "monotone_distance_and_trend": [0.258, 0.339],
                "outcome": "monotone distance-and-trend model frozen; no design beat distance",
            },
        ],
        "models": {},
        "validation": {},
    }
    for horizon in cor.HORIZONS_S:
        label = f"departs_{horizon // 60}min"
        y_train = train_rows[label].to_numpy().astype(float)
        y_valid = valid_rows[label].to_numpy().astype(float)
        booster = RouteBooster.fit(_matrix(train_rows), y_train, list(MODEL_FEATURES))
        margin = booster.margin(_matrix(valid_rows))
        platt = binary.Platt.fit(margin, y_valid)
        sha = booster.save(folder / f"route_{label}.txt")
        card["models"][label] = {
            "file": f"models/route_{label}.txt",
            "sha256": sha,
            "platt": asdict(platt),
            "train_positives": int(y_train.sum()),
        }
        scores = {"model": margin, **baselines(valid_rows, d)}
        card["validation"][label] = {
            "positives": int(y_valid.sum()),
            "rows": int(y_valid.size),
            "auprc": {k: binary.average_precision(y_valid, s) for k, s in scores.items()},
        }
    path = repo / CARD
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(card, indent=2) + "\n", encoding="utf-8")
    return card


def test(root: Path, repo: Path, *, opened_by: str) -> dict[str, Any]:
    """Log the opening, then score the frozen models on the test people once."""
    card = json.loads((repo / CARD).read_text(encoding="utf-8"))
    if card["code_sha256"] != _code_digest(repo):
        raise RuntimeError("route code changed since the models were frozen")
    if not is_logged(DATASET_ID, TEST_SPLIT, repo=repo):
        record(
            DATASET_ID,
            TEST_SPLIT,
            repo=repo,
            protocol_version="v1",
            code_version=(
                f"route code sha256 {card['code_sha256'][:16]}; frozen {card['frozen_at']}"
            ),
            opened_by=opened_by,
            reason="H4a and H4b: score the frozen route expert once on the test people",
        )
    prepared = prepare(root)
    split = splits.load(DATASET_ID, repo)
    d = float(card["d_metres"])
    rows = forecast_rows(prepared, split["test"], d)
    folder = dataset_dir("processed", DATASET_ID, root=root)
    people = rows["user"].to_numpy()
    report: dict[str, Any] = {
        "d_metres": d,
        "rows": rows.height,
        "people": int(np.unique(people).size),
    }
    for name, horizon in (("H4a", 300), ("H4b", 600)):
        label = f"departs_{horizon // 60}min"
        entry = card["models"][label]
        actual = hashlib.sha256((folder / entry["file"]).read_bytes()).hexdigest()
        if actual != entry["sha256"]:
            raise RuntimeError(f"{entry['file']} changed since it was frozen")
        booster = RouteBooster.load(folder / entry["file"])
        margin = booster.margin(_matrix(rows))
        y = rows[label].to_numpy().astype(float)
        scores = {"model": margin, **baselines(rows, d)}
        auprc = {k: binary.average_precision(y, s) for k, s in scores.items()}
        stronger = max(("base_rate", "distance"), key=lambda k: auprc[k])

        def gain(
            w: np.ndarray,
            s: np.ndarray = scores[stronger],
            m: np.ndarray = margin,
            yy: np.ndarray = y,
        ) -> float:
            return binary.average_precision(yy, m, w) - binary.average_precision(yy, s, w)

        probability = binary.Platt(**entry["platt"])(margin)
        ece, diagram = binary.expected_calibration_error(y, probability)
        report[name] = {
            "positives": int(y.sum()),
            "auprc": auprc,
            "stronger_baseline": stronger,
            "difference": asdict(unit_bootstrap(people, gain)),
            "roc_auc": {k: binary.roc_auc(y, s) for k, s in scores.items()},
            "calibration": {
                "ece": ece,
                "brier": binary.brier(y, probability),
                "reliability": diagram,
            },
        }
    out = repo / "docs" / "results" / "route_test_geolife.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("develop", help="choose d, train, calibrate and freeze")
    test_cmd = commands.add_parser("test", help="open the GeoLife test people once")
    test_cmd.add_argument("--opened-by", required=True, help="who opens the test people")
    args = parser.parse_args(argv)
    repo, root = repo_root(), data_root()
    if args.command == "develop":
        develop(root, repo)
    else:
        test(root, repo, opened_by=args.opened_by)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
