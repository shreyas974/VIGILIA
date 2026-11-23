"""Planar geometry for one city: a local equirectangular projection in metres.

Within a 60 km city the projection's distance error is far below GPS noise, and it makes distances
to road segments simple vector arithmetic.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import numpy.typing as npt

EARTH_RADIUS_M = 6_371_008.8
Array = npt.NDArray[np.float64]


@dataclass(frozen=True)
class Projection:
    """x (east) and y (north) in metres from a reference point."""

    lat0: float
    lon0: float

    def forward(self, lat: npt.ArrayLike, lon: npt.ArrayLike) -> tuple[Array, Array]:
        """Latitude and longitude in degrees to x, y in metres."""
        k = np.pi / 180 * EARTH_RADIUS_M
        x = (np.asarray(lon, dtype=np.float64) - self.lon0) * k * np.cos(np.radians(self.lat0))
        y = (np.asarray(lat, dtype=np.float64) - self.lat0) * k
        return x, y


BEIJING = Projection(lat0=39.93, lon0=116.425)  # centre of the BBBike Beijing extract


def point_segment(
    px: Array, py: Array, ax: Array, ay: Array, bx: Array, by: Array
) -> tuple[Array, Array]:
    """Distance from points to segments, and the position of the closest point along each
    segment as a fraction from a (0) to b (1). All arrays broadcast."""
    dx, dy = bx - ax, by - ay
    length2 = dx * dx + dy * dy
    with np.errstate(invalid="ignore", divide="ignore"):
        t = np.where(length2 > 0, ((px - ax) * dx + (py - ay) * dy) / length2, 0.0)
    t = np.clip(t, 0.0, 1.0)
    cx, cy = ax + t * dx, ay + t * dy
    return np.hypot(px - cx, py - cy), t
