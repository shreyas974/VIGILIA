"""Exploratory movement expert v2 (after H3), compared on development data only.

H3 (confirmatory, tested once on 23 Nov 2026) found the movement expert no better than the rule
baseline on macro-F1 over the 8 state labels. v2 is an exploratory follow-up. It changes the
recipe, not the claim: it still sees only the movement sensor group, while the rule keeps its GPS
speed. Its results are development results and do not change H3.

What v2 changes:

- a larger, more regularised LightGBM (more rounds at a lower learning rate);
- causal smoothing: the score at each minute is the mean of that person's scores over the last
  ``w`` minutes (no future minutes, so it could run on a phone), with ``w`` chosen per label on
  calibration people.

The comparison is fair to all three:

- **Models fit on the fold's training people.** For each of the publisher's 5 outer folds, v2,
  the v1 recipe (refit) and the rule are trained on that fold's training people. A seeded 20% of
  those people is held back to choose Platt scaling, the F1 threshold and ``w``.
- **Scored on the fold's validation people.** All three are scored on the fold's inner validation
  people, which none of them trained or tuned on.
- **Test people never touched.** A fold's test people are never used for that fold.

The 5 validation sets cover all 60 people once. Pooled, they give macro-F1 for each model and a
person-bootstrap interval for the differences.

Caveat: H3 has already been opened, so this follow-up was designed knowing that the rule won.
Only a new held-out dataset could test v2 confirmatorily.

Usage::

    python -m vigilia.movement.v2 develop
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import itertools
import json
from dataclasses import asdict
from pathlib import Path
from typing import Any, ClassVar

import numpy as np
import numpy.typing as npt

from vigilia.data import splits
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.evaluation import binary
from vigilia.evaluation.bootstrap import unit_bootstrap
from vigilia.movement import extrasensory as es
from vigilia.movement.baselines import ACC, SPEED, Majority, Rule
from vigilia.movement.experts import SEED, Booster
from vigilia.movement.run import Data, _masks

CARD = Path("docs") / "models" / "movement_v2.json"
CALIBRATION_SHARE = 0.2
WINDOWS_MIN = (1, 3, 5, 9)


class V2Booster(Booster):
    """More, slower rounds and stronger regularisation than v1."""

    PARAMS: ClassVar[dict[str, object]] = {
        **Booster.PARAMS,
        "learning_rate": 0.03,
        "num_leaves": 63,
        "min_data_in_leaf": 100,
        "feature_fraction": 0.7,
        "lambda_l2": 5.0,
    }
    ROUNDS: ClassVar[int] = 600


def causal_mean(
    score: npt.NDArray[np.float64], person: npt.NDArray[Any], t: npt.NDArray[Any], minutes: int
) -> npt.NDArray[np.float64]:
    """Mean of each person's scores over the last ``minutes`` minutes, the current one included."""
    if minutes <= 1:
        return score
    out = np.empty_like(score)
    order = np.lexsort((t, person))
    s, p, tt = score[order], person[order], t[order].astype(np.int64)
    smoothed = np.empty_like(s)
    starts = np.r_[0, np.flatnonzero(p[1:] != p[:-1]) + 1, p.size]
    for a, b in itertools.pairwise(starts):
        times, values = tt[a:b], s[a:b]
        cumulative = np.r_[0.0, np.cumsum(values)]
        first = np.searchsorted(times, times - 60 * (minutes - 1) - 30, side="left")
        index = np.arange(times.size)
        smoothed[a:b] = (cumulative[index + 1] - cumulative[first]) / (index + 1 - first)
    out[order] = smoothed
    return out


def _decide(
    margin: npt.NDArray[np.float64], y: npt.NDArray[np.float64], calib: npt.NDArray[np.bool_]
) -> tuple[npt.NDArray[np.bool_], dict[str, float]]:
    """Platt and F1 threshold fitted on the calibration rows; yes/no for every row."""
    platt = binary.Platt.fit(margin[calib], y[calib])
    threshold = binary.best_f1_threshold(y[calib], platt(margin[calib]))
    decided = platt(margin) >= threshold
    f1 = binary.counts(y[calib], decided[calib]).f1
    return decided, {"platt_a": platt.a, "platt_b": platt.b, "threshold": threshold, "calib_f1": f1}


def _fold(data: Data, fold: dict[str, Any], folder: Path, code: str) -> dict[str, Any]:
    k = fold["fold"]
    record = folder / f"fold_{k}.npz"
    meta_file = folder / f"fold_{k}.json"
    if record.exists() and meta_file.exists():
        saved_meta = json.loads(meta_file.read_text(encoding="utf-8"))
        if saved_meta.get("code_sha256") == code:
            print(f"fold {k}: resumed", flush=True)
            return {"meta": saved_meta, "decisions": dict(np.load(record))}
    train, inner, _ = _masks(data, fold)
    train_people = np.unique(data.person[train])
    rng = np.random.default_rng(SEED + 1000 + k)
    size = round(CALIBRATION_SHARE * train_people.size)
    held = rng.choice(train_people, size, replace=False)
    calib_people = np.isin(data.person, held)
    fit_rows, calib_rows = train & ~calib_people, train & calib_people
    x = data.group(np.ones(data.person.size, dtype=bool), "movement")
    names = data.names_of("movement")
    acc, speed = data.column(ACC), data.column(SPEED)
    decisions: dict[str, npt.NDArray[np.bool_]] = {}
    meta: dict[str, Any] = {"fold": k, "code_sha256": code, "labels": {}}
    for label in es.state_labels():
        y = data.y[label]
        has = ~np.isnan(y)
        f, c = fit_rows & has, calib_rows & has
        v1 = Booster.fit(x[f], y[f], names)
        v1_yes, v1_meta = _decide(v1.margin(x), y, c)
        v2 = V2Booster.fit(x[f], y[f], names)
        raw = v2.margin(x)
        options = []
        for minutes in WINDOWS_MIN:
            yes, info = _decide(causal_mean(raw, data.person, data.timestamp, minutes), y, c)
            options.append((info["calib_f1"], minutes, yes, info))
        best = max(options, key=lambda o: o[0])
        rule = Rule.fit(acc[train & has], speed[train & has], y[train & has])
        decisions[f"v1__{label}"] = v1_yes
        decisions[f"v2__{label}"] = best[2]
        decisions[f"rule__{label}"] = rule.predict(acc, speed)
        decisions[f"majority__{label}"] = Majority.fit(y[train & has]).predict(y.size)
        meta["labels"][label] = {
            "v1": v1_meta,
            "v2": {**best[3], "window_minutes": best[1]},
            "rule": asdict(rule),
        }
        print(f"fold {k} {label}: v2 window {best[1]} min", flush=True)
    decisions["inner"] = inner
    np.savez_compressed(record, allow_pickle=False, **decisions)
    meta_file.write_text(json.dumps(meta, indent=1) + "\n", encoding="utf-8")
    return {"meta": meta, "decisions": decisions}


def _code_digest(repo: Path) -> str:
    digest = hashlib.sha256()
    for name in ("v2.py", "experts.py", "baselines.py", "run.py"):
        digest.update((repo / "src" / "vigilia" / "movement" / name).read_bytes())
    return digest.hexdigest()


def develop(root: Path, repo: Path) -> dict[str, Any]:
    """Run all folds, pool the validation people and write the card."""
    data = Data(es.load(root, repo))
    split = splits.load("extrasensory", repo)
    folder = dataset_dir("processed", es.DATASET_ID, root=root) / "v2"
    folder.mkdir(parents=True, exist_ok=True)
    code = _code_digest(repo)
    state = es.state_labels()
    pooled = {
        f"{m}__{label}": np.zeros(data.person.size, dtype=bool)
        for m in ("v1", "v2", "rule", "majority")
        for label in state
    }
    rows = np.zeros(data.person.size, dtype=bool)
    folds = []
    for fold in split["folds"]:
        result = _fold(data, fold, folder, code)
        inner = result["decisions"]["inner"].astype(bool)
        rows |= inner
        for key in pooled:
            pooled[key][inner] = result["decisions"][key][inner]
        folds.append(result["meta"])
    person = data.person[rows]
    y = {label: data.y[label][rows] for label in state}

    def macro(model: str, w: npt.NDArray[np.float64]) -> float:
        scores = []
        for label in state:
            has = ~np.isnan(y[label])
            pred = pooled[f"{model}__{label}"][rows]
            scores.append(binary.counts(y[label][has], pred[has], w[has]).f1)
        return float(np.mean(scores))

    ones = np.ones(person.size)
    models = ("v1", "v2", "rule", "majority")
    f1 = {m: macro(m, ones) for m in models}
    per_label = {
        label: {
            m: binary.counts(
                y[label][~np.isnan(y[label])], pooled[f"{m}__{label}"][rows][~np.isnan(y[label])]
            ).f1
            for m in models
        }
        for label in state
    }
    stronger = max(("rule", "majority"), key=lambda m: f1[m])

    def diff(a: str, b: str) -> dict[str, Any]:
        return asdict(unit_bootstrap(person, lambda w: macro(a, w) - macro(b, w)))

    card: dict[str, Any] = {
        "version": 2,
        "status": "exploratory (development data only; H3 is unchanged)",
        "built_at": dt.datetime.now(dt.UTC).replace(microsecond=0).isoformat(),
        "code_sha256": code,
        "design": {
            "features": "movement sensor group only (52 features), as in H3",
            "v2": {
                "params": {k: v for k, v in V2Booster.PARAMS.items() if k != "num_threads"},
                "rounds": V2Booster.ROUNDS,
                "causal_smoothing_minutes": list(WINDOWS_MIN),
            },
            "calibration_share_of_training_people": CALIBRATION_SHARE,
            "evaluation": "each fold's inner validation people (60 people, each once)",
        },
        "examples": int(rows.sum()),
        "people": int(np.unique(person).size),
        "macro_f1": f1,
        "stronger_baseline": stronger,
        "differences": {
            f"v2_minus_{stronger}": diff("v2", stronger),
            "v2_minus_v1": diff("v2", "v1"),
            f"v1_minus_{stronger}": diff("v1", stronger),
        },
        "per_label_f1": per_label,
        "folds": folds,
    }
    path = repo / CARD
    path.write_text(json.dumps(card, indent=1) + "\n", encoding="utf-8")
    return card


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("command", choices=["develop"])
    parser.parse_args(argv)
    card = develop(data_root(), repo_root())
    keys = ("macro_f1", "stronger_baseline", "differences")
    print(json.dumps({k: card[k] for k in keys}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
