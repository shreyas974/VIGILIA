"""End-to-end run of the ExtraSensory expert pipeline on a synthetic stand-in.

SYNTHETIC DATA: ten made-up people with random features in the real column layout. This checks
that develop freezes models, that test refuses changed code and logs the opening before scoring,
and that the report has every pre-registered result; no real test person is touched.
"""

from __future__ import annotations

import functools
import hashlib
import json
import shutil
from pathlib import Path

import numpy as np
import polars as pl
import pytest

from vigilia.data import splits
from vigilia.data.lock import read_lock
from vigilia.data.opening import is_logged
from vigilia.evaluation import bootstrap
from vigilia.movement import extrasensory as es
from vigilia.movement import run
from vigilia.movement.experts import Booster

REPO = Path(__file__).resolve().parents[1]


def _fake_examples(columns: list[str], people: list[str], rng: np.random.Generator) -> pl.DataFrame:
    rows = 150
    frames = []
    for person in people:
        y = {label: (rng.random(rows) < 0.3).astype(float) for label in es.all_labels()}
        data: dict[str, object] = {"person": [person] * rows, "timestamp": np.arange(rows) * 60}
        for c in columns:
            values = rng.normal(size=rows)
            if c.startswith("raw_acc"):
                values += y["FIX_walking"]
            data[c] = values
        for label in es.all_labels():
            values = y[label].copy()
            values[rng.random(rows) < 0.1] = np.nan  # left blank by the participant
            data[f"label:{label}"] = values
        frames.append(pl.DataFrame(data))
    frame = pl.concat(frames).with_columns(pl.col("^label:.*$").fill_nan(None).cast(pl.Int8))
    return frame


def test_develop_then_test(
    tmp_path: Path, fake_repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    lock = "configs/data_locks/extrasensory.lock.json"
    (fake_repo / lock).parent.mkdir(parents=True)
    shutil.copy(REPO / lock, fake_repo / lock)
    log = fake_repo / "docs" / "protocol" / "test_opening_log.md"
    log.parent.mkdir(parents=True)
    log.write_text(  # an empty log: the real one already records the real opening
        "| Date | Dataset | Split | Protocol version | Commit | Opened by | Reason |\n"
        "| --- | --- | --- | --- | --- | --- | --- |\n",
        encoding="utf-8",
    )
    for package in ("movement", "fusion", "evaluation"):
        shutil.copytree(REPO / "src" / "vigilia" / package, fake_repo / "src" / "vigilia" / package)
    people = [f"P{i}" for i in range(10)]
    split = {
        "dataset": "extrasensory",
        "folds": [
            {
                "fold": k,
                "test": people[2 * k : 2 * k + 2],
                "inner_validation": people[(2 * k + 2) % 10 : (2 * k + 2) % 10 + 2],
            }
            for k in range(5)
        ],
    }
    content = splits.render(split)
    folder = fake_repo / splits.SPLITS_DIR
    folder.mkdir(parents=True)
    (folder / "extrasensory.json").write_bytes(content)
    (folder / splits.DIGESTS).write_text(
        f"{hashlib.sha256(content).hexdigest()}  extrasensory.json\n"
    )
    root = tmp_path / "data"
    columns = [
        *(f"raw_acc:f{i}" for i in range(3)),
        "raw_acc:magnitude_stats:std",
        "proc_gyro:f0",
        "location:max_speed",
        "location:f1",
        "audio_naive:f0",
        "audio_properties:f1",
    ]
    examples = _fake_examples(columns, people, np.random.default_rng(0))
    cache = root / "processed" / "extrasensory" / es.CACHE
    cache.parent.mkdir(parents=True)
    digest = read_lock(es.DATASET_ID, repo=fake_repo).digest()
    examples.with_columns(pl.lit(digest).alias("lock_digest")).write_parquet(cache)
    monkeypatch.setattr(Booster, "ROUNDS", 5)
    monkeypatch.setattr(Booster, "PARAMS", {**Booster.PARAMS, "min_data_in_leaf": 5})
    monkeypatch.setattr(
        run, "unit_bootstrap", functools.partial(bootstrap.unit_bootstrap, resamples=50)
    )

    card = run.develop(root, fake_repo)
    assert len(card["folds"]) == 5
    assert len(card["folds"][0]["models"]) == 10 * 6  # 3 groups and 3 joint models per label
    assert "uses_learned_weights" in card["stacking"]
    assert not is_logged(es.DATASET_ID, run.TEST_SPLIT, repo=fake_repo)

    report = run.test(root, fake_repo, opened_by="unit test")
    assert is_logged(es.DATASET_ID, run.TEST_SPLIT, repo=fake_repo)
    assert report["people"] == 10
    assert set(report["H3"]["macro_f1"]) == {"expert", "majority", "rule"}
    assert report["H3"]["macro_f1"]["expert"] > report["H3"]["macro_f1"]["majority"]
    assert set(report["H5"]) == {"0.0", "0.25", "0.5"}
    assert "fused_calibration" in report["H5"]["0.0"]
    saved = json.loads((fake_repo / "docs" / "results" / "extrasensory_test.json").read_text())
    assert saved["H3"]["stronger_baseline"] in ("majority", "rule")
    predictions = pl.read_parquet(root / "processed" / "extrasensory" / "test_predictions.parquet")
    assert predictions.height == examples.height

    (fake_repo / "src" / "vigilia" / "movement" / "experts.py").write_text("# changed\n")
    with pytest.raises(RuntimeError, match="changed"):
        run.test(root, fake_repo, opened_by="unit test")
