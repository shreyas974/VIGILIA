"""Bootstrap over people (protocol v1, section 10): 2,000 resamples, seed 20261113, paired.

Resampling a person k times is done by giving each of their rows weight k, so a statistic is any
function of row weights. Comparisons pass a function returning the paired difference.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
import numpy.typing as npt

SEED = 20_261_113
RESAMPLES = 2_000


@dataclass(frozen=True)
class Interval:
    """Point estimate, 95% percentile interval and one-sided p-value."""

    estimate: float
    low: float
    high: float
    p_value: float
    units: int
    margin: float


def unit_bootstrap(
    units: npt.ArrayLike,
    statistic: Callable[[npt.NDArray[np.float64]], float],
    *,
    margin: float = 0.0,
    resamples: int = RESAMPLES,
    seed: int = SEED,
) -> Interval:
    """Resample whole units with replacement; p = (1 + draws at or below ``margin``) / (B + 1).

    Draws where the statistic is undefined (NaN) count as no improvement.
    """
    labels, inverse = np.unique(np.asarray(units), return_inverse=True)
    estimate = statistic(np.ones(inverse.size))
    rng = np.random.default_rng(seed)
    draws = np.empty(resamples)
    for b in range(resamples):
        multiplicity = np.bincount(rng.integers(0, labels.size, labels.size), minlength=labels.size)
        draws[b] = statistic(multiplicity[inverse].astype(np.float64))
    finite = draws[np.isfinite(draws)]
    low, high = np.percentile(finite, [2.5, 97.5]) if finite.size else (np.nan, np.nan)
    failures = int(np.count_nonzero(~(draws > margin)))
    return Interval(
        estimate=float(estimate),
        low=float(low),
        high=float(high),
        p_value=(1 + failures) / (resamples + 1),
        units=int(labels.size),
        margin=margin,
    )
