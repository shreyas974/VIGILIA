"""FSD50K clip labels mapped to the label file's sound targets.

FSD50K's ground truth (``FSD50K.ground_truth/{dev,eval}.csv``) gives each clip its AudioSet MIDs,
already propagated up the ontology by the publisher, and for the development set the publisher's
train/val split. A clip is a target clip when any of its MIDs is one of the 15 target classes
(class-agnostic, protocol v1, section 2); target groups and hard negatives are recorded too.

The evaluation file is the H2 test set and is read only after its opening is logged.
"""

from __future__ import annotations

import csv
from pathlib import Path

import polars as pl

from vigilia.data.opening import require_logged
from vigilia.data.paths import dataset_dir
from vigilia.protocol import load_labels

DATASET_ID = "fsd50k"
TRUTH_DIR = Path("FSD50K.ground_truth") / "FSD50K.ground_truth"
TEST_SPLIT = "evaluation split (H2)"


def _truth_dir(root: Path) -> Path:
    base = dataset_dir("interim", DATASET_ID, root=root)
    for candidate in (base / TRUTH_DIR, base / "FSD50K.ground_truth"):
        if candidate.is_dir():
            return candidate
    raise FileNotFoundError(f"FSD50K ground truth not unpacked under {base}")


def _read(path: Path) -> pl.DataFrame:
    with path.open(newline="") as handle:
        rows = list(csv.DictReader(handle))
    sound = load_labels().sound
    groups = sound.target_groups
    targets = {mid for group in groups.values() for mid in group}
    records = []
    for row in rows:
        mids = set(row["mids"].split(","))
        records.append(
            {
                "clip": row["fname"],
                "split": row.get("split", "eval"),
                "target": bool(mids & targets),
                **{f"group_{name}": bool(mids & set(group)) for name, group in groups.items()},
                "hard_negative": bool(mids & set(sound.hard_negatives)),
                "mids": row["mids"],
            }
        )
    return pl.DataFrame(records)


def development_labels(root: Path) -> pl.DataFrame:
    """Labels of the development clips with the publisher's train/val split."""
    return _read(_truth_dir(root) / "dev.csv")


def evaluation_labels(root: Path, repo: Path) -> pl.DataFrame:
    """Labels of the evaluation clips; refuses unless the opening is logged."""
    require_logged(DATASET_ID, TEST_SPLIT, repo=repo)
    return _read(_truth_dir(root) / "eval.csv")


def vocabulary_coverage(root: Path) -> dict[str, bool]:
    """Which target classes appear in FSD50K's 200-class vocabulary."""
    with (_truth_dir(root) / "vocabulary.csv").open(newline="") as handle:
        mids = {row[2] for row in csv.reader(handle) if len(row) >= 3}
    groups = load_labels().sound.target_groups
    return {name: mid in mids for group in groups.values() for mid, name in group.items()}
