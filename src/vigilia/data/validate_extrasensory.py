"""Validation of the ExtraSensory download.

Checks that the three per-person file groups cover the same 60 people, that the published 5-fold
split is a proper partition by person, that every person's file has the same columns, unique
increasing timestamps and label values of 0, 1 or empty, that the frozen movement labels exist,
that absolute locations are plausible and belong to known examples, and that per-person counts of
labelled and unlabelled examples match the statistics the publisher states on the dataset page.

Usage::

    python -m vigilia.data.validate_extrasensory
"""

from __future__ import annotations

import argparse
import datetime as dt
from collections.abc import Callable
from pathlib import Path

import polars as pl

from vigilia.data.lock import read_lock, verify_lock
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.data.report import Check, DatasetReport, unpacked_missing, write
from vigilia.protocol import load_labels

DATASET_ID = "extrasensory"
COMMAND = "python -m vigilia.data.validate_extrasensory"
USERS = 60
FOLDS = 5

# Per-person statistics stated on http://extrasensory.ucsd.edu (read 13 Nov 2026):
# (minimum, maximum, mean) of labelled and of additional unlabelled examples.
PUBLISHED_LABELLED = (685, 9_706, 5_139)
PUBLISHED_UNLABELLED = (2, 6_218, 1_150)

FEATURES_DIR = "ExtraSensory.per_uuid_features_labels"
ORIGINAL_DIR = "ExtraSensory.per_uuid_original_labels"
LOCATION_DIR = "ExtraSensory.per_uuid_absolute_location"
FOLDS_DIR = "cv5Folds/cv_5_folds"


def _uuids(folder: Path, suffix: str) -> dict[str, Path]:
    return {p.name.removesuffix(suffix): p for p in folder.glob(f"*{suffix}")}


def _fold_ids(folder: Path, fold: int, part: str) -> set[str]:
    ids: set[str] = set()
    for platform in ("android", "iphone"):
        path = folder / f"fold_{fold}_{part}_{platform}_uuids.txt"
        ids |= {line.strip() for line in path.read_text().splitlines() if line.strip()}
    return ids


def _check(name: str, passed: bool, detail: str) -> Check:
    return Check(name=name, passed=bool(passed), detail=detail)


def read_features(path: Path) -> pl.DataFrame:
    """One person's features and labels, with every measurement as a number and ``nan`` as empty.

    The files write missing values as ``nan``; a column that is empty for a whole person would
    otherwise be read as text.
    """
    header = pl.read_csv(path, n_rows=0).columns
    numeric = [c for c in header if c not in ("timestamp", "label_source")]
    frame = pl.read_csv(
        path,
        schema_overrides={c: pl.Float64 for c in numeric}
        | {"timestamp": pl.Int64, "label_source": pl.Int64},
    )
    return frame.with_columns(pl.col(numeric).fill_nan(None))


def _stats(values: list[int]) -> tuple[int, int, int]:
    return min(values), max(values), round(sum(values) / len(values))


def validate(
    *, root: Path, repo: Path, now: Callable[[], dt.datetime] = lambda: dt.datetime.now(dt.UTC)
) -> DatasetReport:
    """Run every check and collect the facts."""
    lock = read_lock(DATASET_ID, repo=repo)
    base = dataset_dir("interim", DATASET_ID, root=root)
    checks = [
        _check("Files match the lock", not verify_lock(lock, root=root), f"{len(lock.files)} files")
    ]
    absent = [
        f
        for f in [base / FEATURES_DIR, base / ORIGINAL_DIR, base / LOCATION_DIR, base / FOLDS_DIR]
        if not f.is_dir()
    ]
    if absent:
        return unpacked_missing(
            dataset_id=DATASET_ID,
            folders=absent,
            root=root,
            lock_digest=lock.digest(),
            checks=checks,
            command=COMMAND,
            validated_at=now().replace(microsecond=0),
        )

    features = _uuids(base / FEATURES_DIR, ".features_labels.csv.gz")
    original = _uuids(base / ORIGINAL_DIR, ".original_labels.csv.gz")
    located = _uuids(base / LOCATION_DIR, ".absolute_locations.csv.gz")
    people = set(features)
    checks.append(_check("60 people", len(people) == USERS, f"{len(people)} people"))
    checks.append(
        _check(
            "Same people in every file group",
            people == set(original) == set(located),
            f"features {len(features)}, original labels {len(original)}, locations {len(located)}",
        )
    )

    folds = base / FOLDS_DIR
    tests = [_fold_ids(folds, k, "test") for k in range(FOLDS)]
    trains = [_fold_ids(folds, k, "train") for k in range(FOLDS)]
    disjoint = all(not (a & b) for i, a in enumerate(tests) for b in tests[i + 1 :])
    partition = disjoint and set().union(*tests) == people
    proper = all(
        not (te & tr) and (te | tr) == people for te, tr in zip(tests, trains, strict=True)
    )
    sizes = ", ".join(str(len(t)) for t in tests)
    checks.append(_check("Test folds partition the people", partition, f"test fold sizes {sizes}"))
    checks.append(_check("Train and test never share a person", proper, f"{FOLDS} folds"))

    mov = load_labels().movement
    frozen = [
        *mov.extrasensory_state_labels,
        *mov.extrasensory_context_labels,
        *mov.phone_position_labels,
    ]
    columns: set[tuple[str, ...]] = set()
    labelled: list[int] = []
    unlabelled: list[int] = []
    bad_time: list[str] = []
    bad_values: list[str] = []
    bad_locations: list[str] = []
    examples = located_examples = 0
    prevalence = {
        name: [0, 0, 0]
        for name in [*mov.extrasensory_state_labels, *mov.extrasensory_context_labels]
    }
    for uuid in sorted(people):
        frame = read_features(features[uuid])
        columns.add(tuple(frame.columns))
        label_cols = [c for c in frame.columns if c.startswith("label:")]
        stamps = frame["timestamp"]
        if not (stamps.is_unique().all() and stamps.is_sorted()):
            bad_time.append(uuid)
        values = frame.select(label_cols).unpivot()["value"].drop_nulls()
        if not values.is_in([0.0, 1.0]).all():
            bad_values.append(uuid)
        # The publisher counts an example as labelled when it has a label source (not -1),
        # i.e. the person reported at least one label for it.
        reported = int((frame["label_source"] != -1).sum())
        labelled.append(reported)
        unlabelled.append(frame.height - reported)
        examples += frame.height
        for name, counts in prevalence.items():
            column = frame[f"label:{name}"]
            counts[0] += int((column == 1).sum())
            counts[1] += int((column == 0).sum())
            counts[2] += int(column.is_null().sum())
        location = pl.read_csv(
            located[uuid], schema_overrides={"latitude": pl.Float64, "longitude": pl.Float64}
        ).with_columns(pl.col("latitude", "longitude").fill_nan(None))
        present = location.filter(
            pl.col("latitude").is_not_null() & pl.col("longitude").is_not_null()
        )
        located_examples += present.height
        in_range = bool(
            present["latitude"].is_between(-90, 90).all()
            and present["longitude"].is_between(-180, 180).all()
        )
        if not (in_range and set(location["timestamp"].to_list()) <= set(stamps.to_list())):
            bad_locations.append(uuid)

    checks.append(
        _check(
            "Same columns for every person",
            len(columns) == 1,
            f"{len(next(iter(columns), ()))} columns",
        )
    )
    names = next(iter(columns), ())
    missing = [f for f in frozen if f"label:{f}" not in names]
    checks.append(
        _check(
            "Frozen movement labels exist",
            not missing,
            "missing: " + (", ".join(missing) or "none"),
        )
    )
    checks.append(
        _check("Timestamps unique and increasing", not bad_time, f"{len(bad_time)} people fail")
    )
    checks.append(
        _check("Label values are 0, 1 or empty", not bad_values, f"{len(bad_values)} people fail")
    )
    checks.append(
        _check(
            "Absolute locations plausible and matched to examples",
            not bad_locations,
            f"{len(bad_locations)} people fail",
        )
    )
    got_l, got_u = _stats(labelled), _stats(unlabelled)
    checks.append(
        _check(
            "Labelled examples per person match the publisher",
            got_l == PUBLISHED_LABELLED,
            f"min, max, mean {got_l}; published {PUBLISHED_LABELLED}",
        )
    )
    checks.append(
        _check(
            "Unlabelled examples per person match the publisher",
            got_u == PUBLISHED_UNLABELLED,
            f"min, max, mean {got_u}; published {PUBLISHED_UNLABELLED}",
        )
    )
    groups = sorted({c.split(":")[0] for c in names if ":" in c and not c.startswith("label")})
    facts: list[tuple[str, str]] = [
        ("People", f"{len(people)}"),
        ("Examples (one per minute when recorded)", f"{examples:,}"),
        ("Labelled examples", f"{sum(labelled):,}"),
        ("Examples with an absolute location", f"{located_examples:,}"),
        ("Feature columns", f"{sum(1 for c in names if ':' in c and not c.startswith('label'))}"),
        ("Sensor groups", ", ".join(groups)),
        ("Label columns", f"{sum(1 for c in names if c.startswith('label:'))}"),
    ]
    for name, (pos, neg, empty) in prevalence.items():
        facts.append((f"label:{name} (yes / no / empty)", f"{pos:,} / {neg:,} / {empty:,}"))
    return DatasetReport(
        dataset_id=DATASET_ID,
        validated_at=now().replace(microsecond=0),
        lock_digest=lock.digest(),
        command=COMMAND,
        checks=tuple(checks),
        facts=tuple(facts),
    )


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None).parse_args(
        argv
    )
    repo = repo_root()
    report = validate(root=data_root(), repo=repo)
    path = write(report, repo=repo)
    print(f"{'passed' if report.passed else 'FAILED'}: report written to {path}")
    return 0 if report.passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
