"""Tests for the generated licence register."""

from __future__ import annotations

from pathlib import Path

from vigilia.registry import load_manifest
from vigilia.registry.render import main, render


def test_register_in_docs_is_up_to_date(repo_root: Path, manifest_path: Path) -> None:
    register = repo_root / "docs" / "data" / "licence_register.md"
    assert register.read_text(encoding="utf-8") == render(load_manifest(manifest_path))


def test_check_mode_fails_on_stale_file(tmp_path: Path, manifest_path: Path) -> None:
    stale = tmp_path / "register.md"
    stale.write_text("old content", encoding="utf-8")
    assert main(["--manifest", str(manifest_path), "--check", str(stale)]) == 1


def test_write_then_check_succeeds(tmp_path: Path, manifest_path: Path) -> None:
    target = tmp_path / "out" / "register.md"
    assert main(["--manifest", str(manifest_path), "--write", str(target)]) == 0
    assert main(["--manifest", str(manifest_path), "--check", str(target)]) == 0


def test_register_lists_every_dataset(manifest_path: Path) -> None:
    manifest = load_manifest(manifest_path)
    text = render(manifest)
    for dataset in manifest.datasets:
        assert str(dataset.url) in text
    assert "to confirm" in text
