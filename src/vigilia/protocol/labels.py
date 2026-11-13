"""Frozen label definitions for evaluation protocol v1.

The definitions live in ``labels_v1.yaml`` next to this module. The file's SHA-256 digest is
recorded in ``FROZEN_SHA256`` and in ``docs/protocol/evaluation_protocol_v1.md``. Any edit to
the labels changes the digest and makes the test suite fail until a new protocol version is
written with a recorded reason, so targets cannot drift after results have been seen.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import re
from functools import cache
from importlib import resources

import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

LABELS_RESOURCE = "labels_v1.yaml"
FROZEN_SHA256 = "0cca6adf9f50b0d3cad1e4d30d25b4733b65cd0a8cc6c23d17c8c01408944a7b"

_CALL_TYPE = re.compile(r"(?P<base>\d{3})(?P<suffix>[A-Z]{0,3})")
_MID = re.compile(r"/[mgt]/[0-9a-z_]+")


class _Frozen(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class SensitivityVariant(_Frozen):
    """A pre-declared variant of a target, reported alongside the primary result."""

    name: str
    description: str


class PlaceTimeTarget(_Frozen):
    """Which San Francisco dispatch records count as a place-and-time target event."""

    source_dataset: str
    description: str
    final_call_type_field: str
    public_initiated_field: str
    public_initiated_value: str
    include_base_codes: dict[str, str] = Field(min_length=1)
    exclude_suffixes: dict[str, str]
    exclude_codes: dict[str, str]
    strict_variant: dict[str, str]
    sensitivity_variants: tuple[SensitivityVariant, ...]
    horizons_hours: tuple[int, ...] = Field(min_length=1)

    @field_validator("include_base_codes")
    @classmethod
    def _base_codes_are_three_digits(cls, value: dict[str, str]) -> dict[str, str]:
        bad = [code for code in value if not re.fullmatch(r"\d{3}", code)]
        if bad:
            raise ValueError(f"base codes must be three digits: {bad}")
        return value

    def is_target(
        self,
        call_type_code: str,
        *,
        priority_final: str | None = None,
        strict: bool = False,
    ) -> bool:
        """Return True if a final call type (and, if ``strict``, its priority) is a target.

        Rules, in order: the code must look like three digits plus an optional suffix of up to
        three capital letters; explicitly excluded codes are rejected; excluded suffixes
        (household or care contexts) are rejected; the three-digit base must be in the include
        list. The strict variant additionally requires the final priority to be ``A``.
        """
        code = call_type_code.strip().upper()
        match = _CALL_TYPE.fullmatch(code)
        if match is None or code in self.exclude_codes:
            return False
        if match["suffix"] in self.exclude_suffixes:
            return False
        if match["base"] not in self.include_base_codes:
            return False
        if strict:
            return priority_final == self.strict_variant["priority_final"]
        return True


class SoundTargets(_Frozen):
    """AudioSet classes that count as safety-relevant sound targets."""

    source_datasets: tuple[str, ...]
    ontology: str
    target_groups: dict[str, dict[str, str]] = Field(min_length=1)
    hard_negatives: dict[str, str]
    context_classes: dict[str, str]
    event_matching: dict[str, float]

    @model_validator(mode="after")
    def _mids_are_valid_and_disjoint(self) -> SoundTargets:
        targets = [mid for group in self.target_groups.values() for mid in group]
        others = [*self.hard_negatives, *self.context_classes]
        malformed = [mid for mid in (*targets, *others) if not _MID.fullmatch(mid)]
        if malformed:
            raise ValueError(f"malformed AudioSet MIDs: {malformed}")
        overlap = set(targets) & set(others)
        if overlap or len(targets) != len(set(targets)):
            raise ValueError(f"a MID is listed twice or as both target and non-target: {overlap}")
        return self

    def target_mids(self) -> frozenset[str]:
        """Every MID that counts as a target, across all groups."""
        return frozenset(mid for group in self.target_groups.values() for mid in group)

    def group_of(self, mid: str) -> str | None:
        """The target group a MID belongs to, or None if it is not a target."""
        for name, group in self.target_groups.items():
            if mid in group:
                return name
        return None


class MovementTargets(_Frozen):
    """Labels used for the movement expert and for lead-time measurement."""

    source_datasets: tuple[str, ...]
    extrasensory_state_labels: tuple[str, ...]
    extrasensory_context_labels: tuple[str, ...]
    phone_position_labels: tuple[str, ...]
    kfall_onset: str
    kfall_impact: str
    lead_time: str


class RouteTargets(_Frozen):
    """Definition of a departure from the user's routine corridor."""

    source_datasets: tuple[str, ...]
    routine_corridor: str
    departure_event: str
    d_metres_candidates: tuple[int, ...] = Field(min_length=1)
    d_selection: str
    horizons_minutes: tuple[int, ...] = Field(min_length=1)


class ResponseTargets(_Frozen):
    """Definition of reply delay and no-reply for the response model."""

    source_datasets: tuple[str, ...]
    reply_delay: str
    no_reply: str


class LabelSet(_Frozen):
    """All frozen label definitions of protocol v1."""

    version: int
    frozen_on: dt.date
    place_time: PlaceTimeTarget
    sound: SoundTargets
    movement: MovementTargets
    route: RouteTargets
    response: ResponseTargets


def labels_bytes() -> bytes:
    """The exact bytes of the frozen label file."""
    return resources.files("vigilia.protocol").joinpath(LABELS_RESOURCE).read_bytes()


def labels_digest() -> str:
    """SHA-256 of the frozen label file, as a hex string."""
    return hashlib.sha256(labels_bytes()).hexdigest()


@cache
def load_labels() -> LabelSet:
    """Parse and validate the frozen label definitions."""
    return LabelSet.model_validate(yaml.safe_load(labels_bytes()))
