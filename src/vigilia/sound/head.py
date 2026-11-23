"""The sound head: a small network on YAMNet frame embeddings, trained from clip labels.

FSD50K labels say whether a clip contains a target sound, not when. The head therefore scores each
0.96 s frame and pools the frame probabilities into a clip probability with linear-softmax pooling,
sum(p^2) / sum(p), which follows the most confident frames while still learning from every frame
(compared with other pooling functions for weakly labelled sound event detection by Wang, Li and
Metze at ICASSP 2019). It is trained with binary cross-entropy on the clip label for a fixed number
of epochs (no selection on validation clips).

Frame scores are smoothed with a centred moving average over 3 frames (1.44 s). Platt scaling is
fitted on the validation clips' pooled scores, and the same mapping turns each smoothed frame score
into a frame probability and log-likelihood ratio (protocol v1, section 4). Without frame-level
labels this frame calibration is an approximation; checking it needs the team's timing
annotations (ADR-0003).

Training uses TensorFlow; scoring uses NumPy only, so the phone port needs no training code.
"""

from __future__ import annotations

import hashlib
import io
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt

from vigilia.evaluation.binary import Platt, logit

Array = npt.NDArray[np.float64]
SEED = 20_261_113
HIDDEN = 256
EPOCHS = 10
BATCH_CLIPS = 64
LEARNING_RATE = 1e-3
SMOOTH_FRAMES = 3
EPS = 1e-7


@dataclass
class HeadWeights:
    """Weights of the two dense layers."""

    w1: npt.NDArray[np.float32]
    b1: npt.NDArray[np.float32]
    w2: npt.NDArray[np.float32]
    b2: npt.NDArray[np.float32]

    def frame_logits(self, embeddings: npt.NDArray[np.float16]) -> Array:
        """Unsmoothed logit of every frame."""
        hidden = np.maximum(embeddings.astype(np.float32) @ self.w1 + self.b1, 0.0)
        return np.asarray((hidden @ self.w2 + self.b2)[:, 0], dtype=np.float64)

    def save(self, path: Path) -> str:
        """Write as .npz and return the SHA-256."""
        buffer = io.BytesIO()
        np.savez(buffer, w1=self.w1, b1=self.b1, w2=self.w2, b2=self.b2)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(buffer.getvalue())
        return hashlib.sha256(buffer.getvalue()).hexdigest()

    @classmethod
    def load(cls, path: Path, sha256: str) -> HeadWeights:
        """Read after checking the digest."""
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != sha256:
            raise RuntimeError(f"{path} changed since it was frozen")
        arrays = np.load(io.BytesIO(data))
        return cls(w1=arrays["w1"], b1=arrays["b1"], w2=arrays["w2"], b2=arrays["b2"])


def smooth(logits: Array, offset: npt.NDArray[np.int64], width: int = SMOOTH_FRAMES) -> Array:
    """Centred moving average within each clip (edges average over the frames that exist)."""
    out = np.empty_like(logits)
    half = width // 2
    for i in range(offset.size - 1):
        a, b = int(offset[i]), int(offset[i + 1])
        x = logits[a:b]
        csum = np.r_[0.0, np.cumsum(x)]
        idx = np.arange(x.size)
        lo, hi = np.maximum(idx - half, 0), np.minimum(idx + half + 1, x.size)
        out[a:b] = (csum[hi] - csum[lo]) / (hi - lo)
    return out


def pool(logits: Array, offset: npt.NDArray[np.int64]) -> Array:
    """Linear-softmax pooled clip probability from frame logits."""
    p = 1.0 / (1.0 + np.exp(-logits))
    clip = np.repeat(np.arange(offset.size - 1), np.diff(offset))
    num = np.bincount(clip, weights=p * p, minlength=offset.size - 1)
    den = np.bincount(clip, weights=p, minlength=offset.size - 1)
    return np.asarray(num / np.maximum(den, EPS), dtype=np.float64)


def train(
    embeddings: npt.NDArray[np.float16],
    offset: npt.NDArray[np.int64],
    y: Array,
    *,
    epochs: int = EPOCHS,
    log: bool = True,
) -> HeadWeights:
    """Fit the head on clip labels (``y`` has one value per clip)."""
    import tensorflow as tf

    tf.keras.utils.set_random_seed(SEED)
    tf.config.experimental.enable_op_determinism()
    dense1 = tf.keras.layers.Dense(HIDDEN, activation="relu")
    dense2 = tf.keras.layers.Dense(1)
    dense1.build((None, embeddings.shape[1]))
    dense2.build((None, HIDDEN))
    variables = [*dense1.trainable_variables, *dense2.trainable_variables]
    optimizer = tf.keras.optimizers.Adam(LEARNING_RATE)
    rng = np.random.default_rng(SEED)
    lengths = np.diff(offset)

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
            z = tf.squeeze(dense2(dense1(x)), -1)
            p = tf.sigmoid(z) * mask
            clip_p = tf.reduce_sum(p * p, 1) / tf.maximum(tf.reduce_sum(p, 1), EPS)
            clip_p = tf.clip_by_value(clip_p, EPS, 1 - EPS)
            loss = -tf.reduce_mean(
                target * tf.math.log(clip_p) + (1 - target) * tf.math.log(1 - clip_p)
            )
        gradients = tape.gradient(loss, variables)
        optimizer.apply_gradients(zip(gradients, variables, strict=True))
        return loss

    for epoch in range(epochs):
        order = rng.permutation(lengths.size)
        losses = [
            float(update(*batch(order[i : i + BATCH_CLIPS])))
            for i in range(0, order.size, BATCH_CLIPS)
        ]
        if log:
            print(f"epoch {epoch + 1}/{epochs}: loss {np.mean(losses):.4f}", flush=True)
    w1, b1 = (v.numpy() for v in dense1.trainable_variables)
    w2, b2 = (v.numpy() for v in dense2.trainable_variables)
    return HeadWeights(w1=w1, b1=b1, w2=w2, b2=b2)


@dataclass(frozen=True)
class SoundCalibration:
    """Platt scaling of pooled scores, with the base rate of the calibration clips."""

    platt: Platt
    prior: float

    def clip_llr(self, pooled: Array) -> Array:
        """Clip log-likelihood ratio from pooled probabilities."""
        return logit(self.platt(logit(pooled))) - logit(self.prior)

    def frame_llr(self, smoothed_logits: Array) -> Array:
        """Frame log-likelihood ratio from smoothed frame logits (same mapping)."""
        return logit(self.platt(smoothed_logits)) - logit(self.prior)


def calibrate(pooled: Array, y: Array) -> SoundCalibration:
    """Fit Platt scaling on validation clips."""
    return SoundCalibration(platt=Platt.fit(logit(pooled), y), prior=float(y.mean()))


def score(
    weights: HeadWeights, embeddings: npt.NDArray[np.float16], offset: npt.NDArray[np.int64]
) -> tuple[Array, Array]:
    """Smoothed frame logits and pooled clip probabilities."""
    smoothed = smooth(weights.frame_logits(embeddings), offset)
    return smoothed, pool(smoothed, offset)
