"""Checksummed records of exactly which data files a result used.

A lock lists every file of one dataset version: where it came from, when, its size, its SHA-256,
its row count and, where the publisher reports one, the publisher's own row count at download
time. Locks are small and live in Git (``configs/data_locks/``); the data stays in the data root.
Results cite the lock's digest, so the data behind a number can be named and checked even after the
publisher changes the dataset.
"""

from __future__ import annotations

import datetime as dt
import hashlib
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from vigilia.data.paths import repo_root

LOCKS_RELATIVE_DIR = Path("configs") / "data_locks"

_CHUNK = 1 << 20


class LockedFile(BaseModel):
    """One data file of a dataset version."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    path: str = Field(description="Path relative to the data root, with forward slashes")
    url: str
    params: dict[str, str] = Field(default_factory=dict)
    retrieved_at: dt.datetime
    size_bytes: int = Field(ge=0)
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    rows: int | None = Field(default=None, ge=0)
    publisher_rows: int | None = Field(default=None, ge=0)


class DataLock(BaseModel):
    """Every file of one dataset version."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    version: Literal[1] = 1
    dataset_id: str
    files: tuple[LockedFile, ...] = ()

    def with_file(self, entry: LockedFile) -> DataLock:
        """A copy with ``entry`` added, replacing any earlier entry for the same path."""
        kept = [f for f in self.files if f.path != entry.path]
        files = tuple(sorted([*kept, entry], key=lambda f: f.path))
        return self.model_copy(update={"files": files})

    def get(self, path: str) -> LockedFile | None:
        """The entry for ``path``, if locked."""
        return next((f for f in self.files if f.path == path), None)

    def to_json(self) -> str:
        """Canonical JSON text (stable across runs for the same content)."""
        return self.model_dump_json(indent=2) + "\n"

    def digest(self) -> str:
        """SHA-256 of the canonical JSON: the identifier results cite."""
        return hashlib.sha256(self.to_json().encode("utf-8")).hexdigest()


def sha256_file(path: Path) -> str:
    """SHA-256 of a file's bytes, read in chunks."""
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(_CHUNK):
            digest.update(chunk)
    return digest.hexdigest()


def lock_path(dataset_id: str, *, repo: Path | None = None) -> Path:
    """Where the lock for ``dataset_id`` lives in the repository."""
    return (
        (repo if repo is not None else repo_root()) / LOCKS_RELATIVE_DIR / f"{dataset_id}.lock.json"
    )


def read_lock(dataset_id: str, *, repo: Path | None = None) -> DataLock:
    """The dataset's lock, or an empty one if nothing has been downloaded yet."""
    path = lock_path(dataset_id, repo=repo)
    if not path.is_file():
        return DataLock(dataset_id=dataset_id)
    lock = DataLock.model_validate_json(path.read_text(encoding="utf-8"))
    if lock.dataset_id != dataset_id:
        raise ValueError(f"{path} belongs to {lock.dataset_id!r}, not {dataset_id!r}")
    return lock


def write_lock(lock: DataLock, *, repo: Path | None = None) -> Path:
    """Write the lock atomically and return its path."""
    path = lock_path(lock.dataset_id, repo=repo)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(lock.to_json(), encoding="utf-8")
    tmp.replace(path)
    return path


def verify_lock(lock: DataLock, *, root: Path) -> list[str]:
    """Problems found when checking every locked file under ``root`` (empty list: all good)."""
    problems: list[str] = []
    for entry in lock.files:
        path = root / entry.path
        if not path.is_file():
            problems.append(f"{entry.path}: missing")
            continue
        size = path.stat().st_size
        if size != entry.size_bytes:
            problems.append(f"{entry.path}: size {size} != locked {entry.size_bytes}")
            continue
        if sha256_file(path) != entry.sha256:
            problems.append(f"{entry.path}: SHA-256 differs from the lock")
    return problems
