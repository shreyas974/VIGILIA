"""Tests for the file-dataset validators and their reports.

SYNTHETIC DATA: every file here is a tiny invented copy of a dataset's layout, built by the test.
Publisher totals are shrunk to match through monkeypatching; real totals are checked only by the
validators run against the real downloads.
"""

from __future__ import annotations

import datetime as dt
import gzip
import hashlib
from pathlib import Path

import pytest

from vigilia.data import validate_extrasensory as es
from vigilia.data import validate_geolife as gl
from vigilia.data import validate_har as har
from vigilia.data.lock import DataLock, LockedFile, write_lock
from vigilia.data.paths import DATA_ENV_VAR
from vigilia.data.report import Check, DatasetReport, render, write
from vigilia.protocol import load_labels

WHEN = dt.datetime(2026, 11, 13, tzinfo=dt.UTC)


def _lock(dataset_id: str, root: Path, repo: Path) -> None:
    content = b"synthetic archive"
    path = root / "raw" / dataset_id / "a.zip"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)
    entry = LockedFile(
        path=f"raw/{dataset_id}/a.zip",
        url="https://example.org/a.zip",
        retrieved_at=WHEN,
        size_bytes=len(content),
        sha256=hashlib.sha256(content).hexdigest(),
    )
    write_lock(DataLock(dataset_id=dataset_id, files=(entry,)), repo=repo)


def _write(path: Path, text: str, *, compress: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    data = text.encode("utf-8")
    path.write_bytes(gzip.compress(data) if compress else data)


def test_report_rendering(fake_repo: Path) -> None:
    report = DatasetReport(
        dataset_id="demo",
        validated_at=WHEN,
        lock_digest="0" * 64,
        command="python -m demo",
        checks=(
            Check(name="a", passed=True, detail="ok"),
            Check(name="b", passed=False, detail="x"),
        ),
        facts=(("Rows", "3"),),
    )
    assert not report.passed
    text = render(report)
    assert "**Failed: 1 of 2 checks passed.**" in text
    assert "| b | **FAIL** | x |" in text
    assert write(report, repo=fake_repo).read_text(encoding="utf-8") == text


# ExtraSensory ---------------------------------------------------------------------------------


def _extrasensory(root: Path, *, bad_label: bool = False) -> list[str]:
    base = root / "interim" / "extrasensory"
    people = [f"PERSON-{i}" for i in range(5)]
    mov = load_labels().movement
    labels = [
        *mov.extrasensory_state_labels,
        *mov.extrasensory_context_labels,
        *mov.phone_position_labels,
    ]
    header = [
        "timestamp",
        "raw_acc:magnitude_stats:mean",
        *(f"label:{n}" for n in labels),
        "label_source",
    ]
    for i, person in enumerate(people):
        rows = []
        for t in range(3):
            value = "2" if bad_label and i == 0 and t == 0 else ("1" if t == 0 else "0")
            source = "-1" if t == 2 else "2"
            label_values = ["nan" if t == 2 else value] * len(labels)
            rows.append(",".join([str(1000 + t * 60), "0.5", *label_values, source]))
        _write(
            base / es.FEATURES_DIR / f"{person}.features_labels.csv.gz",
            "\n".join([",".join(header), *rows]) + "\n",
            compress=True,
        )
        _write(
            base / es.ORIGINAL_DIR / f"{person}.original_labels.csv.gz",
            "timestamp\n1000\n",
            compress=True,
        )
        _write(
            base / es.LOCATION_DIR / f"{person}.absolute_locations.csv.gz",
            "timestamp,latitude,longitude\n1000,32.88,-117.23\n1060,nan,nan\n",
            compress=True,
        )
    folds = base / es.FOLDS_DIR
    for k, person in enumerate(people):
        _write(folds / f"fold_{k}_test_android_uuids.txt", f"{person}\n")
        _write(folds / f"fold_{k}_test_iphone_uuids.txt", "")
        others = [p for p in people if p != person]
        _write(folds / f"fold_{k}_train_android_uuids.txt", "\n".join(others) + "\n")
        _write(folds / f"fold_{k}_train_iphone_uuids.txt", "")
    return people


@pytest.fixture
def small_extrasensory(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(es, "USERS", 5)
    monkeypatch.setattr(es, "PUBLISHED_LABELLED", (2, 2, 2))
    monkeypatch.setattr(es, "PUBLISHED_UNLABELLED", (1, 1, 1))


@pytest.mark.usefixtures("small_extrasensory")
def test_extrasensory_passes_on_a_consistent_copy(tmp_path: Path, fake_repo: Path) -> None:
    _extrasensory(tmp_path)
    _lock("extrasensory", tmp_path, fake_repo)
    report = es.validate(root=tmp_path, repo=fake_repo, now=lambda: WHEN)
    assert report.passed, [c for c in report.checks if not c.passed]
    facts = dict(report.facts)
    assert facts["Labelled examples"] == "10"
    assert facts["Examples with an absolute location"] == "5"


@pytest.mark.usefixtures("small_extrasensory")
def test_extrasensory_catches_bad_labels_and_broken_folds(tmp_path: Path, fake_repo: Path) -> None:
    people = _extrasensory(tmp_path, bad_label=True)
    _write(
        tmp_path / "interim/extrasensory" / es.FOLDS_DIR / "fold_1_test_android_uuids.txt",
        f"{people[0]}\n",
    )
    _lock("extrasensory", tmp_path, fake_repo)
    failed = {c.name for c in es.validate(root=tmp_path, repo=fake_repo).checks if not c.passed}
    assert "Label values are 0, 1 or empty" in failed
    assert "Test folds partition the people" in failed


# UCI HAR and WISDM ----------------------------------------------------------------------------


def _uci_har(root: Path) -> None:
    base = root / "interim" / "uci_har" / har.UCI_HAR_DIR
    _write(base / "features.txt", "".join(f"{i} f{i}\n" for i in range(1, 562)))
    _write(base / "activity_labels.txt", "".join(f"{i} A{i}\n" for i in range(1, 7)))
    for split, people in (("train", [1, 2, 1]), ("test", [3, 3])):
        n = len(people)
        _write(
            base / split / f"X_{split}.txt",
            "".join(" " + " ".join(["0.1"] * 561) + "\n" for _ in range(n)),
        )
        _write(base / split / f"y_{split}.txt", "".join(f"{(i % 6) + 1}\n" for i in range(n)))
        _write(base / split / f"subject_{split}.txt", "".join(f"{p}\n" for p in people))
        for name in har.UCI_HAR_SIGNALS:
            _write(
                base / split / "Inertial Signals" / f"{name}_{split}.txt",
                "".join(" ".join(["0.0"] * 128) + "\n" for _ in range(n)),
            )


def test_uci_har(tmp_path: Path, fake_repo: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(har, "UCI_HAR_INSTANCES", 5)
    monkeypatch.setattr(har, "UCI_HAR_SUBJECTS", 3)
    _uci_har(tmp_path)
    _lock("uci_har", tmp_path, fake_repo)
    report = har.validate_uci_har(root=tmp_path, repo=fake_repo, now=lambda: WHEN)
    assert report.passed, [c for c in report.checks if not c.passed]

    subjects = tmp_path / "interim/uci_har" / har.UCI_HAR_DIR / "test" / "subject_test.txt"
    subjects.write_text("1\n3\n", encoding="utf-8")
    failed = {
        c.name for c in har.validate_uci_har(root=tmp_path, repo=fake_repo).checks if not c.passed
    }
    assert failed == {"No person in both train and test"}


def _wisdm(root: Path, *, broken_line: bool = False) -> None:
    raw = root / "interim" / "wisdm_2019" / har.WISDM_RAW
    for device in ("phone", "watch"):
        for sensor in ("accel", "gyro"):
            for subject in (1600, 1601):
                lines = [f"{subject},A,100,0.1,0.2,0.3;", f"{subject},B,200,0.1,0.2,0.3;"]
                if broken_line and device == "phone" and sensor == "accel" and subject == 1600:
                    lines.append(f"{subject},B,300,oops,0.2,0.3;")
                _write(
                    raw / device / sensor / f"data_{subject}_{sensor}_{device}.txt",
                    "\n".join(lines) + "\n",
                )


def test_wisdm(tmp_path: Path, fake_repo: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(har, "WISDM_SUBJECTS", frozenset({1600, 1601}))
    monkeypatch.setattr(har, "WISDM_ACTIVITIES", frozenset("AB"))
    monkeypatch.setattr(har, "WISDM_INSTANCES", 16)
    _wisdm(tmp_path)
    _lock("wisdm_2019", tmp_path, fake_repo)
    assert har.validate_wisdm(root=tmp_path, repo=fake_repo, now=lambda: WHEN).passed

    _wisdm(tmp_path, broken_line=True)
    failed = {
        c.name for c in har.validate_wisdm(root=tmp_path, repo=fake_repo).checks if not c.passed
    }
    assert failed == {"Readings match the publisher", "Every line parses"}


# GeoLife --------------------------------------------------------------------------------------


def _geolife(root: Path, *, bad_point: bool = False) -> None:
    data = root / "interim" / "geolife" / gl.DATA_DIR
    header = (
        "Geolife trajectory\nWGS 84\nAltitude is in Feet\nReserved 3\n"
        "0,2,255,My Track,0,0,2,8421376\n0\n"
    )
    for user in ("000", "001"):
        latitude = "400.1666667" if bad_point and user == "000" else "39.9066"
        points = (
            f"{latitude},116.3855,0,492,40097.58,2009-10-11,14:04:30\n"
            "39.9065,116.3856,0,492,40097.59,2009-10-11,14:04:35\n"
        )
        _write(data / user / "Trajectory" / "20091011140430.plt", header + points)
    _write(
        data / "000" / "labels.txt",
        "Start Time\tEnd Time\tTransportation Mode\n"
        "2009/10/11 14:04:30\t2009/10/11 14:10:00\twalk\n",
    )


def test_geolife(tmp_path: Path, fake_repo: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(gl, "PUBLISHED_USERS", 2)
    monkeypatch.setattr(gl, "PUBLISHED_TRAJECTORIES", 2)
    monkeypatch.setattr(gl, "PUBLISHED_POINTS", 4)
    _geolife(tmp_path)
    _lock("geolife", tmp_path, fake_repo)
    report = gl.validate(root=tmp_path, repo=fake_repo, now=lambda: WHEN)
    assert report.passed, [c for c in report.checks if not c.passed]
    assert dict(report.facts)["Labelled segments: walk"] == "1"

    _geolife(tmp_path, bad_point=True)
    failed = {c.name for c in gl.validate(root=tmp_path, repo=fake_repo).checks if not c.passed}
    assert failed == {"Impossible coordinates within tolerance (removed in processing)"}


# Command lines --------------------------------------------------------------------------------


@pytest.mark.usefixtures("small_extrasensory")
def test_command_lines(tmp_path: Path, fake_repo: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.chdir(fake_repo)
    monkeypatch.setenv(DATA_ENV_VAR, str(tmp_path))
    monkeypatch.setattr(gl, "PUBLISHED_USERS", 2)
    monkeypatch.setattr(gl, "PUBLISHED_TRAJECTORIES", 2)
    monkeypatch.setattr(gl, "PUBLISHED_POINTS", 4)
    _extrasensory(tmp_path)
    _geolife(tmp_path)
    for dataset in ("extrasensory", "geolife", "uci_har"):
        _lock(dataset, tmp_path, fake_repo)
    assert es.main([]) == 0
    assert gl.main([]) == 0
    assert har.main(["uci_har"]) == 1  # no UCI HAR files were created
    for dataset in ("extrasensory", "geolife", "uci_har"):
        assert (fake_repo / "docs/data/validation" / f"{dataset}.md").is_file()
