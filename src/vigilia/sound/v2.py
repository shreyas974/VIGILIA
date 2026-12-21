"""Sound expert v2 (exploratory): an improved head on the same YAMNet frame embeddings.

v1 (``vigilia.sound.run``) is frozen and was tested once on the FSD50K evaluation split; nothing
here touches that split or the TAU evaluation list, and v2 has no confirmatory result. v2 changes
only the head and its training:

- a wider hidden layer (512) with dropout 0.3, three independently seeded heads averaged (an
  ensemble), and positive clips weighted by sqrt(negatives / positives);
- early stopping on an inner split of the development "train" clips (10%, stratified, seeded),
  instead of a fixed number of epochs; the development "val" clips are used only to calibrate and
  to compare v2 with v1, as for v1;
- the same linear-softmax pooling, 3-frame smoothing, Platt calibration and 1-false-alarm-per-hour
  operating point on TAU development recordings as v1.

Usage::

    python -m vigilia.sound.v2 develop
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import io
import json
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.evaluation import binary
from vigilia.sound import fsd50k, tau
from vigilia.sound.embed import load_store
from vigilia.sound.head import EPS, HeadWeights, calibrate, pool, smooth
from vigilia.sound.run import (
    CARD as V1_CARD,
)
from vigilia.sound.run import (
    DEV_EMBEDDINGS,
    _aligned,
    _tau_store,
    scored_targets,
    subset,
    yamnet_score,
)

CARD = Path("docs") / "models" / "sound_v2.json"
HEADS_FILE = Path("models") / "sound_heads_v2.npz"
SEEDS = (20_261_209, 20_261_210, 20_261_211)
HIDDEN = 512
DROPOUT = 0.3
MAX_EPOCHS = 30
PATIENCE = 4
BATCH_CLIPS = 64
LEARNING_RATE = 1e-3
INNER_SHARE = 0.10
Array = npt.NDArray[np.float64]


@dataclass
class Ensemble:
    """Several two-layer heads whose frame logits are averaged."""

    heads: list[HeadWeights]

    def frame_logits(self, embeddings: npt.NDArray[np.float16]) -> Array:
        return np.mean([h.frame_logits(embeddings) for h in self.heads], axis=0)

    def save(self, path: Path) -> str:
        arrays: dict[str, np.ndarray] = {}
        for i, h in enumerate(self.heads):
            arrays |= {f"w1_{i}": h.w1, f"b1_{i}": h.b1, f"w2_{i}": h.w2, f"b2_{i}": h.b2}
        buffer = io.BytesIO()
        np.savez(buffer, allow_pickle=False, **arrays)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(buffer.getvalue())
        return hashlib.sha256(buffer.getvalue()).hexdigest()

    @classmethod
    def load(cls, path: Path, sha256: str) -> Ensemble:
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != sha256:
            raise RuntimeError(f"{path} changed since it was saved")
        arrays = np.load(io.BytesIO(data))
        count = len([k for k in arrays.files if k.startswith("w1_")])
        return cls(
            [
                HeadWeights(
                    arrays[f"w1_{i}"], arrays[f"b1_{i}"], arrays[f"w2_{i}"], arrays[f"b2_{i}"]
                )
                for i in range(count)
            ]
        )


def score(
    model: Ensemble, embeddings: npt.NDArray[np.float16], offset: npt.NDArray[np.int64]
) -> tuple[Array, Array]:
    """Smoothed frame logits and pooled clip probabilities (as v1's ``head.score``)."""
    smoothed = smooth(model.frame_logits(embeddings), offset)
    return smoothed, pool(smoothed, offset)


def inner_split(
    y: Array, seed: int = SEEDS[0]
) -> tuple[npt.NDArray[np.int64], npt.NDArray[np.int64]]:
    """Indices of the fitting and early-stopping clips, stratified by the target label."""
    rng = np.random.default_rng(seed)
    hold = []
    for value in (0.0, 1.0):
        members = np.flatnonzero(y == value)
        hold.append(
            rng.choice(members, size=max(1, round(INNER_SHARE * members.size)), replace=False)
        )
    held = np.sort(np.concatenate(hold))
    fit = np.setdiff1d(np.arange(y.size), held)
    return fit, held


def train_head(
    embeddings: npt.NDArray[np.float16],
    offset: npt.NDArray[np.int64],
    y: Array,
    stop_embeddings: npt.NDArray[np.float16],
    stop_offset: npt.NDArray[np.int64],
    y_stop: Array,
    seed: int,
    *,
    log: bool = True,
) -> tuple[HeadWeights, dict[str, Any]]:
    """One head: weighted pooled BCE with dropout, early stopping on the held-back clips."""
    import tensorflow as tf

    tf.keras.utils.set_random_seed(seed)
    dense1 = tf.keras.layers.Dense(HIDDEN, activation="relu")
    drop = tf.keras.layers.Dropout(DROPOUT, seed=seed)
    dense2 = tf.keras.layers.Dense(1)
    dense1.build((None, embeddings.shape[1]))
    dense2.build((None, HIDDEN))
    variables = [*dense1.trainable_variables, *dense2.trainable_variables]
    optimizer = tf.keras.optimizers.Adam(LEARNING_RATE)
    rng = np.random.default_rng(seed)
    lengths = np.diff(offset)
    positives = float(y.sum())
    pos_weight = float(np.sqrt((y.size - positives) / max(positives, 1.0)))

    def batch(clips: npt.NDArray[np.int64]) -> tuple[Any, Any, Any]:
        longest = int(lengths[clips].max())
        x = np.zeros((clips.size, longest, embeddings.shape[1]), dtype=np.float32)
        mask = np.zeros((clips.size, longest), dtype=np.float32)
        for j, c in enumerate(clips):
            n = int(lengths[c])
            x[j, :n] = embeddings[offset[c] : offset[c] + n]
            mask[j, :n] = 1.0
        return tf.constant(x), tf.constant(mask), tf.constant(y[clips].astype(np.float32))

    @tf.function(reduce_retracing=True)  # type: ignore[untyped-decorator]
    def update(x: Any, mask: Any, target: Any) -> Any:
        with tf.GradientTape() as tape:
            z = tf.squeeze(dense2(drop(dense1(x), training=True)), -1)
            p = tf.sigmoid(z) * mask
            clip_p = tf.reduce_sum(p * p, 1) / tf.maximum(tf.reduce_sum(p, 1), EPS)
            clip_p = tf.clip_by_value(clip_p, EPS, 1 - EPS)
            weight = 1.0 + (pos_weight - 1.0) * target
            loss = -tf.reduce_mean(
                weight * (target * tf.math.log(clip_p) + (1 - target) * tf.math.log(1 - clip_p))
            )
        gradients = tape.gradient(loss, variables)
        optimizer.apply_gradients(zip(gradients, variables, strict=True))
        return loss

    def weights() -> HeadWeights:
        w1, b1 = (v.numpy() for v in dense1.trainable_variables)
        w2, b2 = (v.numpy() for v in dense2.trainable_variables)
        return HeadWeights(w1=w1, b1=b1, w2=w2, b2=b2)

    best, best_auprc, best_epoch, waited, history = None, -1.0, 0, 0, []
    for epoch in range(1, MAX_EPOCHS + 1):
        order = rng.permutation(lengths.size)
        losses = [
            float(update(*batch(order[i : i + BATCH_CLIPS])))
            for i in range(0, order.size, BATCH_CLIPS)
        ]
        current = weights()
        _, pooled = score(Ensemble([current]), stop_embeddings, stop_offset)
        auprc = binary.average_precision(y_stop, pooled)
        history.append({"epoch": epoch, "loss": float(np.mean(losses)), "inner_auprc": auprc})
        if log:
            print(
                f"seed {seed} epoch {epoch}: loss {np.mean(losses):.4f}, inner AUPRC {auprc:.4f}",
                flush=True,
            )
        if auprc > best_auprc + 1e-4:
            best, best_auprc, best_epoch, waited = current, auprc, epoch, 0
        else:
            waited += 1
            if waited >= PATIENCE:
                break
    if best is None:
        raise RuntimeError("training produced no head")
    return best, {
        "seed": seed,
        "best_epoch": best_epoch,
        "inner_auprc": best_auprc,
        "history": history,
    }


def develop(root: Path, repo: Path) -> dict[str, Any]:
    """Train v2 on development data, compare with v1 on validation clips, set its threshold."""
    folder = dataset_dir("processed", fsd50k.DATASET_ID, root=root)
    store = load_store(
        folder / DEV_EMBEDDINGS
    )  # development clips only; never the evaluation split
    index, labels = _aligned(store, fsd50k.development_labels(root))
    y_all = labels["target"].cast(pl.Float64).to_numpy()
    is_train = (labels["split"] == "train").to_numpy()
    train_clips, val_clips = index[is_train], index[~is_train]
    y_train, y_val = y_all[is_train], y_all[~is_train]
    fit, held = inner_split(y_train)
    fit_e, fit_o = subset(store, train_clips[fit])
    held_e, held_o = subset(store, train_clips[held])
    heads, runs = [], []
    for seed in SEEDS:
        head, run = train_head(fit_e, fit_o, y_train[fit], held_e, held_o, y_train[held], seed)
        heads.append(head)
        runs.append(run)
    del fit_e, held_e
    model = Ensemble(heads)

    val_e, val_o = subset(store, val_clips)
    _, pooled_v2 = score(model, val_e, val_o)
    v1_card = json.loads((repo / V1_CARD).read_text(encoding="utf-8"))
    v1_head = HeadWeights.load(folder / v1_card["head"]["file"], v1_card["head"]["sha256"])
    _, pooled_v1 = score(Ensemble([v1_head]), val_e, val_o)
    calibration = calibrate(pooled_v2, y_val)
    del val_e

    def metrics(p: Array) -> dict[str, float]:
        return {
            "auprc": binary.average_precision(y_val, p),
            "roc_auc": binary.roc_auc(y_val, p),
            "min_cllr": binary.min_cllr(y_val, p),
        }

    raw = yamnet_score(store, val_clips, scored_targets(root))
    rng = np.random.default_rng(SEEDS[0])
    diffs = []
    for _ in range(1000):  # clip bootstrap of the validation AUPRC difference, v2 - v1
        pick = rng.integers(0, y_val.size, y_val.size)
        if y_val[pick].sum() == 0:
            continue
        diffs.append(
            binary.average_precision(y_val[pick], pooled_v2[pick])
            - binary.average_precision(y_val[pick], pooled_v1[pick])
        )

    # Operating point on the same TAU development recordings as v1 (never the evaluation list).
    tau_store = _tau_store(root)
    meta = tau.metadata(root)
    t_index, _ = _aligned(tau_store, meta.filter(pl.col("split") == "train"))
    t_e, t_o = subset(tau_store, t_index)
    smoothed, _ = score(model, t_e, t_o)
    llr = calibration.frame_llr(smoothed)
    threshold, curve = tau.operating_threshold(llr, t_o)

    heads_path = folder / HEADS_FILE
    card: dict[str, Any] = {
        "version": 2,
        "status": (
            "exploratory: development data only; no test split was used; not a confirmatory result"
        ),
        "trained_at": dt.datetime.now(dt.UTC).replace(microsecond=0).isoformat(),
        "heads": {"file": str(HEADS_FILE), "sha256": model.save(heads_path), "count": len(heads)},
        "design": {
            "hidden": HIDDEN,
            "dropout": DROPOUT,
            "ensemble_seeds": list(SEEDS),
            "positive_weight": "sqrt(negatives / positives)",
            "early_stopping": (
                f"inner {INNER_SHARE:.0%} of development train clips, "
                f"patience {PATIENCE}, at most {MAX_EPOCHS} epochs"
            ),
            "pooling": "linear-softmax, as v1",
            "smoothing_frames": 3,
        },
        "training": runs,
        "calibration": {"platt": asdict(calibration.platt), "prior": calibration.prior},
        "validation": {
            "clips": int(val_clips.size),
            "target_clips": int(y_val.sum()),
            "v2": metrics(pooled_v2),
            "v1": metrics(pooled_v1),
            "raw_yamnet": metrics(raw),
            "auprc_difference_v2_minus_v1": {
                "estimate": float(np.mean(diffs)),
                "interval_95": [
                    float(np.percentile(diffs, 2.5)),
                    float(np.percentile(diffs, 97.5)),
                ],
                "bootstrap": "1,000 clip resamples",
            },
        },
        "operating_point": {
            "frame_llr_threshold": threshold,
            "target_false_alarms_per_hour": tau.TARGET_FALSE_ALARMS_PER_HOUR,
            "validation_recordings": int(t_index.size),
            "validation_hours": t_index.size * tau.CLIP_SECONDS / 3600,
            "validation_false_alarms_per_hour": tau.false_alarms_per_hour(llr, t_o, threshold),
            "curve": curve[:: max(1, len(curve) // 50)],
        },
    }
    (repo / CARD).write_text(json.dumps(card, indent=2) + "\n", encoding="utf-8")
    return card


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("command", choices=["develop"])
    parser.parse_args(argv)
    card = develop(data_root(), repo_root())
    v = card["validation"]
    print(json.dumps({k: v[k] for k in ("v1", "v2", "auprc_difference_v2_minus_v1")}, indent=1))
    print(
        "operating point:",
        {
            k: card["operating_point"][k]
            for k in ("frame_llr_threshold", "validation_false_alarms_per_hour")
        },
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
