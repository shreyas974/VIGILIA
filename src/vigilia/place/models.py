"""Place-and-time models: seasonal-history baseline, self-exciting model, LightGBM Poisson model.

All predict the expected number of target calls per hexagon in the forecast window.

- :class:`SeasonalBaseline` is the protocol's simple baseline. Its only setting is a floor for
  hours with no history (the mean would be 0 and the deviance infinite); the floor is chosen on the
  tuning year to minimise the baseline's own deviance, so the comparison is fair to it.
- :class:`SelfExciting` is the established method (Mohler et al., 2011) in discrete time: a
  background rate plus non-negative weights on recent counts in the cell and its neighbours, i.e.
  a self-exciting process with a step-shaped triggering kernel, fitted by Poisson likelihood.
- :class:`PoissonGBM` is the main model: LightGBM with a Poisson objective.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from pathlib import Path
from typing import ClassVar

import lightgbm as lgb
import numpy as np
import numpy.typing as npt
from scipy.optimize import minimize

from vigilia.place.features import FEATURE_NAMES
from vigilia.place.metrics import poisson_deviance

Array = npt.NDArray[np.float64]
FLOORS = (1e-4, 3e-4, 1e-3, 3e-3, 1e-2, 3e-2, 1e-1, 3e-1)
EXCITING_FEATURES = (
    "rate_52w",
    "seasonal",
    "self_1h",
    "self_24h",
    "self_168h",
    "ring_1h",
    "ring_24h",
    "ring_168h",
)


def _weighted_mean(values: Array, weights: Array | None) -> float:
    return float(np.average(values, weights=weights))


@dataclass(frozen=True)
class SeasonalBaseline:
    """Same cell and hour of week over the previous 52 weeks, with a floor."""

    floor: float

    def predict(self, seasonal: npt.ArrayLike) -> Array:
        """Expected calls for each row."""
        return np.asarray(
            np.maximum(np.asarray(seasonal, dtype=np.float64), self.floor), dtype=np.float64
        )

    @classmethod
    def tune(
        cls, seasonal: npt.ArrayLike, y: Array, weights: Array | None = None
    ) -> SeasonalBaseline:
        """The floor (from :data:`FLOORS`) with the lowest deviance on tuning rows."""
        values = np.asarray(seasonal, dtype=np.float64)
        scores = {
            floor: _weighted_mean(poisson_deviance(y, np.maximum(values, floor)), weights)
            for floor in FLOORS
        }
        return cls(floor=min(scores, key=lambda f: scores[f]))


@dataclass(frozen=True)
class SelfExciting:
    """Rate = intercept + sum of non-negative weights times background and recent counts."""

    intercept: float
    weights: tuple[float, ...]
    feature_index: tuple[int, ...]

    def predict(self, features: npt.NDArray[np.float32]) -> Array:
        """Expected calls for each row."""
        x = features[:, list(self.feature_index)].astype(np.float64)
        return np.asarray(
            np.maximum(self.intercept + x @ np.asarray(self.weights), 1e-9), dtype=np.float64
        )

    @classmethod
    def fit(
        cls, features: npt.NDArray[np.float32], y: Array, weights: Array | None = None
    ) -> SelfExciting:
        """Maximise the weighted Poisson likelihood with every coefficient at least zero."""
        index = tuple(FEATURE_NAMES.index(name) for name in EXCITING_FEATURES)
        x = np.column_stack(
            [np.ones(features.shape[0]), features[:, list(index)].astype(np.float64)]
        )
        w = np.ones(y.size) if weights is None else np.asarray(weights, dtype=np.float64)
        scale = np.maximum(x.mean(axis=0), 1e-9)  # put coefficients on similar scales
        xs = x / scale
        total = w.sum()

        def loss(beta: Array) -> tuple[float, Array]:
            rate = np.maximum(xs @ beta, 1e-9)
            value = float((w * (rate - y * np.log(rate))).sum() / total)
            gradient = (xs * (w * (1.0 - y / rate))[:, np.newaxis]).sum(axis=0) / total
            return value, gradient

        start = np.full(x.shape[1], float(np.average(y, weights=w)) / x.shape[1])
        result = minimize(
            loss, start, jac=True, method="L-BFGS-B", bounds=[(0.0, None)] * x.shape[1]
        )
        beta = result.x / scale
        return cls(
            intercept=float(beta[0]), weights=tuple(float(b) for b in beta[1:]), feature_index=index
        )


@dataclass
class PoissonGBM:
    """LightGBM with a Poisson objective."""

    booster: lgb.Booster

    PARAMS: ClassVar[dict[str, object]] = {
        "objective": "poisson",
        "learning_rate": 0.05,
        "num_leaves": 63,
        "min_data_in_leaf": 200,
        "feature_fraction": 0.8,
        "bagging_fraction": 0.8,
        "bagging_freq": 1,
        "lambda_l2": 1.0,
        "verbosity": -1,
        "seed": 20261113,
        "deterministic": True,
        "force_row_wise": True,
        "num_threads": 4,  # fixed for reproducibility; leaves 2 of the 6 cores to the person
    }

    @classmethod
    def fit(
        cls,
        features: npt.NDArray[np.float32],
        y: Array,
        weights: Array,
        valid_features: npt.NDArray[np.float32],
        valid_y: Array,
        valid_weights: Array,
        *,
        max_rounds: int = 2_000,
    ) -> PoissonGBM:
        """Train with early stopping on the tuning rows."""
        train = lgb.Dataset(
            features, y, weight=weights, feature_name=list(FEATURE_NAMES), free_raw_data=True
        )
        valid = lgb.Dataset(valid_features, valid_y, weight=valid_weights, reference=train)
        booster = lgb.train(
            cls.PARAMS,
            train,
            num_boost_round=max_rounds,
            valid_sets=[valid],
            callbacks=[lgb.early_stopping(50, verbose=False)],
        )
        return cls(booster=booster)

    def predict(self, features: npt.NDArray[np.float32]) -> Array:
        """Expected calls for each row."""
        return np.asarray(
            self.booster.predict(features, num_iteration=self.booster.best_iteration),
            dtype=np.float64,
        )

    def save(self, path: Path) -> str:
        """Write the model as text and return its SHA-256."""
        path.parent.mkdir(parents=True, exist_ok=True)
        self.booster.save_model(str(path), num_iteration=self.booster.best_iteration)
        return hashlib.sha256(path.read_bytes()).hexdigest()

    @classmethod
    def load(cls, path: Path) -> PoissonGBM:
        """Read a model written by :meth:`save`."""
        return cls(booster=lgb.Booster(model_file=str(path)))
