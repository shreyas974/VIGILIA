"""Tests for the frozen label definitions (evaluation protocol v1)."""

from __future__ import annotations

from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError

from vigilia.protocol import FROZEN_SHA256, SoundTargets, labels_digest, load_labels

LABELS = load_labels()
PLACE = LABELS.place_time
INCLUDED = sorted(PLACE.include_base_codes)
EXCLUDED_SUFFIXES = sorted(PLACE.exclude_suffixes)


def test_labels_are_frozen() -> None:
    """Fails if labels_v1.yaml was edited without writing a new protocol version."""
    assert labels_digest() == FROZEN_SHA256


def test_labels_metadata() -> None:
    assert LABELS.version == 1
    assert LABELS.frozen_on.isoformat() == "2026-11-13"


def test_protocol_document_records_the_label_digest(repo_root: Path) -> None:
    """The written protocol and the code must name the same frozen label file."""
    protocol = repo_root / "docs" / "protocol" / f"evaluation_protocol_v{LABELS.version}.md"
    assert FROZEN_SHA256 in protocol.read_text(encoding="utf-8")


@pytest.mark.parametrize(
    ("code", "expected"),
    [
        ("418", True),  # FIGHT NO WEAPON
        ("240", True),  # ASSAULT / BATTERY
        ("918", True),  # PERSON SCREAMING
        ("216", True),  # SHOTS FIRED raised by a caller
        ("650L", True),  # THREATS / HARASSMENT, L variant
        ("222CR", True),  # PERSON W/KNIFE, critical variant
        (" 240 ", True),  # surrounding whitespace is ignored
        ("418DV", False),  # domestic violence: household context
        ("240DVL", False),
        ("240CA", False),  # child abuse
        ("245EA", False),  # elder abuse
        ("240dv", False),  # case-insensitive suffix handling
        ("216S", False),  # ShotSpotter: automatic sensor, not a person
        ("100P", False),  # PANIC ALARM: alarm system
        ("801", False),  # SUICIDE ATTEMPT: not an attack by another person
        ("920", False),  # AGGR SOLICITING: sensitivity variant only
        ("603", False),  # PROWLER: sensitivity variant only
        ("", False),
        ("ABC", False),
        ("1234", False),
    ],
)
def test_place_time_target_rules(code: str, expected: bool) -> None:
    assert PLACE.is_target(code) is expected


@pytest.mark.parametrize(
    ("priority", "expected"),
    [("A", True), ("B", False), ("C", False), (None, False)],
)
def test_strict_variant_requires_priority_a(priority: str | None, expected: bool) -> None:
    assert PLACE.is_target("240", priority_final=priority, strict=True) is expected


@given(base=st.sampled_from(INCLUDED), suffix=st.sampled_from(EXCLUDED_SUFFIXES))
def test_excluded_suffixes_never_count(base: str, suffix: str) -> None:
    assert not PLACE.is_target(base + suffix)


@given(
    base=st.integers(min_value=0, max_value=999)
    .map(lambda n: f"{n:03d}")
    .filter(lambda b: b not in PLACE.include_base_codes),
    suffix=st.text(alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ", max_size=3),
)
def test_unlisted_base_codes_never_count(base: str, suffix: str) -> None:
    assert not PLACE.is_target(base + suffix)


@given(code=st.text(max_size=12))
def test_any_text_is_handled_without_error(code: str) -> None:
    assert isinstance(PLACE.is_target(code), bool)


def test_sound_targets() -> None:
    sound = LABELS.sound
    assert len(sound.target_mids()) == 15
    assert sound.group_of("/m/03qc9zr") == "distress_vocalisation"
    assert sound.group_of("/m/032s66") == "violent_impact"
    assert sound.group_of("/t/dd00135") is None  # children shouting is a hard negative
    assert not (sound.target_mids() & set(sound.hard_negatives))


def test_sound_targets_reject_overlap_and_malformed_ids() -> None:
    base = LABELS.sound.model_dump()
    overlapping = {**base, "hard_negatives": {"/m/03qc9zr": "Screaming"}}
    with pytest.raises(ValidationError, match="listed twice"):
        SoundTargets.model_validate(overlapping)
    malformed = {**base, "context_classes": {"siren": "Siren"}}
    with pytest.raises(ValidationError, match="malformed"):
        SoundTargets.model_validate(malformed)


def test_route_and_response_definitions() -> None:
    assert LABELS.route.horizons_minutes == (5, 10)
    assert LABELS.route.d_metres_candidates == (100, 200, 400)
    assert "60 minutes" in LABELS.response.reply_delay
