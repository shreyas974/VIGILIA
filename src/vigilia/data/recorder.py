"""Archive snapshots of San Francisco's real-time dispatch feed for the live forward test (tier T2).

The real-time dataset (DataSF ``gnap-fj3t``) holds a rolling 48 hours of calls and is refreshed
every 10 minutes, so it must be archived by us. Each run fetches the whole window (free-text notes
are never fetched), writes it gzip-compressed to
``live/sf_dispatch_realtime/YYYY/MM/DD/<UTC time>.csv.gz`` and appends a line to that day's
``manifest.jsonl``. Each manifest line carries the snapshot's SHA-256 and the SHA-256 of the line
before it, so a missing, reordered or edited snapshot is detectable.

Run it every 10 minutes from a scheduler (example units in ``deploy/systemd/``)::

    python -m vigilia.data.recorder            # record one snapshot
    python -m vigilia.data.recorder --verify   # check every day's chain
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import sys
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from vigilia.data.guard import require_downloadable
from vigilia.data.http import make_client
from vigilia.data.lock import sha256_file
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.data.socrata import SocrataClient, SocrataDataset, write_csv_pages
from vigilia.registry import load_manifest

DATASET_ID = "sf_dispatch_realtime"
REALTIME = SocrataDataset("data.sf.gov", "gnap-fj3t")
ORDER = "cad_number,:id"
GENESIS = "0" * 64

COLUMNS: tuple[str, ...] = (
    "id",
    "cad_number",
    "received_datetime",
    "entry_datetime",
    "dispatch_datetime",
    "enroute_datetime",
    "onscene_datetime",
    "close_datetime",
    "call_type_original",
    "call_type_original_desc",
    "call_type_final",
    "call_type_final_desc",
    "priority_original",
    "priority_final",
    "agency",
    "disposition",
    "onview_flag",
    "sensitive_call",
    "intersection_id",
    "intersection_point",
    "supervisor_district",
    "analysis_neighborhood",
    "police_district",
    "call_last_updated_at",
    "data_as_of",
    "data_loaded_at",
)


class SnapshotRecord(BaseModel):
    """One manifest line: a snapshot and its place in the day's hash chain."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    fetched_at: dt.datetime
    file: str
    rows: int = Field(ge=0)
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    previous: str = Field(pattern=r"^[0-9a-f]{64}$")

    def line_hash(self) -> str:
        """SHA-256 of this record's canonical JSON; the next record's ``previous``."""
        return hashlib.sha256(self.model_dump_json().encode("utf-8")).hexdigest()


def day_dir(moment: dt.datetime, *, root: Path) -> Path:
    """Folder for snapshots fetched on ``moment``'s UTC date."""
    utc = moment.astimezone(dt.UTC)
    return dataset_dir("live", DATASET_ID, root=root) / f"{utc:%Y}" / f"{utc:%m}" / f"{utc:%d}"


def read_chain(manifest: Path) -> list[SnapshotRecord]:
    """Every record in one day's manifest, in order."""
    if not manifest.is_file():
        return []
    lines = manifest.read_text(encoding="utf-8").splitlines()
    return [SnapshotRecord.model_validate_json(line) for line in lines if line.strip()]


def record_snapshot(
    socrata: SocrataClient, *, root: Path, now: dt.datetime | None = None
) -> SnapshotRecord:
    """Fetch the current 48-hour window once and append it to today's chain."""
    fetched_at = (now or dt.datetime.now(dt.UTC)).astimezone(dt.UTC).replace(microsecond=0)
    folder = day_dir(fetched_at, root=root)
    dest = folder / f"{fetched_at:%Y%m%dT%H%M%SZ}.csv.gz"
    pages = socrata.csv_pages(REALTIME, select=COLUMNS, where=None, order=ORDER)
    rows = write_csv_pages(pages, dest)
    manifest = folder / "manifest.jsonl"
    chain = read_chain(manifest)
    record = SnapshotRecord(
        fetched_at=fetched_at,
        file=dest.name,
        rows=rows,
        sha256=sha256_file(dest),
        previous=chain[-1].line_hash() if chain else GENESIS,
    )
    with manifest.open("a", encoding="utf-8") as handle:
        handle.write(record.model_dump_json() + "\n")
    return record


def verify_chain(manifest: Path) -> list[str]:
    """Problems in one day's chain (empty list: intact)."""
    problems: list[str] = []
    previous = GENESIS
    for number, record in enumerate(read_chain(manifest), start=1):
        if record.previous != previous:
            problems.append(f"{manifest}: line {number} does not follow line {number - 1}")
        snapshot = manifest.parent / record.file
        if not snapshot.is_file():
            problems.append(f"{manifest}: {record.file} is missing")
        elif sha256_file(snapshot) != record.sha256:
            problems.append(f"{manifest}: {record.file} has changed since it was recorded")
        previous = record.line_hash()
    return problems


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--verify", action="store_true", help="check every day's chain instead")
    args = parser.parse_args(argv)

    root = data_root()
    if args.verify:
        manifests = sorted(dataset_dir("live", DATASET_ID, root=root).glob("*/*/*/manifest.jsonl"))
        problems = [p for manifest in manifests for p in verify_chain(manifest)]
        for problem in problems:
            print(problem, file=sys.stderr)
        print(f"{len(manifests)} days checked, {len(problems)} problems")
        return 1 if problems else 0

    require_downloadable(DATASET_ID, load_manifest(repo_root() / "configs" / "datasets.yaml"))
    with make_client() as http:
        record = record_snapshot(SocrataClient(http), root=root)
    print(json.dumps({"file": record.file, "rows": record.rows, "sha256": record.sha256}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
