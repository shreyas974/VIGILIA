"""Exploration of San Francisco closed calls, training period only.

Reads the typed monthly Parquet that validation writes to ``interim/sf_dispatch_closed/``, keeps
only training months (2015-2023) and refuses any held-out month (evaluation protocol v1,
section 3). It applies the frozen place-and-time label from ``labels_v1.yaml`` and writes a
Markdown report of counts to ``docs/data/exploration/``.

Usage::

    python -m vigilia.data.explore_sf
"""

from __future__ import annotations

import argparse
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

import polars as pl

from vigilia.data.lock import read_lock
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.data.periods import Month, assert_explorable, period_of
from vigilia.data.sf_dispatch import DATASET_ID
from vigilia.protocol import PlaceTimeTarget, labels_digest, load_labels

HOUSEHOLD_VARIANT = "include_household_suffixes"
DISORDER_VARIANT = "include_minor_public_disorder"
DISORDER_CODES: tuple[str, ...] = ("920", "603")

COLUMNS: tuple[str, ...] = (
    "cad_number",
    "received_datetime",
    "call_type_final",
    "priority_final",
    "onview_flag",
    "sensitive_call",
    "intersection_id",
    "lon",
    "disposition",
)

DISPOSITION_GROUPS: dict[str, tuple[str, ...]] = {
    "Report or arrest": ("REP", "ARR"),
    "Handled, advised or cited": ("HAN", "ADV", "CIT"),
    "No merit or no crime": ("NOM", "NCR"),
    "Gone on arrival or not located": ("GOA", "UTL"),
}

_CODE = r"^(?P<base>\d{3})(?P<suffix>[A-Z]{0,3})$"
_WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


def target_expr(
    target: PlaceTimeTarget,
    *,
    strict: bool = False,
    variant: str | None = None,
    public_only: bool = True,
) -> pl.Expr:
    """True for rows that are place-and-time targets under the frozen label (or a variant).

    Matches :meth:`PlaceTimeTarget.is_target`, applied to whole columns, and, unless
    ``public_only`` is False, adds the label's condition that the call was raised by the public.
    """
    include = list(target.include_base_codes)
    excluded_suffixes = list(target.exclude_suffixes)
    if variant == HOUSEHOLD_VARIANT:
        excluded_suffixes = []
    elif variant == DISORDER_VARIANT:
        include.extend(DISORDER_CODES)
    elif variant is not None:
        raise ValueError(f"unknown sensitivity variant {variant!r}")
    code = pl.col(target.final_call_type_field).str.strip_chars().str.to_uppercase()
    parts = code.str.extract_groups(_CODE)
    base, suffix = parts.struct.field("base"), parts.struct.field("suffix")
    match = (
        base.is_not_null()
        & ~code.is_in(list(target.exclude_codes))
        & ~suffix.is_in(excluded_suffixes)
        & base.is_in(include)
    )
    if strict:
        match = match & (pl.col("priority_final") == target.strict_variant["priority_final"])
    if public_only:
        match = match & (pl.col(target.public_initiated_field) == target.public_initiated_value)
    return match.fill_null(value=False)


def training_files(root: Path) -> list[tuple[Month, Path]]:
    """Typed monthly files from the training period, oldest first; held-out files are skipped."""
    folder = dataset_dir("interim", DATASET_ID, root=root)
    found = []
    for path in sorted(folder.glob("received_month=*.parquet")):
        month = Month.parse(path.stem.removeprefix("received_month="))
        if period_of(month) == "train":
            found.append((month, path))
    return found


def load_months(files: Sequence[tuple[Month, Path]]) -> pl.DataFrame:
    """The listed months, after the guard has checked that none is held out."""
    assert_explorable([month for month, _ in files])
    if not files:
        raise FileNotFoundError("no typed training months found; run the validate command first")
    return pl.concat([pl.read_parquet(path, columns=list(COLUMNS)) for _, path in files])


def _share(part: int, whole: int) -> str:
    return f"{part / whole:.1%}" if whole else "-"


def _concentration(targets: pl.DataFrame, top: float) -> float:
    """Share of located targets at the busiest ``top`` fraction of the locations that have any."""
    counts = (
        targets.filter(pl.col("intersection_id").is_not_null())
        .group_by("intersection_id")
        .len()
        .sort("len", descending=True)["len"]
    )
    if counts.is_empty():
        return 0.0
    keep = max(1, round(top * counts.len()))
    return float(counts.head(keep).sum()) / float(counts.sum())


@dataclass(frozen=True)
class Summary:
    """Counts for the exploration report, from training months only."""

    rows: int
    targets: int
    locations: int
    hsoc_with_target_codes: int
    concentration: dict[float, float]
    by_year: pl.DataFrame
    by_type: pl.DataFrame
    by_hour: pl.DataFrame
    by_weekday: pl.DataFrame
    by_disposition: pl.DataFrame


def summarise(frame: pl.DataFrame, target: PlaceTimeTarget) -> Summary:
    """Count calls and targets in training months."""
    labelled = frame.with_columns(
        target_expr(target).alias("target"),
        target_expr(target, strict=True).alias("strict"),
        target_expr(target, variant=HOUSEHOLD_VARIANT).alias("household"),
        target_expr(target, variant=DISORDER_VARIANT).alias("disorder"),
        (pl.col("onview_flag") == "N").fill_null(value=False).alias("public"),
        pl.col("lon").is_not_null().alias("located"),
        pl.col("received_datetime").dt.year().alias("year"),
    )
    targets = labelled.filter("target")
    by_year = (
        labelled.group_by("year")
        .agg(
            pl.len().alias("calls"),
            pl.col("public").sum(),
            pl.col("target").sum().alias("targets"),
            (pl.col("target") & pl.col("located")).sum().alias("located_targets"),
            pl.col("strict").sum(),
            pl.col("household").sum(),
            pl.col("disorder").sum(),
        )
        .sort("year")
    )
    base = pl.col("call_type_final").str.strip_chars().str.to_uppercase().str.slice(0, 3)
    by_type = (
        targets.with_columns(base.alias("base"))
        .group_by("base")
        .agg(pl.len().alias("targets"), pl.col("located").sum(), pl.col("strict").sum())
        .sort("targets", descending=True)
    )
    by_hour = (
        targets.group_by(pl.col("received_datetime").dt.hour().alias("hour")).len().sort("hour")
    )
    by_weekday = (
        targets.group_by(pl.col("received_datetime").dt.weekday().alias("weekday"))
        .len()
        .sort("weekday")
    )
    grouped = pl.lit("Other or none")
    for name, codes in reversed(DISPOSITION_GROUPS.items()):
        grouped = (
            pl.when(pl.col("disposition").is_in(list(codes))).then(pl.lit(name)).otherwise(grouped)
        )
    by_disposition = targets.group_by(grouped.alias("outcome")).len().sort("len", descending=True)
    return Summary(
        rows=labelled.height,
        targets=targets.height,
        locations=int(targets["intersection_id"].drop_nulls().n_unique()),
        hsoc_with_target_codes=labelled.filter(
            (pl.col("onview_flag") == "HSOC") & target_expr(target, public_only=False)
        ).height,
        concentration={top: _concentration(targets, top) for top in (0.01, 0.05, 0.10)},
        by_year=by_year,
        by_type=by_type,
        by_hour=by_hour,
        by_weekday=by_weekday,
        by_disposition=by_disposition,
    )


def render(
    summary: Summary, *, target: PlaceTimeTarget, months: Sequence[Month], lock_digest: str
) -> str:
    """The exploration report as Markdown."""
    rows, targets = summary.rows, summary.targets
    names = dict(target.include_base_codes)
    lines = [
        "# Exploration: San Francisco closed calls, training period",
        "",
        f"**{targets:,} of {rows:,} calls ({_share(targets, rows)}) are place-and-time targets "
        f"under the frozen label, over {len(months)} training months ({months[0]} to "
        f"{months[-1]}).** Held-out months (2024 onwards) are not read "
        "(evaluation protocol v1, section 3).",
        "",
        f"Data version: lock digest `{lock_digest}`. Label file SHA-256 `{labels_digest()}`. "
        "Generated by `python -m vigilia.data.explore_sf`. All counts are *measured*.",
        "",
        "The label counts only 911 calls from the public (onview flag N). Since January 2018 some "
        "cases are created via 311 and the Healthy Streets Outreach Center (flag HSOC); "
        f"{summary.hsoc_with_target_codes:,} of them carry a target call type and are excluded "
        "by that definition.",
        "",
        "## Calls and targets by year",
        "",
        "| Year | Calls | Raised by the public | Targets | Targets with a location | "
        "Strict variant (priority A) | Household variant | Minor-disorder variant |",
        "| --- | --- | --- | --- | --- | --- | --- | --- |",
        *(
            f"| {r['year']} | {r['calls']:,} | {r['public']:,} | {r['targets']:,} | "
            f"{r['located_targets']:,} ({_share(r['located_targets'], r['targets'])}) | "
            f"{r['strict']:,} | {r['household']:,} | {r['disorder']:,} |"
            for r in summary.by_year.iter_rows(named=True)
        ),
        "",
        "## Targets by final call type",
        "",
        "| Code | Call type | Targets | With a location | Priority A |",
        "| --- | --- | --- | --- | --- |",
        *(
            f"| {r['base']} | {names.get(r['base'], '?')} | {r['targets']:,} | "
            f"{_share(r['located'], r['targets'])} | {_share(r['strict'], r['targets'])} |"
            for r in summary.by_type.iter_rows(named=True)
        ),
        "",
        "Calls without a location are sensitive calls whose location the publisher withholds; "
        "the place model cannot use them (protocol v1, section 2).",
        "",
        "## When targets are received (local time)",
        "",
        "| Hour | Targets | Share |",
        "| --- | --- | --- |",
        *(
            f"| {r['hour']:02d}:00 | {r['len']:,} | {_share(r['len'], targets)} |"
            for r in summary.by_hour.iter_rows(named=True)
        ),
        "",
        "| Day | Targets | Share |",
        "| --- | --- | --- |",
        *(
            f"| {_WEEKDAYS[r['weekday'] - 1]} | {r['len']:,} | {_share(r['len'], targets)} |"
            for r in summary.by_weekday.iter_rows(named=True)
        ),
        "",
        "## Where targets are",
        "",
        f"Targets with a location fall at {summary.locations:,} distinct intersections "
        "(the publisher's anonymised points).",
        "",
        "| Busiest share of those intersections | Share of located targets there |",
        "| --- | --- |",
        *(f"| {top:.0%} | {share:.1%} |" for top, share in summary.concentration.items()),
        "",
        "## How target calls ended",
        "",
        "| Disposition | Targets | Share |",
        "| --- | --- | --- |",
        *(
            f"| {r['outcome']} | {r['len']:,} | {_share(r['len'], targets)} |"
            for r in summary.by_disposition.iter_rows(named=True)
        ),
        "",
    ]
    return "\n".join(lines)


def explore(*, root: Path, repo: Path) -> str:
    """Build the training-period exploration report."""
    files = training_files(root)
    frame = load_months(files)
    target = load_labels().place_time
    return render(
        summarise(frame, target),
        target=target,
        months=[month for month, _ in files],
        lock_digest=read_lock(DATASET_ID, repo=repo).digest(),
    )


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--out", type=Path, default=None, help="Markdown report path")
    args = parser.parse_args(argv)
    repo = repo_root()
    out = args.out or repo / "docs" / "data" / "exploration" / f"{DATASET_ID}_train.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(explore(root=data_root(), repo=repo), encoding="utf-8")
    print(f"report written to {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
