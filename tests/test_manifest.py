"""Tests for the dataset manifest (configs/datasets.yaml)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
import yaml
from pydantic import ValidationError

from vigilia.protocol import load_labels
from vigilia.registry import Manifest, Status, default_manifest_path, load_manifest


def _entry(**overrides: Any) -> dict[str, Any]:
    entry: dict[str, Any] = {
        "id": "example",
        "name": "Example",
        "owner": "Owner",
        "url": "https://example.org/data",
        "access": "open",
        "licence": "CC0-1.0",
        "commercial_use": True,
        "redistribution": True,
        "roles": ["sound"],
        "tiers": ["T1"],
        "status": "registered",
        "verified_on": "2026-11-13",
    }
    entry.update(overrides)
    return entry


def test_real_manifest_is_valid(manifest_path: Path) -> None:
    manifest = load_manifest(manifest_path)
    assert manifest.version == 1
    assert len(manifest.datasets) >= 20


def test_every_dataset_named_by_the_labels_is_registered(manifest_path: Path) -> None:
    manifest = load_manifest(manifest_path)
    labels = load_labels()
    referenced = {
        labels.place_time.source_dataset,
        *labels.sound.source_datasets,
        *labels.movement.source_datasets,
        *labels.route.source_datasets,
        *labels.response.source_datasets,
    }
    registered = {d.id for d in manifest.datasets}
    assert referenced <= registered, f"unregistered: {sorted(referenced - registered)}"


def test_research_only_datasets_are_flagged(manifest_path: Path) -> None:
    manifest = load_manifest(manifest_path)
    research_only = {d.id for d in manifest.datasets if d.research_only}
    assert {"tau_urban_2020_mobile", "geolife", "open_meteo_historical"} <= research_only


def test_duplicate_ids_are_rejected() -> None:
    with pytest.raises(ValidationError, match="duplicate dataset ids"):
        Manifest.model_validate({"version": 1, "datasets": [_entry(), _entry()]})


def test_unknown_fields_are_rejected() -> None:
    with pytest.raises(ValidationError):
        Manifest.model_validate({"version": 1, "datasets": [_entry(colour="blue")]})


@pytest.mark.parametrize(
    "overrides",
    [
        {"id": "Bad Id"},
        {"url": "not a url"},
        {"roles": ["telepathy"]},
        {"tiers": ["T9"]},
        {"roles": []},
        {"access": "maybe"},
    ],
)
def test_malformed_entries_are_rejected(overrides: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        Manifest.model_validate({"version": 1, "datasets": [_entry(**overrides)]})


def test_needs_confirmation() -> None:
    manifest = Manifest.model_validate(
        {
            "version": 1,
            "datasets": [
                _entry(id="settled"),
                _entry(id="unknown_terms", commercial_use=None),
                _entry(id="to_check", status=Status.TERMS_TO_CONFIRM.value),
            ],
        }
    )
    assert {d.id for d in manifest.unconfirmed()} == {"unknown_terms", "to_check"}


def test_get_and_by_role() -> None:
    manifest = Manifest.model_validate(
        {"version": 1, "datasets": [_entry(id="a"), _entry(id="b", roles=["route"])]}
    )
    assert manifest.get("b").roles == ("route",)
    assert [d.id for d in manifest.by_role("sound")] == ["a"]
    with pytest.raises(KeyError, match="not registered"):
        manifest.get("missing")


def test_default_path_uses_environment_variable(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    target = tmp_path / "custom.yaml"
    target.write_text(yaml.safe_dump({"version": 1, "datasets": [_entry()]}), encoding="utf-8")
    monkeypatch.setenv("VIGILIA_MANIFEST", str(target))
    assert default_manifest_path() == target
    assert load_manifest().get("example").name == "Example"


def test_default_path_searches_upward(
    repo_root: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("VIGILIA_MANIFEST", raising=False)
    nested = repo_root / "src" / "vigilia"
    assert default_manifest_path(nested) == repo_root / "configs" / "datasets.yaml"
    with pytest.raises(FileNotFoundError):
        default_manifest_path(tmp_path)
