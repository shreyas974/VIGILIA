"""Median and Hampel filters for readings on a common grid, ignoring missing points.

Both use a centred window of odd length; near the ends the window holds only the points that
exist. Missing points (NaN) are ignored in the window and stay missing in the output.
"""

from __future__ import annotations

import warnings

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

from vigilia.temporal.align import Values, _as_matrix

# Scales the median absolute deviation to a standard deviation for normally distributed data.
MAD_TO_SIGMA = 1.4826


def _windows(values: Values, length: int) -> Values:
    if length < 1 or length % 2 == 0:
        raise ValueError("window length must be a positive odd number")
    half = length // 2
    padded = np.pad(values, ((half, half), (0, 0)), constant_values=np.nan)
    return sliding_window_view(padded, length, axis=0)  # shape: rows, channels, window


def _nanmedian(stack: Values) -> Values:
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # all-NaN windows give NaN, as intended
        return np.asarray(np.nanmedian(stack, axis=-1), dtype=np.float64)


def median_filter(values: Values, length: int) -> Values:
    """Running median over a centred window of ``length`` points."""
    x = _as_matrix(values)
    out = _nanmedian(_windows(x, length))
    out[np.isnan(x)] = np.nan
    return out


def hampel(values: Values, length: int, n_sigmas: float = 3.0) -> tuple[Values, np.ndarray]:
    """Replace outliers with the window median; return the result and a mask of replaced points.

    A point is an outlier when it is more than ``n_sigmas`` robust standard deviations
    (1.4826 times the window's median absolute deviation) from the window median.
    """
    if n_sigmas <= 0:
        raise ValueError("n_sigmas must be positive")
    x = _as_matrix(values)
    stack = _windows(x, length)
    median = _nanmedian(stack)
    mad = _nanmedian(np.abs(stack - median[..., np.newaxis]))
    with np.errstate(invalid="ignore"):
        outlier = np.abs(x - median) > n_sigmas * MAD_TO_SIGMA * mad
    outlier &= np.isfinite(x)
    return np.where(outlier, median, x), outlier
