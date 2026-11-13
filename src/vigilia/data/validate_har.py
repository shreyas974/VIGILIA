"""Validation of the two UCI activity datasets: UCI HAR and WISDM 2019.

Both are reconciled with the instance counts the UCI repository states on their pages (read 13 Nov
2026): 10,299 windows for UCI HAR and 15,630,426 readings for WISDM 2019. The checks also cover
file layout, value ranges, subject ids and, for UCI HAR, that no person is in both train and test.

Usage::

    python -m vigilia.data.validate_har uci_har
    python -m vigilia.data.validate_har wisdm_2019
"""

from __future__ import annotations

import argparse
import datetime as dt
from collections import Counter
from collections.abc import Callable
from pathlib import Path

import polars as pl

from vigilia.data.lock import read_lock, verify_lock
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.data.report import Check, DatasetReport, unpacked_missing, write

Clock = Callable[[], dt.datetime]

UCI_HAR_DIR = "human_activity_recognition_using_smartphones/UCI HAR Dataset/UCI HAR Dataset"
UCI_HAR_INSTANCES = 10_299
UCI_HAR_FEATURES = 561
UCI_HAR_WINDOW = 128
UCI_HAR_SUBJECTS = 30
UCI_HAR_SIGNALS = tuple(
    f"{kind}_{axis}" for kind in ("body_acc", "body_gyro", "total_acc") for axis in "xyz"
)

WISDM_RAW = (
    "wisdm_smartphone_and_smartwatch_activity_and_biometrics_dataset/"
    "wisdm-dataset/wisdm-dataset/raw"
)
WISDM_INSTANCES = 15_630_426
WISDM_SUBJECTS = frozenset(range(1600, 1651))
WISDM_ACTIVITIES = frozenset("ABCDEFGHIJKLMOPQRS")  # 18 codes; there is no N


def _now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


def _check(name: str, passed: bool, detail: str) -> Check:
    return Check(name=name, passed=bool(passed), detail=detail)


def _rows(path: Path) -> list[list[str]]:
    return [line.split() for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def _numeric(rows: list[list[str]]) -> bool:
    try:
        for row in rows:
            for value in row:
                float(value)
    except ValueError:
        return False
    return True


def validate_uci_har(*, root: Path, repo: Path, now: Clock = _now) -> DatasetReport:
    """Validate UCI HAR."""
    lock = read_lock("uci_har", repo=repo)
    base = dataset_dir("interim", "uci_har", root=root) / UCI_HAR_DIR
    checks = [
        _check("Files match the lock", not verify_lock(lock, root=root), f"{len(lock.files)} files")
    ]
    absent = [f for f in [base] if not f.is_dir()]
    if absent:
        return unpacked_missing(
            dataset_id="uci_har",
            folders=absent,
            root=root,
            lock_digest=lock.digest(),
            checks=checks,
            command="python -m vigilia.data.validate_har uci_har",
            validated_at=now().replace(microsecond=0),
        )
    features = _rows(base / "features.txt")
    activities = {int(code): name for code, name in _rows(base / "activity_labels.txt")}
    checks.append(
        _check("561 features listed", len(features) == UCI_HAR_FEATURES, f"{len(features)}")
    )
    checks.append(
        _check("6 activities listed", len(activities) == 6, ", ".join(activities.values()))
    )

    totals: dict[str, int] = {}
    subjects: dict[str, set[int]] = {}
    labels: Counter[str] = Counter()
    for split in ("train", "test"):
        x = _rows(base / split / f"X_{split}.txt")
        y = [int(r[0]) for r in _rows(base / split / f"y_{split}.txt")]
        s = [int(r[0]) for r in _rows(base / split / f"subject_{split}.txt")]
        totals[split] = len(x)
        subjects[split] = set(s)
        labels.update(activities.get(code, f"unknown {code}") for code in y)
        widths = {len(r) for r in x}
        checks.append(
            _check(
                f"{split}: one label and one person per window",
                len(x) == len(y) == len(s),
                f"{len(x):,} windows, {len(y):,} labels, {len(s):,} people",
            )
        )
        checks.append(
            _check(
                f"{split}: 561 numeric features per window",
                widths == {UCI_HAR_FEATURES} and _numeric(x),
                f"widths {sorted(widths)}",
            )
        )
        checks.append(
            _check(
                f"{split}: labels 1-6 and people 1-30",
                set(y) <= set(activities) and all(1 <= p <= UCI_HAR_SUBJECTS for p in s),
                f"labels {sorted(set(y))}",
            )
        )
        signals = base / split / "Inertial Signals"
        bad = [
            name
            for name in UCI_HAR_SIGNALS
            if {len(r) for r in _rows(signals / f"{name}_{split}.txt")} != {UCI_HAR_WINDOW}
            or len(_rows(signals / f"{name}_{split}.txt")) != len(x)
        ]
        checks.append(
            _check(
                f"{split}: 9 raw signals of 128 samples per window",
                not bad,
                "failing: " + (", ".join(bad) or "none"),
            )
        )
    total = sum(totals.values())
    checks.append(
        _check(
            "Windows match the publisher",
            total == UCI_HAR_INSTANCES,
            f"{total:,}; published {UCI_HAR_INSTANCES:,}",
        )
    )
    shared = subjects["train"] & subjects["test"]
    checks.append(
        _check("No person in both train and test", not shared, f"shared: {sorted(shared)}")
    )
    checks.append(
        _check(
            "30 people in all",
            len(subjects["train"] | subjects["test"]) == UCI_HAR_SUBJECTS,
            f"{len(subjects['train'] | subjects['test'])}",
        )
    )
    facts = [
        ("Windows (train / test)", f"{totals['train']:,} / {totals['test']:,}"),
        ("People (train / test)", f"{len(subjects['train'])} / {len(subjects['test'])}"),
        *((f"Windows labelled {name}", f"{labels[name]:,}") for name in activities.values()),
    ]
    return DatasetReport(
        dataset_id="uci_har",
        validated_at=now().replace(microsecond=0),
        lock_digest=lock.digest(),
        command="python -m vigilia.data.validate_har uci_har",
        checks=tuple(checks),
        facts=tuple(facts),
    )


def read_wisdm(path: Path) -> pl.DataFrame:
    """One WISDM raw file; each line is ``subject,activity,timestamp,x,y,z;``."""
    frame = pl.read_csv(
        path,
        has_header=False,
        new_columns=["subject", "activity", "timestamp", "x", "y", "z"],
        schema_overrides={"subject": pl.Int64, "activity": pl.String, "timestamp": pl.Int64},
        infer_schema=False,
    )
    return frame.with_columns(
        pl.col("subject").cast(pl.Int64, strict=False),
        pl.col("timestamp").cast(pl.Int64, strict=False),
        pl.col("x", "y").cast(pl.Float64, strict=False),
        pl.col("z").str.strip_chars_end(";").cast(pl.Float64, strict=False),
    )


def validate_wisdm(*, root: Path, repo: Path, now: Clock = _now) -> DatasetReport:
    """Validate WISDM 2019 raw readings."""
    lock = read_lock("wisdm_2019", repo=repo)
    raw = dataset_dir("interim", "wisdm_2019", root=root) / WISDM_RAW
    checks = [
        _check("Files match the lock", not verify_lock(lock, root=root), f"{len(lock.files)} files")
    ]
    absent = [f for f in [raw] if not f.is_dir()]
    if absent:
        return unpacked_missing(
            dataset_id="wisdm_2019",
            folders=absent,
            root=root,
            lock_digest=lock.digest(),
            checks=checks,
            command="python -m vigilia.data.validate_har wisdm_2019",
            validated_at=now().replace(microsecond=0),
        )
    rows_by_stream: dict[str, int] = {}
    activities: set[str] = set()
    unparsed = mismatched = 0
    copies: dict[str, int] = {}
    copied_subjects: set[int] = set()
    for device in ("phone", "watch"):
        for sensor in ("accel", "gyro"):
            stream = f"{device}/{sensor}"
            files = sorted((raw / device / sensor).glob(f"data_*_{sensor}_{device}.txt"))
            ids = {int(f.name.split("_")[1]) for f in files}
            checks.append(
                _check(
                    f"{stream}: one file per subject 1600-1650",
                    ids == WISDM_SUBJECTS,
                    f"{len(files)} files",
                )
            )
            count = 0
            for path in files:
                frame = read_wisdm(path)
                count += frame.height
                unparsed += int(
                    frame.select(pl.any_horizontal(pl.all().is_null())).to_series().sum()
                )
                mismatched += int((frame["subject"] != int(path.name.split("_")[1])).sum())
                activities |= set(frame["activity"].drop_nulls().unique().to_list())
                extra = frame.height - frame.unique().height
                if extra:
                    copies[stream] = copies.get(stream, 0) + extra
                    copied_subjects.add(int(path.name.split("_")[1]))
            rows_by_stream[stream] = count
    total = sum(rows_by_stream.values())
    checks.append(
        _check(
            "Readings match the publisher",
            total == WISDM_INSTANCES,
            f"{total:,}; published {WISDM_INSTANCES:,}",
        )
    )
    checks.append(
        _check("Every line parses", unparsed == 0, f"{unparsed:,} lines with an unreadable field")
    )
    checks.append(
        _check(
            "Subject in each line matches its file", mismatched == 0, f"{mismatched:,} lines differ"
        )
    )
    checks.append(
        _check(
            "Activity codes are the 18 documented ones",
            activities == WISDM_ACTIVITIES,
            f"found {''.join(sorted(activities))}",
        )
    )
    facts = [(f"Readings: {stream}", f"{rows:,}") for stream, rows in rows_by_stream.items()]
    facts.append(
        (
            "Exact duplicate lines (included in the published total)",
            (
                ", ".join(f"{s} {n:,}" for s, n in copies.items())
                + f"; subjects {sorted(copied_subjects)}"
            )
            if copies
            else "none",
        )
    )
    return DatasetReport(
        dataset_id="wisdm_2019",
        validated_at=now().replace(microsecond=0),
        lock_digest=lock.digest(),
        command="python -m vigilia.data.validate_har wisdm_2019",
        checks=tuple(checks),
        facts=tuple(facts),
    )


VALIDATORS = {"uci_har": validate_uci_har, "wisdm_2019": validate_wisdm}


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("dataset_id", choices=sorted(VALIDATORS))
    args = parser.parse_args(argv)
    repo = repo_root()
    report = VALIDATORS[args.dataset_id](root=data_root(), repo=repo)
    path = write(report, repo=repo)
    print(f"{'passed' if report.passed else 'FAILED'}: report written to {path}")
    return 0 if report.passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
