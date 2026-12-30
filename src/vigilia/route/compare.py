"""Objective 1, route: the distance rule against an Isolation Forest and a sequence model (30
December 2026).

    PYTHONPATH=src .venv/bin/python -m vigilia.route.compare --out
    results/evidence/2026-12-30/route_compare.json

The same task, people and rows as route v2 (vigilia.route.v2): will the person leave their usual
corridor within
5 or 10 minutes? Development people only: 5-fold cross-validation grouped by person on the training
people, then
one comparison on the validation people. The GeoLife test people are never read, and H4a/H4b are
unchanged.

- ``distance``: the rule, distance from the usual corridor (the app's route signal)
- ``iforest``: Isolation Forest, unsupervised, fitted on the training rows' features; the anomaly
  score is used as is
- ``sequence``: logistic regression on the last 12 updates (one minute) of distance, speed and
  heading of the same
  trip, so a detour, a stop or a change of speed is seen as a sequence, not one moment
GPS uncertainty: rows already drop fixes with large gaps (route.run); the sequence model sees noise
as jitter in
its window.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import polars as pl
from sklearn.ensemble import IsolationForest
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from vigilia.data import splits
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.evaluation import binary
from vigilia.movement.experts import SEED
from vigilia.route import corridors as cor
from vigilia.route.run import CARD as V1_CARD
from vigilia.route.run import DATASET_ID, MODEL_FEATURES, prepare
from vigilia.route.v2 import CONTEXT, FOLDS, _rows

LAGS = 12
SEQ = ("dist_now", "speed_30", "heading_deviation")


def features(rows: pl.DataFrame) -> np.ndarray:
    return np.nan_to_num(rows.select(MODEL_FEATURES + CONTEXT).to_numpy().astype(np.float64))


def lagged(rows: pl.DataFrame, order: list[str]) -> np.ndarray:
    """For each row, the last LAGS values of SEQ in the same trip (early rows repeat the first)."""
    frame = rows.with_row_index("_i").sort(order)
    trip = order[:-1]
    cols = []
    for name in SEQ:
        for lag in range(LAGS):
            cols.append(
                pl.col(name)
                .shift(lag)
                .over(trip)
                .fill_null(strategy="backward")
                .alias(f"{name}_{lag}")
            )
    out = frame.with_columns(cols).sort("_i")
    return np.nan_to_num(
        out.select([f"{n}_{lag}" for n in SEQ for lag in range(LAGS)]).to_numpy().astype(np.float64)
    )


def score(
    name: str, d: float, train: pl.DataFrame, y: np.ndarray, test: pl.DataFrame, order: list[str]
) -> np.ndarray:
    if name == "distance":
        return test["dist_now"].to_numpy().astype(np.float64) / d
    if name == "iforest":
        forest = IsolationForest(n_estimators=200, max_samples=4096, random_state=SEED).fit(
            features(train)
        )
        return -forest.score_samples(features(test))
    model = make_pipeline(StandardScaler(), LogisticRegression(max_iter=2000, C=0.1))
    xs = lagged(train, order)
    xs[:, :LAGS] = np.log1p(xs[:, :LAGS] / d)
    xt = lagged(test, order)
    xt[:, :LAGS] = np.log1p(xt[:, :LAGS] / d)
    return model.fit(xs, y).predict_proba(xt)[:, 1]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    root, repo = data_root(), repo_root()
    d = float(json.loads((repo / V1_CARD).read_text())["d_metres"])
    split = splits.load(DATASET_ID, repo)
    folder = dataset_dir("processed", DATASET_ID, root=root)
    tc, vc = folder / "v2_rows_train.parquet", folder / "v2_rows_validation.parquet"
    prepared = None if tc.exists() and vc.exists() else prepare(root)
    train, valid = (
        _rows(prepared, split["train"], d, tc),
        _rows(prepared, split["validation"], d, vc),
    )
    time_col = next(c for c in ("t", "time", "time_s", "timestamp") if c in train.columns)
    trip_cols = [c for c in ("user", "trip") if c in train.columns]
    order = [*trip_cols, time_col]
    labels = [f"departs_{h // 60}min" for h in cor.HORIZONS_S]
    names = ("distance", "iforest", "sequence")
    people = np.array(sorted(train["user"].unique().to_list()))
    rng = np.random.default_rng(SEED + 4)  # the same folds as route v2
    fold_of = dict(zip(rng.permutation(people), np.arange(people.size) % FOLDS, strict=True))
    fold = train["user"].replace_strict(fold_of, return_dtype=pl.Int64).to_numpy()
    result = {
        "task": "leaves the usual corridor within 5 or 10 minutes "
        "(GeoLife, development people only)",
        "status": "exploratory; GeoLife test people not read; H4a and H4b unchanged",
        "order": order,
        "people": {"train": int(people.size), "validation": int(valid["user"].n_unique())},
        "cross_validation_auprc": {},
        "validation": {},
    }
    for label in labels:
        y = train[label].to_numpy().astype(np.float64)
        for name in names:
            held = np.empty(train.height)
            for k in range(FOLDS):
                fit, out = fold != k, fold == k
                held[out] = score(
                    name,
                    d,
                    train.filter(pl.Series(fit)),
                    y[fit],
                    train.filter(pl.Series(out)),
                    order,
                )
            result["cross_validation_auprc"].setdefault(name, {})[label] = binary.average_precision(
                y, held
            )
        yv = valid[label].to_numpy().astype(np.float64)
        result["validation"][label] = {
            "rows": int(yv.size),
            "positives": int(yv.sum()),
            "base_rate": float(yv.mean()),
            "auprc": {
                n: binary.average_precision(yv, score(n, d, train, y, valid, order)) for n in names
            },
        }
        print(
            label,
            json.dumps({k: round(v, 4) for k, v in result["validation"][label]["auprc"].items()}),
            "cv",
            {n: round(result["cross_validation_auprc"][n][label], 4) for n in names},
            flush=True,
        )
    args.out.write_text(json.dumps(result, indent=1) + "\n")


if __name__ == "__main__":
    main()
