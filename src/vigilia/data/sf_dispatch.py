"""San Francisco dispatched calls for service (closed): download, type, validate, reconcile.

The closed-calls dataset (DataSF ``2zdj-bwza``, public domain) is fetched one month of received
time at a time, as CSV holding only the columns VIGILIA needs; the free-text notes columns are
never fetched. Each month is reconciled with the portal's own count for that month, written
gzip-compressed to ``raw/sf_dispatch_closed/``, and recorded in the dataset's lock.

Validation types every month, checks the hard schema (any failure fails the dataset), counts
quality findings (reported, not fatal), checks that no call appears in two months, writes typed
Parquet to ``interim/`` and writes a report. For held-out months it computes integrity metadata
only (row counts, checksums, schema results), never statistics about call types or places
(``docs/data/handling_rules.md``).

Usage::

    python -m vigilia.data.sf_dispatch fetch --start 2014-12 --end 2026-10
    python -m vigilia.data.sf_dispatch validate
    python -m vigilia.data.sf_dispatch verify
"""

from __future__ import annotations

import argparse
import datetime as dt
import gzip
import sys
from collections.abc import Callable
from pathlib import Path

import pandera.polars as pa
import polars as pl
from pandera.errors import SchemaErrors
from pydantic import BaseModel, ConfigDict

from vigilia.data.guard import require_downloadable
from vigilia.data.http import make_client
from vigilia.data.lock import DataLock, LockedFile, read_lock, sha256_file, verify_lock, write_lock
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.data.periods import Month, PeriodName, month_range, period_of
from vigilia.data.socrata import SocrataClient, SocrataDataset, write_csv_pages
from vigilia.registry import load_manifest

DATASET_ID = "sf_dispatch_closed"
CLOSED = SocrataDataset("data.sf.gov", "2zdj-bwza")
ORDER = "cad_number,:id"

COLUMNS: tuple[str, ...] = (
    "cad_number",
    "dup_cad_number",
    "pd_incident_report",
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
    "data_as_of",
    "data_updated_at",
    "data_loaded_at",
)
DATETIME_COLUMNS: tuple[str, ...] = (
    "received_datetime",
    "entry_datetime",
    "dispatch_datetime",
    "enroute_datetime",
    "onscene_datetime",
    "close_datetime",
    "data_as_of",
    "data_updated_at",
    "data_loaded_at",
)
DATETIME_FORMAT = "%Y-%m-%dT%H:%M:%S%.f"
_POINT = r"^POINT \((?P<lon>-?\d+(?:\.\d+)?) (?P<lat>-?\d+(?:\.\d+)?)\)$"

# Generous bounds around San Francisco, including Treasure Island and the Farallon Islands.
LON_RANGE = (-123.1, -122.3)
LAT_RANGE = (37.6, 37.9)


class ReconciliationError(RuntimeError):
    """Downloaded rows do not match the publisher's count."""


def month_where(month: Month) -> str:
    """SoQL filter for calls received during ``month`` (local time, as published)."""
    return (
        f"received_datetime >= '{month.first_day.isoformat()}T00:00:00' "
        f"AND received_datetime < '{month.next().first_day.isoformat()}T00:00:00'"
    )


def raw_relpath(month: Month) -> str:
    """Path of one raw month, relative to the data root."""
    return f"raw/{DATASET_ID}/received_month={month}.csv.gz"


def month_of(relpath: str) -> Month:
    """The month a raw file holds, from its name."""
    name = relpath.rsplit("received_month=", 1)[-1]
    return Month.parse(name.removesuffix(".csv.gz"))


def _utc_now() -> dt.datetime:
    return dt.datetime.now(dt.UTC).replace(microsecond=0)


def fetch_month(
    month: Month, *, socrata: SocrataClient, root: Path, retrieved_at: dt.datetime
) -> LockedFile:
    """Download one month, reconcile it with the portal's count, and describe it for the lock."""
    where = month_where(month)
    expected = socrata.count(CLOSED, where=where)
    relpath = raw_relpath(month)
    dest = root / relpath
    pages = socrata.csv_pages(CLOSED, select=COLUMNS, where=where, order=ORDER)
    rows = write_csv_pages(pages, dest)
    if rows != expected:
        expected = socrata.count(CLOSED, where=where)  # the portal may have updated meanwhile
        if rows != expected:
            raise ReconciliationError(f"{month}: downloaded {rows} rows, portal reports {expected}")
    return LockedFile(
        path=relpath,
        url=CLOSED.resource_url("csv"),
        params={"$select": ",".join(COLUMNS), "$where": where, "$order": ORDER},
        retrieved_at=retrieved_at,
        size_bytes=dest.stat().st_size,
        sha256=sha256_file(dest),
        rows=rows,
        publisher_rows=expected,
    )


def fetch(
    start: Month,
    end: Month,
    *,
    socrata: SocrataClient,
    root: Path,
    repo: Path,
    refresh: bool = False,
    now: Callable[[], dt.datetime] = _utc_now,
    log: Callable[[str], None] = print,
) -> DataLock:
    """Download every month from ``start`` to ``end``, updating the lock after each month.

    Months already in the lock whose file still matches it are skipped unless ``refresh``.
    """
    require_downloadable(DATASET_ID, load_manifest(repo / "configs" / "datasets.yaml"))
    lock = read_lock(DATASET_ID, repo=repo)
    for month in month_range(start, end):
        existing = lock.get(raw_relpath(month))
        if existing and not refresh:
            single = DataLock(dataset_id=DATASET_ID, files=(existing,))
            if not verify_lock(single, root=root):
                log(f"{month}: already downloaded and verified")
                continue
        entry = fetch_month(month, socrata=socrata, root=root, retrieved_at=now())
        lock = lock.with_file(entry)
        write_lock(lock, repo=repo)
        log(f"{month}: {entry.rows:,} rows, reconciled with the portal")
    return lock


def read_raw(path: Path) -> pl.DataFrame:
    """One raw month as text columns, exactly as published."""
    with gzip.open(path, "rb") as handle:
        return pl.read_csv(handle.read(), infer_schema=False)


def type_frame(raw: pl.DataFrame) -> tuple[pl.DataFrame, dict[str, int]]:
    """Typed columns, plus how many non-empty values in each column could not be parsed.

    Times stay as published: local San Francisco time without a zone.
    """
    missing = [c for c in COLUMNS if c not in raw.columns]
    if missing:
        raise ValueError(f"raw data lacks columns: {missing}")
    point = pl.col("intersection_point").str.extract_groups(_POINT)
    typed = raw.with_columns(
        *(pl.col(c).str.to_datetime(DATETIME_FORMAT, strict=False) for c in DATETIME_COLUMNS),
        pl.col("sensitive_call").replace_strict(
            {"true": True, "false": False}, default=None, return_dtype=pl.Boolean
        ),
        point.struct.field("lon").cast(pl.Float64).alias("lon"),
        point.struct.field("lat").cast(pl.Float64).alias("lat"),
    )
    failures = {
        c: int((raw[c].is_not_null() & typed[c].is_null()).sum())
        for c in (*DATETIME_COLUMNS, "sensitive_call")
    }
    failures["intersection_point"] = int(
        (raw["intersection_point"].is_not_null() & typed["lon"].is_null()).sum()
    )
    return typed, {column: n for column, n in failures.items() if n}


class ClosedCallSchema(pa.DataFrameModel):
    """Hard requirements for one typed month; any failure fails validation."""

    cad_number: str = pa.Field(unique=True, str_matches=r"^\d{9}$")
    received_datetime: pl.Datetime = pa.Field(nullable=False)
    # N: a 911 call; Y: an officer saw it in the field; HSOC: created via 311 and routed to the
    # Healthy Streets Outreach Center (publisher's column description; seen from January 2018).
    onview_flag: str = pa.Field(nullable=True, isin=["Y", "N", "HSOC"])
    sensitive_call: bool = pa.Field(nullable=False)
    lon: float = pa.Field(nullable=True)
    lat: float = pa.Field(nullable=True)

    class Config:
        strict = False


_IN_CITY = pl.col("lon").is_between(*LON_RANGE) & pl.col("lat").is_between(*LAT_RANGE)

FINDINGS: dict[str, tuple[str, pl.Expr]] = {
    "entry_before_received": (
        "Entry time earlier than received time",
        pl.col("entry_datetime") < pl.col("received_datetime"),
    ),
    "dispatch_before_received": (
        "Dispatch time earlier than received time",
        pl.col("dispatch_datetime") < pl.col("received_datetime"),
    ),
    "onscene_before_dispatch": (
        "On-scene time earlier than dispatch time",
        pl.col("onscene_datetime") < pl.col("dispatch_datetime"),
    ),
    "close_before_received": (
        "Close time earlier than received time",
        pl.col("close_datetime") < pl.col("received_datetime"),
    ),
    "location_outside_city": (
        "Location outside the San Francisco bounds",
        pl.col("lon").is_not_null() & ~_IN_CITY,
    ),
    "sensitive_with_location": (
        "Sensitive call that still carries a location",
        pl.col("sensitive_call") & pl.col("lon").is_not_null(),
    ),
    "location_missing_not_sensitive": (
        "Non-sensitive call with no location",
        ~pl.col("sensitive_call") & pl.col("lon").is_null(),
    ),
    "onview_flag_missing": ("No onview flag", pl.col("onview_flag").is_null()),
    "created_via_hsoc": (
        "Created via 311 and the Healthy Streets Outreach Center (onview flag HSOC)",
        pl.col("onview_flag") == "HSOC",
    ),
    "call_type_final_missing": ("No final call type", pl.col("call_type_final").is_null()),
}


class Finding(BaseModel):
    """A data-quality count that is reported but does not fail validation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str
    description: str
    count: int
    share: float


class MonthCheck(BaseModel):
    """Integrity metadata for one month."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    month: str
    period: PeriodName
    rows: int
    publisher_rows: int | None
    reconciled: bool


class ValidationReport(BaseModel):
    """The outcome of validating every downloaded month."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    dataset_id: str
    validated_at: dt.datetime
    lock_digest: str
    rows: int
    errors: tuple[str, ...]
    findings: tuple[Finding, ...]
    months: tuple[MonthCheck, ...]

    @property
    def passed(self) -> bool:
        """True when no hard check failed."""
        return not self.errors


def _schema_errors(month: Month, exc: SchemaErrors) -> list[str]:
    cases = exc.failure_cases.group_by(["column", "check"]).len().sort(["column", "check"])
    return [
        f"{month}: {row['column']} failed {row['check']} for {row['len']} rows"
        for row in cases.iter_rows(named=True)
    ]


def check_month(month: Month, typed: pl.DataFrame) -> list[str]:
    """Hard errors for one typed month."""
    errors: list[str] = []
    try:
        ClosedCallSchema.validate(typed, lazy=True)
    except SchemaErrors as exc:
        errors.extend(_schema_errors(month, exc))
    first = dt.datetime.combine(month.first_day, dt.time())
    after = dt.datetime.combine(month.next().first_day, dt.time())
    received = pl.col("received_datetime")
    outside = typed.filter(received.is_not_null() & ((received < first) | (received >= after)))
    if outside.height:
        errors.append(f"{month}: {outside.height} calls received outside the month")
    return errors


def count_findings(typed: pl.DataFrame) -> dict[str, int]:
    """How many rows of one typed month match each quality finding."""
    counts = typed.select(
        *(expr.fill_null(value=False).sum().alias(name) for name, (_, expr) in FINDINGS.items())
    )
    return {name: int(counts[name].item()) for name in FINDINGS}


def validate(
    *,
    root: Path,
    repo: Path,
    write_interim: bool = True,
    now: Callable[[], dt.datetime] = _utc_now,
) -> ValidationReport:
    """Validate every locked month and return the report (nothing is raised for bad data)."""
    lock = read_lock(DATASET_ID, repo=repo)
    errors = [f"lock: {problem}" for problem in verify_lock(lock, root=root)]
    if not lock.files:
        errors.append("nothing has been downloaded")
    totals = dict.fromkeys(FINDINGS, 0)
    months: list[MonthCheck] = []
    cad_numbers: list[pl.Series] = []
    rows = 0
    interim = dataset_dir("interim", DATASET_ID, root=root)
    for entry in lock.files:
        month = month_of(entry.path)
        path = root / entry.path
        if not path.is_file():
            continue  # already reported by the lock check
        typed, failures = type_frame(read_raw(path))
        errors.extend(f"{month}: {n} unparseable values in {c}" for c, n in failures.items())
        errors.extend(check_month(month, typed))
        if entry.rows is not None and entry.rows != typed.height:
            errors.append(f"{month}: file has {typed.height} rows, lock says {entry.rows}")
        reconciled = entry.publisher_rows is None or entry.publisher_rows == typed.height
        if not reconciled:
            errors.append(
                f"{month}: {typed.height} rows, publisher reported {entry.publisher_rows}"
            )
        for name, count in count_findings(typed).items():
            totals[name] += count
        cad_numbers.append(typed["cad_number"])
        months.append(
            MonthCheck(
                month=str(month),
                period=period_of(month),
                rows=typed.height,
                publisher_rows=entry.publisher_rows,
                reconciled=reconciled,
            )
        )
        rows += typed.height
        if write_interim:
            interim.mkdir(parents=True, exist_ok=True)
            typed.write_parquet(interim / f"received_month={month}.parquet")
    if cad_numbers:
        duplicated = int(pl.concat(cad_numbers).is_duplicated().sum())
        if duplicated:
            errors.append(f"{duplicated} rows share a CAD number with a row in another month")
    expected = (
        month_range(month_of(lock.files[0].path), month_of(lock.files[-1].path))
        if lock.files
        else []
    )
    gaps = sorted({str(m) for m in expected} - {m.month for m in months})
    if gaps:
        errors.append(f"months missing between the first and last download: {', '.join(gaps)}")
    findings = tuple(
        Finding(
            name=name,
            description=FINDINGS[name][0],
            count=count,
            share=count / rows if rows else 0.0,
        )
        for name, count in totals.items()
    )
    return ValidationReport(
        dataset_id=DATASET_ID,
        validated_at=now(),
        lock_digest=lock.digest(),
        rows=rows,
        errors=tuple(errors),
        findings=findings,
        months=tuple(months),
    )


def render_report(report: ValidationReport) -> str:
    """The report as Markdown, for ``docs/data/validation/``."""
    verdict = "Passed" if report.passed else "Failed"
    lines = [
        f"# Validation report: {report.dataset_id}",
        "",
        f"**{verdict}: {report.rows:,} calls in {len(report.months)} monthly files, "
        f"{len(report.errors)} errors.** Generated by "
        f"`python -m vigilia.data.sf_dispatch validate` "
        f"on {report.validated_at:%Y-%m-%d %H:%M} UTC.",
        "",
        f"Data version: lock digest `{report.lock_digest}` "
        f"(`configs/data_locks/{report.dataset_id}.lock.json`).",
        "",
        "## Errors",
        "",
        *([f"- {error}" for error in report.errors] or ["None."]),
        "",
        "## Quality findings",
        "",
        "Counted over all months and reported; they do not fail validation.",
        "",
        "| Finding | Rows | Share |",
        "| --- | --- | --- |",
        *(f"| {f.description} | {f.count:,} | {f.share:.4%} |" for f in report.findings),
        "",
        "## Reconciliation with the publisher",
        "",
        "Row counts are integrity metadata, recorded for every month including held-out ones. "
        "Publisher counts were read from the portal when each month was downloaded.",
        "",
        "| Month | Period | Rows | Publisher rows | Reconciled |",
        "| --- | --- | --- | --- | --- |",
        *(
            f"| {m.month} | {m.period} | {m.rows:,} | "
            f"{'-' if m.publisher_rows is None else f'{m.publisher_rows:,}'} | "
            f"{'yes' if m.reconciled else '**no**'} |"
            for m in report.months
        ),
        "",
    ]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    commands = parser.add_subparsers(dest="command", required=True)
    fetch_cmd = commands.add_parser("fetch", help="download months and update the lock")
    fetch_cmd.add_argument("--start", type=Month.parse, required=True, help="first month, YYYY-MM")
    fetch_cmd.add_argument("--end", type=Month.parse, required=True, help="last month, YYYY-MM")
    fetch_cmd.add_argument("--refresh", action="store_true", help="download locked months again")
    validate_cmd = commands.add_parser("validate", help="validate, write interim data and report")
    validate_cmd.add_argument("--report", type=Path, default=None, help="Markdown report path")
    validate_cmd.add_argument("--no-interim", action="store_true", help="skip typed Parquet")
    commands.add_parser("verify", help="check every locked file against its checksum")
    args = parser.parse_args(argv)

    repo = repo_root()
    root = data_root()
    if args.command == "fetch":
        with make_client() as http:
            lock = fetch(args.start, args.end, socrata=SocrataClient(http), root=root, repo=repo)
        print(f"{len(lock.files)} monthly files locked; lock digest {lock.digest()}")
        return 0
    if args.command == "verify":
        problems = verify_lock(read_lock(DATASET_ID, repo=repo), root=root)
        for problem in problems:
            print(problem, file=sys.stderr)
        return 1 if problems else 0
    report = validate(root=root, repo=repo, write_interim=not args.no_interim)
    out = args.report or repo / "docs" / "data" / "validation" / f"{DATASET_ID}.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(render_report(report), encoding="utf-8")
    full = dataset_dir("reports", DATASET_ID, root=root)
    full.mkdir(parents=True, exist_ok=True)
    (full / "validation.json").write_text(report.model_dump_json(indent=2), encoding="utf-8")
    print(f"{'passed' if report.passed else 'FAILED'}: report written to {out}")
    return 0 if report.passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
