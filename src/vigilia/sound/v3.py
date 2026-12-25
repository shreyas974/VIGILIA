"""Sound expert v3 (exploratory): judge each sound against the background of the last minute.

v1 and v2 look at one YAMNet frame at a time (plus 3-frame smoothing), so what counts as "unusual"
is fixed by the training clips. A laptop microphone in a quiet room, or a phone in a pocket, sounds
different from those clips, and ordinary background can cross the threshold. v3 gives the head two
more inputs, both computed on the device from frames it has already heard and never stored:

- ``base``: a bias-corrected exponential moving average of the past frames' embeddings (time
  constant 100 frames, about 48 s), which is "what this place normally sounds like";
- ``x - base``: how far the current frame is from it, plus a warm-up weight (0 at the start of a
  session, 1 after 20 frames) so the head knows how much to trust the baseline.

The head is a small network (hidden 512 and 128, dropout 0.3) trained on *streams*: a minute of
real street recordings from one device and scene (TAU Urban Acoustic Scenes 2020 Mobile, real
devices, development fold, never its evaluation list), with one FSD50K clip spliced in. Target
sounds are positives; every other sound, and all background, are negatives. This is a splice in
embedding space, not mixed audio, so it tests the idea and is not a field evaluation.

The test that matters is **leave-microphone-out**: train on device A only, then compare v1, v2 and
v3 at the same detection rate on devices B and C, which the model has never heard. Training
locations, threshold locations and validation locations are disjoint. Nothing here touches the
FSD50K evaluation split or the TAU evaluation list; v3 has no confirmatory result.

Usage::

    python -m vigilia.sound.v3 develop [--train-devices a|abc] [--epochs N]
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import io
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import polars as pl
from scipy.signal import lfilter

from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.sound import fsd50k, tau
from vigilia.sound.embed import Store, load_store
from vigilia.sound.head import EPS, HeadWeights, smooth
from vigilia.sound.run import CARD as V1_CARD
from vigilia.sound.run import DEV_EMBEDDINGS, _aligned, _tau_store
from vigilia.sound.v2 import CARD as V2_CARD
from vigilia.sound.v2 import HEADS_FILE as V2_HEADS
from vigilia.sound.v2 import Ensemble

CARD = Path("docs") / "models" / "sound_v3.json"
WEIGHTS_FILE = Path("models") / "sound_heads_v3.npz"
SEEDS = (20_261_212, 20_261_213, 20_261_214)
ALPHA = 1 / 100  # baseline time constant in frames (0.48 s each)
WARM = 20  # frames until the baseline is fully trusted
HIDDEN = (512, 128)
DROPOUT = 0.3
LEARNING_RATE = 1e-3
BATCH_STREAMS = 64
MAX_EPOCHS = 14
PATIENCE = 3
NEG_PER_POS = 3
BACKGROUND_STREAMS_PER_POS = 0.5
QUIET_WEIGHT = (
    20.0  # every quiet frame must stay quiet; they are 99% of the frames, hence the weight
)
WINDOW = 21  # longest event window, frames (about 10 s)
HOP_S = 0.48
TARGET_RECALL = 0.80
Array = npt.NDArray[np.float64]
F32 = npt.NDArray[np.float32]


def features(x: npt.ArrayLike) -> F32:
    """Network input for one stream of frame embeddings: ``[x, x - base, warm]`` per frame.

    ``base`` at frame t is the average of frames before t, so the frame being judged never
    contaminates its own baseline. The same recursion runs on the phone, frame by frame.
    """
    frames = np.asarray(x, dtype=np.float32)
    steps = frames.shape[0]
    running = lfilter([0.0, ALPHA], [1.0, -(1.0 - ALPHA)], frames, axis=0).astype(np.float32)
    t = np.arange(steps, dtype=np.float32)[:, None]
    weight = 1.0 - (1.0 - ALPHA) ** t
    base = np.divide(running, weight, out=np.zeros_like(running), where=weight > 1e-6)
    delta = frames - base
    delta[0] = 0.0
    warm = np.minimum(1.0, t / WARM)
    return np.concatenate([frames, delta, warm], axis=1).astype(np.float32)


@dataclass
class Net:
    """The v3 head: ``[x, x - base, warm]`` -> hidden 512 -> hidden 128 -> one logit per frame."""

    w1: F32
    b1: F32
    w2: F32
    b2: F32
    w3: F32
    b3: F32

    def logits(self, feats: F32) -> Array:
        h = np.maximum(feats @ self.w1 + self.b1, 0.0)
        h = np.maximum(h @ self.w2 + self.b2, 0.0)
        out: Array = (h @ self.w3 + self.b3)[:, 0].astype(np.float64)
        return out

    def frame_logits(self, embeddings: npt.ArrayLike) -> Array:
        return self.logits(features(embeddings))


@dataclass
class Streams:
    """Spliced evaluation streams: frames, event window (positives and negatives) and kind."""

    frames: list[npt.NDArray[np.float16]]
    window: list[tuple[int, int] | None]  # event frames [start, end) in the stream
    is_target: list[bool]
    device: list[str]


# ---------------------------------------------------------------------------------- data


@dataclass
class Corpus:
    fsd: Store
    fsd_target: dict[str, npt.NDArray[np.int64]]  # split -> clip indices (store) of target clips
    fsd_other: dict[str, npt.NDArray[np.int64]]
    fsd_hard: dict[str, npt.NDArray[np.int64]]
    tau: Store
    tau_meta: pl.DataFrame  # train-fold recordings with `row` (index in the TAU store) and `part`
    v1: HeadWeights
    groups: dict[tuple[str, str, str], npt.NDArray[np.int64]]  # (part, device, scene) -> store rows


def location_part(location: str) -> str:
    """Disjoint location groups: 70% fit, 10% early-stop, 10% threshold, 10% validate."""
    h = int(hashlib.sha256(f"v3:{location}".encode()).hexdigest(), 16) % 100
    return "fit" if h < 70 else "stop" if h < 80 else "threshold" if h < 90 else "validate"


def load_corpus(root: Path, repo: Path) -> Corpus:
    folder = dataset_dir("processed", fsd50k.DATASET_ID, root=root)
    store = load_store(folder / DEV_EMBEDDINGS)  # development clips only
    index, labels = _aligned(store, fsd50k.development_labels(root))
    target = labels["target"].to_numpy().astype(bool)
    hard = labels["hard_negative"].to_numpy().astype(bool) & ~target
    split = labels["split"].to_numpy()
    groups: dict[str, dict[str, npt.NDArray[np.int64]]] = {"target": {}, "other": {}, "hard": {}}
    for name in ("train", "val"):
        in_split = split == name
        groups["target"][name] = index[in_split & target]
        groups["other"][name] = index[in_split & ~target & ~hard]
        groups["hard"][name] = index[in_split & hard]
    tau_store = _tau_store(root)
    meta = tau.metadata(root)  # the development fold's training list only
    position = {str(c): i for i, c in enumerate(tau_store.clip)}
    meta = meta.with_columns(
        pl.col("clip").map_elements(lambda c: position[str(c)], return_dtype=pl.Int64).alias("row"),
        pl.col("location").map_elements(location_part, return_dtype=pl.String).alias("part"),
    )
    v1_card = json.loads((repo / V1_CARD).read_text(encoding="utf-8"))
    v1 = HeadWeights.load(folder / v1_card["head"]["file"], v1_card["head"]["sha256"])
    grouped: dict[tuple[str, str, str], npt.NDArray[np.int64]] = {}
    for (part, device, scene), rows in meta.group_by(["part", "device", "scene"]):
        grouped[(str(part), str(device), str(scene))] = rows["row"].to_numpy()
    return Corpus(
        store, groups["target"], groups["other"], groups["hard"], tau_store, meta, v1, grouped
    )


def clip_frames(store: Store, clip: int) -> npt.NDArray[np.float16]:
    return store.embeddings[store.offset[clip] : store.offset[clip + 1]]


def event_window(corpus: Corpus, clip: int) -> npt.NDArray[np.float16]:
    """The clip's frames, cut to the WINDOW around its highest v1 score if it is longer."""
    frames = clip_frames(corpus.fsd, clip)
    if frames.shape[0] <= WINDOW:
        return frames
    peak = int(np.argmax(corpus.v1.frame_logits(frames)))
    start = int(np.clip(peak - WINDOW // 2, 0, frames.shape[0] - WINDOW))
    return frames[start : start + WINDOW]


def background(
    corpus: Corpus, rng: np.random.Generator, devices: tuple[str, ...], part: str, recordings: int
) -> tuple[npt.NDArray[np.float16], str]:
    """Consecutive recordings of one device and scene (one place the person might be)."""
    keys = [k for k in corpus.groups if k[0] == part and k[1] in devices]
    weights = np.array([corpus.groups[k].size for k in keys], dtype=np.float64)
    _, device, scene = keys[int(rng.choice(len(keys), p=weights / weights.sum()))]
    rows = corpus.groups[(part, device, scene)]
    chosen = rng.choice(rows, size=recordings, replace=rows.size < recordings)
    return np.concatenate([clip_frames(corpus.tau, int(r)) for r in chosen]), device


def splice(
    corpus: Corpus,
    rng: np.random.Generator,
    devices: tuple[str, ...],
    part: str,
    event: npt.NDArray[np.float16] | None,
) -> tuple[npt.NDArray[np.float16], tuple[int, int] | None, str]:
    """A stream: background, the event (if any), more background."""
    before, device = background(corpus, rng, devices, part, int(rng.integers(1, 4)))
    after, _ = background(corpus, rng, devices, part, int(rng.integers(1, 3)))
    if event is None:
        return np.concatenate([before, after]), None, device
    start = before.shape[0]
    return np.concatenate([before, event, after]), (start, start + event.shape[0]), device


def make_streams(
    corpus: Corpus,
    seed: int,
    devices: tuple[str, ...],
    part: str,
    split: str,
    *,
    positives: int | None = None,
    negatives: int,
    backgrounds: int,
    clips: npt.NDArray[np.int64] | None = None,
) -> Streams:
    rng = np.random.default_rng(seed)
    pos_pool = corpus.fsd_target[split] if clips is None else clips
    pos = rng.permutation(pos_pool)[: positives or pos_pool.size]
    other = corpus.fsd_other[split]
    hard = corpus.fsd_hard[split]
    out = Streams([], [], [], [])
    for kind, count, pool in (
        ("pos", pos.size, pos),
        ("neg", negatives, None),
        ("bg", backgrounds, None),
    ):
        for i in range(count):
            event = None
            if kind == "pos":
                event = event_window(corpus, int(pool[i]))  # type: ignore[index]
            elif kind == "neg":
                source = hard if (hard.size and rng.random() < 0.3) else other
                event = event_window(corpus, int(rng.choice(source)))
            frames, window, device = splice(corpus, rng, devices, part, event)
            out.frames.append(frames)
            out.window.append(window)
            out.is_target.append(kind == "pos")
            out.device.append(device)
    return out


# ---------------------------------------------------------------------------------- scoring


def smoothed(logits: Array) -> Array:
    return smooth(logits, np.array([0, logits.size], dtype=np.int64))


@dataclass
class Scored:
    """Per stream: smoothed frame logits, plus which frames are an event the model should find."""

    logits: list[Array]
    window: list[tuple[int, int] | None]
    is_target: list[bool]
    device: list[str]


def score_streams(frame_logits: Any, streams: Streams) -> Scored:
    out = [smoothed(frame_logits(f)) for f in streams.frames]
    return Scored(out, streams.window, streams.is_target, streams.device)


def event_peaks(s: Scored, device: str | None = None) -> Array:
    """Highest smoothed logit inside each target event (window widened by one frame)."""
    peaks = []
    for z, w, t, d in zip(s.logits, s.window, s.is_target, s.device, strict=True):
        if t and w is not None and (device is None or d == device):
            peaks.append(np.max(z[max(0, w[0] - 1) : w[1] + 1]))
    return np.array(peaks)


def false_alarms(s: Scored, threshold: float, device: str | None = None) -> tuple[int, float]:
    """Runs above the threshold outside target events, and the hours of audio they came from."""
    runs, frames = 0, 0
    for z, w, t, d in zip(s.logits, s.window, s.is_target, s.device, strict=True):
        if device is not None and d != device:
            continue
        keep = np.ones(z.size, dtype=bool)
        if t and w is not None:
            keep[max(0, w[0] - 1) : w[1] + 1] = False
        above = (z >= threshold) & keep
        runs += int(above[0]) + int(np.count_nonzero(above[1:] & ~above[:-1]))
        frames += int(keep.sum())
    return runs, frames * HOP_S / 3600


def threshold_for_recall(peaks: Array, recall: float = TARGET_RECALL) -> float:
    return float(np.quantile(peaks, 1.0 - recall))


def bootstrap_false_alarms(
    s: Scored, threshold: float, device: str, rng: np.random.Generator, rounds: int = 300
) -> tuple[float, float, float]:
    """Per-hour false alarms with a 95% interval from resampling streams."""
    rows = []
    for z, w, t, d in zip(s.logits, s.window, s.is_target, s.device, strict=True):
        if d != device:
            continue
        keep = np.ones(z.size, dtype=bool)
        if t and w is not None:
            keep[max(0, w[0] - 1) : w[1] + 1] = False
        above = (z >= threshold) & keep
        rows.append(
            (int(above[0]) + int(np.count_nonzero(above[1:] & ~above[:-1])), int(keep.sum()))
        )
    a = np.array(rows, dtype=np.float64)
    point = a[:, 0].sum() / (a[:, 1].sum() * HOP_S / 3600)
    draws = []
    for _ in range(rounds):
        pick = rng.integers(0, a.shape[0], a.shape[0])
        draws.append(a[pick, 0].sum() / (a[pick, 1].sum() * HOP_S / 3600))
    return float(point), float(np.percentile(draws, 2.5)), float(np.percentile(draws, 97.5))


# ---------------------------------------------------------------------------------- training


def build_net(seed: int) -> Any:
    import tensorflow as tf

    tf.keras.utils.set_random_seed(seed)
    return tf.keras.Sequential(
        [
            tf.keras.layers.Input((None, 2 * 1024 + 1)),
            tf.keras.layers.Dense(HIDDEN[0], activation="relu"),
            tf.keras.layers.Dropout(DROPOUT, seed=seed),
            tf.keras.layers.Dense(HIDDEN[1], activation="relu"),
            tf.keras.layers.Dense(1),
        ]
    )


def to_net(model: Any) -> Net:
    w = [np.asarray(v, dtype=np.float32) for v in model.get_weights()]
    return Net(w[0], w[1], w[2], w[3], w[4], w[5])


def batch_arrays(streams: Streams, order: npt.NDArray[np.int64]) -> tuple[F32, F32, F32, F32]:
    """Padded features and the masks: event frames of positives, and every other valid frame."""
    feats = [features(streams.frames[i]) for i in order]
    longest = max(f.shape[0] for f in feats)
    x = np.zeros((len(feats), longest, 2 * 1024 + 1), dtype=np.float32)
    pos = np.zeros((len(feats), longest), dtype=np.float32)
    neg = np.zeros((len(feats), longest), dtype=np.float32)
    for j, (i, f) in enumerate(zip(order, feats, strict=True)):
        n = f.shape[0]
        x[j, :n] = f
        neg[j, :n] = 1.0
        w = streams.window[i]
        if streams.is_target[i] and w is not None:
            pos[j, w[0] : w[1]] = 1.0
            neg[j, w[0] : w[1]] = 0.0
    has_pos = np.array([streams.is_target[i] for i in order], dtype=np.float32)
    return x, pos, neg, has_pos


def train_one(
    corpus: Corpus,
    devices: tuple[str, ...],
    seed: int,
    epochs: int,
    stop: tuple[Streams, Scored | None],
    log: bool = True,
) -> tuple[Net, dict[str, Any]]:
    import tensorflow as tf

    model = build_net(seed)
    optimizer = tf.keras.optimizers.Adam(LEARNING_RATE)
    pos_weight = float(np.sqrt(NEG_PER_POS))
    history: list[dict[str, float]] = []
    best, best_score, best_epoch, waited = None, np.inf, 0, 0
    stop_streams = stop[0]

    @tf.function(reduce_retracing=True)  # type: ignore[untyped-decorator]
    def update(x: Any, pos: Any, neg: Any, has_pos: Any) -> Any:
        with tf.GradientTape() as tape:
            z = tf.squeeze(model(x, training=True), -1)
            p = tf.sigmoid(z)
            pooled = tf.reduce_sum(p * p * pos, 1) / tf.maximum(tf.reduce_sum(p * pos, 1), EPS)
            pooled = tf.clip_by_value(pooled, EPS, 1 - EPS)
            event_loss = -tf.reduce_sum(has_pos * tf.math.log(pooled)) * pos_weight
            event_loss /= tf.maximum(tf.reduce_sum(has_pos), 1.0)
            quiet = tf.clip_by_value(1 - p, EPS, 1.0)
            quiet_loss = -tf.reduce_sum(neg * tf.math.log(quiet)) / tf.maximum(
                tf.reduce_sum(neg), 1.0
            )
            loss = event_loss + QUIET_WEIGHT * quiet_loss
        grads = tape.gradient(loss, model.trainable_variables)
        optimizer.apply_gradients(zip(grads, model.trainable_variables, strict=True))
        return loss

    for epoch in range(1, epochs + 1):
        streams = make_streams(
            corpus,
            seed * 1000 + epoch,
            devices,
            "fit",
            "train",
            negatives=int(corpus.fsd_target["train"].size * NEG_PER_POS),
            backgrounds=int(corpus.fsd_target["train"].size * BACKGROUND_STREAMS_PER_POS),
        )
        rng = np.random.default_rng(seed + epoch)
        order = rng.permutation(len(streams.frames))
        losses = []
        for i in range(0, order.size, BATCH_STREAMS):
            x, pos, neg, has_pos = batch_arrays(streams, order[i : i + BATCH_STREAMS])
            losses.append(
                float(
                    update(tf.constant(x), tf.constant(pos), tf.constant(neg), tf.constant(has_pos))
                )
            )
        net = to_net(model)
        scored = score_streams(net.frame_logits, stop_streams)
        thr = threshold_for_recall(event_peaks(scored))
        runs, hours = false_alarms(scored, thr)
        rate = runs / hours
        history.append({"epoch": epoch, "loss": float(np.mean(losses)), "stop_fa_per_hour": rate})
        if log:
            print(
                f"seed {seed} epoch {epoch}: loss {np.mean(losses):.4f}, "
                f"early-stop false alarms/h at 80% recall {rate:.1f}",
                flush=True,
            )
        if rate < best_score - 0.5:
            best, best_score, best_epoch, waited = net, rate, epoch, 0
        else:
            waited += 1
            if waited >= PATIENCE:
                break
    if best is None:
        raise RuntimeError("no epoch reached a usable false-alarm rate")
    return best, {
        "seed": seed,
        "best_epoch": best_epoch,
        "stop_fa_per_hour": best_score,
        "history": history,
    }


def save_weights(nets: list[Net], path: Path) -> str:
    arrays: dict[str, np.ndarray] = {}
    for i, n in enumerate(nets):
        arrays |= {
            f"w1_{i}": n.w1,
            f"b1_{i}": n.b1,
            f"w2_{i}": n.w2,
            f"b2_{i}": n.b2,
            f"w3_{i}": n.w3,
            f"b3_{i}": n.b3,
        }
    buffer = io.BytesIO()
    np.savez(buffer, allow_pickle=False, **arrays)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(buffer.getvalue())
    return hashlib.sha256(buffer.getvalue()).hexdigest()


class Ensemble3:
    def __init__(self, nets: list[Net]) -> None:
        self.nets = nets

    def frame_logits(self, embeddings: npt.ArrayLike) -> Array:
        f = features(embeddings)
        return np.mean([n.logits(f) for n in self.nets], axis=0)


# ---------------------------------------------------------------------------------- develop


def develop(root: Path, repo: Path, train_devices: tuple[str, ...], epochs: int) -> dict[str, Any]:
    corpus = load_corpus(root, repo)
    folder = dataset_dir("processed", fsd50k.DATASET_ID, root=root)
    v2_card = json.loads((repo / V2_CARD).read_text(encoding="utf-8"))
    v2 = Ensemble.load(folder / V2_HEADS, v2_card["heads"]["sha256"])

    # Early stopping: FSD train clips held back from fitting (never validation clips) in
    # stop-location backgrounds of the training devices.
    rng = np.random.default_rng(SEEDS[0])
    for group in (corpus.fsd_target, corpus.fsd_other, corpus.fsd_hard):
        order = rng.permutation(group["train"])
        group["stop"] = order[: order.size // 10]
        group["train"] = order[order.size // 10 :]
    stop_streams = make_streams(
        corpus, 7, train_devices, "stop", "stop", negatives=600, backgrounds=150
    )
    nets, runs = [], []
    for seed in SEEDS:
        net, run = train_one(corpus, train_devices, seed, epochs, (stop_streams, None))
        nets.append(net)
        runs.append(run)
    v3 = Ensemble3(nets)

    models = {
        "v1": corpus.v1.frame_logits,
        "v2": v2.frame_logits,
        "v3": v3.frame_logits,
    }
    devices = ("a", "b", "c")
    # Threshold streams (to set each model's threshold on device a) and validation streams.
    thr_streams = make_streams(
        corpus, 11, ("a",), "threshold", "val", negatives=900, backgrounds=300
    )
    val = {
        d: make_streams(corpus, 13 + i, (d,), "validate", "val", negatives=900, backgrounds=300)
        for i, d in enumerate(devices)
    }
    report: dict[str, Any] = {}
    boot = np.random.default_rng(5)
    for name, fn in models.items():
        thr = threshold_for_recall(event_peaks(score_streams(fn, thr_streams)))
        entry: dict[str, Any] = {"threshold_on_device_a_at_80_recall": thr, "by_device": {}}
        for d in devices:
            s = score_streams(fn, val[d])
            peaks = event_peaks(s)
            own = threshold_for_recall(peaks)
            fixed = bootstrap_false_alarms(s, thr, d, boot)
            matched = bootstrap_false_alarms(s, own, d, boot)
            entry["by_device"][d] = {
                "recall_at_device_a_threshold": float(np.mean(peaks >= thr)),
                "false_alarms_per_hour_at_device_a_threshold": {
                    "estimate": fixed[0],
                    "interval_95": [fixed[1], fixed[2]],
                },
                "false_alarms_per_hour_at_80_recall_own_threshold": {
                    "estimate": matched[0],
                    "interval_95": [matched[1], matched[2]],
                },
                "target_events": int(peaks.size),
            }
        report[name] = entry
        print(
            name,
            json.dumps(
                {
                    d: (
                        entry["by_device"][d]["recall_at_device_a_threshold"],
                        entry["by_device"][d]["false_alarms_per_hour_at_device_a_threshold"][
                            "estimate"
                        ],
                    )
                    for d in devices
                }
            ),
            flush=True,
        )

    sha = save_weights(nets, folder / WEIGHTS_FILE)
    card: dict[str, Any] = {
        "version": 3,
        "status": "exploratory: development data only; spliced streams; no test split was used; "
        "not a confirmatory result",
        "trained_at": dt.datetime.now(dt.UTC).replace(microsecond=0).isoformat(),
        "weights": {"file": str(WEIGHTS_FILE), "sha256": sha, "count": len(nets)},
        "design": {
            "inputs": "frame embedding, embedding minus its running background, warm-up weight",
            "baseline": "bias-corrected exponential average of past frames, "
            f"time constant {1 / ALPHA:.0f} frames",
            "hidden": list(HIDDEN),
            "dropout": DROPOUT,
            "ensemble_seeds": list(SEEDS),
            "training_devices": list(train_devices),
            "training": "spliced streams: 1-3 + 1-2 TAU recordings of one device and scene, "
            "one FSD50K clip; target clips positive (pooled over the event), "
            "everything else negative",
            "location_groups": "70% fit / 10% early-stop / 10% threshold / 10% validate, "
            "by TAU location",
        },
        "training": runs,
        "validation": report,
        "target_recall": TARGET_RECALL,
    }
    (repo / CARD).write_text(json.dumps(card, indent=2) + "\n", encoding="utf-8")
    return card


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("command", choices=["develop"])
    parser.add_argument("--train-devices", default="a", help="a (leave-microphone-out) or abc")
    parser.add_argument("--epochs", type=int, default=MAX_EPOCHS)
    args = parser.parse_args(argv)
    card = develop(data_root(), repo_root(), tuple(args.train_devices), args.epochs)
    print(json.dumps(card["validation"], indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
