"""The two sequence models for Objective 1 onsets: a GRU and a temporal CNN, over the last minutes of features.

Prepared, **not trained**: they are trained only when ``onset_study.readiness`` says enough real, agreed data exists,
and only with participant-independent folds (``onset_study.participant_folds``). They need PyTorch (in .venv-train).
Each takes the features of the last ``steps`` ticks (onset_study.FEATURES, missing readings set to 0 with the
missing-sensor columns telling the model they were missing) and gives the chance that a sign begins within the horizon.
"""

from __future__ import annotations

from typing import Any

import numpy as np

from vigilia.forecast.onset_study import Journey, features, labels


def sequences(
    journey: Journey, horizon_s: int, steps: int = 24
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(x: ticks x steps x features, y, use). Before the start the sequence is padded with zeros, never the future."""
    f = features(journey)
    f = np.where(np.isfinite(f), f, 0.0)
    padded = np.vstack([np.zeros((steps - 1, f.shape[1])), f])
    x = np.stack([padded[i : i + steps] for i in range(len(f))])
    y, use = labels(journey, horizon_s)
    return x.astype(np.float32), y.astype(np.float32), use


def gru(features_n: int, hidden: int = 32) -> Any:
    import torch

    class Gru(torch.nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.rnn = torch.nn.GRU(features_n, hidden, batch_first=True)
            self.out = torch.nn.Linear(hidden, 1)

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            seen, _ = self.rnn(x)
            return self.out(seen[:, -1]).squeeze(-1)

    return Gru()


def tcn(features_n: int, channels: int = 32, levels: int = 3) -> Any:
    import torch

    class Causal(torch.nn.Module):
        """A convolution that only looks back (padding on the left)."""

        def __init__(self, cin: int, cout: int, dilation: int) -> None:
            super().__init__()
            self.pad = 2 * dilation
            self.conv = torch.nn.Conv1d(cin, cout, 3, dilation=dilation)

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            return torch.relu(self.conv(torch.nn.functional.pad(x, (self.pad, 0))))

    class Tcn(torch.nn.Module):
        def __init__(self) -> None:
            super().__init__()
            sizes = [features_n] + [channels] * levels
            self.blocks = torch.nn.Sequential(
                *(Causal(sizes[i], sizes[i + 1], 2**i) for i in range(levels))
            )
            self.out = torch.nn.Linear(channels, 1)

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            seen = self.blocks(x.transpose(1, 2))
            return self.out(seen[:, :, -1]).squeeze(-1)

    return Tcn()


def fit(net: Any, x: np.ndarray, y: np.ndarray, epochs: int = 20, seed: int = 0) -> Any:
    """Plain training with a weighted loss (signs are rare). The caller has checked readiness."""
    import torch

    torch.manual_seed(seed)
    xs, ys = torch.from_numpy(x), torch.from_numpy(y)
    weight = torch.tensor(float((len(y) - y.sum()) / max(1.0, y.sum())))
    loss = torch.nn.BCEWithLogitsLoss(pos_weight=weight)
    step = torch.optim.Adam(net.parameters(), lr=1e-3)
    for _ in range(epochs):
        for i in torch.randperm(len(xs)).split(256):
            step.zero_grad()
            loss(net(xs[i]), ys[i]).backward()
            step.step()
    return net


def predict(net: Any, x: np.ndarray) -> np.ndarray:
    import torch

    with torch.no_grad():
        return torch.sigmoid(net(torch.from_numpy(x))).numpy()
