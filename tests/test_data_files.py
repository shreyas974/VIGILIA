"""Tests for file-published datasets: source lists, publisher checksums, locks, safe unpacking.

SYNTHETIC archives only: every zip here is built in memory by the test; nothing is downloaded.
"""

from __future__ import annotations

import hashlib
import io
import stat
import zipfile
from pathlib import Path

import httpx
import pytest
from pydantic import ValidationError

from vigilia.data import files
from vigilia.data.files import (
    ChecksumError,
    UnsafeArchiveError,
    fetch_files,
    load_sources,
    safe_extract,
    sources_path,
)
from vigilia.data.guard import NotDownloadableError
from vigilia.data.http import DownloadError, make_client
from vigilia.data.lock import read_lock
from vigilia.data.paths import DATA_ENV_VAR
from vigilia.registry import Status, load_manifest

URL = "https://files.example/archive.zip"


def _zip(members: dict[str, bytes], *, link: str | None = None) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, data in members.items():
            archive.writestr(name, data)
        if link is not None:
            info = zipfile.ZipInfo(link)
            info.external_attr = (stat.S_IFLNK | 0o777) << 16
            archive.writestr(info, "/etc/passwd")
    return buffer.getvalue()


ARCHIVE = _zip({"data/readme.txt": b"synthetic", "data/values.csv": b"a,b\n1,2\n"})


def _write_sources(repo: Path, dataset_id: str, entry: str) -> None:
    path = sources_path(dataset_id, repo=repo)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"version: 1\ndataset_id: {dataset_id}\nfiles:\n{entry}", encoding="utf-8")


def _client(content: bytes) -> httpx.Client:
    return make_client(
        transport=httpx.MockTransport(lambda _r: httpx.Response(200, content=content))
    )


def test_real_source_lists_are_valid_and_registered(repo_root: Path, manifest_path: Path) -> None:
    manifest = load_manifest(manifest_path)
    lists = sorted((repo_root / "configs" / "sources").glob("*.yaml"))
    assert lists, "expected at least one source list"
    for path in lists:
        sources = load_sources(path.stem, repo=repo_root)
        assert manifest.get(sources.dataset_id).status is Status.REGISTERED


def test_source_lists_reject_bad_entries(fake_repo: Path) -> None:
    _write_sources(fake_repo, "uci_har", f"  - url: {URL}\n    path: ../escape.zip\n")
    with pytest.raises(ValidationError):
        load_sources("uci_har", repo=fake_repo)
    _write_sources(
        fake_repo, "uci_har", "  - url: http://insecure.example/a.zip\n    path: a.zip\n"
    )
    with pytest.raises(ValidationError):
        load_sources("uci_har", repo=fake_repo)
    _write_sources(fake_repo, "wisdm_2019", f"  - url: {URL}\n    path: a.zip\n")
    sources_path("wisdm_2019", repo=fake_repo).replace(sources_path("uci_har", repo=fake_repo))
    with pytest.raises(ValueError, match="lists files for 'wisdm_2019'"):
        load_sources("uci_har", repo=fake_repo)


def test_fetch_locks_unpacks_and_skips_verified_files(tmp_path: Path, fake_repo: Path) -> None:
    _write_sources(
        fake_repo, "uci_har", f"  - url: {URL}\n    path: archive.zip\n    unpack: true\n"
    )
    root = tmp_path / "data"
    messages: list[str] = []
    with _client(ARCHIVE) as client:
        lock = fetch_files("uci_har", client=client, root=root, repo=fake_repo, log=messages.append)
        assert lock == read_lock("uci_har", repo=fake_repo)
        assert lock.files[0].sha256 == hashlib.sha256(ARCHIVE).hexdigest()
        unpacked = root / "interim/uci_har/archive/data/values.csv"
        assert unpacked.read_bytes() == b"a,b\n1,2\n"
        fetch_files("uci_har", client=client, root=root, repo=fake_repo, log=messages.append)
    assert any("already downloaded and verified" in m for m in messages)
    assert sum("unpacked 2 files" in m for m in messages) == 2


def test_publisher_checksums_are_enforced(tmp_path: Path, fake_repo: Path) -> None:
    good_md5 = hashlib.md5(ARCHIVE, usedforsecurity=False).hexdigest()
    _write_sources(
        fake_repo, "uci_har", f'  - url: {URL}\n    path: a.zip\n    md5: "{good_md5}"\n'
    )
    with _client(ARCHIVE) as client:
        fetch_files("uci_har", client=client, root=tmp_path, repo=fake_repo, log=lambda _m: None)

    _write_sources(
        fake_repo, "uci_har", f'  - url: {URL}\n    path: b.zip\n    md5: "{"0" * 32}"\n'
    )
    with _client(ARCHIVE) as client, pytest.raises(ChecksumError, match="MD5"):
        fetch_files("uci_har", client=client, root=tmp_path, repo=fake_repo, log=lambda _m: None)
    assert not (tmp_path / "raw/uci_har/b.zip").exists()

    _write_sources(
        fake_repo, "uci_har", f'  - url: {URL}\n    path: c.zip\n    sha256: "{"0" * 64}"\n'
    )
    with _client(ARCHIVE) as client, pytest.raises(DownloadError, match="checksum mismatch"):
        fetch_files("uci_har", client=client, root=tmp_path, repo=fake_repo, log=lambda _m: None)


def test_registry_gate_applies(tmp_path: Path, fake_repo: Path) -> None:
    _write_sources(fake_repo, "studentlife", f"  - url: {URL}\n    path: a.zip\n")
    with _client(ARCHIVE) as client, pytest.raises(NotDownloadableError):
        fetch_files("studentlife", client=client, root=tmp_path, repo=fake_repo)


@pytest.mark.parametrize(
    ("archive", "message"),
    [
        (_zip({"../escape.txt": b"x"}), "unsafe member path"),
        (_zip({"/absolute.txt": b"x"}), "unsafe member path"),
        (_zip({"ok.txt": b"x"}, link="link"), "is a link"),
    ],
)
def test_safe_extract_refuses_unsafe_archives(tmp_path: Path, archive: bytes, message: str) -> None:
    path = tmp_path / "bad.zip"
    path.write_bytes(archive)
    dest = tmp_path / "out"
    with pytest.raises(UnsafeArchiveError, match=message):
        safe_extract(path, dest)
    assert not dest.exists()


def test_safe_extract_limits_unpacked_size(tmp_path: Path) -> None:
    path = tmp_path / "big.zip"
    path.write_bytes(_zip({"zeros.bin": bytes(10_000)}))
    with pytest.raises(UnsafeArchiveError, match="unpacks to 10000 bytes"):
        safe_extract(path, tmp_path / "out", max_bytes=1_000)
    assert safe_extract(path, tmp_path / "out") == 1


def test_command_line(tmp_path: Path, fake_repo: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    _write_sources(fake_repo, "uci_har", f"  - url: {URL}\n    path: archive.zip\n")
    monkeypatch.chdir(fake_repo)
    monkeypatch.setenv(DATA_ENV_VAR, str(tmp_path))
    monkeypatch.setattr(files, "make_client", lambda: _client(ARCHIVE))
    assert files.main(["fetch", "uci_har"]) == 0
    assert files.main(["verify", "uci_har"]) == 0
    (tmp_path / "raw/uci_har/archive.zip").write_bytes(b"changed")
    assert files.main(["verify", "uci_har"]) == 1
