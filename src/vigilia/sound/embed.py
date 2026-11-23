"""YAMNet frames for many clips: embeddings, the scores of the classes VIGILIA uses, and loudness.

Each frame is one YAMNet patch: 0.96 s of audio every 0.48 s. For every frame this stores the
1,024-value embedding (float16), YAMNet's own scores for the label file's target, hard-negative and
context classes (the raw-YAMNet comparator of H2), and the RMS level in dB of the frame's audio
(the loudness baseline). Clips are read straight from a zip archive and written in shards, so the
audio is never unpacked to disk. No labels are read here.

Usage::

    python -m vigilia.sound.embed archive.zip out_folder [--prefix FSD50K.dev_audio/]
"""

from __future__ import annotations

import argparse
import csv
import time
import zipfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt

from vigilia.protocol import load_labels
from vigilia.sound.audio import Waveform, load

SHARD_CLIPS = 2_000
BATCH_PATCHES = 512
THREADS = 4
WEIGHTS = Path("raw") / "yamnet" / "yamnet.h5"
CLASS_MAP = Path("raw") / "yamnet" / "yamnet_class_map.csv"


def tracked_mids() -> list[str]:
    """Target, hard-negative and context classes of the label file, in that order."""
    sound = load_labels().sound
    mids = [m for group in sound.target_groups.values() for m in group]
    return [*mids, *sound.hard_negatives, *sound.context_classes]


@dataclass
class Frames:
    """YAMNet output for one clip."""

    embeddings: npt.NDArray[np.float16]
    scores: npt.NDArray[np.float16]  # columns: tracked classes YAMNet has, in tracked order
    rms_db: npt.NDArray[np.float32]


class Yamnet:
    """YAMNet with the published weights."""

    def __init__(self, data_root: Path) -> None:
        import tensorflow as tf

        from vigilia.third_party.yamnet import features, params, yamnet

        try:  # leave cores free for the person using the computer
            tf.config.threading.set_intra_op_parallelism_threads(THREADS)
            tf.config.threading.set_inter_op_parallelism_threads(2)
        except RuntimeError:  # TensorFlow was already started in this process
            pass

        self._tf = tf
        self._features = features
        self.params = params.Params()
        self.model: Any = yamnet.yamnet_model(self.params)
        self.model.load_weights(str(data_root / WEIGHTS))
        rows = list(csv.reader((data_root / CLASS_MAP).open()))[1:]
        index = {mid: int(i) for i, mid, _ in rows}
        self.tracked = [m for m in tracked_mids() if m in index]
        self.columns = np.array([index[m] for m in self.tracked])

    def _patches(
        self, waveform: Waveform
    ) -> tuple[npt.NDArray[np.float32], npt.NDArray[np.float32]]:
        tf = self._tf
        padded = self._features.pad_waveform(tf.constant(waveform, dtype=tf.float32), self.params)
        _, patches = self._features.waveform_to_log_mel_spectrogram_patches(padded, self.params)
        audio = padded.numpy()
        hop = round(self.params.patch_hop_seconds * self.params.sample_rate)
        width = round(self.params.patch_window_seconds * self.params.sample_rate)
        n = int(patches.shape[0])
        rms = np.empty(n, dtype=np.float32)
        for i in range(n):
            chunk = audio[i * hop : i * hop + width]
            rms[i] = 10 * np.log10(np.mean(chunk.astype(np.float64) ** 2) + 1e-10)
        return patches.numpy(), rms

    def frames(self, waveforms: list[Waveform]) -> list[Frames]:
        """Frames of several clips, run through the network in large batches."""
        pieces = [self._patches(w) for w in waveforms]
        stacked = np.concatenate([p for p, _ in pieces])
        scores, embeddings = [], []
        for start in range(0, stacked.shape[0], BATCH_PATCHES):
            s, e = self.model(stacked[start : start + BATCH_PATCHES], training=False)
            scores.append(np.asarray(s)[:, self.columns])
            embeddings.append(np.asarray(e))
        all_scores = np.concatenate(scores)
        all_embeddings = np.concatenate(embeddings)
        out, offset = [], 0
        for patches, rms in pieces:
            n = patches.shape[0]
            out.append(
                Frames(
                    embeddings=all_embeddings[offset : offset + n].astype(np.float16),
                    scores=all_scores[offset : offset + n].astype(np.float16),
                    rms_db=rms,
                )
            )
            offset += n
        return out


def _write_shard(path: Path, clips: list[str], frames: list[Frames], tracked: list[str]) -> None:
    lengths = np.array([f.embeddings.shape[0] for f in frames])
    np.savez(
        path,
        clip=np.array(clips),
        offset=np.r_[0, np.cumsum(lengths)],
        embeddings=np.concatenate([f.embeddings for f in frames]),
        scores=np.concatenate([f.scores for f in frames]),
        rms_db=np.concatenate([f.rms_db for f in frames]),
        tracked=np.array(tracked),
    )


def embed_archive(
    archive: Path,
    out: Path,
    data_root: Path,
    *,
    prefix: str = "",
    select: Callable[[str], bool] | None = None,
    clips_per_call: int = 16,
) -> int:
    """Embed every WAV in ``archive`` under ``prefix`` (and passing ``select``, if given);
    resume from finished shards."""
    model = Yamnet(data_root)
    out.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive) as zf:
        names = sorted(
            n
            for n in zf.namelist()
            if n.startswith(prefix) and n.lower().endswith(".wav") and (select is None or select(n))
        )
        shards = [names[i : i + SHARD_CLIPS] for i in range(0, len(names), SHARD_CLIPS)]
        started = time.time()
        for k, shard in enumerate(shards):
            path = out / f"shard_{k:03d}.npz"
            if path.exists():
                continue
            frames: list[Frames] = []
            for i in range(0, len(shard), clips_per_call):
                batch = shard[i : i + clips_per_call]
                frames += model.frames([load(zf.read(n)) for n in batch])
            clips = [Path(n).stem for n in shard]
            _write_shard(path.with_suffix(".tmp.npz"), clips, frames, model.tracked)
            path.with_suffix(".tmp.npz").rename(path)
            print(f"shard {k + 1}/{len(shards)} done, {time.time() - started:.0f}s", flush=True)
    return len(names)


@dataclass
class Store:
    """All shards of one split, concatenated."""

    clip: npt.NDArray[np.str_]
    offset: npt.NDArray[np.int64]
    embeddings: npt.NDArray[np.float16]
    scores: npt.NDArray[np.float16]
    rms_db: npt.NDArray[np.float32]
    tracked: list[str]

    def frames_of(self, i: int) -> slice:
        """Rows of clip ``i``."""
        return slice(int(self.offset[i]), int(self.offset[i + 1]))

    @property
    def clip_of_frame(self) -> npt.NDArray[np.int64]:
        """Clip index of every frame row."""
        return np.repeat(np.arange(self.clip.size), np.diff(self.offset))


def load_store(folder: Path) -> Store:
    """Read and join every shard in ``folder``."""
    parts = [np.load(p) for p in sorted(folder.glob("shard_*.npz")) if ".tmp" not in p.name]
    if not parts:
        raise FileNotFoundError(f"no embedding shards in {folder}")
    offsets, base = [], 0
    for p in parts:
        offsets.append(p["offset"][:-1] + base)
        base += int(p["offset"][-1])
    return Store(
        clip=np.concatenate([p["clip"] for p in parts]),
        offset=np.r_[np.concatenate(offsets), base].astype(np.int64),
        embeddings=np.concatenate([p["embeddings"] for p in parts]),
        scores=np.concatenate([p["scores"] for p in parts]),
        rms_db=np.concatenate([p["rms_db"] for p in parts]),
        tracked=[str(t) for t in parts[0]["tracked"]],
    )


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    from vigilia.data.paths import data_root

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("archive", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--prefix", default="")
    args = parser.parse_args(argv)
    count = embed_archive(args.archive, args.out, data_root(), prefix=args.prefix)
    print(f"embedded {count:,} clips into {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
