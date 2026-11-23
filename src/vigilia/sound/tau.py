"""False alarms on everyday audio: TAU Urban Acoustic Scenes 2020 Mobile, real devices only.

TAU recordings contain city life (streets, parks, public transport, malls) and no incidents, so
any detection counts as a false alarm for burden purposes (protocol v1, section 2). Only the real
devices A, B and C are used; the simulated devices are excluded. The development fold's training
list is validation data (it sets the operating threshold); its evaluation list is test data
(protocol v1, section 3), read only after its opening is logged.

Detections follow protocol v1, section 6.2: runs of frames whose smoothed score is at or above
the threshold, with one-frame gaps merged. Each 10-second recording is scored on its own.

Usage::

    python -m vigilia.sound.tau embed      # YAMNet frames of every real-device recording
"""

from __future__ import annotations

import argparse
import csv
from pathlib import Path

import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.data.opening import require_logged
from vigilia.data.paths import data_root, dataset_dir

DATASET_ID = "tau_urban_2020_mobile"
REAL_DEVICES = ("a", "b", "c")
CLIP_SECONDS = 10.0
TARGET_FALSE_ALARMS_PER_HOUR = 1.0
TAIL_CANDIDATES = 5_000
TEST_SPLIT = "development fold 1 evaluation list, devices A-C"
AUDIO_PREFIX = "TAU-urban-acoustic-scenes-2020-mobile-development/audio/"
Array = npt.NDArray[np.float64]


def _find(root: Path, name: str) -> Path:
    found = sorted(dataset_dir("interim", DATASET_ID, root=root).rglob(name))
    if not found:
        raise FileNotFoundError(f"{name} not found; unpack the TAU metadata first")
    return found[0]


def _read_tsv(path: Path) -> list[dict[str, str]]:
    with path.open(newline="") as handle:
        return list(csv.DictReader(handle, delimiter="\t"))


def metadata(root: Path, *, include_test: bool = False, repo: Path | None = None) -> pl.DataFrame:
    """Real-device recordings with scene, location and split ("train" or "evaluate").

    The evaluation list is test data: ``include_test`` needs its opening to be logged.
    """
    meta = {r["filename"]: r for r in _read_tsv(_find(root, "meta.csv"))}
    splits = {"train": _find(root, "fold1_train.csv")}
    if include_test:
        if repo is None:
            raise ValueError("repo is needed to check the test opening log")
        require_logged(DATASET_ID, TEST_SPLIT, repo=repo)
        splits["evaluate"] = _find(root, "fold1_evaluate.csv")
    rows = []
    for split, path in splits.items():
        for r in _read_tsv(path):
            m = meta[r["filename"]]
            if m["source_label"] not in REAL_DEVICES:
                continue
            rows.append(
                {
                    "clip": Path(r["filename"]).stem,
                    "scene": m["scene_label"],
                    "location": m["identifier"],
                    "device": m["source_label"],
                    "split": split,
                }
            )
    return pl.DataFrame(rows)


def is_real_device(name: str) -> bool:
    """Whether an audio member's file name ends in -a, -b or -c (TAU naming)."""
    return Path(name).stem.rsplit("-", 1)[-1] in REAL_DEVICES


def runs(scores: Array, threshold: float) -> int:
    """Detections in one recording: runs at or above the threshold, one-frame gaps merged."""
    above = scores >= threshold
    count = 0
    gap = 2  # frames since the last frame above the threshold (more than 1 starts a new run)
    for value in above.tolist():
        if value:
            if gap > 1:
                count += 1
            gap = 0
        else:
            gap += 1
    return count


def false_alarms_per_hour(scores: Array, offset: npt.NDArray[np.int64], threshold: float) -> float:
    """Detections per hour of audio over all recordings (same rule as :func:`runs`, vectorised:
    a run starts at a frame above the threshold unless one of the two frames before it in the
    same recording is above it)."""
    above = scores >= threshold
    position = np.arange(scores.size) - np.repeat(offset[:-1], np.diff(offset))
    prev1 = np.r_[False, above[:-1]] & (position >= 1)
    prev2 = np.r_[False, False, above[:-2]] & (position >= 2)
    starts = int(np.count_nonzero(above & ~prev1 & ~prev2))
    clips = offset.size - 1
    return starts / (clips * CLIP_SECONDS / 3600)


def operating_threshold(
    scores: Array, offset: npt.NDArray[np.int64], target: float = TARGET_FALSE_ALARMS_PER_HOUR
) -> tuple[float, list[dict[str, float]]]:
    """The lowest threshold from which every higher candidate stays at or below ``target``.

    Candidates are 400 quantiles of the frame scores, the 5,000 highest scores and just above the
    maximum. Detection counts need not
    fall monotonically as the threshold rises (a run can split in two), hence the "every higher"
    rule. Returns the threshold and the curve of false alarms per hour.
    """
    top = np.sort(scores)[-TAIL_CANDIDATES:]  # the target sits among the highest frame scores
    candidates = np.unique(
        np.r_[np.quantile(scores, np.linspace(0.5, 1.0, 400)), top, float(np.max(scores)) + 1e-9]
    )
    curve = [
        {
            "threshold": float(t),
            "false_alarms_per_hour": false_alarms_per_hour(scores, offset, float(t)),
        }
        for t in candidates
    ]
    chosen = curve[-1]["threshold"]
    for point in reversed(curve):
        if point["false_alarms_per_hour"] > target:
            break
        chosen = point["threshold"]
    return chosen, curve


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    from vigilia.sound.embed import embed_archive

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("command", choices=("embed",))
    parser.parse_args(argv)
    root = data_root()
    raw = dataset_dir("raw", DATASET_ID, root=root)
    out = dataset_dir("processed", DATASET_ID, root=root) / "embeddings"
    for archive in sorted(raw.glob("*.audio.*.zip")):
        number = archive.name.split(".audio.")[1].removesuffix(".zip")
        count = embed_archive(
            archive,
            out / f"part_{int(number):02d}",
            root,
            prefix=AUDIO_PREFIX,
            select=is_real_device,
        )
        print(f"{archive.name}: {count:,} real-device recordings", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
