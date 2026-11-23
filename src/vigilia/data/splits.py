"""Data splits (protocol v1, section 3), written to ``configs/splits/`` with their SHA-256 digests.

Every split is by person except San Francisco, which is by time. A split is generated once,
before any model is trained on the dataset, and later runs read the file instead of regenerating
it. ``check`` regenerates each split from the data and confirms it matches the file byte for byte,
so a split can never drift silently.

- ExtraSensory: the publisher's 5-fold split by person. For outer fold k, the inner validation
  people (calibration and thresholds, section 7) are the test people of fold (k + 1) mod 5, who are
  among fold k's training people.
- GeoLife: 60% / 20% / 20% of people for train, validation and test, by seeded permutation.
- UCI HAR: the publisher's split into training and test volunteers.
- WISDM 2019: 5 folds by person, by seeded permutation.
- San Francisco closed calls: train 2015-2023, tune 2024, test 2025.

Usage::

    python -m vigilia.data.splits write
    python -m vigilia.data.splits check
"""

from __future__ import annotations

import argparse
import hashlib
import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np

from vigilia.data.paths import data_root, dataset_dir, repo_root

SEED = 20_261_113
SPLITS_DIR = Path("configs") / "splits"
DIGESTS = "SHA256SUMS"
EXTRASENSORY_FOLDS = "cv5Folds/cv_5_folds"
GEOLIFE_DATA = "Geolife_Trajectories_1.3/Geolife Trajectories 1.3/Data"
UCI_HAR_DIR = "human_activity_recognition_using_smartphones/UCI HAR Dataset/UCI HAR Dataset"
WISDM_SUBJECTS = range(1600, 1651)


def _ids(path: Path) -> list[str]:
    return [line.strip() for line in path.read_text().splitlines() if line.strip()]


def extrasensory(root: Path) -> dict[str, Any]:
    """The published folds, with the inner validation fold for each outer fold."""
    folder = dataset_dir("interim", "extrasensory", root=root) / EXTRASENSORY_FOLDS
    tests = []
    for fold in range(5):
        people: list[str] = []
        for platform in ("android", "iphone"):
            people += _ids(folder / f"fold_{fold}_test_{platform}_uuids.txt")
        tests.append(sorted(people))
    folds = [
        {"fold": k, "test": tests[k], "inner_validation": tests[(k + 1) % 5]} for k in range(5)
    ]
    return {
        "dataset": "extrasensory",
        "unit": "person",
        "method": "publisher's 5-fold split (cv5Folds.zip); inner validation = next fold's test",
        "folds": folds,
    }


def _permute(people: list[str], seed: int) -> list[str]:
    order = np.random.default_rng(seed).permutation(len(people))
    return [people[i] for i in order]


def geolife(root: Path) -> dict[str, Any]:
    """60% / 20% / 20% of people."""
    data = dataset_dir("interim", "geolife", root=root) / GEOLIFE_DATA
    people = _permute(sorted(p.name for p in data.iterdir() if p.is_dir()), SEED)
    n_train, n_valid = round(0.6 * len(people)), round(0.2 * len(people))
    return {
        "dataset": "geolife",
        "unit": "person",
        "method": f"seeded permutation (seed {SEED}) of sorted user folders; 60/20/20",
        "train": sorted(people[:n_train]),
        "validation": sorted(people[n_train : n_train + n_valid]),
        "test": sorted(people[n_train + n_valid :]),
    }


def uci_har(root: Path) -> dict[str, Any]:
    """The publisher's training and test volunteers."""
    base = dataset_dir("interim", "uci_har", root=root) / UCI_HAR_DIR

    def subjects(part: str) -> list[int]:
        return sorted({int(s) for s in _ids(base / part / f"subject_{part}.txt")})

    return {
        "dataset": "uci_har",
        "unit": "person",
        "method": "publisher's split (subject_train.txt, subject_test.txt)",
        "train": subjects("train"),
        "test": subjects("test"),
    }


def wisdm(root: Path) -> dict[str, Any]:
    """5 folds by person (the 51 subjects 1600-1650)."""
    del root  # the subject numbers are stated by the publisher
    people = _permute([str(s) for s in WISDM_SUBJECTS], SEED)
    return {
        "dataset": "wisdm_2019",
        "unit": "person",
        "method": f"seeded permutation (seed {SEED}) of subjects 1600-1650, dealt into 5 folds",
        "folds": [{"fold": k, "test": sorted(people[k::5], key=int)} for k in range(5)],
    }


def sf_dispatch(root: Path) -> dict[str, Any]:
    """Time-based split; dates are local (America/Los_Angeles), end dates exclusive."""
    del root
    return {
        "dataset": "sf_dispatch_closed",
        "unit": "calendar week (Monday to Sunday, local time)",
        "method": "by time (protocol v1, section 3)",
        "train": ["2015-01-01", "2024-01-01"],
        "tune": ["2024-01-01", "2025-01-01"],
        "test": ["2025-01-01", "2026-01-01"],
        "live": ["2026-01-01", None],
    }


SPLITTERS: dict[str, Callable[[Path], dict[str, Any]]] = {
    "extrasensory": extrasensory,
    "geolife": geolife,
    "uci_har": uci_har,
    "wisdm_2019": wisdm,
    "sf_dispatch_closed": sf_dispatch,
}


def render(split: dict[str, Any]) -> bytes:
    """The file contents for a split (stable key order and layout)."""
    return (json.dumps(split, indent=2, sort_keys=True) + "\n").encode()


def write(root: Path, repo: Path) -> dict[str, str]:
    """Generate every split whose data is present; refuse to overwrite a different existing one."""
    folder = repo / SPLITS_DIR
    folder.mkdir(parents=True, exist_ok=True)
    digests = read_digests(repo)
    for name, splitter in SPLITTERS.items():
        content = render(splitter(root))
        path = folder / f"{name}.json"
        if path.exists() and path.read_bytes() != content:
            raise RuntimeError(f"{path} exists and differs; splits are never regenerated")
        path.write_bytes(content)
        digests[name] = hashlib.sha256(content).hexdigest()
    lines = [f"{digests[name]}  {name}.json\n" for name in sorted(digests)]
    (folder / DIGESTS).write_text("".join(lines), encoding="utf-8")
    return digests


def read_digests(repo: Path) -> dict[str, str]:
    """Digests recorded in ``configs/splits/SHA256SUMS``."""
    path = repo / SPLITS_DIR / DIGESTS
    if not path.exists():
        return {}
    pairs = (line.split() for line in path.read_text(encoding="utf-8").splitlines() if line)
    return {file.removesuffix(".json"): digest for digest, file in pairs}


def load(name: str, repo: Path) -> dict[str, Any]:
    """Read a split after checking its digest."""
    path = repo / SPLITS_DIR / f"{name}.json"
    content = path.read_bytes()
    expected = read_digests(repo).get(name)
    if expected != hashlib.sha256(content).hexdigest():
        raise RuntimeError(f"{path} does not match its recorded SHA-256")
    result: dict[str, Any] = json.loads(content)
    return result


def check(root: Path, repo: Path) -> list[str]:
    """Names of splits whose file no longer matches the data or the recorded digest."""
    problems = []
    for name, splitter in SPLITTERS.items():
        try:
            stored = load(name, repo)
        except (FileNotFoundError, RuntimeError):
            problems.append(name)
            continue
        if render(stored) != render(splitter(root)):
            problems.append(name)
    return problems


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("command", choices=("write", "check"))
    args = parser.parse_args(argv)
    repo, root = repo_root(), data_root()
    if args.command == "write":
        for name, digest in write(root, repo).items():
            print(f"{name}: {digest}")
        return 0
    problems = check(root, repo)
    print("all splits match" if not problems else f"splits that do not match: {problems}")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
