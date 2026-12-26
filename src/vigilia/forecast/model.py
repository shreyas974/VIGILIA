"""The early forecast: how much more likely than on a quiet walk a critical moment is, now or
within the next minutes, from five signals and how long each has lasted.

Every signal is turned into numbers between 0 and a cap, 0 meaning "nothing unusual". Each is
remembered at several speeds: an exponential average over 15 seconds, one minute and four
minutes. The forecast for a horizon is a weighted sum of these memories on the log-odds scale, so
that

- every weight is at least zero: a stronger sign never lowers the forecast;
- the share of each signal can be shown to the person;
- a signal that is not available adds exactly zero and widens the band.

Surroundings change the starting point only: darkness by the ratio measured in
:mod:`vigilia.forecast.surroundings`, never by more than the engine's cap for places. Rain is shown
to the person but not counted.

The weights are fitted by logistic regression on staged walks (:mod:`vigilia.forecast.walks`).
``web/src/forecast/model.js`` is the same model in the browser and must match within 1e-9.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

import numpy as np
import numpy.typing as npt

from vigilia.forecast.walks import STANDING, VEHICLE, Walk
from vigilia.replay.simulate import STEP_S

Array = npt.NDArray[np.float64]

HORIZONS_S = (60, 300, 600)
ASK_HORIZON = 1  # the question is decided on the 5-minute forecast
SIGNALS = ("sound", "movement", "location", "route")
MEMORY_S = (15.0, 60.0, 240.0)
SOUND_CAP, ROUTE_CAP = 5.0, 2.0
STOP_AFTER = 12  # standing for a minute
STEADY_SD = 0.5  # spread of the forecast with every signal present, as in the engine
#: The numbers made from the signals: which signal each belongs to.
INPUTS: tuple[tuple[str, str], ...] = (
    ("sound", "sound"),
    ("hurry", "movement"),
    ("stop", "location"),
    ("vehicle", "location"),
    ("route", "route"),
)
#: Every set of signals a walk can have. The microphone is always on; a route needs the location.
SENSOR_SETS: tuple[tuple[str, ...], ...] = (
    ("sound",),
    ("sound", "movement"),
    ("sound", "location"),
    ("sound", "movement", "location"),
    ("sound", "location", "route"),
    ("sound", "movement", "location", "route"),
)
OWNER = np.array([signal for _, signal in INPUTS for _ in MEMORY_S])
KEEP = np.exp(-STEP_S / np.array(MEMORY_S))


def inputs(walk: Walk) -> Array:
    """The five inputs at every step (steps x inputs)."""
    held = np.zeros(walk.steps)
    count = 0
    for i, s in enumerate((walk.speed < STANDING).tolist()):
        count = count + 1 if s else 0
        held[i] = count
    fast = np.clip((walk.speed - VEHICLE) / 3.0, 0.0, 1.0)
    lasting = np.minimum(fast, np.minimum(np.r_[0.0, fast[:-1]], np.r_[0.0, 0.0, fast[:-2]]))
    return np.column_stack(
        [
            np.clip(walk.sound, 0.0, SOUND_CAP),
            np.clip((walk.running - 0.5) * 2.0, 0.0, 1.0),
            (held >= STOP_AFTER).astype(np.float64),
            lasting,
            np.clip(walk.route, 0.0, ROUTE_CAP),
        ]
    )


def remember(state: Array, x: Array) -> Array:
    """One step of the memories: ``state`` is inputs x speeds, ``x`` the inputs of this step."""
    return np.asarray(state * KEEP + x[:, np.newaxis] * (1.0 - KEEP))


def memories(x: Array) -> Array:
    """Every memory at every step (steps x inputs*speeds)."""
    from scipy.signal import lfilter

    out = np.empty((x.shape[0], x.shape[1], KEEP.size))
    for j, keep in enumerate(KEEP):
        out[:, :, j] = lfilter([1.0 - keep], [1.0, -keep], x, axis=0)
    return out.reshape(x.shape[0], -1)


@dataclass(frozen=True)
class ForecastModel:
    """Weights per horizon (rows) and memory column, and the thresholds for asking."""

    weights: tuple[tuple[float, ...], ...]
    hidden: Mapping[str, tuple[float, ...]]  # per signal and horizon: spread its absence may hide
    dark_ratio: float = 1.0
    thresholds: Mapping[str, float] = field(default_factory=dict)  # by available signals

    def masked(self, available: Sequence[str]) -> Array:
        """Weights with the columns of missing signals at zero."""
        on = np.isin(OWNER, list(available))
        return np.asarray(np.array(self.weights) * on)

    def scores(self, m: Array, available: Sequence[str] = SIGNALS, *, dark: bool = False) -> Array:
        """Log-odds above a quiet daytime walk for every step (rows) and horizon (columns).

        A critical moment within ten minutes is at least as likely as one within five. On a quiet
        walk the odds of a horizon grow with its length, which is taken into account here.
        """
        raw = np.atleast_2d(m) @ self.masked(available).T
        base = np.log(np.array(HORIZONS_S) / HORIZONS_S[ASK_HORIZON])
        ordered = np.maximum.accumulate(raw + base, axis=1) - base
        return np.asarray(ordered + (np.log(self.dark_ratio) if dark else 0.0))

    def half_width(self, available: Sequence[str]) -> Array:
        """Half the width of the band at each horizon; losing a signal never narrows it."""
        variance = np.full(len(HORIZONS_S), STEADY_SD**2)
        for signal in SIGNALS:
            if signal not in available:
                variance += np.array(self.hidden[signal]) ** 2
        return np.asarray(np.sqrt(variance))


def set_name(available: Sequence[str]) -> str:
    """A stable name for a set of signals."""
    return "+".join(s for s in SIGNALS if s in available)


def labels(walk: Walk, horizon_s: float) -> tuple[Array, npt.NDArray[np.bool_]]:
    """1 where the critical moment is within the horizon or began in the last minute, and the
    steps that count (what follows is left out)."""
    y = np.zeros(walk.steps)
    used = np.ones(walk.steps, dtype=bool)
    if walk.critical is not None:
        ahead = walk.critical - np.arange(walk.steps)
        y[(ahead <= horizon_s / STEP_S) & (ahead > -12)] = 1.0
        used[ahead <= -12] = False
    return y, used


def fit_weights(x: Array, y: Array, weight: Array, ridge: float = 1e-3) -> Array:
    """Weighted logistic regression with weights at or above zero (the last entry is the base)."""
    from scipy.optimize import minimize

    share = weight / weight.sum()

    def loss(theta: Array) -> tuple[float, Array]:
        w = theta[:-1]
        z = x @ w + theta[-1]
        value = share @ (np.logaddexp(0.0, z) - y * z) + ridge * float(w @ w)
        r = share * (1.0 / (1.0 + np.exp(-np.clip(z, -60, 60))) - y)
        return float(value), np.r_[x.T @ r + 2 * ridge * w, r.sum()]

    start = np.r_[np.full(x.shape[1], 0.1), -2.0]
    bounds = [(0.0, None)] * x.shape[1] + [(None, None)]
    found = minimize(
        loss, start, jac=True, method="L-BFGS-B", bounds=bounds, options={"maxiter": 500}
    )
    return np.asarray(found.x)
