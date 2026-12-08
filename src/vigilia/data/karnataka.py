"""Import a real annual Karnataka district CSV; never train hourly risk from annual totals.

Usage: python -m vigilia.data.karnataka --csv downloaded.csv --year 2025
Accepts the published 2025 header schema only. No download or fabricated fallback is performed.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import io
import json
import re
from pathlib import Path
from typing import Any

from vigilia.data.paths import data_root

SOURCE = "https://data.opencity.in/dataset/karnataka-crime-data-2025"
REQUIRED = {"Districts/Units", "IPC/BNS Crimes", "SLL Crimes"}


def parse(raw: bytes, year: int) -> dict[str, Any]:
    """Fail closed on changed columns, missing values, duplicates or inconsistent totals."""
    if year != 2025:
        raise ValueError("This adapter is verified against the 2025 schema only")
    if len(raw) > 2_000_000:
        raise ValueError("File exceeds the annual-table size limit")
    reader = csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))
    if not reader.fieldnames:
        raise ValueError("Missing header")
    reader.fieldnames = [name.strip() for name in reader.fieldnames]
    if not set(reader.fieldnames) >= REQUIRED:
        raise ValueError("Expected published Districts/Units, IPC/BNS Crimes, SLL Crimes columns")
    records: list[dict[str, Any]] = []
    seen: set[str] = set()
    total: dict[str, Any] | None = None
    for row in reader:
        name = (row.get("Districts/Units") or "").strip()
        if not name or len(name) > 150 or name.casefold() in seen:
            raise ValueError("Missing, duplicate or invalid district/unit")
        seen.add(name.casefold())
        counts = []
        for field in ("IPC/BNS Crimes", "SLL Crimes"):
            value = (row.get(field) or "").strip().replace(",", "")
            if not re.fullmatch(r"[0-9]+", value):
                raise ValueError(f"Invalid count in {name}: {field}")
            counts.append(int(value))
        record = {"unit": name, "ipc_bns": counts[0], "sll": counts[1]}
        if name.casefold() in {"total", "karnataka state", "state total", "grand total"}:
            if total is not None:
                raise ValueError("Multiple total rows")
            total = record
        else:
            records.append(record)
    if not records:
        raise ValueError("No district/unit records")
    sums = {key: sum(row[key] for row in records) for key in ("ipc_bns", "sll")}
    if total is not None and any(total[key] != sums[key] for key in sums):
        raise ValueError("Published totals do not reconcile; inspect without publishing")
    return {
        "status": "available",
        "year": year,
        "records": records,
        "row_count": len(records),
        "computed_sums": sums,
        "totals_reconciled": total is not None,
        "source_url": SOURCE,
        "source_sha256": hashlib.sha256(raw).hexdigest(),
        "granularity": "Annual district and commissionerate totals",
        "forecast_eligible": False,
        "licence": (
            "Other (Public Domain), as listed by OpenCity; original-source rights require review"
        ),
        "limitation": (
            "Annual registered crime counts; no event times, coordinates or "
            "population denominator. Not comparable to SF dispatch labels or personal risk."
        ),
    }


def ingest(path: Path, root: Path, year: int) -> Path:
    raw = path.read_bytes()
    report = parse(raw, year)
    report["imported_at"] = dt.datetime.now(dt.UTC).isoformat()
    original = root / "raw" / "karnataka_context"
    original.mkdir(parents=True, exist_ok=True)
    original.joinpath(f"{report['source_sha256']}.csv").write_bytes(raw)
    folder = root / "processed" / "karnataka_context"
    folder.mkdir(parents=True, exist_ok=True)
    temporary = folder / "validated.json.part"
    temporary.write_text(json.dumps(report, indent=2) + "\n")
    output = folder / "validated.json"
    temporary.replace(output)
    return output


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", type=Path, required=True)
    parser.add_argument("--year", type=int, default=2025)
    args = parser.parse_args()
    print(ingest(args.csv, data_root(), args.year))


if __name__ == "__main__":
    main()
