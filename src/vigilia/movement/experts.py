"""Per-label experts: LightGBM on one sensor group, calibrated on inner validation people.

An expert gives three things for each example (protocol v1, sections 4 and 7):

- a calibrated probability (Platt scaling fitted on the inner validation people),
- a log-likelihood ratio, the calibrated log-odds minus the log-odds of the calibration base rate,
  which is what fusion adds up, and
- a yes/no decision at the threshold that maximises F1 on the inner validation people.

When none of an expert's sensor-group features is present the sensor is unavailable: the expert
then contributes a log-likelihood ratio of exactly zero (property P6). Calibration for the ratio
uses only examples where the group is present; the probability used for the movement test (H3)
is calibrated on all examples, because H3 scores every labelled example.

The joint model of H5 is one LightGBM on all groups, trained with random group drop-out.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import ClassVar

import lightgbm as lgb
import numpy as np
import numpy.typing as npt

from vigilia.evaluation.binary import Platt, best_f1_threshold, logit

Array = npt.NDArray[np.float64]
Matrix = npt.NDArray[np.float32]
SEED = 20_261_113


def present(x: Matrix) -> npt.NDArray[np.bool_]:
    """Rows where at least one feature is present."""
    return np.asarray(~np.all(np.isnan(x), axis=1))


@dataclass
class Booster:
    """LightGBM binary classifier with fixed settings (no tuning on validation people)."""

    model: lgb.Booster

    PARAMS: ClassVar[dict[str, object]] = {
        "objective": "binary",
        "learning_rate": 0.05,
        "num_leaves": 31,
        "min_data_in_leaf": 50,
        "feature_fraction": 0.8,
        "bagging_fraction": 0.8,
        "bagging_freq": 1,
        "lambda_l2": 1.0,
        "verbosity": -1,
        "seed": SEED,
        "deterministic": True,
        "force_row_wise": True,
        "num_threads": 4,  # fixed for reproducibility; leaves 2 of the 6 cores to the person
    }
    ROUNDS: ClassVar[int] = 300

    @classmethod
    def fit(cls, x: Matrix, y: Array, names: list[str]) -> Booster:
        """Train for a fixed number of rounds."""
        data = lgb.Dataset(x, y, feature_name=[n.replace(":", "__") for n in names])
        return cls(model=lgb.train(cls.PARAMS, data, num_boost_round=cls.ROUNDS))

    def margin(self, x: Matrix) -> Array:
        """Raw log-odds score."""
        return np.asarray(self.model.predict(x, raw_score=True), dtype=np.float64)

    def save(self, path: Path) -> str:
        """Write the model as text and return its SHA-256."""
        path.parent.mkdir(parents=True, exist_ok=True)
        self.model.save_model(str(path))
        return hashlib.sha256(path.read_bytes()).hexdigest()

    @classmethod
    def load(cls, path: Path) -> Booster:
        """Read a model written by :meth:`save`."""
        return cls(model=lgb.Booster(model_file=str(path)))


@dataclass(frozen=True)
class Calibration:
    """Everything fitted on the inner validation people for one expert."""

    platt_all: Platt  # probability for every example (H3)
    platt_present: Platt  # probability when the group is present (fusion)
    prior: float  # base rate among calibration examples with the group present
    threshold: float  # on the H3 probability, maximising F1

    def to_dict(self) -> dict[str, object]:
        """JSON-ready form."""
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, object]) -> Calibration:
        """Inverse of :meth:`to_dict`."""
        platt_all = data["platt_all"]
        platt_present = data["platt_present"]
        if not (isinstance(platt_all, dict) and isinstance(platt_present, dict)):
            raise TypeError("calibration file is not in the expected form")
        return cls(
            platt_all=Platt(**platt_all),
            platt_present=Platt(**platt_present),
            prior=float(str(data["prior"])),
            threshold=float(str(data["threshold"])),
        )


@dataclass
class Expert:
    """One label, one sensor group (or all groups for a joint model)."""

    label: str
    group: str
    booster: Booster
    calibration: Calibration

    def probability(self, x: Matrix) -> Array:
        """Calibrated probability for every example (used by H3)."""
        return self.calibration.platt_all(self.booster.margin(x))

    def decision(self, x: Matrix) -> npt.NDArray[np.bool_]:
        """Yes/no at the F1-maximising threshold."""
        return self.probability(x) >= self.calibration.threshold

    def llr(self, x: Matrix) -> Array:
        """Log-likelihood ratio; exactly zero where the group is unavailable."""
        p = self.calibration.platt_present(self.booster.margin(x))
        ratio = logit(p) - logit(self.calibration.prior)
        return np.where(present(x), ratio, 0.0)


def calibrate(booster: Booster, x: Matrix, y: Array) -> Calibration:
    """Fit Platt scaling, the base rate and the F1 threshold on validation examples."""
    margin = booster.margin(x)
    platt_all = Platt.fit(margin, y)
    available = present(x)
    platt_present = Platt.fit(margin[available], y[available])
    threshold = best_f1_threshold(y, platt_all(margin))
    return Calibration(
        platt_all=platt_all,
        platt_present=platt_present,
        prior=float(y[available].mean()),
        threshold=threshold,
    )


def fit_expert(
    label: str,
    group: str,
    names: list[str],
    train: tuple[Matrix, Array],
    valid: tuple[Matrix, Array],
) -> Expert:
    """Train on the training people and calibrate on the inner validation people."""
    booster = Booster.fit(train[0], train[1], names)
    return Expert(label=label, group=group, booster=booster, calibration=calibrate(booster, *valid))


def drop_groups(
    x: Matrix, spans: list[tuple[int, int]], rate: float, rng: np.random.Generator
) -> tuple[Matrix, npt.NDArray[np.bool_]]:
    """Remove each group from each row independently with probability ``rate``.

    Returns the masked copy and a (rows x groups) array of which groups were removed.
    """
    removed = rng.random((x.shape[0], len(spans))) < rate
    out = x.copy()
    for g, (a, b) in enumerate(spans):
        out[removed[:, g], a:b] = np.nan
    return out, removed


def save_expert(expert: Expert, folder: Path) -> dict[str, str]:
    """Write the booster and calibration; return the files and their digests."""
    stem = f"{expert.group}__{expert.label}"
    booster_file = folder / f"{stem}.txt"
    calibration_file = folder / f"{stem}.json"
    sha = expert.booster.save(booster_file)
    calibration_file.write_text(json.dumps(expert.calibration.to_dict(), indent=2) + "\n")
    return {
        "booster": booster_file.name,
        "booster_sha256": sha,
        "calibration": calibration_file.name,
        "calibration_sha256": hashlib.sha256(calibration_file.read_bytes()).hexdigest(),
    }


def load_expert(label: str, group: str, folder: Path, entry: dict[str, str]) -> Expert:
    """Read an expert after checking both digests."""
    for key in ("booster", "calibration"):
        actual = hashlib.sha256((folder / entry[key]).read_bytes()).hexdigest()
        if actual != entry[f"{key}_sha256"]:
            raise RuntimeError(f"{folder / entry[key]} changed since it was frozen")
    calibration = Calibration.from_dict(json.loads((folder / entry["calibration"]).read_text()))
    return Expert(
        label=label,
        group=group,
        booster=Booster.load(folder / entry["booster"]),
        calibration=calibration,
    )
