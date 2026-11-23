"""Tests for the data splits: partitions by person, stable files and digest checks.

SYNTHETIC DATA: the fold files, user folders and subject lists are made up by the test.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from vigilia.data import splits


def _fake_data(root: Path) -> None:
    folds = root / "interim" / "extrasensory" / splits.EXTRASENSORY_FOLDS
    folds.mkdir(parents=True)
    for k in range(5):
        for platform in ("android", "iphone"):
            people = [f"{platform}-{k}-{i}" for i in range(2)]
            (folds / f"fold_{k}_test_{platform}_uuids.txt").write_text("\n".join(people) + "\n")
    geolife = root / "interim" / "geolife" / splits.GEOLIFE_DATA
    for user in range(10):
        (geolife / f"{user:03d}").mkdir(parents=True)
    har = root / "interim" / "uci_har" / splits.UCI_HAR_DIR
    for part, subjects in (("train", [1, 1, 3, 5]), ("test", [2, 4, 4])):
        (har / part).mkdir(parents=True)
        (har / part / f"subject_{part}.txt").write_text("\n".join(map(str, subjects)) + "\n")


def test_splits_partition_people(tmp_path: Path, fake_repo: Path) -> None:
    root = tmp_path / "data"
    _fake_data(root)
    digests = splits.write(root, fake_repo)
    assert set(digests) == set(splits.SPLITTERS)
    es = splits.load("extrasensory", fake_repo)
    tests = [p for fold in es["folds"] for p in fold["test"]]
    assert len(tests) == len(set(tests)) == 20
    for fold in es["folds"]:
        assert not set(fold["inner_validation"]) & set(fold["test"])
    geo = splits.load("geolife", fake_repo)
    assert (len(geo["train"]), len(geo["validation"]), len(geo["test"])) == (6, 2, 2)
    assert sorted(geo["train"] + geo["validation"] + geo["test"]) == [f"{u:03d}" for u in range(10)]
    har = splits.load("uci_har", fake_repo)
    assert (har["train"], har["test"]) == ([1, 3, 5], [2, 4])
    wisdm = splits.load("wisdm_2019", fake_repo)
    assert sorted(int(p) for f in wisdm["folds"] for p in f["test"]) == list(range(1600, 1651))
    assert splits.check(root, fake_repo) == []


def test_splits_are_never_regenerated_differently(tmp_path: Path, fake_repo: Path) -> None:
    root = tmp_path / "data"
    _fake_data(root)
    splits.write(root, fake_repo)
    assert splits.write(root, fake_repo) == splits.read_digests(fake_repo)  # same data: no change
    extra = root / "interim" / "geolife" / splits.GEOLIFE_DATA / "999"
    extra.mkdir()
    assert splits.check(root, fake_repo) == ["geolife"]
    with pytest.raises(RuntimeError, match="never regenerated"):
        splits.write(root, fake_repo)
    extra.rmdir()
    path = fake_repo / splits.SPLITS_DIR / "uci_har.json"
    edited = json.loads(path.read_text())
    edited["test"] = [2]
    path.write_text(json.dumps(edited))
    with pytest.raises(RuntimeError, match="SHA-256"):
        splits.load("uci_har", fake_repo)
    assert splits.check(root, fake_repo) == ["uci_har"]
