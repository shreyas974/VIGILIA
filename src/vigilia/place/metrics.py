"""Metrics for count forecasts (protocol v1, section 6) and the weekly block bootstrap.

- Poisson deviance per row, 2[y log(y / mu) - (y - mu)] with y log y = 0 at y = 0.
- Hit rate at a share of the area: in each forecast window, the top cells by forecast covering
  the share; captured calls over all calls, pooled over windows. PAI = hit rate / area share.
- Calibration: slope b of the Poisson regression log E[y] = a + b log mu, and total observed over
  total predicted.
- Neighbourhood audit with exact Poisson intervals (Garwood, 1936).
- One-sided bootstrap over whole weeks for a paired difference (section 10).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import numpy.typing as npt
from scipy.stats import chi2

Array = npt.NDArray[np.float64]
SEED = 20_261_113
RESAMPLES = 2_000


def poisson_deviance(y: npt.ArrayLike, mu: npt.ArrayLike) -> Array:
    """Deviance of each row."""
    yy = np.asarray(y, dtype=np.float64)
    m = np.asarray(mu, dtype=np.float64)
    with np.errstate(divide="ignore", invalid="ignore"):
        term = np.where(yy > 0, yy * np.log(yy / m), 0.0)
    return 2.0 * (term - (yy - m))


@dataclass(frozen=True)
class HitRate:
    """Share of calls captured by the top cells, and the predictive accuracy index."""

    share_of_area: float
    cells_selected: int
    hit_rate: float
    pai: float


def hit_rate(
    window: npt.NDArray[np.int64],
    cell: npt.NDArray[np.int64],
    mu: Array,
    y: Array,
    *,
    cells_in_area: int,
    share: float,
) -> HitRate:
    """Hit rate when the top ``round(share * cells_in_area)`` cells are chosen in each window.

    Ties in the forecast are broken by cell index, so the result is deterministic.
    """
    k = max(1, round(share * cells_in_area))
    order = np.lexsort((cell, -mu, window))
    w_sorted = window[order]
    starts = np.flatnonzero(np.r_[True, w_sorted[1:] != w_sorted[:-1]])
    rank = np.arange(order.size) - np.repeat(starts, np.diff(np.r_[starts, order.size]))
    chosen = order[rank < k]
    total = float(y.sum())
    captured = float(y[chosen].sum())
    rate = captured / total if total else 0.0
    actual_share = k / cells_in_area
    return HitRate(
        share_of_area=actual_share, cells_selected=k, hit_rate=rate, pai=rate / actual_share
    )


@dataclass(frozen=True)
class Calibration:
    """Calibration slope and total observed over total predicted."""

    slope: float
    intercept: float
    observed_over_predicted: float


def calibration(y: Array, mu: Array, iterations: int = 25) -> Calibration:
    """Fit log E[y] = a + b log mu by iteratively reweighted least squares."""
    keep = mu > 0
    x = np.column_stack([np.ones(int(keep.sum())), np.log(mu[keep])])
    yy = y[keep]
    beta = np.array([0.0, 1.0])
    for _ in range(iterations):
        eta = x @ beta
        rate = np.exp(eta)
        z = eta + (yy - rate) / rate
        weighted = x * rate[:, np.newaxis]
        beta = np.linalg.solve(x.T @ weighted, weighted.T @ z)
    return Calibration(
        slope=float(beta[1]),
        intercept=float(beta[0]),
        observed_over_predicted=float(y.sum() / mu.sum()),
    )


@dataclass(frozen=True)
class Bootstrap:
    """Point estimate, 95% percentile interval and one-sided p-value of a paired difference."""

    estimate: float
    low: float
    high: float
    p_value: float
    blocks: int


def block_bootstrap(
    block: npt.NDArray[np.int64],
    difference: Array,
    *,
    margin: float = 0.0,
    resamples: int = RESAMPLES,
    seed: int = SEED,
) -> Bootstrap:
    """Mean per-row difference (positive favours the model), resampling whole blocks.

    The p-value is (1 + resamples at or below ``margin``) / (resamples + 1).
    """
    blocks, inverse = np.unique(block, return_inverse=True)
    sums = np.bincount(inverse, weights=difference)
    rows = np.bincount(inverse).astype(np.float64)
    estimate = float(sums.sum() / rows.sum())
    rng = np.random.default_rng(seed)
    draws = rng.integers(0, blocks.size, size=(resamples, blocks.size))
    stats = sums[draws].sum(axis=1) / rows[draws].sum(axis=1)
    low, high = np.percentile(stats, [2.5, 97.5])
    p = (1 + int(np.count_nonzero(stats <= margin))) / (resamples + 1)
    return Bootstrap(
        estimate=estimate, low=float(low), high=float(high), p_value=p, blocks=int(blocks.size)
    )


@dataclass(frozen=True)
class AreaAudit:
    """Observed over predicted calls in one neighbourhood, with an exact 95% interval."""

    name: str
    observed: int
    predicted: float
    ratio: float
    low: float
    high: float
    flagged: bool


def audit(names: list[str], observed: Array, predicted: Array) -> list[AreaAudit]:
    """Per-neighbourhood ratio; flagged when the interval excludes 1 and the ratio is outside
    0.8-1.25 (protocol v1, section 6.10)."""
    result = []
    for name in sorted(set(names)):
        mask = np.array([n == name for n in names])
        k = int(observed[mask].sum())
        p = float(predicted[mask].sum())
        low = chi2.ppf(0.025, 2 * k) / 2 if k > 0 else 0.0
        high = chi2.ppf(0.975, 2 * k + 2) / 2
        ratio = k / p if p > 0 else float("nan")
        lo, hi = (low / p, high / p) if p > 0 else (float("nan"), float("nan"))
        flagged = bool(p > 0 and (hi < 1 or lo > 1) and not 0.8 <= ratio <= 1.25)
        result.append(AreaAudit(name, k, p, ratio, float(lo), float(hi), flagged))
    return result


def holm(p_values: dict[str, float], alpha: float = 0.05) -> dict[str, bool]:
    """Holm's step-down procedure: which hypotheses are rejected at family-wise ``alpha``."""
    ordered = sorted(p_values.items(), key=lambda item: item[1])
    m = len(ordered)
    rejected: dict[str, bool] = dict.fromkeys(p_values, False)
    for i, (name, p) in enumerate(ordered):
        if p > alpha / (m - i):
            break
        rejected[name] = True
    return rejected
