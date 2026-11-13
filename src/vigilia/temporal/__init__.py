"""Temporal processing (module M03): clean, align, filter, window and scale sensor streams.

Every sensor expert depends on this module. It never invents readings: gaps longer than the gap
policy stay missing, and every window reports how much of it is present.
"""

from vigilia.temporal.align import (
    COMMON_PERIOD_NS,
    MAX_INTERP_GAP_NS,
    NS_PER_S,
    CleanReport,
    GapPolicy,
    clean,
    coverage,
    grid,
    resample,
)
from vigilia.temporal.filters import hampel, median_filter
from vigilia.temporal.scaling import StandardScaler
from vigilia.temporal.windows import DEFAULT_WINDOWS, Window, WindowSpec, windows

__all__ = [
    "COMMON_PERIOD_NS",
    "DEFAULT_WINDOWS",
    "MAX_INTERP_GAP_NS",
    "NS_PER_S",
    "CleanReport",
    "GapPolicy",
    "StandardScaler",
    "Window",
    "WindowSpec",
    "clean",
    "coverage",
    "grid",
    "hampel",
    "median_filter",
    "resample",
    "windows",
]
