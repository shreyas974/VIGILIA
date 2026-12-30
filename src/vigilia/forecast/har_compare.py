"""Objective 1, movement: the app's model against three neural networks, on WISDM 2019, by person.

    PYTHONPATH=src .venv-train/bin/python -m vigilia.forecast.har_compare --out
    results/evidence/2026-12-30/har_compare.json

Task, the same as the app's (vigilia.forecast.movement): still (sitting, standing), walking
(walking, stairs) or
running (jogging) from 5 s of the phone accelerometer's size, on a 20 Hz grid. The other 13 WISDM
activities are
kept out of training and only used to count false "running".

Models, all trained from scratch in each fold:
- ``logistic``: the app's model, multinomial logistic regression on 17 features (the existing
  baseline)
- ``cnn``: 1D convolutional network on the 100 samples
- ``cnn_lstm``: convolutions, then an LSTM over time
- ``tcn``: temporal convolutional network (dilated causal convolutions with residual blocks)

Split: the committed 5 folds by person (configs/splits, seed in vigilia.data.splits). In each fold
the networks
stop early on 8 of the training people (never the test people). Every person is a test person
exactly once.
WISDM people were used before (movement_v1 was checked on 20 of them), so this is a cross-validated
comparison,
not a new confirmatory test.
"""

from __future__ import annotations

import argparse
import itertools
import json
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn

from vigilia.data.paths import data_root
from vigilia.data.splits import wisdm as wisdm_split
from vigilia.forecast.movement import ACTIVITY_CLASS, CLASSES, features, load_person, windows

SEED = 20261230
OTHER = "FGHIJKLMOPQRS"


def load(root: Path) -> dict[str, dict[str, np.ndarray]]:
    """Per person: activity letter -> windows (n, 100) of acceleration size in g."""
    people = {}
    for person in range(1600, 1651):
        try:
            people[str(person)] = windows(load_person(root, str(person)))
        except FileNotFoundError:
            continue
    return people


def stack(people, who, letters):
    x, y = [], []
    for p in who:
        for a, w in people[p].items():
            if a in letters and len(w):
                x.append(w)
                y.append(np.full(len(w), ACTIVITY_CLASS.get(a, -1)))
    return (np.concatenate(x), np.concatenate(y)) if x else (np.zeros((0, 100)), np.zeros(0, int))


class CNN(nn.Module):
    def __init__(self):
        super().__init__()
        self.net = nn.Sequential(
            nn.Conv1d(1, 32, 7, padding=3),
            nn.BatchNorm1d(32),
            nn.ReLU(),
            nn.MaxPool1d(2),
            nn.Conv1d(32, 64, 5, padding=2),
            nn.BatchNorm1d(64),
            nn.ReLU(),
            nn.MaxPool1d(2),
            nn.Conv1d(64, 64, 3, padding=1),
            nn.BatchNorm1d(64),
            nn.ReLU(),
            nn.AdaptiveAvgPool1d(1),
            nn.Flatten(),
            nn.Dropout(0.3),
            nn.Linear(64, 3),
        )

    def forward(self, x):
        return self.net(x)


class CNNLSTM(nn.Module):
    def __init__(self):
        super().__init__()
        self.conv = nn.Sequential(
            nn.Conv1d(1, 32, 5, padding=2),
            nn.BatchNorm1d(32),
            nn.ReLU(),
            nn.MaxPool1d(2),
            nn.Conv1d(32, 64, 5, padding=2),
            nn.BatchNorm1d(64),
            nn.ReLU(),
            nn.MaxPool1d(2),
        )
        self.lstm = nn.LSTM(64, 64, batch_first=True)
        self.head = nn.Sequential(nn.Dropout(0.3), nn.Linear(64, 3))

    def forward(self, x):
        h, _ = self.lstm(self.conv(x).transpose(1, 2))
        return self.head(h[:, -1])


class Block(nn.Module):
    def __init__(self, cin, cout, dilation):
        super().__init__()
        self.pad = (3 - 1) * dilation
        self.c1 = nn.Conv1d(cin, cout, 3, dilation=dilation)
        self.c2 = nn.Conv1d(cout, cout, 3, dilation=dilation)
        self.skip = nn.Conv1d(cin, cout, 1) if cin != cout else nn.Identity()
        self.drop = nn.Dropout(0.1)

    def forward(self, x):
        h = torch.relu(self.c1(nn.functional.pad(x, (self.pad, 0))))
        h = self.drop(torch.relu(self.c2(nn.functional.pad(h, (self.pad, 0)))))
        return torch.relu(h + self.skip(x))


class TCN(nn.Module):
    def __init__(self):
        super().__init__()
        self.blocks = nn.Sequential(
            *[Block(1 if i == 0 else 48, 48, 2**i) for i in range(5)]
        )  # receptive field 125 samples
        self.head = nn.Linear(48, 3)

    def forward(self, x):
        return self.head(self.blocks(x)[:, :, -1])


NETS = {"cnn": CNN, "cnn_lstm": CNNLSTM, "tcn": TCN}


def train_net(kind, xtr, ytr, xva, yva, device):
    torch.manual_seed(SEED)
    model = NETS[kind]().to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-3)
    weights = torch.tensor(
        len(ytr) / (3 * np.bincount(ytr, minlength=3).clip(1)), dtype=torch.float32, device=device
    )
    loss_fn = nn.CrossEntropyLoss(weight=weights)
    xt, yt = torch.tensor(xtr[:, None], dtype=torch.float32), torch.tensor(ytr)
    rng = np.random.default_rng(SEED)
    best, best_state, bad, curve = -1.0, None, 0, []
    for epoch in range(60):
        model.train()
        order = rng.permutation(len(yt))
        total = 0.0
        for i in range(0, len(order), 256):
            idx = order[i : i + 256]
            xb, yb = xt[idx].to(device), yt[idx].to(device)
            xb = xb * (
                1 + 0.05 * torch.randn(len(idx), 1, 1, device=device)
            )  # small gain change: phones differ
            opt.zero_grad()
            loss = loss_fn(model(xb), yb)
            loss.backward()
            opt.step()
            total += loss.item() * len(idx)
        f1 = macro_f1(yva, predict(model, xva, device).argmax(1))
        curve.append({"epoch": epoch + 1, "train_loss": total / len(yt), "validation_macro_f1": f1})
        if f1 > best + 1e-4:
            best, bad = f1, 0
            best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}
        else:
            bad += 1
            if bad >= 8:
                break
    model.load_state_dict(best_state)
    return model, curve


@torch.no_grad()
def predict(model, x, device):
    model.eval()
    out = [
        torch.softmax(
            model(torch.tensor(x[i : i + 2048, None], dtype=torch.float32, device=device)), 1
        )
        .cpu()
        .numpy()
        for i in range(0, len(x), 2048)
    ]
    return np.concatenate(out) if out else np.zeros((0, 3))


def train_logistic(xtr, ytr):
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    return make_pipeline(
        StandardScaler(), LogisticRegression(max_iter=2000, C=1.0, class_weight="balanced")
    ).fit(features(xtr), ytr)


def macro_f1(y, p):
    f = []
    for c in range(3):
        tp, fp, fn = (
            np.sum((p == c) & (y == c)),
            np.sum((p == c) & (y != c)),
            np.sum((p != c) & (y == c)),
        )
        f.append(2 * tp / max(2 * tp + fp + fn, 1))
    return float(np.mean(f))


def report(y, prob, other_prob):
    p = prob.argmax(1)
    per = {}
    for c, name in enumerate(CLASSES):
        tp, fp, fn = (
            np.sum((p == c) & (y == c)),
            np.sum((p == c) & (y != c)),
            np.sum((p != c) & (y == c)),
        )
        per[name] = {
            "precision": tp / max(tp + fp, 1),
            "recall": tp / max(tp + fn, 1),
            "f1": 2 * tp / max(2 * tp + fp + fn, 1),
            "windows": int(np.sum(y == c)),
        }
    conf = prob.max(1)
    bins = np.linspace(0, 1, 11)
    ece = sum(
        abs(np.mean(p[m] == y[m]) - conf[m].mean()) * m.mean()
        for lo, hi in itertools.pairwise(bins)
        if (m := (conf > lo) & (conf <= hi)).any()
    )
    return {
        "macro_f1": macro_f1(y, p),
        "accuracy": float(np.mean(p == y)),
        "per_class": per,
        "confusion": [[int(np.sum((y == a) & (p == b))) for b in range(3)] for a in range(3)],
        "ece": float(ece),
        "other_activities_called_running": float(np.mean(other_prob.argmax(1) == 2))
        if len(other_prob)
        else None,
        "running_false_alarm_rate": per["running"]["precision"]
        and float(np.sum((p == 2) & (y != 2)) / max(np.sum(y != 2), 1)),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    device = "cuda" if torch.cuda.is_available() else "cpu"
    people = load(data_root())
    folds = wisdm_split(data_root())["folds"]
    kinds = ["logistic", *NETS]
    pooled = {k: {"y": [], "prob": [], "other": []} for k in kinds}
    curves = {k: [] for k in NETS}
    params = {}
    started = time.time()
    for fold in folds:
        test = [p for p in fold["test"] if p in people]
        train_all = [p for p in people if p not in test]
        rng = np.random.default_rng(SEED + fold["fold"])
        val = list(rng.choice(train_all, 8, replace=False))
        train = [p for p in train_all if p not in val]
        xtr, ytr = stack(people, train, ACTIVITY_CLASS)
        xva, yva = stack(people, val, ACTIVITY_CLASS)
        xte, yte = stack(people, test, ACTIVITY_CLASS)
        xot, _ = stack(people, test, OTHER)
        lr = train_logistic(np.concatenate([xtr, xva]), np.concatenate([ytr, yva]))
        pooled["logistic"]["y"].append(yte)
        pooled["logistic"]["prob"].append(lr.predict_proba(features(xte)))
        pooled["logistic"]["other"].append(lr.predict_proba(features(xot)))
        for kind in NETS:
            model, curve = train_net(kind, xtr, ytr, xva, yva, device)
            curves[kind].append({"fold": fold["fold"], "curve": curve})
            params[kind] = sum(p.numel() for p in model.parameters())
            pooled[kind]["y"].append(yte)
            pooled[kind]["prob"].append(predict(model, xte, device))
            pooled[kind]["other"].append(predict(model, xot, device))
        print("fold", fold["fold"], "done", round(time.time() - started), "s", flush=True)
    result = {
        "dataset": "WISDM 2019 phone accelerometer (UCI, CC-BY-4.0)",
        "people": len(people),
        "split": "5 folds by person (vigilia.data.splits.wisdm)",
        "task": "still / walking / running from 5 s of acceleration size",
        "status": "cross-validated by person; WISDM people were used before, not a confirmatory "
        "test",
        "models": {},
        "curves": curves,
        "parameters": params | {"logistic": 3 * 18},
    }
    for k in kinds:
        y, prob, other = (np.concatenate(pooled[k][n]) for n in ("y", "prob", "other"))
        result["models"][k] = report(y, prob, other)
        result["models"][k]["test_windows"] = len(y)
        # time per 5 s window on the CPU, one window at a time as on a phone
        if k in NETS:
            cpu = NETS[k]()
            cpu.eval()
            x = torch.zeros(1, 1, 100)
            with torch.no_grad():
                for _ in range(20):
                    cpu(x)
                t = time.perf_counter()
                for _ in range(200):
                    cpu(x)
            result["models"][k]["cpu_ms_per_window"] = (time.perf_counter() - t) / 200 * 1000
        print(
            k,
            {m: round(v, 4) for m, v in result["models"][k].items() if isinstance(v, float)},
            flush=True,
        )
    Path(args.out).write_text(json.dumps(result, indent=1, default=float) + "\n")


if __name__ == "__main__":
    main()
