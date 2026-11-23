"""The test opening log: a test split may be read only after a row for it is written.

``docs/protocol/test_opening_log.md`` holds one table row per opening. :func:`record` appends a
row before evaluation code reads the split, and :func:`require_logged` refuses to proceed when no
row exists (protocol v1, section 13).
"""

from __future__ import annotations

import datetime as dt
from pathlib import Path

LOG_RELATIVE_PATH = Path("docs") / "protocol" / "test_opening_log.md"


class TestNotOpenedError(PermissionError):
    """Evaluation tried to read a test split that has no row in the opening log."""


def _rows(repo: Path) -> list[list[str]]:
    path = repo / LOG_RELATIVE_PATH
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if line.startswith("|") and len(cells) == 7 and cells[0] not in ("Date", "---"):
            rows.append(cells)
    return rows


def is_logged(dataset_id: str, split: str, *, repo: Path) -> bool:
    """True when the log has a row for this dataset and split."""
    return any(r[1] == dataset_id and r[2] == split for r in _rows(repo))


def require_logged(dataset_id: str, split: str, *, repo: Path) -> None:
    """Refuse to read a test split whose opening was not logged first."""
    if not is_logged(dataset_id, split, repo=repo):
        raise TestNotOpenedError(
            f"{dataset_id} / {split} has not been opened; record the opening in "
            f"{LOG_RELATIVE_PATH} first (protocol v1, section 13)"
        )


def record(
    dataset_id: str,
    split: str,
    *,
    repo: Path,
    protocol_version: str,
    code_version: str,
    opened_by: str,
    reason: str,
    today: dt.date | None = None,
) -> None:
    """Append an opening row; refuse a second opening of the same split."""
    if is_logged(dataset_id, split, repo=repo):
        raise ValueError(
            f"{dataset_id} / {split} was already opened; a second opening needs a new reason"
        )
    path = repo / LOG_RELATIVE_PATH
    text = path.read_text(encoding="utf-8")
    if not text.endswith("\n"):
        text += "\n"
    date = (today or dt.datetime.now(dt.UTC).date()).isoformat()
    cells = [date, dataset_id, split, protocol_version, code_version, opened_by, reason]
    if any("|" in c or "\n" in c for c in cells):
        raise ValueError("log cells may not contain '|' or line breaks")
    path.write_text(text + "| " + " | ".join(cells) + " |\n", encoding="utf-8")
