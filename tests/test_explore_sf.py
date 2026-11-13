"""Tests for the training-period exploration of SF closed calls (SYNTHETIC rows only)."""

from __future__ import annotations

from pathlib import Path

import polars as pl
import pytest
from hypothesis import given
from hypothesis import strategies as st

from fake_portal import sf_row, to_csv
from vigilia.data import explore_sf
from vigilia.data.explore_sf import (
    DISORDER_CODES,
    DISORDER_VARIANT,
    HOUSEHOLD_VARIANT,
    explore,
    load_months,
    summarise,
    target_expr,
    training_files,
)
from vigilia.data.paths import DATA_ENV_VAR
from vigilia.data.periods import HeldOutDataError, Month
from vigilia.data.sf_dispatch import COLUMNS, type_frame
from vigilia.protocol import load_labels

TARGET = load_labels().place_time
INCLUDED = sorted(TARGET.include_base_codes)
codes = st.one_of(
    st.tuples(
        st.sampled_from([*INCLUDED, "100", "801", "920", "603"]),
        st.sampled_from(["", "DV", "DVL", "EA", "CA", "S", "L", "CR", "X"]),
    ).map("".join),
    st.text(alphabet="0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ ", max_size=6),
)


def _frame(rows: list[dict[str, str]]) -> pl.DataFrame:
    typed, failures = type_frame(pl.read_csv(to_csv(COLUMNS, rows), infer_schema=False))
    assert failures == {}
    return typed


@given(code=codes, onview=st.sampled_from(["N", "Y"]), priority=st.sampled_from(["A", "B"]))
def test_column_label_matches_the_frozen_rule(code: str, onview: str, priority: str) -> None:
    frame = pl.DataFrame(
        {"call_type_final": [code], "onview_flag": [onview], "priority_final": [priority]}
    )
    expected = TARGET.is_target(code) and onview == "N"
    assert frame.select(target_expr(TARGET)).item() is expected
    strict = TARGET.is_target(code, priority_final=priority, strict=True) and onview == "N"
    assert frame.select(target_expr(TARGET, strict=True)).item() is strict


def test_missing_values_are_not_targets() -> None:
    frame = pl.DataFrame(
        {
            "call_type_final": [None, "240"],
            "onview_flag": ["N", None],
            "priority_final": ["A", "A"],
        },
        schema={
            "call_type_final": pl.String,
            "onview_flag": pl.String,
            "priority_final": pl.String,
        },
    )
    assert frame.select(target_expr(TARGET)).to_series().to_list() == [False, False]


def test_sensitivity_variants_follow_the_label_file() -> None:
    variants = {v.name: v.description for v in TARGET.sensitivity_variants}
    assert set(variants) == {HOUSEHOLD_VARIANT, DISORDER_VARIANT}
    assert all(code in variants[DISORDER_VARIANT] for code in DISORDER_CODES)
    assert all(s in variants[HOUSEHOLD_VARIANT] for s in TARGET.exclude_suffixes)

    frame = pl.DataFrame(
        {
            "call_type_final": ["240DV", "920", "216S"],
            "onview_flag": ["N"] * 3,
            "priority_final": ["A"] * 3,
        }
    )

    def flags(variant: str | None) -> list[bool]:
        return frame.select(target_expr(TARGET, variant=variant)).to_series().to_list()

    assert flags(None) == [False, False, False]
    assert flags(HOUSEHOLD_VARIANT) == [True, False, False]
    assert flags(DISORDER_VARIANT) == [False, True, False]
    with pytest.raises(ValueError, match="unknown sensitivity variant"):
        target_expr(TARGET, variant="everything")


def _write_month(root: Path, month: str, rows: list[dict[str, str]]) -> None:
    folder = root / "interim" / "sf_dispatch_closed"
    folder.mkdir(parents=True, exist_ok=True)
    _frame(rows).write_parquet(folder / f"received_month={month}.parquet")


TRAIN_ROWS = {
    "2016-01": [
        sf_row("160010001", "2016-01-04T22:15:00.000"),  # target, Monday 22:00
        sf_row("160010002", "2016-01-05T09:00:00.000", call_type_final="240DV"),  # household
        sf_row("160010003", "2016-01-05T10:00:00.000", onview_flag="Y"),  # officer-initiated
        sf_row(
            "160010004",
            "2016-01-06T23:30:00.000",
            call_type_final="261",
            sensitive_call="true",
            intersection_point="",
            intersection_id="",
            disposition="REP",
        ),
    ],
    "2016-02": [
        sf_row("160320001", "2016-02-01T22:45:00.000", priority_final="B", intersection_id="1"),
        sf_row("160320002", "2016-02-02T01:00:00.000", call_type_final="920", intersection_id="2"),
    ],
}


def test_training_files_skip_held_out_months_and_guard_refuses_them(tmp_path: Path) -> None:
    for month, rows in TRAIN_ROWS.items():
        _write_month(tmp_path, month, rows)
    _write_month(tmp_path, "2024-03", [sf_row("240630001", "2024-03-01T00:00:00.000")])
    _write_month(tmp_path, "2014-12", [sf_row("143650001", "2014-12-31T23:00:00.000")])
    files = training_files(tmp_path)
    assert [str(m) for m, _ in files] == ["2016-01", "2016-02"]
    held_out = tmp_path / "interim/sf_dispatch_closed/received_month=2024-03.parquet"
    with pytest.raises(HeldOutDataError):
        load_months([*files, (Month(2024, 3), held_out)])
    with pytest.raises(FileNotFoundError, match="run the validate command"):
        load_months([])


def test_summary_counts() -> None:
    frame = pl.concat([_frame(rows) for rows in TRAIN_ROWS.values()])
    summary = summarise(frame, TARGET)
    assert (summary.rows, summary.targets) == (6, 3)
    year = summary.by_year.row(0, named=True)
    assert year == {
        "year": 2016,
        "calls": 6,
        "public": 5,
        "targets": 3,
        "located_targets": 2,
        "strict": 2,
        "household": 4,
        "disorder": 4,
    }
    assert dict(summary.by_type.select("base", "targets").iter_rows()) == {"240": 2, "261": 1}
    assert dict(summary.by_hour.iter_rows()) == {22: 2, 23: 1}
    assert summary.locations == 1  # both located targets share intersection 1
    assert summary.concentration[0.01] == 1.0
    outcomes = dict(summary.by_disposition.iter_rows())
    assert outcomes == {"Handled, advised or cited": 2, "Report or arrest": 1}


def test_report_end_to_end(
    tmp_path: Path, fake_repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    root = tmp_path / "data"
    for month, rows in TRAIN_ROWS.items():
        _write_month(root, month, rows)
    _write_month(root, "2025-06", [sf_row("251770001", "2025-06-01T00:00:00.000")] * 1)
    text = explore(root=root, repo=fake_repo)
    assert text.startswith("# Exploration: San Francisco closed calls, training period")
    assert "**3 of 6 calls (50.0%)" in text
    assert "2 training months (2016-01 to 2016-02)" in text
    assert "| 240 | ASSAULT / BATTERY | 2 | 100.0% | 50.0% |" in text
    assert "2025" not in text.split("Generated by")[1]

    monkeypatch.chdir(fake_repo)
    monkeypatch.setenv(DATA_ENV_VAR, str(root))
    assert explore_sf.main([]) == 0
    written = fake_repo / "docs/data/exploration/sf_dispatch_closed_train.md"
    assert written.read_text(encoding="utf-8") == text


def test_hsoc_cases_with_target_codes_are_counted_but_not_labelled() -> None:
    rows = [
        sf_row("180010001", "2018-01-02T10:00:00.000", onview_flag="HSOC"),  # target code 240
        sf_row("180010002", "2018-01-02T11:00:00.000", onview_flag="HSOC", call_type_final="915"),
        sf_row("180010003", "2018-01-02T12:00:00.000"),  # an ordinary target
    ]
    summary = summarise(_frame(rows), TARGET)
    assert summary.targets == 1
    assert summary.hsoc_with_target_codes == 1
