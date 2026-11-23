"""ExtraSensory examples: one row per person-minute with the sensor groups VIGILIA uses.

Sensor groups map to VIGILIA's experts (protocol v1, section 4): phone accelerometer and gyroscope
(movement), location features (route and place), audio summary features (sound; the dataset holds
summary features, not raw audio). Watch, magnetometer and phone-state features are left out
because VIGILIA does not use them.

Labels a participant left blank are missing, not negative (section 2), and stay null here.

The examples are read once from the per-person files and cached as Parquet next to the data.
"""

from __future__ import annotations

from pathlib import Path

import polars as pl

from vigilia.data.lock import read_lock
from vigilia.data.paths import dataset_dir
from vigilia.data.validate_extrasensory import FEATURES_DIR, read_features
from vigilia.protocol import load_labels

DATASET_ID = "extrasensory"
GROUPS: dict[str, tuple[str, ...]] = {
    "movement": ("raw_acc:", "proc_gyro:"),
    "location": ("location:", "location_quick_features:"),
    "audio": ("audio_naive:", "audio_properties:"),
}
SUFFIX = ".features_labels.csv.gz"
CACHE = "examples.parquet"


def state_labels() -> tuple[str, ...]:
    """The 8 state labels of H3 (label file)."""
    return load_labels().movement.extrasensory_state_labels


def all_labels() -> tuple[str, ...]:
    """The 10 state and context labels of H5 (label file)."""
    movement = load_labels().movement
    return (*movement.extrasensory_state_labels, *movement.extrasensory_context_labels)


def group_columns(columns: list[str]) -> dict[str, list[str]]:
    """Feature columns of each sensor group, in file order."""
    return {
        group: [c for c in columns if c.startswith(prefixes)] for group, prefixes in GROUPS.items()
    }


def load(root: Path, repo: Path) -> pl.DataFrame:
    """All people's examples (cached), with ``person``, ``timestamp``, features and labels.

    The cache records the dataset lock digest; a changed lock rebuilds it.
    """
    digest = read_lock(DATASET_ID, repo=repo).digest()
    cache = dataset_dir("processed", DATASET_ID, root=root) / CACHE
    if cache.exists():
        cached = pl.read_parquet(cache)
        if cached.height and cached["lock_digest"][0] == digest:
            return cached.drop("lock_digest")
    frames = []
    folder = dataset_dir("interim", DATASET_ID, root=root) / FEATURES_DIR
    for path in sorted(folder.glob(f"*{SUFFIX}")):
        frame = read_features(path)
        groups = group_columns(frame.columns)
        keep = [c for cols in groups.values() for c in cols]
        labels = [f"label:{name}" for name in all_labels()]
        frames.append(
            frame.select("timestamp", *keep, *labels).with_columns(
                pl.lit(path.name.removesuffix(SUFFIX)).alias("person")
            )
        )
    examples = pl.concat(frames).with_columns(pl.col("^label:.*$").cast(pl.Int8))
    examples = examples.select("person", pl.exclude("person"))
    cache.parent.mkdir(parents=True, exist_ok=True)
    examples.with_columns(pl.lit(digest).alias("lock_digest")).write_parquet(cache)
    return examples
