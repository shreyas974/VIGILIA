"""Cleaning a sensor stream and putting it on a common clock, without inventing data.

A stream is a vector of timestamps in nanoseconds and a matrix of readings, one row per
timestamp. :func:`clean` drops readings with non-finite values, sorts by time and merges readings
that share a timestamp. :func:`resample` puts the stream on an absolute grid (multiples of the
period, so every stream sampled at the same period shares the same grid points) by linear
interpolation between the two neighbouring readings, but only when they are at most the gap
policy's maximum apart; across longer gaps the grid points are left missing (NaN).

These functions are the reference implementation for the browser port (protocol v1.3, section
11): the JavaScript version must reproduce ``tests/reference_cases/temporal.json``.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import numpy.typing as npt

Times = npt.NDArray[np.int64]
Values = npt.NDArray[np.float64]

NS_PER_S = 1_000_000_000
COMMON_PERIOD_NS = 50_000_000  # 20 Hz, the nominal rate of the slowest phone streams
MAX_INTERP_GAP_NS = 200_000_000  # four 20 Hz periods; chosen from measured WISDM gaps


@dataclass(frozen=True)
class GapPolicy:
    """How far apart two readings may be for the points between them to be interpolated."""

    max_interp_gap_ns: int = MAX_INTERP_GAP_NS

    def __post_init__(self) -> None:
        if self.max_interp_gap_ns <= 0:
            raise ValueError("max_interp_gap_ns must be positive")


@dataclass(frozen=True)
class CleanReport:
    """What :func:`clean` changed."""

    readings_in: int
    readings_out: int
    non_finite_dropped: int
    out_of_order: int
    duplicates_merged: int


def _as_matrix(values: npt.ArrayLike) -> Values:
    matrix = np.asarray(values, dtype=np.float64)
    if matrix.ndim == 1:
        matrix = matrix[:, np.newaxis]
    if matrix.ndim != 2:
        raise ValueError("readings must be a vector or a matrix with one row per timestamp")
    return matrix


def clean(times: npt.ArrayLike, values: npt.ArrayLike) -> tuple[Times, Values, CleanReport]:
    """Drop non-finite readings, sort by time and merge readings that share a timestamp.

    Readings with the same timestamp are replaced by their mean. ``out_of_order`` counts the
    places where the input's time went backwards.
    """
    t = np.asarray(times, dtype=np.int64)
    x = _as_matrix(values)
    if t.ndim != 1 or t.shape[0] != x.shape[0]:
        raise ValueError("need one timestamp per row of readings")
    out_of_order = int(np.count_nonzero(np.diff(t) < 0)) if t.size > 1 else 0
    finite = np.isfinite(x).all(axis=1)
    t, x = t[finite], x[finite]
    order = np.argsort(t, kind="stable")
    t, x = t[order], x[order]
    unique_t, first, counts = np.unique(t, return_index=True, return_counts=True)
    if unique_t.size == t.size:
        merged = x
    else:
        sums = np.add.reduceat(x, first, axis=0)
        merged = sums / counts[:, np.newaxis]
    report = CleanReport(
        readings_in=int(np.asarray(times).shape[0]),
        readings_out=int(unique_t.size),
        non_finite_dropped=int(np.count_nonzero(~finite)),
        out_of_order=out_of_order,
        duplicates_merged=int(t.size - unique_t.size),
    )
    return unique_t.astype(np.int64), merged.astype(np.float64), report


def grid(start_ns: int, end_ns: int, period_ns: int = COMMON_PERIOD_NS) -> Times:
    """Absolute grid points: every multiple of ``period_ns`` from ``start_ns`` to ``end_ns``."""
    if period_ns <= 0:
        raise ValueError("period_ns must be positive")
    first = -(-start_ns // period_ns) * period_ns  # ceiling division
    last = (end_ns // period_ns) * period_ns
    if last < first:
        return np.empty(0, dtype=np.int64)
    return np.arange(first, last + 1, period_ns, dtype=np.int64)


def resample(
    times: Times,
    values: Values,
    *,
    period_ns: int = COMMON_PERIOD_NS,
    policy: GapPolicy | None = None,
    start_ns: int | None = None,
    end_ns: int | None = None,
) -> tuple[Times, Values]:
    """Readings on the absolute grid; NaN where the neighbours are too far apart or absent.

    ``times`` must be strictly increasing (use :func:`clean` first). A grid point that coincides
    with a reading takes its value exactly.
    """
    policy = policy or GapPolicy()
    t = np.asarray(times, dtype=np.int64)
    x = _as_matrix(values)
    if t.size and np.any(np.diff(t) <= 0):
        raise ValueError("times must be strictly increasing; call clean() first")
    if t.size == 0:
        if start_ns is None or end_ns is None:
            return np.empty(0, dtype=np.int64), np.empty((0, x.shape[1]))
        g = grid(start_ns, end_ns, period_ns)
        return g, np.full((g.size, x.shape[1]), np.nan)
    g = grid(t[0] if start_ns is None else start_ns, t[-1] if end_ns is None else end_ns, period_ns)
    out = np.full((g.size, x.shape[1]), np.nan)
    right = np.searchsorted(t, g, side="left")  # first reading at or after each grid point
    exact = (right < t.size) & (t[np.minimum(right, t.size - 1)] == g)
    out[exact] = x[right[exact]]
    left = right - 1
    between = ~exact & (left >= 0) & (right < t.size)
    if np.any(between):
        lo, hi = left[between], right[between]
        span = t[hi] - t[lo]
        ok = span <= policy.max_interp_gap_ns
        lo, hi, span = lo[ok], hi[ok], span[ok]
        weight = ((g[between][ok] - t[lo]) / span)[:, np.newaxis]
        rows = np.flatnonzero(between)[ok]
        out[rows] = x[lo] + weight * (x[hi] - x[lo])
    return g, out


def coverage(values: Values) -> float:
    """Share of grid points with every channel present."""
    if values.shape[0] == 0:
        return 0.0
    return float(np.count_nonzero(np.isfinite(values).all(axis=1)) / values.shape[0])
