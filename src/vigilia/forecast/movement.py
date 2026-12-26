"""Still, walking or running from a phone's accelerometer.

The live app reads the phone's motion sensor at whatever rate the browser gives, puts it on a
20 Hz grid and looks at 5 seconds at a time, the engine's update interval. Only the size of the
acceleration is used, so it does not matter how the phone lies in a pocket or a hand.

The model is a multinomial logistic regression on 17 numbers per window, small enough to run in
the page and to read by eye. It is fitted on WISDM 2019 phone recordings of three fifths of the
people and checked on the others; the other WISDM activities (kicking, catching, eating) are kept
out of the fit and only used to count false "running".
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.data.paths import dataset_dir

Array = npt.NDArray[np.float64]

RATE_HZ = 20
WINDOW = 100  # 5 seconds
GRAVITY = 9.80665
MAX_GAP_S = 0.5
CLASSES = ("still", "walking", "running")
ACTIVITY_CLASS = {
    "D": 0,
    "E": 0,
    "A": 1,
    "C": 1,
    "B": 2,
}  # sitting, standing, walking, stairs, jogging
LAGS = np.arange(5, 31)  # 0.25 to 1.5 s: the range of step and stride times
QUANTILES = (0.02, 0.10, 0.90, 0.98)
LOW_G, HIGH_G = 0.5, 1.8  # nearly weightless between running steps; a hard landing
#: Bands of the spectrum as multiples of 0.2 Hz: strides, walking steps, running steps, higher.
BANDS = ((3, 8), (8, 12), (12, 17), (17, 30), (30, 50))
FEATURES = (
    "log_sd",
    "log_step_change",
    "peak",
    "dip",
    "rhythm",
    "period_s",
    "g_02",
    "g_10",
    "g_90",
    "g_98",
    "share_low",
    "share_high",
    "band_stride",
    "band_walk",
    "band_run",
    "band_high",
    "band_higher",
)
RAW = Path(
    "wisdm_smartphone_and_smartwatch_activity_and_biometrics_dataset/wisdm-dataset/wisdm-dataset"
) / Path("raw/phone/accel")


def load_person(root: Path, person: str) -> pl.DataFrame:
    """One person's phone accelerometer: activity letter, seconds, size of acceleration in g."""
    path = dataset_dir("interim", "wisdm_2019", root=root) / RAW / f"data_{person}_accel_phone.txt"
    raw = pl.read_csv(
        path,
        has_header=False,
        new_columns=["person", "activity", "ns", "x", "y", "z"],
        schema_overrides={"person": pl.String, "ns": pl.Int64, "z": pl.String},
        truncate_ragged_lines=True,
    ).with_columns(pl.col("z").str.strip_chars_end(";").cast(pl.Float64, strict=False))
    size = (pl.col("x") ** 2 + pl.col("y") ** 2 + pl.col("z") ** 2).sqrt() / GRAVITY
    return raw.select("activity", "ns", size.alias("g")).drop_nulls()


def windows(frame: pl.DataFrame) -> dict[str, Array]:
    """Consecutive 5-second windows on a 20 Hz grid, per activity, without gaps over 0.5 s."""
    out: dict[str, Array] = {}
    for (activity,), part in frame.group_by("activity", maintain_order=True):
        part = part.unique("ns").sort("ns")
        t = (part["ns"].to_numpy() - part["ns"][0]) / 1e9
        g = part["g"].to_numpy()
        if t.size < WINDOW:
            continue
        grid = np.arange(0.0, t[-1], 1.0 / RATE_HZ)
        right = np.clip(np.searchsorted(t, grid), 1, t.size - 1)
        usable = (t[right] - t[right - 1]) <= MAX_GAP_S
        values = np.where(usable, np.interp(grid, t, g), np.nan)
        count = values.size // WINDOW
        block = values[: count * WINDOW].reshape(count, WINDOW)
        out[str(activity)] = block[np.isfinite(block).all(axis=1)]
    return out


def features(g: Array) -> Array:
    """The numbers of :data:`FEATURES` for each window (rows) of acceleration sizes in g."""
    g = np.atleast_2d(g)
    centred = g - g.mean(axis=1, keepdims=True)
    power = (centred**2).sum(axis=1)
    sd = np.sqrt(power / g.shape[1])
    change = np.abs(np.diff(g, axis=1)).mean(axis=1)
    rhythm = np.zeros((g.shape[0], LAGS.size))
    for i, lag in enumerate(LAGS):
        overlap = (centred[:, :-lag] * centred[:, lag:]).sum(axis=1)
        rhythm[:, i] = overlap / np.maximum(power, 1e-9) * g.shape[1] / (g.shape[1] - lag)
    best = rhythm.argmax(axis=1)
    strength = np.clip(rhythm[np.arange(g.shape[0]), best], 0.0, 1.0)
    moving = sd > 0.02  # below this the rhythm is sensor noise
    spectrum = np.abs(np.fft.rfft(centred, axis=1)) ** 2
    total = spectrum.sum(axis=1) + 1e-9
    return np.column_stack(
        [
            np.log(0.01 + sd),
            np.log(0.01 + change),
            centred.max(axis=1),
            -centred.min(axis=1),
            np.where(moving, strength, 0.0),
            np.where(moving, LAGS[best] / RATE_HZ, 0.0),
            *np.quantile(g, QUANTILES, axis=1),
            (g < LOW_G).mean(axis=1),
            (g > HIGH_G).mean(axis=1),
            *(spectrum[:, a:b].sum(axis=1) / total for a, b in BANDS),
        ]
    )


@dataclass(frozen=True)
class MovementModel:
    """Softmax of standardised features."""

    mean: tuple[float, ...]
    scale: tuple[float, ...]
    coef: tuple[tuple[float, ...], ...]  # one row per class
    intercept: tuple[float, ...]

    @classmethod
    def fit(cls, x: Array, y: npt.NDArray[np.int64]) -> MovementModel:
        """Multinomial logistic regression with classes weighted equally."""
        from sklearn.linear_model import LogisticRegression

        mean, scale = x.mean(axis=0), x.std(axis=0)
        model = LogisticRegression(C=1.0, class_weight="balanced", max_iter=2000)
        model.fit((x - mean) / scale, y)
        return cls(
            tuple(mean.tolist()),
            tuple(scale.tolist()),
            tuple(tuple(row) for row in model.coef_.tolist()),
            tuple(model.intercept_.tolist()),
        )

    def probabilities(self, x: Array) -> Array:
        """P(still), P(walking), P(running) for each row of features."""
        z = (np.atleast_2d(x) - np.array(self.mean)) / np.array(self.scale)
        logits = z @ np.array(self.coef).T + np.array(self.intercept)
        logits -= logits.max(axis=1, keepdims=True)
        p = np.exp(logits)
        return np.asarray(p / p.sum(axis=1, keepdims=True))
