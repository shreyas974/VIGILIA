"""Tests for the real-time feed recorder and its hash chain (fake portal, SYNTHETIC rows)."""

from __future__ import annotations

import datetime as dt
import gzip
import json
from pathlib import Path

import pytest

from fake_portal import FakePortal, sf_row
from vigilia.data import recorder
from vigilia.data.http import make_client
from vigilia.data.paths import DATA_ENV_VAR
from vigilia.data.recorder import GENESIS, day_dir, read_chain, record_snapshot, verify_chain
from vigilia.data.socrata import SocrataClient

WINDOW = [sf_row(f"26317{i:04d}", f"2026-11-13T0{i}:00:00.000") for i in range(3)]
T1 = dt.datetime(2026, 11, 13, 18, 30, tzinfo=dt.UTC)
T2 = T1 + dt.timedelta(minutes=10)


def _record(root: Path, when: dt.datetime) -> recorder.SnapshotRecord:
    portal = FakePortal({None: WINDOW})
    with make_client(transport=portal.transport()) as http:
        return record_snapshot(SocrataClient(http, sleep=lambda _s: None), root=root, now=when)


def test_snapshots_form_a_chain(tmp_path: Path) -> None:
    first = _record(tmp_path, T1)
    second = _record(tmp_path, T2)
    folder = day_dir(T1, root=tmp_path)
    assert folder == tmp_path / "live/sf_dispatch_realtime/2026/11/13"
    assert first.file == "20261113T183000Z.csv.gz" and first.rows == 3
    assert first.previous == GENESIS
    assert second.previous == first.line_hash()
    assert read_chain(folder / "manifest.jsonl") == [first, second]
    text = gzip.decompress((folder / first.file).read_bytes()).decode("utf-8")
    assert text.splitlines()[0].startswith('"id","cad_number"')
    assert verify_chain(folder / "manifest.jsonl") == []


def test_chain_verification_finds_problems(tmp_path: Path) -> None:
    first = _record(tmp_path, T1)
    second = _record(tmp_path, T2)
    folder = day_dir(T1, root=tmp_path)
    manifest = folder / "manifest.jsonl"

    (folder / first.file).write_bytes(b"edited")
    (folder / second.file).unlink()
    problems = verify_chain(manifest)
    assert any("has changed since it was recorded" in p for p in problems)
    assert any("is missing" in p for p in problems)

    lines = manifest.read_text(encoding="utf-8").splitlines()
    manifest.write_text("\n".join(reversed(lines)) + "\n", encoding="utf-8")
    assert any("does not follow" in p for p in verify_chain(manifest))
    assert read_chain(folder / "absent.jsonl") == []


def test_command_line(
    tmp_path: Path,
    fake_repo: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.chdir(fake_repo)
    monkeypatch.setenv(DATA_ENV_VAR, str(tmp_path))
    portal = FakePortal({None: WINDOW})
    monkeypatch.setattr(recorder, "make_client", lambda: make_client(transport=portal.transport()))

    assert recorder.main([]) == 0
    printed = json.loads(capsys.readouterr().out)
    assert printed["rows"] == 3
    assert recorder.main(["--verify"]) == 0
    assert "1 days checked, 0 problems" in capsys.readouterr().out

    snapshot = next(tmp_path.glob("live/sf_dispatch_realtime/*/*/*/*.csv.gz"))
    snapshot.write_bytes(b"edited")
    assert recorder.main(["--verify"]) == 1
