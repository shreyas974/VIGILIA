"""Sun elevation, for the darkness feature (no data needed).

Uses the low-order Fourier series for the equation of time and solar declination used in NOAA's
general solar position calculations (accurate to well under a degree, ample for "is it dark").
"""

from __future__ import annotations

import numpy as np
import numpy.typing as npt

CIVIL_TWILIGHT_DEG = -6.0


def elevation_deg(
    utc_seconds: npt.ArrayLike, latitude: npt.ArrayLike, longitude: npt.ArrayLike
) -> npt.NDArray[np.float64]:
    """Sun elevation above the horizon in degrees, for UTC times given as Unix seconds."""
    seconds = np.asarray(utc_seconds, dtype=np.float64)
    lat = np.radians(np.asarray(latitude, dtype=np.float64))
    lon_deg = np.asarray(longitude, dtype=np.float64)
    days = seconds / 86_400.0
    year_start = (
        np.floor((days + 0.5) / 365.2425) * 365.2425
    )  # only the phase within the year matters
    day_of_year = days - year_start
    hour = (seconds % 86_400.0) / 3_600.0
    gamma = 2.0 * np.pi / 365.0 * (day_of_year + (hour - 12.0) / 24.0)
    eq_time = 229.18 * (
        0.000075
        + 0.001868 * np.cos(gamma)
        - 0.032077 * np.sin(gamma)
        - 0.014615 * np.cos(2 * gamma)
        - 0.040849 * np.sin(2 * gamma)
    )
    declination = (
        0.006918
        - 0.399912 * np.cos(gamma)
        + 0.070257 * np.sin(gamma)
        - 0.006758 * np.cos(2 * gamma)
        + 0.000907 * np.sin(2 * gamma)
        - 0.002697 * np.cos(3 * gamma)
        + 0.00148 * np.sin(3 * gamma)
    )
    true_solar_minutes = hour * 60.0 + eq_time + 4.0 * lon_deg
    hour_angle = np.radians(true_solar_minutes / 4.0 - 180.0)
    cos_zenith = np.sin(lat) * np.sin(declination) + np.cos(lat) * np.cos(declination) * np.cos(
        hour_angle
    )
    return np.asarray(
        90.0 - np.degrees(np.arccos(np.clip(cos_zenith, -1.0, 1.0))), dtype=np.float64
    )
