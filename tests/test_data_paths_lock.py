"""Tests for the data root and checksummed data locks."""

from __future__ import annotations

import datetime as dt
import hashlib
from pathlib import Path

import pytest

from vigilia.data import paths
from vigilia.data.lock import (
    DataLock,
    LockedFile,
    lock_path,
    read_lock,
    sha256_file,
    verify_lock,
    write_lock,
)
from vigilia.data.paths import DATA_ENV_VAR

WHEN = dt.datetime(2026, 11, 13, tzinfo=dt.UTC)


def _entry(path: str, content: bytes, rows: int | None = None) -> LockedFile:
    return LockedFile(
        path=path,
        url="https://example.org/file",
        retrieved_at=WHEN,
        size_bytes=len(content),
        sha256=hashlib.sha256(content).hexdigest(),
        rows=rows,
    )


def test_repo_root_and_default_data_root(repo_root: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(DATA_ENV_VAR, raising=False)
    assert paths.repo_root(repo_root / "tests") == repo_root
    assert paths.data_root(repo_root / "tests") == repo_root / "data"


def test_repo_root_outside_a_repository_raises(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        paths.repo_root(tmp_path)


def test_data_root_env_override(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv(DATA_ENV_VAR, str(tmp_path))
    assert paths.data_root() == tmp_path.resolve()
    expected = tmp_path.resolve() / "raw" / "sf_dispatch_closed"
    assert paths.dataset_dir("raw", "sf_dispatch_closed") == expected


def test_dataset_dir_rejects_bad_ids(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="not a valid dataset id"):
        paths.dataset_dir("raw", "../escape", root=tmp_path)


def test_sha256_file_matches_hashlib(tmp_path: Path) -> None:
    content = b"x" * 3_000_000  # spans several read chunks
    path = tmp_path / "f.bin"
    path.write_bytes(content)
    assert sha256_file(path) == hashlib.sha256(content).hexdigest()


def test_with_file_replaces_and_sorts() -> None:
    lock = DataLock(dataset_id="demo")
    lock = lock.with_file(_entry("raw/demo/b", b"b")).with_file(_entry("raw/demo/a", b"a"))
    lock = lock.with_file(_entry("raw/demo/b", b"bb"))
    assert [f.path for f in lock.files] == ["raw/demo/a", "raw/demo/b"]
    entry = lock.get("raw/demo/b")
    assert entry is not None and entry.size_bytes == 2
    assert lock.get("raw/demo/c") is None


def test_write_read_round_trip_and_stable_digest(tmp_path: Path) -> None:
    lock = DataLock(dataset_id="demo").with_file(_entry("raw/demo/a", b"a", rows=1))
    path = write_lock(lock, repo=tmp_path)
    assert path == lock_path("demo", repo=tmp_path)
    again = read_lock("demo", repo=tmp_path)
    assert again == lock
    assert again.digest() == lock.digest()
    assert lock.with_file(_entry("raw/demo/a", b"b", rows=1)).digest() != lock.digest()


def test_read_missing_lock_is_empty(tmp_path: Path) -> None:
    assert read_lock("demo", repo=tmp_path) == DataLock(dataset_id="demo")


def test_read_lock_rejects_a_lock_for_another_dataset(tmp_path: Path) -> None:
    write_lock(DataLock(dataset_id="other"), repo=tmp_path)
    lock_path("other", repo=tmp_path).rename(lock_path("demo", repo=tmp_path))
    with pytest.raises(ValueError, match="belongs to 'other'"):
        read_lock("demo", repo=tmp_path)


def test_verify_lock_detects_missing_resized_and_changed_files(tmp_path: Path) -> None:
    files = {"raw/demo/same": b"same", "raw/demo/resized": b"four", "raw/demo/changed": b"abcd"}
    lock = DataLock(dataset_id="demo")
    for rel, content in files.items():
        (tmp_path / rel).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / rel).write_bytes(content)
        lock = lock.with_file(_entry(rel, content))
    lock = lock.with_file(_entry("raw/demo/missing", b"gone"))
    assert len(verify_lock(lock, root=tmp_path)) == 1  # only the missing file

    (tmp_path / "raw/demo/resized").write_bytes(b"longer")
    (tmp_path / "raw/demo/changed").write_bytes(b"abce")  # same size, different bytes
    problems = verify_lock(lock, root=tmp_path)
    assert any("missing" in p for p in problems)
    assert any("raw/demo/resized: size" in p for p in problems)
    assert any("raw/demo/changed: SHA-256" in p for p in problems)
    assert not any("raw/demo/same" in p for p in problems)
