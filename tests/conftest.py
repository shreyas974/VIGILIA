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
