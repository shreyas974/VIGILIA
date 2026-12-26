"""The short forecasts and the walking map: the same numbers as in the browser, and no peeking."""

import json
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from vigilia.data import walkways
from vigilia.forecast import short
from vigilia.forecast.concern import _runs

REPO = Path(__file__).parents[1]
CASES = json.loads((REPO / short.CASES).read_text(encoding="utf-8"))
SETTINGS = json.loads(
    (REPO / "docs/models/browser/short_forecast_v1.json").read_text(encoding="utf-8")
)


def _paths(case: dict[str, Any]) -> tuple[np.ndarray, ...]:
    return tuple(np.asarray(case[k]) for k in "txyd")


@pytest.mark.parametrize("case", CASES)
def test_numbers_and_chances_are_those_the_browser_is_checked_against(case: dict[str, Any]) -> None:
    t, x, y, d = _paths(case)
    pace, route = (
        short.pace_features(t, x, y, len(t) - 1),
        short.route_features(t, x, y, d, len(t) - 1),
    )
    assert pace == pytest.approx(case["pace"])
    assert route == pytest.approx(case["route"])
    for task, features in (("stop", pace), ("stay", pace), ("leave", route)):
        horizons = SETTINGS["tasks"][task]["horizons"]
        got = [short.chance(horizons[str(h)], np.asarray(features)) for h in short.HORIZONS_S]
        assert got == pytest.approx(case[task])


def test_nothing_after_now_changes_what_is_known_now() -> None:
    t, x, y, d = _paths(CASES[0])
    now = 25
    later = x.copy()
    later[now + 1 :] += 1e4
    far = d.copy()
    far[now + 1 :] = 1e4
    assert short.pace_features(t, x, y, now) == short.pace_features(t, later, y, now)
    assert short.route_features(t, x, y, d, now) == short.route_features(t, later, y, far, now)


def test_runs_are_counted_in_steps() -> None:
    assert _runs(np.array([0, 1, 1, 0, 1, 0, 1, 1, 1], dtype=bool)) == [2, 1, 3]


def test_nobody_is_sent_over_private_ground_or_a_motorway() -> None:
    assert walkways.walkable({"highway": "footway"}) is not None
    assert walkways.walkable({"highway": "motorway"}) is None
    assert walkways.walkable({"highway": "residential", "foot": "no"}) is None
    assert walkways.walkable({"highway": "service", "access": "private"}) is None
    assert walkways.walkable({"highway": "service", "access": "private", "foot": "yes"}) is not None


def test_a_straight_way_keeps_its_ends_and_a_corner_stays() -> None:
    line = np.array([[0, 0], [5, 0.01], [10, 0]], dtype=float)
    corner = np.array([[0, 0], [100, 0], [100, 100]], dtype=float)
    assert len(walkways.simplify(line)) == 2
    assert len(walkways.simplify(corner)) == 3
