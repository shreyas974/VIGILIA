"""Where VIGILIA keeps data on disk.

Data never enters Git. Everything lives under one data root: ``$VIGILIA_DATA_DIR`` when it is set,
otherwise ``data/`` at the repository root (ignored by Git). Inside the root, each stage has a
folder and each dataset a sub-folder, for example ``raw/sf_dispatch_closed/``.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Literal

DATA_ENV_VAR = "VIGILIA_DATA_DIR"

Stage = Literal["raw", "interim", "processed", "live", "reports"]

_DATASET_ID = re.compile(r"[a-z0-9][a-z0-9_]*")


def repo_root(start: Path | None = None) -> Path:
    """The repository root: the nearest folder above ``start`` with the project and its manifest."""
    here = (start or Path.cwd()).resolve()
    for folder in (here, *here.parents):
        if (folder / "pyproject.toml").is_file() and (
            folder / "configs" / "datasets.yaml"
        ).is_file():
            return folder
    raise FileNotFoundError(f"no VIGILIA repository found at or above {here}")


def data_root(start: Path | None = None) -> Path:
    """The data root: ``$VIGILIA_DATA_DIR`` if set, otherwise ``data/`` in the repository."""
    override = os.environ.get(DATA_ENV_VAR)
    if override:
        return Path(override).expanduser().resolve()
    return repo_root(start) / "data"


def dataset_dir(stage: Stage, dataset_id: str, *, root: Path | None = None) -> Path:
    """The folder for one dataset at one stage (not created)."""
    if not _DATASET_ID.fullmatch(dataset_id):
        raise ValueError(f"not a valid dataset id: {dataset_id!r}")
    return (root if root is not None else data_root()) / stage / dataset_id
