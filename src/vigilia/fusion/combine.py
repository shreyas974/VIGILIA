"""Likelihood-ratio fusion and the stacking rule (protocol v1, section 4).

Each expert reports a calibrated log-likelihood ratio (LLR), and an unavailable expert reports
exactly zero. If the experts' evidence is conditionally independent given the state, the posterior
log-odds are the prior log-odds plus the sum of the LLRs. Learned stacking weights replace the
plain sum only if they improve the fused Cllr by more than 0.05 bits on validation people; the
comparison is cross-fitted (weights learned on one half of the people, scored on the other).
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

import numpy as np
import numpy.typing as npt

from vigilia.evaluation.binary import cllr, logit, sigmoid

Array = npt.NDArray[np.float64]
STACKING_MARGIN_BITS = 0.05


def fuse(llrs: Mapping[str, Array], weights: Mapping[str, float] | None = None) -> Array:
    """Weighted sum of the experts' LLRs (weights default to 1)."""
    total: Array | None = None
    for name, value in llrs.items():
        term = (1.0 if weights is None else weights.get(name, 1.0)) * np.asarray(value)
        total = term if total is None else total + term
    if total is None:
        raise ValueError("no expert evidence to fuse")
    return total


def posterior(prior: float, llr: npt.ArrayLike) -> Array:
    """Probability from prior odds times the likelihood ratio."""
    return sigmoid(float(logit(np.array([prior]))[0]) + np.asarray(llr, dtype=np.float64))


@dataclass(frozen=True)
class Stacking:
    """Logistic regression on the experts' LLRs: log-odds = intercept + sum(weight * LLR)."""

    intercept: float
    weights: dict[str, float]

    @classmethod
    def fit(cls, llrs: Mapping[str, Array], y: Array, iterations: int = 100) -> Stacking:
        """Maximum likelihood by damped Newton steps with a tiny ridge."""
        names = sorted(llrs)
        x = np.column_stack([np.ones(y.size), *(llrs[n] for n in names)])
        beta = np.zeros(x.shape[1])
        beta[0] = float(logit(np.array([np.clip(y.mean(), 1e-6, 1 - 1e-6)]))[0])
        ridge = 1e-6

        def loss(b: Array) -> float:
            eta = x @ b
            return float(np.sum(np.logaddexp(0, eta) - y * eta) + 0.5 * ridge * b @ b)

        current = loss(beta)
        for _ in range(iterations):
            p = sigmoid(x @ beta)
            gradient = x.T @ (p - y) + ridge * beta
            hessian = (x * (p * (1 - p))[:, np.newaxis]).T @ x + ridge * np.eye(x.shape[1])
            step = np.linalg.solve(hessian, gradient)
            scale = 1.0
            while scale > 1e-8 and loss(beta - scale * step) > current:
                scale /= 2
            beta = beta - scale * step
            new = loss(beta)
            if abs(current - new) <= 1e-12 * max(1.0, abs(current)):
                break
            current = new
        return cls(
            intercept=float(beta[0]), weights=dict(zip(names, map(float, beta[1:]), strict=True))
        )

    def llr(self, llrs: Mapping[str, Array], prior: float) -> Array:
        """Stacked LLR relative to ``prior`` (the base rate the weights were fitted at)."""
        log_odds = self.intercept + fuse(llrs, self.weights)
        return log_odds - float(logit(np.array([prior]))[0])


def stacking_gain(
    llrs: Mapping[str, Array], y: Array, person: npt.NDArray[np.str_], seed: int
) -> float:
    """Cllr of the plain sum minus Cllr of stacking, cross-fitted over two halves of the people.

    Positive values favour stacking.
    """
    people = np.unique(person)
    rng = np.random.default_rng(seed)
    half = set(rng.permutation(people)[: people.size // 2].tolist())
    in_a = np.array([p in half for p in person])
    stacked = np.empty(y.size)
    for fit_rows, score_rows in ((in_a, ~in_a), (~in_a, in_a)):
        model = Stacking.fit({k: v[fit_rows] for k, v in llrs.items()}, y[fit_rows])
        prior = float(y[fit_rows].mean())
        stacked[score_rows] = model.llr({k: v[score_rows] for k, v in llrs.items()}, prior)
    return cllr(y, fuse(llrs)) - cllr(y, stacked)
