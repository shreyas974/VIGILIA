"""Shared test fixtures."""

from __future__ import annotations

from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def repo_root() -> Path:
    """Absolute path of the repository root."""
    return REPO_ROOT


@pytest.fixture
def manifest_path(repo_root: Path) -> Path:
    """Path of the real dataset manifest."""
    return repo_root / "configs" / "datasets.yaml"


@pytest.fixture
def fake_repo(tmp_path: Path, manifest_path: Path) -> Path:
    """A throwaway repository layout with the real manifest, for code that writes locks."""
    repo = tmp_path / "repo"
    (repo / "configs").mkdir(parents=True)
    (repo / "pyproject.toml").write_text('[project]\nname = "vigilia"\n', encoding="utf-8")
    (repo / "configs" / "datasets.yaml").write_bytes(manifest_path.read_bytes())
    return repo
