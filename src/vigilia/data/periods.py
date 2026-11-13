"""Calendar months and the protocol's time periods for the San Francisco place-and-time data.

Evaluation protocol v1 (section 3) splits San Francisco data by time: train 2015-2023, tune 2024,
test 2025 (opened once), and the live forward test after that. Tune, test and live months are
*held out*: code may download, checksum and count them, but exploratory analysis must never look
inside them. :func:`assert_explorable` enforces this for every exploration routine.
"""

from __future__ import annotations

import datetime as dt
import re
from dataclasses import dataclass
from typing import Literal

PeriodName = Literal["before_train", "train", "tune", "test", "live"]

_MONTH = re.compile(r"(?P<year>\d{4})-(?P<month>\d{2})")


@dataclass(frozen=True, order=True)
class Month:
    """One calendar month."""

    year: int
    month: int

    def __post_init__(self) -> None:
        if not 1 <= self.month <= 12:
            raise ValueError(f"month must be 1-12, got {self.month}")

    @classmethod
    def parse(cls, text: str) -> Month:
        """Parse ``YYYY-MM``."""
        match = _MONTH.fullmatch(text.strip())
        if match is None:
            raise ValueError(f"expected YYYY-MM, got {text!r}")
        return cls(int(match["year"]), int(match["month"]))

    def __str__(self) -> str:
        return f"{self.year:04d}-{self.month:02d}"

    def next(self) -> Month:
        """The following month."""
        return Month(self.year + 1, 1) if self.month == 12 else Month(self.year, self.month + 1)

    @property
    def first_day(self) -> dt.date:
        """The first day of the month."""
        return dt.date(self.year, self.month, 1)


def month_range(start: Month, end: Month) -> list[Month]:
    """Every month from ``start`` to ``end``, both included."""
    if end < start:
        raise ValueError(f"end {end} is before start {start}")
    months = [start]
    while months[-1] < end:
        months.append(months[-1].next())
    return months


TRAIN_START = Month(2015, 1)
TUNE_START = Month(2024, 1)
TEST_START = Month(2025, 1)
LIVE_START = Month(2026, 1)


def period_of(month: Month) -> PeriodName:
    """The protocol period a month of San Francisco data belongs to."""
    if month < TRAIN_START:
        return "before_train"
    if month < TUNE_START:
        return "train"
    if month < TEST_START:
        return "tune"
    if month < LIVE_START:
        return "test"
    return "live"


def is_held_out(month: Month) -> bool:
    """True for tune, test and live months, which exploratory analysis must not look inside."""
    return period_of(month) in ("tune", "test", "live")


class HeldOutDataError(RuntimeError):
    """Raised when exploration would look inside held-out months."""


def assert_explorable(months: list[Month]) -> None:
    """Refuse exploratory analysis that touches any held-out month."""
    held_out = sorted({str(m) for m in months if is_held_out(m)})
    if held_out:
        raise HeldOutDataError(
            "exploratory analysis may not use held-out months "
            f"({held_out[0]} to {held_out[-1]}); see evaluation protocol v1, section 3"
        )
