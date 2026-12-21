"""Exploratory route expert v2 (after H4a and H4b), compared on development people only.

H4a and H4b (confirmatory, tested once on 23 Nov 2026) found the route expert no better than the
plain distance-to-corridor score at forecasting departures 5 and 10 minutes ahead. v2 is an
exploratory follow-up on the GeoLife training and validation people. The test people are never
read. Its results do not change H4.

Two candidate designs, both monotone in the distance features:

- ``context``: v1's distance-and-trend features plus speed and heading relative to the corridor;
- ``residual``: starts from the distance score itself (a logistic fit of log distance) and
  learns only a correction on top, so it can do no worse than distance on the data it fits.

The design is chosen by 5-fold cross-validation grouped by person within the training people,
then fitted on all training people and compared once on the validation people with v1 (refit) and
the distance score: AUPRC, with person-bootstrap intervals for the differences.

Caveat: H4 has already been opened, so this follow-up was designed knowing that distance won.
Only new held-out data could test v2 confirmatorily.

Usage::

    python -m vigilia.route.v2 develop
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
from dataclasses import asdict
from pathlib import Path
from typing import Any

import lightgbm as lgb
import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.data import splits
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.evaluation import binary
from vigilia.evaluation.bootstrap import unit_bootstrap
from vigilia.movement.experts import SEED
from vigilia.route import corridors as cor
from vigilia.route.run import CARD as V1_CARD
from vigilia.route.run import DATASET_ID, MODEL_FEATURES, RouteBooster, forecast_rows, prepare

CARD = Path("docs") / "models" / "route_v2.json"
CONTEXT = ("speed_30", "speed_120", "heading_deviation", "elapsed_ratio")
FOLDS = 5
Array = npt.NDArray[np.float64]


def _matrix(rows: pl.DataFrame, names: tuple[str, ...]) -> npt.NDArray[np.float32]:
    return rows.select(names).to_numpy().astype(np.float32)


def _log_distance(rows: pl.DataFrame, d: float) -> Array:
    distance = np.nan_to_num(rows["dist_now"].to_numpy().astype(np.float64))
    return np.asarray(np.log1p(distance / d), dtype=np.float64)


class Candidate:
    """One design: fit on some rows, score others (higher means more likely to depart)."""

    def __init__(self, name: str, d: float) -> None:
        self.name = name
        self.d = d
        self.names: tuple[str, ...] = MODEL_FEATURES + (CONTEXT if name != "v1" else ())
        self.model: lgb.Booster | None = None
        self.base: binary.Platt | None = None

    def _params(self) -> dict[str, object]:
        monotone = [1 if n in MODEL_FEATURES else 0 for n in self.names]
        params = {**RouteBooster.PARAMS, "monotone_constraints": monotone}
        if self.name == "residual":
            params |= {"learning_rate": 0.03, "lambda_l2": 10.0}
        return params

    def _init(self, rows: pl.DataFrame) -> Array:
        if self.base is None:
            return np.zeros(rows.height)
        return binary.logit(self.base(_log_distance(rows, self.d)))

    def fit(self, rows: pl.DataFrame, y: Array) -> Candidate:
        if self.name == "distance":
            return self
        if self.name == "residual":
            self.base = binary.Platt.fit(_log_distance(rows, self.d), y)
        data = lgb.Dataset(
            _matrix(rows, self.names), y, init_score=self._init(rows), free_raw_data=False
        )
        rounds = 100 if self.name == "residual" else RouteBooster.ROUNDS
        self.model = lgb.train(self._params(), data, num_boost_round=rounds)
        return self

    def score(self, rows: pl.DataFrame) -> Array:
        if self.name == "distance":
            return rows["dist_now"].to_numpy().astype(np.float64) / self.d
        assert self.model is not None  # noqa: S101 - fit() comes first
        raw = np.asarray(self.model.predict(_matrix(rows, self.names), raw_score=True))
        return raw + self._init(rows)


def _rows(prepared: Any, people: list[str], d: float, cache: Path) -> pl.DataFrame:
    if cache.exists():
        return pl.read_parquet(cache)
    rows = forecast_rows(prepared, people, d)
    rows.write_parquet(cache)
    return rows


def _code_digest(repo: Path) -> str:
    digest = hashlib.sha256()
    for name in ("v2.py", "run.py", "corridors.py"):
        digest.update((repo / "src" / "vigilia" / "route" / name).read_bytes())
    return digest.hexdigest()


def develop(root: Path, repo: Path) -> dict[str, Any]:
    """Choose the design on training people, then compare once on validation people."""
    v1 = json.loads((repo / V1_CARD).read_text(encoding="utf-8"))
    d = float(v1["d_metres"])
    split = splits.load(DATASET_ID, repo)
    folder = dataset_dir("processed", DATASET_ID, root=root)
    train_cache, valid_cache = (
        folder / "v2_rows_train.parquet",
        folder / "v2_rows_validation.parquet",
    )
    prepared = None if train_cache.exists() and valid_cache.exists() else prepare(root)
    train = _rows(prepared, split["train"], d, train_cache)
    valid = _rows(prepared, split["validation"], d, valid_cache)
    labels = [f"departs_{h // 60}min" for h in cor.HORIZONS_S]
    people = np.array(sorted(train["user"].unique().to_list()))
    rng = np.random.default_rng(SEED + 4)
    fold_of = dict(zip(rng.permutation(people), np.arange(people.size) % FOLDS, strict=True))
    fold = train["user"].replace_strict(fold_of, return_dtype=pl.Int64).to_numpy()

    cv: dict[str, dict[str, float]] = {}
    for label in labels:
        y = train[label].to_numpy().astype(np.float64)
        for name in ("distance", "v1", "context", "residual"):
            held_scores = np.empty(train.height)
            for k in range(FOLDS):
                fit, held = fold != k, fold == k
                model = Candidate(name, d).fit(train.filter(pl.Series(fit)), y[fit])
                held_scores[held] = model.score(train.filter(pl.Series(held)))
            cv.setdefault(name, {})[label] = binary.average_precision(y, held_scores)
        print(f"cv {label}: " + ", ".join(f"{n} {cv[n][label]:.4f}" for n in cv), flush=True)
    chosen = max(("context", "residual"), key=lambda n: float(np.mean(list(cv[n].values()))))

    result: dict[str, Any] = {}
    person = valid["user"].to_numpy()
    for label in labels:
        y_train = train[label].to_numpy().astype(np.float64)
        y = valid[label].to_numpy().astype(np.float64)
        scores = {
            name: Candidate(name, d).fit(train, y_train).score(valid)
            for name in ("distance", "v1", chosen)
        }

        def gain(a: str, b: str, y: Array = y, scores: dict[str, Array] = scores) -> Any:
            return asdict(
                unit_bootstrap(
                    person,
                    lambda w: (
                        binary.average_precision(y, scores[a], w)
                        - binary.average_precision(y, scores[b], w)
                    ),
                )
            )

        result[label] = {
            "rows": int(y.size),
            "positives": int(y.sum()),
            "auprc": {n: binary.average_precision(y, s) for n, s in scores.items()},
            "v2_minus_distance": gain(chosen, "distance"),
            "v2_minus_v1": gain(chosen, "v1"),
        }
    card: dict[str, Any] = {
        "version": 2,
        "status": "exploratory (development people only; H4a and H4b are unchanged)",
        "built_at": dt.datetime.now(dt.UTC).replace(microsecond=0).isoformat(),
        "code_sha256": _code_digest(repo),
        "d_metres": d,
        "candidates": {
            "context": list(MODEL_FEATURES + CONTEXT),
            "residual": "distance score (logistic on log distance) plus a boosted correction",
        },
        "cross_validation_on_training_people": {"folds": FOLDS, "auprc": cv},
        "chosen": chosen,
        "people": {"train": int(people.size), "validation": int(np.unique(person).size)},
        "validation": result,
    }
    (repo / CARD).write_text(json.dumps(card, indent=1) + "\n", encoding="utf-8")
    return card


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("command", choices=["develop"])
    parser.parse_args(argv)
    card = develop(data_root(), repo_root())
    print(json.dumps({k: card[k] for k in ("chosen", "validation")}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
