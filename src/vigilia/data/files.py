"""Datasets published as plain files: download, verify, lock and unpack safely.

Each such dataset lists its files in ``configs/sources/<dataset id>.yaml``: the URL, where the
file goes under ``raw/<dataset id>/`` and, when the publisher gives one, its checksum. Downloads
pass the registry gate, resume after interruptions and are recorded in the dataset's lock.
Archives are unpacked into ``interim/<dataset id>/`` only after every member has been checked to
stay inside that folder, and never as links.

Usage::

    python -m vigilia.data.files fetch uci_har
    python -m vigilia.data.files verify uci_har
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import re
import stat
import sys
import zipfile
from collections.abc import Callable
from pathlib import Path, PurePosixPath
from typing import Literal

import httpx
import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator

from vigilia.data.guard import require_downloadable
from vigilia.data.http import download_file, make_client
from vigilia.data.lock import DataLock, LockedFile, read_lock, verify_lock, write_lock
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.registry import load_manifest

SOURCES_RELATIVE_DIR = Path("configs") / "sources"
MAX_UNPACKED_BYTES = 200 * 2**30

_RELATIVE_PATH = r"^[A-Za-z0-9._+=-]+(/[A-Za-z0-9._+=-]+)*$"
_INNER_PATH = r"^[A-Za-z0-9._+= -]+(/[A-Za-z0-9._+= -]+)*$"
# macOS archive metadata, not data: never unpacked.
SKIPPED_PREFIXES = ("__MACOSX/",)
_CHUNK = 1 << 20


class UnsafeArchiveError(ValueError):
    """An archive member would land outside its folder, is a link, or the archive is too big."""


class ChecksumError(ValueError):
    """A downloaded file does not match the checksum its publisher gives."""


class FileSource(BaseModel):
    """One file of a dataset, as its publisher serves it."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    url: str = Field(pattern=r"^https://")
    path: str = Field(pattern=_RELATIVE_PATH, description="Path under raw/<dataset id>/")
    sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    md5: str | None = Field(default=None, pattern=r"^[0-9a-f]{32}$")
    unpack: bool = False
    inner: tuple[str, ...] = Field(
        default=(), description="Archives inside the unpacked folder to unpack as well"
    )

    @field_validator("path")
    @classmethod
    def _no_dot_segments(cls, value: str) -> str:
        if any(part in (".", "..") for part in value.split("/")):
            raise ValueError(f"path may not contain '.' or '..' segments: {value!r}")
        return value

    @field_validator("inner")
    @classmethod
    def _inner_paths_are_relative(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        for name in value:
            parts = name.split("/")
            if not re.fullmatch(_INNER_PATH, name) or any(p in (".", "..") for p in parts):
                raise ValueError(f"inner archive must be a plain relative path: {name!r}")
        return value


class SourceList(BaseModel):
    """Every file of one dataset."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    version: Literal[1]
    dataset_id: str
    files: tuple[FileSource, ...] = Field(min_length=1)


def sources_path(dataset_id: str, *, repo: Path) -> Path:
    """Where a dataset's file list lives in the repository."""
    return repo / SOURCES_RELATIVE_DIR / f"{dataset_id}.yaml"


def load_sources(dataset_id: str, *, repo: Path) -> SourceList:
    """Read and validate a dataset's file list."""
    path = sources_path(dataset_id, repo=repo)
    sources = SourceList.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))
    if sources.dataset_id != dataset_id:
        raise ValueError(f"{path} lists files for {sources.dataset_id!r}, not {dataset_id!r}")
    return sources


def md5_file(path: Path) -> str:
    """MD5 of a file, only for comparing with checksums that publishers give in MD5."""
    digest = hashlib.md5(usedforsecurity=False)
    with path.open("rb") as handle:
        while chunk := handle.read(_CHUNK):
            digest.update(chunk)
    return digest.hexdigest()


def safe_extract(archive: Path, dest: Path, *, max_bytes: int = MAX_UNPACKED_BYTES) -> int:
    """Unpack a zip archive into ``dest`` after checking every member; return the file count.

    Refuses absolute paths, ``..`` components, symbolic links and archives whose unpacked size
    exceeds ``max_bytes``; skips macOS metadata. Nothing is written unless every member passes.
    """
    root = dest.resolve()
    with zipfile.ZipFile(archive) as zf:
        members = [m for m in zf.infolist() if not m.filename.startswith(SKIPPED_PREFIXES)]
        total = 0
        for info in members:
            name = PurePosixPath(info.filename)
            inside = (root / name).resolve().is_relative_to(root)
            if name.is_absolute() or ".." in name.parts or not inside:
                raise UnsafeArchiveError(f"{archive.name}: unsafe member path {info.filename!r}")
            if stat.S_ISLNK(info.external_attr >> 16):
                raise UnsafeArchiveError(f"{archive.name}: member is a link: {info.filename!r}")
            total += info.file_size
        if total > max_bytes:
            raise UnsafeArchiveError(f"{archive.name}: unpacks to {total} bytes, over {max_bytes}")
        root.mkdir(parents=True, exist_ok=True)
        zf.extractall(root, members=members)
    return sum(1 for info in members if not info.is_dir())


def _utc_now() -> dt.datetime:
    return dt.datetime.now(dt.UTC).replace(microsecond=0)


def fetch_files(
    dataset_id: str,
    *,
    client: httpx.Client,
    root: Path,
    repo: Path,
    refresh: bool = False,
    now: Callable[[], dt.datetime] = _utc_now,
    log: Callable[[str], None] = print,
) -> DataLock:
    """Download every listed file, check publisher checksums, lock each file, unpack archives."""
    require_downloadable(dataset_id, load_manifest(repo / "configs" / "datasets.yaml"))
    sources = load_sources(dataset_id, repo=repo)
    lock = read_lock(dataset_id, repo=repo)
    for source in sources.files:
        relpath = f"raw/{dataset_id}/{source.path}"
        existing = lock.get(relpath)
        single = DataLock(dataset_id=dataset_id, files=(existing,)) if existing else None
        if single and not refresh and not verify_lock(single, root=root):
            log(f"{source.path}: already downloaded and verified")
        else:
            result = download_file(
                client, source.url, root / relpath, expected_sha256=source.sha256
            )
            if source.md5 is not None and md5_file(result.path) != source.md5:
                result.path.unlink()
                raise ChecksumError(f"{source.path}: MD5 differs from the publisher's")
            lock = lock.with_file(
                LockedFile(
                    path=relpath,
                    url=source.url,
                    retrieved_at=now(),
                    size_bytes=result.size_bytes,
                    sha256=result.sha256,
                )
            )
            write_lock(lock, repo=repo)
            log(f"{source.path}: {result.size_bytes:,} bytes, SHA-256 {result.sha256[:12]}")
        if source.unpack:
            target = dataset_dir("interim", dataset_id, root=root) / PurePosixPath(source.path).stem
            count = safe_extract(root / relpath, target)
            log(f"{source.path}: unpacked {count:,} files into {target}")
            for name in source.inner:
                inner_target = target / PurePosixPath(name).stem
                count = safe_extract(target / name, inner_target)
                log(f"{source.path} > {name}: unpacked {count:,} files into {inner_target}")
    return lock


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("command", choices=["fetch", "verify"])
    parser.add_argument("dataset_id")
    parser.add_argument("--refresh", action="store_true", help="download locked files again")
    args = parser.parse_args(argv)

    repo, root = repo_root(), data_root()
    if args.command == "verify":
        problems = verify_lock(read_lock(args.dataset_id, repo=repo), root=root)
        for problem in problems:
            print(problem, file=sys.stderr)
        return 1 if problems else 0
    with make_client() as client:
        lock = fetch_files(
            args.dataset_id, client=client, root=root, repo=repo, refresh=args.refresh
        )
    print(f"{len(lock.files)} files locked; lock digest {lock.digest()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
