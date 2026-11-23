"""Metrics for binary forecasts (protocol v1, section 6), all accepting row weights.

Row weights let the bootstrap over people (section 10) reuse one sort: resampling a person k times
is the same as giving each of their rows weight k.

- Average precision (AUPRC): step-wise area under the precision-recall curve.
- F1 at a threshold, and the threshold that maximises F1 (section 7, movement expert).
- Brier score, expected calibration error over 10 equal-count bins.
- Cllr of log-likelihood ratios (Brümmer and du Preez, 2006) and its minimum after optimal
  monotone (pool-adjacent-violators) recalibration.
- Platt scaling: a logistic regression of the label on a score.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import numpy.typing as npt
from scipy.stats import rankdata
from sklearn.isotonic import IsotonicRegression

Array = npt.NDArray[np.float64]
EPS = 1e-12


def _weights(y: npt.ArrayLike, weight: npt.ArrayLike | None) -> tuple[Array, Array]:
    yy = np.asarray(y, dtype=np.float64)
    w = np.ones_like(yy) if weight is None else np.asarray(weight, dtype=np.float64)
    return yy, w


def _curve(y: Array, score: Array, w: Array) -> tuple[Array, Array, Array]:
    """True and false positives (weighted) at each distinct score, from the highest down."""
    order = np.argsort(-score, kind="stable")
    s = score[order]
    tp = np.cumsum(w[order] * y[order])
    fp = np.cumsum(w[order] * (1.0 - y[order]))
    last = np.r_[np.flatnonzero(s[1:] != s[:-1]), s.size - 1]
    return tp[last], fp[last], s[last]


def average_precision(
    y: npt.ArrayLike, score: npt.ArrayLike, weight: npt.ArrayLike | None = None
) -> float:
    """Step-wise area under the precision-recall curve; NaN when there is no positive."""
    yy, w = _weights(y, weight)
    if yy.size == 0:
        return float("nan")
    tp, fp, _ = _curve(yy, np.asarray(score, dtype=np.float64), w)
    if tp[-1] <= 0:
        return float("nan")
    precision = tp / np.maximum(tp + fp, EPS)
    recall = tp / tp[-1]
    return float(np.sum(np.diff(np.r_[0.0, recall]) * precision))


@dataclass(frozen=True)
class Counts:
    """Weighted confusion counts at a threshold."""

    tp: float
    fp: float
    fn: float

    @property
    def f1(self) -> float:
        """2 TP / (2 TP + FP + FN), or 0 when nothing is positive in either."""
        denominator = 2 * self.tp + self.fp + self.fn
        return 2 * self.tp / denominator if denominator > 0 else 0.0


def counts(
    y: npt.ArrayLike, predicted: npt.ArrayLike, weight: npt.ArrayLike | None = None
) -> Counts:
    """Confusion counts of 0/1 predictions."""
    yy, w = _weights(y, weight)
    p = np.asarray(predicted, dtype=bool)
    return Counts(
        tp=float(w[p & (yy == 1)].sum()),
        fp=float(w[p & (yy == 0)].sum()),
        fn=float(w[~p & (yy == 1)].sum()),
    )


def best_f1_threshold(y: npt.ArrayLike, score: npt.ArrayLike) -> float:
    """The score threshold (predict positive at or above it) with the highest F1.

    Ties go to the higher threshold. With no positive at all, returns +inf (never positive).
    """
    yy, w = _weights(y, None)
    tp, fp, s = _curve(yy, np.asarray(score, dtype=np.float64), w)
    positives = float(yy.sum())
    if positives == 0:
        return float("inf")
    f1 = 2 * tp / (tp + fp + positives)
    return float(s[int(np.argmax(f1))])


def brier(y: npt.ArrayLike, p: npt.ArrayLike, weight: npt.ArrayLike | None = None) -> float:
    """Mean squared difference between probability and outcome."""
    yy, w = _weights(y, weight)
    return float(np.average((np.asarray(p, dtype=np.float64) - yy) ** 2, weights=w))


def expected_calibration_error(
    y: npt.ArrayLike, p: npt.ArrayLike, bins: int = 10
) -> tuple[float, list[dict[str, float]]]:
    """ECE over equal-count bins, with the reliability diagram (mean forecast and outcome)."""
    yy = np.asarray(y, dtype=np.float64)
    pp = np.asarray(p, dtype=np.float64)
    order = np.argsort(pp, kind="stable")
    diagram = []
    ece = 0.0
    for part in np.array_split(order, bins):
        if part.size == 0:
            continue
        mean_p, mean_y = float(pp[part].mean()), float(yy[part].mean())
        ece += part.size / yy.size * abs(mean_p - mean_y)
        diagram.append({"rows": float(part.size), "forecast": mean_p, "observed": mean_y})
    return ece, diagram


def logit(p: npt.ArrayLike) -> Array:
    """log(p / (1 - p)), with p kept inside (1e-12, 1 - 1e-12)."""
    q = np.clip(np.asarray(p, dtype=np.float64), EPS, 1 - EPS)
    return np.asarray(np.log(q) - np.log1p(-q), dtype=np.float64)


def sigmoid(x: npt.ArrayLike) -> Array:
    """The inverse of :func:`logit`."""
    return np.asarray(1.0 / (1.0 + np.exp(-np.asarray(x, dtype=np.float64))), dtype=np.float64)


def cllr(y: npt.ArrayLike, llr: npt.ArrayLike) -> float:
    """Log-likelihood-ratio cost in bits: 0 is perfect, 1 is an uninformative system."""
    yy = np.asarray(y, dtype=np.float64)
    lr = np.asarray(llr, dtype=np.float64)
    target, nontarget = lr[yy == 1], lr[yy == 0]
    if target.size == 0 or nontarget.size == 0:
        return float("nan")
    return float(
        0.5 * (np.mean(np.logaddexp(0, -target)) + np.mean(np.logaddexp(0, nontarget))) / np.log(2)
    )


def min_cllr(y: npt.ArrayLike, score: npt.ArrayLike) -> float:
    """Cllr after the best monotone recalibration (pool adjacent violators)."""
    yy = np.asarray(y, dtype=np.float64)
    s = np.asarray(score, dtype=np.float64)
    prior = yy.mean()
    if prior in (0.0, 1.0):
        return float("nan")
    posterior = IsotonicRegression(y_min=0.0, y_max=1.0, out_of_bounds="clip").fit_transform(s, yy)
    return cllr(yy, logit(posterior) - logit(prior))


@dataclass(frozen=True)
class Platt:
    """p = sigmoid(a * score + b), fitted by maximum likelihood."""

    a: float
    b: float

    def __call__(self, score: npt.ArrayLike) -> Array:
        """Calibrated probability."""
        return sigmoid(self.a * np.asarray(score, dtype=np.float64) + self.b)

    @classmethod
    def fit(cls, score: npt.ArrayLike, y: npt.ArrayLike, iterations: int = 100) -> Platt:
        """Damped Newton's method on the standardised score, with a tiny ridge so that
        separable data stays finite."""
        s = np.asarray(score, dtype=np.float64)
        yy = np.asarray(y, dtype=np.float64)
        centre, spread = float(s.mean()), float(s.std()) or 1.0
        x = np.column_stack([(s - centre) / spread, np.ones_like(s)])
        ridge = 1e-6

        def loss(beta: Array) -> float:
            eta = x @ beta
            return float(np.sum(np.logaddexp(0, eta) - yy * eta) + 0.5 * ridge * beta @ beta)

        beta = np.array([0.0, float(logit(np.clip(yy.mean(), 1e-6, 1 - 1e-6))[()])])
        current = loss(beta)
        for _ in range(iterations):
            p = sigmoid(x @ beta)
            gradient = x.T @ (p - yy) + ridge * beta
            hessian = (x * (p * (1 - p))[:, np.newaxis]).T @ x + ridge * np.eye(2)
            step = np.linalg.solve(hessian, gradient)
            scale = 1.0
            while scale > 1e-8 and loss(beta - scale * step) > current:
                scale /= 2
            beta = beta - scale * step
            new = loss(beta)
            if abs(current - new) <= 1e-12 * max(1.0, abs(current)):
                break
            current = new
        a = beta[0] / spread
        return cls(a=float(a), b=float(beta[1] - a * centre))


def roc_auc(y: npt.ArrayLike, score: npt.ArrayLike) -> float:
    """Area under the ROC curve (ties count one half); NaN without both classes."""
    yy = np.asarray(y, dtype=np.float64)
    positives, negatives = yy.sum(), (1 - yy).sum()
    if positives == 0 or negatives == 0:
        return float("nan")
    ranks = rankdata(np.asarray(score, dtype=np.float64))  # average ranks for ties, 1-based
    return float((ranks[yy == 1].sum() - positives * (positives + 1) / 2) / (positives * negatives))
