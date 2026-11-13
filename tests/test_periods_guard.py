"""Tests for months, protocol periods, the held-out guard and the registry download gate."""

from __future__ import annotations

import itertools
from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st

from vigilia.data.guard import NotDownloadableError, require_downloadable
from vigilia.data.periods import (
    HeldOutDataError,
    Month,
    assert_explorable,
    is_held_out,
    month_range,
    period_of,
)
from vigilia.registry import load_manifest

months = st.builds(Month, st.integers(2000, 2040), st.integers(1, 12))


def test_month_parse_format_and_next() -> None:
    month = Month.parse(" 2025-12 ")
    assert str(month) == "2025-12"
    assert month.next() == Month(2026, 1)
    assert Month(2024, 2).next() == Month(2024, 3)
    assert str(Month(2024, 2).first_day) == "2024-02-01"


@pytest.mark.parametrize("text", ["2025-13", "2025-00", "25-01", "2025/01", ""])
def test_month_parse_rejects_bad_input(text: str) -> None:
    with pytest.raises(ValueError, match=r"month must be|expected YYYY-MM"):
        Month.parse(text)


@given(start=months, end=months)
def test_month_range_is_inclusive_and_consecutive(start: Month, end: Month) -> None:
    if end < start:
        with pytest.raises(ValueError, match="before start"):
            month_range(start, end)
        return
    result = month_range(start, end)
    assert result[0] == start and result[-1] == end
    assert len(result) == (end.year - start.year) * 12 + (end.month - start.month) + 1
    assert all(b == a.next() for a, b in itertools.pairwise(result))


@pytest.mark.parametrize(
    ("month", "period"),
    [
        ("2014-12", "before_train"),
        ("2015-01", "train"),
        ("2023-12", "train"),
        ("2024-01", "tune"),
        ("2024-12", "tune"),
        ("2025-01", "test"),
        ("2025-12", "test"),
        ("2026-01", "live"),
        ("2030-06", "live"),
    ],
)
def test_protocol_periods(month: str, period: str) -> None:
    assert period_of(Month.parse(month)) == period
    assert is_held_out(Month.parse(month)) is (period in ("tune", "test", "live"))


def test_exploration_guard() -> None:
    assert_explorable(month_range(Month(2015, 1), Month(2023, 12)))
    with pytest.raises(HeldOutDataError, match=r"2024-01 to 2025-01"):
        assert_explorable(month_range(Month(2023, 11), Month(2025, 1)))


def test_registry_gate(manifest_path: Path) -> None:
    manifest = load_manifest(manifest_path)
    assert require_downloadable("sf_dispatch_closed", manifest).id == "sf_dispatch_closed"
    with pytest.raises(NotDownloadableError, match="terms are still to be confirmed"):
        require_downloadable("studentlife", manifest)
    with pytest.raises(NotDownloadableError, match="has not been requested"):
        require_downloadable("kfall", manifest)
    with pytest.raises(KeyError):
        require_downloadable("not_a_dataset", manifest)
