"""The concern rules v2: the shared cases are what this side computes, and what must always hold."""

import gzip
import json
from pathlib import Path

import pytest

from vigilia.forecast import concern_v2 as v2

REPO = Path(__file__).parents[1]
RULES = json.loads((REPO / v2.RULES).read_text(encoding="utf-8"))
CASES = json.loads(gzip.decompress((REPO / v2.CASES).read_bytes()))


def test_the_shared_file_is_what_the_rules_say_now() -> None:
    assert json.loads(json.dumps(v2.cases(RULES))) == CASES


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["name"])
def test_what_holds_for_every_journey(case: dict) -> None:
    had: set[int] = set()
    for row, out in zip(case["rows"], case["expect"], strict=True):
        on = {i for i in (1, 2, 3) if row[i] is not None}
        had |= on
        if on < had:
            assert out["trend"][0] != "easing", "a lost sensor was taken for an improvement"
        if len(on) < 3:
            assert out["confidence"][0] != "high"
        if out["state"] == "check":
            assert out["because"] in ("strong", "together", "sequence")
        if not out["signs"]:
            assert out["state"] in ("routine", "insufficient"), "nothing there, yet a raised level"


def test_other_rules_are_refused() -> None:
    with pytest.raises(ValueError, match="version 2"):
        v2.Concern({"version": 1})
