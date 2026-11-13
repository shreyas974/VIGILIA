"""Load and validate ``configs/datasets.yaml``, the single source of truth for datasets.

Every dataset must be registered here, with its source, licence and access terms, before any
code downloads it. Validation is strict: unknown fields, duplicate ids, malformed URLs and
unknown roles or tiers are rejected.
"""

from __future__ import annotations

import datetime as dt
import os
from enum import StrEnum
from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, model_validator

MANIFEST_ENV_VAR = "VIGILIA_MANIFEST"
MANIFEST_RELATIVE_PATH = Path("configs") / "datasets.yaml"

Role = Literal[
    "place_time",
    "sound",
    "movement",
    "route",
    "response",
    "environment",
    "india_context",
]
Tier = Literal["T1", "T2", "T3", "T4", "T5", "context"]


class Access(StrEnum):
    """How a dataset can be obtained."""

    OPEN = "open"
    REQUEST = "request"
    RESTRICTED = "restricted"


class Status(StrEnum):
    """Where the project stands with a dataset's terms and access."""

    REGISTERED = "registered"
    ACCESS_REQUESTED = "access_requested"
    TERMS_TO_CONFIRM = "terms_to_confirm"
    NOT_REQUESTED = "not_requested"


class Dataset(BaseModel):
    """One registered dataset (or licensed model) and its terms."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(pattern=r"^[a-z0-9][a-z0-9_]*$")
    name: str = Field(min_length=1)
    owner: str = Field(min_length=1)
    url: HttpUrl
    access: Access
    licence: str = Field(min_length=1)
    licence_url: HttpUrl | None = None
    commercial_use: bool | None
    redistribution: bool | None
    citation: str | None = None
    roles: tuple[Role, ...] = Field(min_length=1)
    tiers: tuple[Tier, ...] = Field(min_length=1)
    status: Status
    verified_on: dt.date
    notes: str = ""

    @property
    def needs_confirmation(self) -> bool:
        """True when any licence or access term is still unconfirmed."""
        return (
            self.commercial_use is None
            or self.redistribution is None
            or self.status in (Status.TERMS_TO_CONFIRM, Status.NOT_REQUESTED)
        )

    @property
    def research_only(self) -> bool:
        """True when the terms rule out commercial use."""
        return self.commercial_use is False


class Manifest(BaseModel):
    """The whole manifest file."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    version: int = Field(ge=1)
    datasets: tuple[Dataset, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def _ids_are_unique(self) -> Manifest:
        seen: set[str] = set()
        duplicates: set[str] = set()
        for dataset in self.datasets:
            if dataset.id in seen:
                duplicates.add(dataset.id)
            seen.add(dataset.id)
        if duplicates:
            raise ValueError(f"duplicate dataset ids: {sorted(duplicates)}")
        return self

    def get(self, dataset_id: str) -> Dataset:
        """Return the dataset with ``dataset_id`` or raise ``KeyError``."""
        for dataset in self.datasets:
            if dataset.id == dataset_id:
                return dataset
        raise KeyError(f"dataset {dataset_id!r} is not registered in the manifest")

    def by_role(self, role: Role) -> tuple[Dataset, ...]:
        """All datasets that serve ``role``."""
        return tuple(d for d in self.datasets if role in d.roles)

    def unconfirmed(self) -> tuple[Dataset, ...]:
        """Datasets whose terms or access still need confirming."""
        return tuple(d for d in self.datasets if d.needs_confirmation)


def default_manifest_path(start: Path | None = None) -> Path:
    """Locate the manifest.

    Uses ``$VIGILIA_MANIFEST`` when set; otherwise searches upward from ``start`` (default: the
    current working directory) for ``configs/datasets.yaml``.
    """
    override = os.environ.get(MANIFEST_ENV_VAR)
    if override:
        return Path(override)
    here = (start or Path.cwd()).resolve()
    for folder in (here, *here.parents):
        candidate = folder / MANIFEST_RELATIVE_PATH
        if candidate.is_file():
            return candidate
    raise FileNotFoundError(
        f"could not find {MANIFEST_RELATIVE_PATH} above {here}; set ${MANIFEST_ENV_VAR}"
    )


def load_manifest(path: Path | str | None = None) -> Manifest:
    """Read and validate the manifest at ``path`` (or the default location)."""
    manifest_path = Path(path) if path is not None else default_manifest_path()
    with manifest_path.open(encoding="utf-8") as handle:
        raw = yaml.safe_load(handle)
    return Manifest.model_validate(raw)
