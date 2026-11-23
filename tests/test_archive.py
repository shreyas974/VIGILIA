"""Tests for the Drive archive commands, with rclone replaced by a recorder.

SYNTHETIC DATA: a made-up raw folder; no network and no real rclone are used.
"""

from __future__ import annotations

import json
import shutil
from collections.abc import Sequence
from pathlib import Path

import pytest

from vigilia.data import archive


@pytest.fixture
def fake_rclone(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(archive, "rclone", lambda: "/usr/bin/rclone")


def test_upload_records_only_after_a_clean_check(
    tmp_path: Path, fake_repo: Path, repo_root: Path, fake_rclone: None
) -> None:
    root = tmp_path / "data"
    (root / "raw" / "geolife").mkdir(parents=True)
    (root / "raw" / "geolife" / "file.zip").write_bytes(b"x")
    locks = fake_repo / "configs" / "data_locks"
    locks.mkdir(parents=True)
    shutil.copy(repo_root / "configs/data_locks/geolife.lock.json", locks)
    calls: list[list[str]] = []

    def ok(command: Sequence[str]) -> int:
        calls.append(list(command))
        return 0

    assert archive.upload("geolife", root=root, repo=fake_repo, run=ok)
    assert calls[0][1:3] == ["copy", str(root / "raw" / "geolife")]
    assert calls[0][3] == "gdrive:VIGILIA-archive/raw/geolife"
    assert calls[1][1] == "check" and "--one-way" in calls[1]
    record = json.loads((fake_repo / archive.RECORD).read_text())
    assert record["geolife"]["remote"] == "gdrive:VIGILIA-archive/raw/geolife"
    assert len(record["geolife"]["lock_sha256"]) == 64

    def check_fails(command: Sequence[str]) -> int:
        return 1 if command[1] == "check" else 0

    (fake_repo / archive.RECORD).unlink()
    assert not archive.upload("geolife", root=root, repo=fake_repo, run=check_fails)
    assert not (fake_repo / archive.RECORD).exists()  # nothing recorded without a clean check


def test_restore_and_missing_rclone(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[list[str]] = []

    def record(command: Sequence[str]) -> int:
        calls.append(list(command))
        return 0

    monkeypatch.setattr(archive, "rclone", lambda: "/usr/bin/rclone")
    assert archive.restore("fsd50k", root=tmp_path, run=record)
    assert calls[0][1:4] == [
        "copy",
        "gdrive:VIGILIA-archive/raw/fsd50k",
        str(tmp_path / "raw" / "fsd50k"),
    ]
    monkeypatch.undo()
    monkeypatch.setattr(shutil, "which", lambda name: None)
    with pytest.raises(FileNotFoundError, match="not installed"):
        archive.rclone()
