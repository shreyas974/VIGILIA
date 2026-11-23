"""ExtraSensory experts: develop on inner validation people, freeze, then test H3 and H5 once.

For each of the publisher's 5 outer folds, models are trained on the training people other than the
inner validation people, and calibrated (Platt scaling, F1 thresholds) on the inner validation
people (protocol v1, sections 3, 4 and 7). For every one of the 10 labels this gives:

- one expert per sensor group (movement, location, audio); the movement-group experts for the 8
  state labels are the movement expert of H3;
- three joint models on all groups, trained with group drop-out at rate 0, 0.25 and 0.5 (H5).

``develop`` fits and freezes all models, reports threshold-free validation results (AUPRC is not
changed by calibration), and fixes the stacking rule. ``test`` records the opening of the outer
test folds in the log first, then scores the frozen models on each fold's test people once.

Usage::

    python -m vigilia.movement.run develop
    python -m vigilia.movement.run test --opened-by "Name, role"
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
from dataclasses import asdict
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.data import splits
from vigilia.data.lock import read_lock
from vigilia.data.opening import is_logged, record
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.evaluation import binary
from vigilia.evaluation.bootstrap import unit_bootstrap
from vigilia.fusion.combine import STACKING_MARGIN_BITS, fuse, stacking_gain
from vigilia.movement import extrasensory as es
from vigilia.movement.baselines import ACC, SPEED, Majority, Rule
from vigilia.movement.experts import (
    SEED,
    Expert,
    Matrix,
    drop_groups,
    fit_expert,
    load_expert,
    save_expert,
)

DROPOUT_RATES = (0.0, 0.25, 0.5)
H5_MARGIN = -0.05
CARD = Path("docs") / "models" / "extrasensory_experts_v1.json"
TEST_SPLIT = "outer test folds (H3, H5)"
GROUP_NAMES = tuple(es.GROUPS)


class Data:
    """Examples as arrays: features of all groups side by side, labels with NaN for missing."""

    def __init__(self, examples: pl.DataFrame) -> None:
        groups = es.group_columns(examples.columns)
        self.names = [c for g in GROUP_NAMES for c in groups[g]]
        self.spans: dict[str, tuple[int, int]] = {}
        start = 0
        for g in GROUP_NAMES:
            self.spans[g] = (start, start + len(groups[g]))
            start += len(groups[g])
        self.x: Matrix = examples.select(self.names).to_numpy().astype(np.float32)
        self.person = examples["person"].to_numpy().astype(str)
        self.timestamp = examples["timestamp"].to_numpy()
        self.y = {
            label: examples[f"label:{label}"].cast(pl.Float64).fill_null(np.nan).to_numpy()
            for label in es.all_labels()
        }

    def group(self, rows: npt.NDArray[np.bool_], group: str) -> Matrix:
        """Features of one group for the selected rows."""
        a, b = self.spans[group]
        return self.x[rows, a:b]

    def names_of(self, group: str) -> list[str]:
        """Feature names of one group."""
        a, b = self.spans[group]
        return self.names[a:b]

    def column(self, name: str) -> npt.NDArray[np.float64]:
        """One feature as float64."""
        return self.x[:, self.names.index(name)].astype(np.float64)

    def span_list(self) -> list[tuple[int, int]]:
        """Column spans of the groups, in :data:`GROUP_NAMES` order."""
        return [self.spans[g] for g in GROUP_NAMES]


def _rng(*parts: object) -> np.random.Generator:
    """A generator seeded from the protocol seed and the given labels (stable across runs)."""
    text = ":".join(str(p) for p in (SEED, *parts))
    return np.random.default_rng(int(hashlib.sha256(text.encode()).hexdigest()[:16], 16))


def _masks(data: Data, fold: dict[str, Any]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    test = np.isin(data.person, fold["test"])
    inner = np.isin(data.person, fold["inner_validation"])
    return ~(test | inner), inner, test


def _code_digest(repo: Path) -> str:
    digest = hashlib.sha256()
    for folder in ("movement", "fusion", "evaluation"):
        for path in sorted((repo / "src" / "vigilia" / folder).glob("*.py")):
            digest.update(f"{folder}/{path.name}".encode())
            digest.update(path.read_bytes())
    return digest.hexdigest()


def _fit_label(
    data: Data, k: int, label: str, train: np.ndarray, inner: np.ndarray, folder: Path
) -> dict[str, Any]:
    """All models of one fold and label, their validation AUPRC and the stacking gain."""
    y = data.y[label]
    has = ~np.isnan(y)
    tr, va = train & has, inner & has
    models: dict[str, Any] = {}
    validation: dict[str, float] = {}
    llrs: dict[str, np.ndarray] = {}
    for group in GROUP_NAMES:
        expert = fit_expert(
            label,
            group,
            data.names_of(group),
            (data.group(tr, group), y[tr]),
            (data.group(va, group), y[va]),
        )
        models[f"{group}__{label}"] = save_expert(expert, folder)
        llrs[group] = expert.llr(data.group(va, group))
        validation[f"{group}__{label}"] = binary.average_precision(
            y[va], expert.probability(data.group(va, group))
        )
    for rate in DROPOUT_RATES:
        x_train, _ = drop_groups(data.x[tr], data.span_list(), rate, _rng(k, label, rate, "train"))
        x_valid, _ = drop_groups(data.x[va], data.span_list(), rate, _rng(k, label, rate, "valid"))
        joint = fit_expert(label, f"joint_{rate}", data.names, (x_train, y[tr]), (x_valid, y[va]))
        models[f"joint_{rate}__{label}"] = save_expert(joint, folder)
        validation[f"joint_{rate}__{label}"] = binary.average_precision(
            y[va], joint.probability(x_valid)
        )
    validation[f"fusion__{label}"] = binary.average_precision(y[va], fuse(llrs))
    gain = stacking_gain(llrs, y[va], data.person[va], seed=SEED + k)
    return {"models": models, "validation": validation, "gain": gain}


def develop(root: Path, repo: Path) -> dict[str, Any]:
    """Fit, calibrate and freeze every model; report validation AUPRC; fix the stacking rule.

    Each finished fold and label is recorded, so an interrupted run resumes where it stopped (only
    while the expert code is unchanged).
    """
    data = Data(es.load(root, repo))
    split = splits.load("extrasensory", repo)
    models_dir = dataset_dir("processed", es.DATASET_ID, root=root) / "models"
    code = _code_digest(repo)
    card: dict[str, Any] = {
        "version": 1,
        "frozen_at": dt.datetime.now(dt.UTC).replace(microsecond=0).isoformat(),
        "data_lock_sha256": read_lock(es.DATASET_ID, repo=repo).digest(),
        "split_sha256": splits.read_digests(repo)["extrasensory"],
        "code_sha256": code,
        "groups": {g: data.names_of(g) for g in GROUP_NAMES},
        "dropout_rates": list(DROPOUT_RATES),
        "folds": [],
        "validation": {},
    }
    gains: list[float] = []
    for fold in split["folds"]:
        k = fold["fold"]
        train, inner, _ = _masks(data, fold)
        folder = models_dir / f"fold_{k}"
        entry: dict[str, Any] = {"fold": k, "models": {}}
        for label in es.all_labels():
            record = folder / "progress" / f"{label}.json"
            result: dict[str, Any] | None = None
            if record.exists():
                saved = json.loads(record.read_text(encoding="utf-8"))
                if saved.pop("code_sha256") == code:
                    result = saved
                    print(f"fold {k} {label}: resumed", flush=True)
            if result is None:
                result = _fit_label(data, k, label, train, inner, folder)
                record.parent.mkdir(parents=True, exist_ok=True)
                record.write_text(
                    json.dumps({"code_sha256": code, **result}, indent=2) + "\n",
                    encoding="utf-8",
                )
                print(f"fold {k} {label}: done", flush=True)
            entry["models"].update(result["models"])
            for key, value in result["validation"].items():
                card["validation"].setdefault(key, []).append(value)
            gains.append(result["gain"])
        card["folds"].append(entry)
    card["validation"] = {
        key: {"auprc_by_fold": values, "mean": float(np.nanmean(values))}
        for key, values in card["validation"].items()
    }
    mean_gain = float(np.mean(gains))
    card["stacking"] = {
        "rule": f"use learned weights if cross-fitted Cllr gain > {STACKING_MARGIN_BITS} bits",
        "mean_cllr_gain_bits": mean_gain,
        "uses_learned_weights": mean_gain > STACKING_MARGIN_BITS,
    }
    path = repo / CARD
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(card, indent=2) + "\n", encoding="utf-8")
    return card


def _macro_f1(
    y: dict[str, np.ndarray], predicted: dict[str, np.ndarray], weights: np.ndarray
) -> float:
    scores = []
    for label, truth in y.items():
        has = ~np.isnan(truth)
        scores.append(binary.counts(truth[has], predicted[label][has], weights[has]).f1)
    return float(np.mean(scores))


def _mean_ap(y: dict[str, np.ndarray], score: dict[str, np.ndarray], weights: np.ndarray) -> float:
    values = []
    for label, truth in y.items():
        has = ~np.isnan(truth)
        values.append(binary.average_precision(truth[has], score[label][has], weights[has]))
    return float(np.nanmean(values))


def test(root: Path, repo: Path, *, opened_by: str) -> dict[str, Any]:
    """Log the opening, then score the frozen models on each outer fold's test people once."""
    card = json.loads((repo / CARD).read_text(encoding="utf-8"))
    if card["code_sha256"] != _code_digest(repo):
        raise RuntimeError("expert code changed since the models were frozen")
    if not is_logged(es.DATASET_ID, TEST_SPLIT, repo=repo):
        record(
            es.DATASET_ID,
            TEST_SPLIT,
            repo=repo,
            protocol_version="v1",
            code_version=(
                f"expert code sha256 {card['code_sha256'][:16]}; frozen {card['frozen_at']}"
            ),
            opened_by=opened_by,
            reason="H3 and H5: score the frozen ExtraSensory experts once",
        )
    data = Data(es.load(root, repo))
    split = splits.load("extrasensory", repo)
    models_dir = dataset_dir("processed", es.DATASET_ID, root=root) / "models"
    state = es.state_labels()
    test_rows = np.zeros(data.person.size, dtype=bool)
    out: dict[str, dict[str, np.ndarray]] = {
        key: {label: np.full(data.person.size, np.nan) for label in es.all_labels()}
        for key in (
            "expert_p",
            "expert_yes",
            "majority_yes",
            "rule_yes",
            *(f"llr_{g}_{r}" for g in GROUP_NAMES for r in DROPOUT_RATES),
            *(f"joint_{r}" for r in DROPOUT_RATES),
            "prior",
        )
    }
    acc, speed = data.column(ACC), data.column(SPEED)
    for fold, entry in zip(split["folds"], card["folds"], strict=True):
        k = fold["fold"]
        train, inner, fold_test = _masks(data, fold)
        test_rows |= fold_test
        folder = models_dir / f"fold_{k}"
        for label in es.all_labels():
            y = data.y[label]
            has = ~np.isnan(y)
            te = fold_test & has
            experts: dict[str, Expert] = {
                g: load_expert(label, g, folder, entry["models"][f"{g}__{label}"])
                for g in GROUP_NAMES
            }
            movement = experts["movement"]
            out["expert_p"][label][te] = movement.probability(data.group(te, "movement"))
            out["expert_yes"][label][te] = movement.decision(data.group(te, "movement"))
            fitted = (train | inner) & has
            out["majority_yes"][label][te] = Majority.fit(y[fitted]).predict(int(te.sum()))
            rule = Rule.fit(acc[fitted], speed[fitted], y[fitted])
            out["rule_yes"][label][te] = rule.predict(acc[te], speed[te])
            out["prior"][label][te] = float(y[inner & has].mean())
            for rate in DROPOUT_RATES:
                x_test, removed = drop_groups(
                    data.x[te], data.span_list(), rate, _rng(k, label, rate, "test")
                )
                for g_index, g in enumerate(GROUP_NAMES):
                    a, b = data.spans[g]
                    llr = experts[g].llr(x_test[:, a:b])
                    out[f"llr_{g}_{rate}"][label][te] = np.where(removed[:, g_index], 0.0, llr)
                joint_model = load_expert(
                    label, f"joint_{rate}", folder, entry["models"][f"joint_{rate}__{label}"]
                )
                out[f"joint_{rate}"][label][te] = joint_model.probability(x_test)
    person = data.person[test_rows]
    people = np.unique(person)
    y_test = {label: data.y[label][test_rows] for label in es.all_labels()}
    pick = {key: {label: v[test_rows] for label, v in table.items()} for key, table in out.items()}
    report: dict[str, Any] = {
        "people": int(people.size),
        "examples": int(test_rows.sum()),
        "data_lock_sha256": card["data_lock_sha256"],
        "split_sha256": card["split_sha256"],
        "code_sha256": card["code_sha256"],
    }

    # H3: macro-F1 over the 8 state labels, expert versus the stronger simple baseline.
    y_state = {label: y_test[label] for label in state}
    decisions = {
        name: {label: pick[key][label] == 1 for label in state}
        for name, key in (
            ("expert", "expert_yes"),
            ("majority", "majority_yes"),
            ("rule", "rule_yes"),
        )
    }
    ones = np.ones(person.size)
    macro = {name: _macro_f1(y_state, d, ones) for name, d in decisions.items()}
    stronger = max(("majority", "rule"), key=lambda n: macro[n])

    def h3(w: np.ndarray) -> float:
        return _macro_f1(y_state, decisions["expert"], w) - _macro_f1(
            y_state, decisions[stronger], w
        )

    report["H3"] = {
        "macro_f1": macro,
        "stronger_baseline": stronger,
        "difference": asdict(unit_bootstrap(person, h3)),
        "per_label": {
            label: _label_metrics(y_state[label], pick["expert_p"][label], decisions, label)
            for label in state
        },
    }

    # H5: mean AUPRC over 10 labels, likelihood-ratio fusion minus joint model.
    report["H5"] = {}
    for rate in DROPOUT_RATES:
        fused = {
            label: fuse({g: pick[f"llr_{g}_{rate}"][label] for g in GROUP_NAMES})
            for label in es.all_labels()
        }
        joint = {label: pick[f"joint_{rate}"][label] for label in es.all_labels()}

        def h5(
            w: np.ndarray,
            fused: dict[str, np.ndarray] = fused,
            joint: dict[str, np.ndarray] = joint,
        ) -> float:
            return _mean_ap(y_test, fused, w) - _mean_ap(y_test, joint, w)

        result = {
            "fusion_mean_auprc": _mean_ap(y_test, fused, ones),
            "joint_mean_auprc": _mean_ap(y_test, joint, ones),
            "difference": asdict(unit_bootstrap(person, h5, margin=H5_MARGIN)),
        }
        if rate == 0.0:
            result["fused_calibration"] = _fused_calibration(y_test, fused, pick["prior"])
            result["expert_llr_correlation"] = _correlations(y_test, pick, rate)
        report["H5"][str(rate)] = result
    out_path = repo / "docs" / "results" / "extrasensory_test.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    predictions = pl.DataFrame(
        {"person": person, "timestamp": data.timestamp[test_rows]}
        | {f"y__{label}": y_test[label] for label in es.all_labels()}
        | {f"{key}__{label}": pick[key][label] for key in pick for label in es.all_labels()}
    )
    predictions.write_parquet(
        dataset_dir("processed", es.DATASET_ID, root=root) / "test_predictions.parquet"
    )
    return report


def _label_metrics(
    y: np.ndarray, p: np.ndarray, decisions: dict[str, dict[str, np.ndarray]], label: str
) -> dict[str, Any]:
    has = ~np.isnan(y)
    yy, pp = y[has], p[has]
    ece, _ = binary.expected_calibration_error(yy, pp)
    return {
        "examples": int(has.sum()),
        "positives": int(yy.sum()),
        "f1": {name: binary.counts(yy, d[label][has]).f1 for name, d in decisions.items()},
        "auprc": binary.average_precision(yy, pp),
        "roc_auc": binary.roc_auc(yy, pp),
        "brier": binary.brier(yy, pp),
        "ece": ece,
    }


def _fused_calibration(
    y: dict[str, np.ndarray], fused: dict[str, np.ndarray], prior: dict[str, np.ndarray]
) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for label, truth in y.items():
        has = ~np.isnan(truth)
        p = binary.sigmoid(binary.logit(prior[label][has]) + fused[label][has])
        ece, diagram = binary.expected_calibration_error(truth[has], p)
        result[label] = {
            "ece": ece,
            "brier": binary.brier(truth[has], p),
            "cllr": binary.cllr(truth[has], fused[label][has]),
            "min_cllr": binary.min_cllr(truth[has], fused[label][has]),
            "reliability": diagram,
        }
    result["mean_ece"] = float(np.mean([v["ece"] for v in result.values()]))
    return result


def _correlations(
    y: dict[str, np.ndarray], pick: dict[str, dict[str, np.ndarray]], rate: float
) -> dict[str, float]:
    result = {}
    for i, a in enumerate(GROUP_NAMES):
        for b in GROUP_NAMES[i + 1 :]:
            values = []
            for label, truth in y.items():
                has = ~np.isnan(truth)
                la, lb = pick[f"llr_{a}_{rate}"][label][has], pick[f"llr_{b}_{rate}"][label][has]
                both = (la != 0) & (lb != 0)
                if both.sum() > 2:
                    values.append(float(np.corrcoef(la[both], lb[both])[0, 1]))
            result[f"{a}~{b}"] = float(np.mean(values)) if values else float("nan")
    return result


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("develop", help="fit, calibrate and freeze; validation results only")
    test_cmd = commands.add_parser("test", help="open the outer test folds once and evaluate")
    test_cmd.add_argument("--opened-by", required=True, help="who opens the test folds")
    args = parser.parse_args(argv)
    repo, root = repo_root(), data_root()
    if args.command == "develop":
        develop(root, repo)
    else:
        test(root, repo, opened_by=args.opened_by)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
