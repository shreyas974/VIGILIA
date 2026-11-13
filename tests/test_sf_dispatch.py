"""Tests for the San Francisco closed-calls pipeline (fake portal, SYNTHETIC rows)."""

from __future__ import annotations

import gzip
from pathlib import Path

import httpx
import polars as pl
import pytest

from fake_portal import FakePortal, sf_row, to_csv
from vigilia.data import sf_dispatch
from vigilia.data.http import make_client
from vigilia.data.lock import read_lock, write_lock
from vigilia.data.paths import DATA_ENV_VAR
from vigilia.data.periods import Month
from vigilia.data.sf_dispatch import (
    COLUMNS,
    ReconciliationError,
    check_month,
    count_findings,
    fetch,
    month_of,
    month_where,
    raw_relpath,
    render_report,
    type_frame,
    validate,
)
from vigilia.data.socrata import SocrataClient

JAN, FEB = Month(2016, 1), Month(2016, 2)
JAN_ROWS = [
    sf_row("160010001", "2016-01-01T00:00:38.000"),
    sf_row("160010002", "2016-01-15T12:00:00.000", sensitive_call="true", intersection_point=""),
    sf_row("160010003", "2016-01-31T23:59:59.999", onview_flag="Y"),
]
FEB_ROWS = [
    sf_row("160320001", "2016-02-01T00:00:00.000"),
    sf_row("160320002", "2016-02-02T08:30:00.000"),
]


def _raw(rows: list[dict[str, str]]) -> pl.DataFrame:
    return pl.read_csv(to_csv(COLUMNS, rows), infer_schema=False)


def _socrata(portal: FakePortal) -> tuple[httpx.Client, SocrataClient]:
    http = make_client(transport=portal.transport())
    return http, SocrataClient(http, page_size=2, sleep=lambda _s: None)


def _portal() -> FakePortal:
    return FakePortal({month_where(JAN): JAN_ROWS, month_where(FEB): FEB_ROWS})


def test_month_where_and_paths() -> None:
    assert month_where(Month(2016, 12)) == (
        "received_datetime >= '2016-12-01T00:00:00' AND received_datetime < '2017-01-01T00:00:00'"
    )
    assert raw_relpath(JAN) == "raw/sf_dispatch_closed/received_month=2016-01.csv.gz"
    assert month_of(raw_relpath(JAN)) == JAN


def test_type_frame_parses_columns() -> None:
    typed, failures = type_frame(_raw(JAN_ROWS))
    assert failures == {}
    assert typed.schema["received_datetime"] == pl.Datetime("us")
    assert typed["sensitive_call"].to_list() == [False, True, False]
    assert typed["lon"].to_list() == [-122.41, None, -122.41]
    assert typed["lat"][0] == pytest.approx(37.77)


def test_type_frame_counts_unparseable_values() -> None:
    bad = [
        sf_row(
            "160010009",
            "2016-01-02T00:00:00.000",
            close_datetime="yesterday",
            sensitive_call="maybe",
            intersection_point="near the park",
        )
    ]
    _, failures = type_frame(_raw(bad))
    assert failures == {"close_datetime": 1, "sensitive_call": 1, "intersection_point": 1}
    with pytest.raises(ValueError, match="lacks columns"):
        type_frame(pl.DataFrame({"cad_number": ["1"]}))


def test_check_month_accepts_clean_data() -> None:
    typed, _ = type_frame(_raw(JAN_ROWS))
    assert check_month(JAN, typed) == []


def test_check_month_reports_schema_and_month_errors() -> None:
    rows = [
        *JAN_ROWS,
        sf_row("160010001", "2016-01-03T00:00:00.000"),  # duplicate CAD number
        sf_row("12345", "2016-01-04T00:00:00.000"),  # not nine digits
        sf_row("160010007", "2016-01-05T00:00:00.000", onview_flag="X"),
        sf_row("160010008", "2016-02-01T00:00:00.000"),  # belongs to February
    ]
    typed, _ = type_frame(_raw(rows))
    errors = check_month(JAN, typed)
    assert any("cad_number failed field_uniqueness" in e for e in errors)
    assert any("cad_number failed str_matches" in e for e in errors)
    assert any("onview_flag failed isin" in e for e in errors)
    assert any("1 calls received outside the month" in e for e in errors)


def test_count_findings() -> None:
    rows = [
        sf_row("160010001", "2016-01-01T10:00:00.000", dispatch_datetime="2016-01-01T09:00:00.000"),
        sf_row("160010002", "2016-01-01T10:00:00.000", sensitive_call="true"),  # keeps a location
        sf_row("160010003", "2016-01-01T10:00:00.000", intersection_point="POINT (-121.0 37.7)"),
        sf_row("160010004", "2016-01-01T10:00:00.000", intersection_point="", onview_flag=""),
    ]
    typed, _ = type_frame(_raw(rows))
    counts = count_findings(typed)
    assert counts["dispatch_before_received"] == 1
    assert counts["sensitive_with_location"] == 1
    assert counts["location_outside_city"] == 1
    assert counts["location_missing_not_sensitive"] == 1
    assert counts["onview_flag_missing"] == 1
    assert counts["close_before_received"] == 0


def test_fetch_then_validate(tmp_path: Path, fake_repo: Path) -> None:
    root = tmp_path / "data"
    portal = _portal()
    messages: list[str] = []
    http, client = _socrata(portal)
    with http:
        lock = fetch(JAN, FEB, socrata=client, root=root, repo=fake_repo, log=messages.append)
        assert [f.rows for f in lock.files] == [3, 2]
        assert [f.publisher_rows for f in lock.files] == [3, 2]
        assert read_lock("sf_dispatch_closed", repo=fake_repo) == lock
        assert all("notes" not in f.params["$select"] for f in lock.files)

        again = fetch(JAN, FEB, socrata=client, root=root, repo=fake_repo, log=messages.append)
        assert again == lock
    assert sum("already downloaded" in m for m in messages) == 2

    report = validate(root=root, repo=fake_repo)
    assert report.passed, report.errors
    assert report.rows == 5
    assert [m.month for m in report.months] == ["2016-01", "2016-02"]
    assert all(m.reconciled and m.period == "train" for m in report.months)
    assert (root / "interim/sf_dispatch_closed/received_month=2016-01.parquet").is_file()
    text = render_report(report)
    assert text.startswith("# Validation report: sf_dispatch_closed")
    assert "**Passed: 5 calls in 2 monthly files, 0 errors.**" in text


def test_fetch_reconciliation(tmp_path: Path, fake_repo: Path) -> None:
    where = month_where(JAN)
    stale_once = FakePortal({where: JAN_ROWS}, counts={where: [4, 3]})
    http, client = _socrata(stale_once)
    with http:
        lock = fetch(JAN, JAN, socrata=client, root=tmp_path, repo=fake_repo, log=lambda _m: None)
    assert lock.files[0].publisher_rows == 3

    always_wrong = FakePortal({where: JAN_ROWS}, counts={where: [4, 4]})
    http, client = _socrata(always_wrong)
    with http, pytest.raises(ReconciliationError, match="downloaded 3 rows, portal reports 4"):
        fetch(JAN, JAN, socrata=client, root=tmp_path, repo=fake_repo, refresh=True, log=print)


def test_validate_reports_tampering_gaps_and_duplicates(tmp_path: Path, fake_repo: Path) -> None:
    root = tmp_path / "data"
    march = Month(2016, 3)
    rows: dict[str | None, list[dict[str, str]]] = {
        month_where(JAN): JAN_ROWS,
        month_where(march): [sf_row("160010001", "2016-03-01T00:00:00.000")],  # repeats a CAD
    }
    http, client = _socrata(FakePortal(rows))
    with http:
        fetch(JAN, JAN, socrata=client, root=root, repo=fake_repo, log=lambda _m: None)
        fetch(march, march, socrata=client, root=root, repo=fake_repo, log=lambda _m: None)
    report = validate(root=root, repo=fake_repo, write_interim=False)
    assert not report.passed
    assert any("share a CAD number" in e for e in report.errors)
    assert any("months missing" in e and "2016-02" in e for e in report.errors)

    path = root / raw_relpath(JAN)
    path.write_bytes(gzip.compress(to_csv(COLUMNS, JAN_ROWS[:2])))
    report = validate(root=root, repo=fake_repo, write_interim=False)
    assert any(e.startswith("lock: ") for e in report.errors)
    assert any("file has 2 rows, lock says 3" in e for e in report.errors)
    assert "**Failed:" in render_report(report)


def test_validate_with_nothing_downloaded(tmp_path: Path, fake_repo: Path) -> None:
    report = validate(root=tmp_path, repo=fake_repo)
    assert report.errors == ("nothing has been downloaded",)


def test_command_line(
    tmp_path: Path,
    fake_repo: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    root = tmp_path / "data"
    monkeypatch.chdir(fake_repo)
    monkeypatch.setenv(DATA_ENV_VAR, str(root))
    portal = _portal()
    monkeypatch.setattr(
        sf_dispatch, "make_client", lambda: make_client(transport=portal.transport())
    )

    assert sf_dispatch.main(["fetch", "--start", "2016-01", "--end", "2016-02"]) == 0
    assert sf_dispatch.main(["verify"]) == 0
    assert sf_dispatch.main(["validate"]) == 0
    report = fake_repo / "docs/data/validation/sf_dispatch_closed.md"
    assert report.read_text(encoding="utf-8").startswith("# Validation report")
    assert (root / "reports/sf_dispatch_closed/validation.json").is_file()

    lock = read_lock("sf_dispatch_closed", repo=fake_repo)
    write_lock(lock.model_copy(update={"files": lock.files[:1]}), repo=fake_repo)
    (root / raw_relpath(JAN)).unlink()
    assert sf_dispatch.main(["verify"]) == 1
    assert sf_dispatch.main(["validate", "--no-interim"]) == 1
    assert "missing" in capsys.readouterr().err


def test_hsoc_origin_is_valid_and_counted() -> None:
    """HSOC: created via 311 and the Healthy Streets Outreach Center (publisher's description)."""
    rows = [*JAN_ROWS, sf_row("180010001", "2016-01-20T10:00:00.000", onview_flag="HSOC")]
    typed, _ = type_frame(_raw(rows))
    assert check_month(JAN, typed) == []
    assert count_findings(typed)["created_via_hsoc"] == 1
