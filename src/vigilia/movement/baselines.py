"""Simple movement baselines (protocol v1, section 5), tuned on the training people.

- Majority: the more common value of each label among training examples, predicted for everyone.
- Rule: "acceleration variance and speed". An example is positive when the standard deviation of
  the acceleration magnitude lies in a range and the largest GPS speed lies in a range; when the
  speed is missing, a tuned yes/no decides. Ranges come from a grid of training quantiles and are
  chosen to maximise F1 on the training examples, by coordinate ascent (acceleration range, then
  speed range, then acceleration again).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import numpy.typing as npt

Array = npt.NDArray[np.float64]
ACC = "raw_acc:magnitude_stats:std"
SPEED = "location:max_speed"
GRID = np.linspace(0.0, 1.0, 21)


@dataclass(frozen=True)
class Majority:
    """Constant prediction."""

    value: bool

    @classmethod
    def fit(cls, y: Array) -> Majority:
        """The majority value (ties go to negative)."""
        return cls(value=bool(y.mean() > 0.5))

    def predict(self, rows: int) -> npt.NDArray[np.bool_]:
        """The constant for ``rows`` examples."""
        return np.full(rows, self.value)


def _edges(values: Array) -> Array:
    finite = values[np.isfinite(values)]
    if finite.size == 0:
        return np.array([-np.inf, np.inf])
    cuts = np.unique(np.quantile(finite, GRID))
    return np.asarray(np.r_[-np.inf, cuts[1:-1], np.inf], dtype=np.float64)


def _best_range(
    values: Array,
    y: Array,
    allowed: npt.NDArray[np.bool_],
    edges: Array,
    extra: tuple[float, float] = (0.0, 0.0),
) -> tuple[float, float, float]:
    """The [low, high) range of ``values`` with the highest F1.

    Only ``allowed`` rows with a finite value can be selected by the range; ``extra`` adds true and
    false positives that are predicted positive whatever the range (rows with a missing speed when
    those count as positive).
    """
    finite = np.isfinite(values) & allowed
    bins = np.clip(np.searchsorted(edges, values[finite], side="right") - 1, 0, edges.size - 2)
    pos = np.bincount(bins, weights=y[finite], minlength=edges.size - 1)
    neg = np.bincount(bins, weights=1 - y[finite], minlength=edges.size - 1)
    cpos, cneg = np.r_[0, np.cumsum(pos)], np.r_[0, np.cumsum(neg)]
    total = float(y.sum())
    best = (-1.0, float(edges[0]), float(edges[-1]))
    for i in range(edges.size - 1):
        tp = cpos[i + 1 :] - cpos[i] + extra[0]
        fp = cneg[i + 1 :] - cneg[i] + extra[1]
        denominator = tp + fp + total
        f1 = np.divide(2 * tp, denominator, out=np.zeros_like(tp), where=denominator > 0)
        j = int(np.argmax(f1))
        if f1[j] > best[0]:
            best = (float(f1[j]), float(edges[i]), float(edges[i + j + 1]))
    return best


def _in_range(values: Array, low: float, high: float, missing: bool) -> npt.NDArray[np.bool_]:
    known = np.isfinite(values)
    with np.errstate(invalid="ignore"):
        inside = (values >= low) & (values < high)
    return np.asarray(np.where(known, inside, missing))


@dataclass(frozen=True)
class Rule:
    """Positive when acceleration and speed fall in their ranges."""

    acc_low: float
    acc_high: float
    speed_low: float
    speed_high: float
    missing_speed_positive: bool

    def predict(self, acc: Array, speed: Array) -> npt.NDArray[np.bool_]:
        """Yes/no for each example (a missing acceleration is never positive)."""
        acc_ok = _in_range(acc, self.acc_low, self.acc_high, missing=False)
        speed_ok = _in_range(speed, self.speed_low, self.speed_high, self.missing_speed_positive)
        return acc_ok & speed_ok

    @classmethod
    def fit(cls, acc: Array, speed: Array, y: Array) -> Rule:
        """Coordinate ascent on training F1 over quantile ranges."""
        acc_edges, speed_edges = _edges(acc), _edges(speed)
        _, a_low, a_high = _best_range(acc, y, np.ones(y.size, dtype=bool), acc_edges)
        rule = cls(a_low, a_high, -np.inf, np.inf, True)
        for _ in range(2):
            acc_ok = _in_range(acc, rule.acc_low, rule.acc_high, missing=False)
            unknown = acc_ok & ~np.isfinite(speed)
            options = []
            for missing in (False, True):
                extra = (
                    (float(y[unknown].sum()), float((1 - y[unknown]).sum()))
                    if missing
                    else (0.0, 0.0)
                )
                f1, s_low, s_high = _best_range(speed, y, acc_ok, speed_edges, extra)
                options.append((f1, missing, s_low, s_high))
            _, missing_best, s_low, s_high = max(options, key=lambda o: (o[0], not o[1]))
            speed_ok = _in_range(speed, s_low, s_high, missing_best)
            _, a_low, a_high = _best_range(acc, y, speed_ok, acc_edges)
            rule = cls(a_low, a_high, s_low, s_high, missing_best)
        return rule
