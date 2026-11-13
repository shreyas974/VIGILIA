"""Standardisation fitted on training data only.

:meth:`StandardScaler.fit` refuses any split other than ``"train"``, so a scaler can never learn
from tuning or test data (protocol v1: settings are fitted on training data only). A fitted scaler
is saved as JSON so the phone port applies exactly the same numbers.
"""

from __future__ import annotations

import json
import warnings
from dataclasses import asdict, dataclass

import numpy as np

from vigilia.temporal.align import Values, _as_matrix

# A thousand machine epsilons relative to the channel's size.
NOISE_EPS = 1e3 * float(np.finfo(np.float64).eps)


@dataclass(frozen=True)
class StandardScaler:
    """Per-channel mean and scale, and what they were fitted on."""

    mean: tuple[float, ...]
    scale: tuple[float, ...]
    rows: int
    fitted_on: str

    @classmethod
    def fit(cls, values: Values, *, split: str, fitted_on: str) -> StandardScaler:
        """Fit on training rows; missing points are ignored per channel.

        A channel with no spread (none beyond floating-point noise for its size), or with no
        readings, gets scale 1 so that transforming it is safe.
        """
        if split != "train":
            raise ValueError(f"scalers are fitted on training data only, not {split!r}")
        x = _as_matrix(values)
        if x.shape[0] == 0:
            raise ValueError("cannot fit a scaler on no rows")
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)  # all-missing channels give NaN
            mean = np.nanmean(x, axis=0)
            std = np.nanstd(x, axis=0)
        mean = np.where(np.isfinite(mean), mean, 0.0)
        # Spread below floating-point noise for the channel's size is no spread: dividing by it
        # would turn rounding error into large values.
        noise = NOISE_EPS * np.maximum(1.0, np.abs(mean))
        scale = np.where(np.isfinite(std) & (std > noise), std, 1.0)
        return cls(
            mean=tuple(float(m) for m in mean),
            scale=tuple(float(s) for s in scale),
            rows=int(x.shape[0]),
            fitted_on=fitted_on,
        )

    def transform(self, values: Values) -> Values:
        """Standardise readings with the fitted numbers; missing points stay missing."""
        x = _as_matrix(values)
        if x.shape[1] != len(self.mean):
            raise ValueError(f"expected {len(self.mean)} channels, got {x.shape[1]}")
        return np.asarray((x - np.asarray(self.mean)) / np.asarray(self.scale), dtype=np.float64)

    def to_json(self) -> str:
        """JSON for storage and for the phone port."""
        return json.dumps(asdict(self), indent=2) + "\n"

    @classmethod
    def from_json(cls, text: str) -> StandardScaler:
        """Read a scaler saved with :meth:`to_json`."""
        data = json.loads(text)
        return cls(
            mean=tuple(float(v) for v in data["mean"]),
            scale=tuple(float(v) for v in data["scale"]),
            rows=int(data["rows"]),
            fitted_on=str(data["fitted_on"]),
        )
