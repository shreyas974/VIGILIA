"""Sliding windows over readings on a common grid, and how much of each window is present.

Windows end at absolute multiples of their hop, so windows of different streams line up. A
window covers ``[end - length, end)``. Its coverage is the share of its expected grid points that
are present in every channel; windows below the minimum coverage are marked unusable rather than
dropped, so callers can report how much data was lost.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from vigilia.temporal.align import COMMON_PERIOD_NS, NS_PER_S, Times, Values, _as_matrix


@dataclass(frozen=True)
class WindowSpec:
    """Length, hop and minimum coverage of one family of windows."""

    length_ns: int
    hop_ns: int
    min_coverage: float = 0.8

    def __post_init__(self) -> None:
        if self.length_ns <= 0 or self.hop_ns <= 0:
            raise ValueError("length and hop must be positive")
        if not 0.0 <= self.min_coverage <= 1.0:
            raise ValueError("min_coverage must be between 0 and 1")


# The plan's three window lengths. Hops of 5 s match the engine's update interval
# (protocol v1, section 11); the 2 s window hops every second to catch short events.
DEFAULT_WINDOWS: dict[str, WindowSpec] = {
    "2s": WindowSpec(length_ns=2 * NS_PER_S, hop_ns=1 * NS_PER_S),
    "10s": WindowSpec(length_ns=10 * NS_PER_S, hop_ns=5 * NS_PER_S),
    "60s": WindowSpec(length_ns=60 * NS_PER_S, hop_ns=5 * NS_PER_S),
}


@dataclass(frozen=True)
class Window:
    """One window: where it ends, which grid rows it holds, and its coverage."""

    end_ns: int
    start_row: int
    stop_row: int
    coverage: float
    usable: bool


def windows(
    grid_times: Times,
    values: Values,
    spec: WindowSpec,
    *,
    period_ns: int = COMMON_PERIOD_NS,
) -> list[Window]:
    """Every window that lies wholly inside the grid's span."""
    t = np.asarray(grid_times, dtype=np.int64)
    x = _as_matrix(values)
    if t.size == 0:
        return []
    present = np.isfinite(x).all(axis=1)
    expected = spec.length_ns // period_ns
    first_end = -(-(t[0] + spec.length_ns) // spec.hop_ns) * spec.hop_ns
    last_end = ((t[-1] + period_ns) // spec.hop_ns) * spec.hop_ns
    result = []
    for end in range(int(first_end), int(last_end) + 1, spec.hop_ns):
        start_row = int(np.searchsorted(t, end - spec.length_ns, side="left"))
        stop_row = int(np.searchsorted(t, end, side="left"))
        share = float(np.count_nonzero(present[start_row:stop_row]) / expected) if expected else 0.0
        result.append(
            Window(
                end_ns=end,
                start_row=start_row,
                stop_row=stop_row,
                coverage=share,
                usable=share >= spec.min_coverage,
            )
        )
    return result
