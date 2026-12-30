"""Objective 1 study pipeline, on MADE-UP test journeys only (never results): files are checked, gaps stay gaps,
features never look ahead, folds keep people apart, lead time is measured, and nothing trains without enough data."""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import pytest

from vigilia.forecast import onset_study as study


def journey_record(
    participant: str,
    session: str,
    minutes: int = 10,
    run_at: int | None = None,
    gap: tuple[int, int] | None = None,
) -> dict:
    rows = []
    for t in range(0, minutes * 60 + 1, 5):
        missing = gap is not None and gap[0] <= t < gap[1]
        running = run_at is not None and run_at <= t < run_at + 30
        rows.append(
            {
                "t": t,
                "movement": None if missing else "running" if running else "walking",
                "speed": None if missing else 3.0 if running else 1.3,
                "routeM": None if missing else 4,
                "sound": None if missing else -2.0,
                "quality": "none" if missing else "good",
                "gpsM": 10,
                "dark": False,
                "missing": ["motion", "location", "route", "sound"] if missing else [],
            }
        )
    return {
        "schema": "vigilia-journey-2",
        "participant": participant,
        "consent": {"version": 1},
        "session": session,
        "source": "live sensors of the volunteer's own device, reduced on the device",
        "everyS": 5,
        "rows": rows,
        "plan": {"kind": "rehearsal" if run_at else "ordinary"},
    }


def onsets(session: str, annotator: str, ts: list[int], kind: str = "run") -> dict:
    return {
        "schema": "vigilia-onsets-1",
        "session": session,
        "annotator": annotator,
        "onsets": [{"t": t, "kind": kind} for t in ts],
    }


def test_only_live_consented_full_records_are_read() -> None:
    good = journey_record("p-1", "s-1")
    assert study.read_journey(good).session == "s-1"
    for broken in (
        {**good, "source": "simulated demo"},
        {**good, "schema": "vigilia-journey-2-blind"},
        {**good, "consent": None},
    ):
        with pytest.raises(ValueError):
            study.read_journey(broken)


def test_a_gap_stays_a_gap() -> None:
    j = study.read_journey(journey_record("p-1", "s", gap=(100, 130)))
    at = int(110 / 5)
    assert (
        math.isnan(j.values["speed"][at])
        and j.missing["location"][at] == 1
        and j.movement[at] is None
    )
    assert j.values["speed"][0] == 1.3 and j.missing["location"][0] == 0


def test_features_never_look_ahead() -> None:
    a = study.read_journey(journey_record("p-1", "s", run_at=300))
    b = study.read_journey(journey_record("p-1", "s", run_at=None))
    fa, fb = study.features(a), study.features(b)
    before = int(300 / 5) - 1
    np.testing.assert_array_equal(
        fa[: before + 1], fb[: before + 1]
    )  # identical until the run itself
    assert len(study.FEATURES) == fa.shape[1]


def test_only_agreed_onsets_are_truth() -> None:
    truth = study.ground_truth(
        [onsets("s", "a-01", [300, 500]), onsets("s", "a-02", [308]), onsets("t", "a-01", [100])]
    )
    assert truth["s"]["onsets"] == [{"t": 304, "kind": "run"}]
    assert truth["s"]["unmatched"] == 1
    assert "t" not in truth  # one annotator is not enough


def test_labels_warn_ahead_and_skip_the_sign_itself() -> None:
    j = study.read_journey(journey_record("p-1", "s", run_at=300))
    j.onsets = [{"t": 300, "kind": "run"}]
    y, use = study.labels(j, horizon_s=60)
    assert y[int(240 / 5)] == 1 and y[int(235 / 5)] == 0 and y[int(300 / 5)] == 0
    assert not use[int(300 / 5)] and not use[int(355 / 5)] and use[int(360 / 5)]


def test_folds_keep_each_person_on_one_side() -> None:
    js = [study.read_journey(journey_record(f"p-{i % 4}", f"s-{i}")) for i in range(12)]
    for train, test in study.participant_folds(js, 4):
        assert not {js[i].participant for i in train} & {js[i].participant for i in test}


def test_lead_time_and_false_alarms() -> None:
    j = study.read_journey(journey_record("p-1", "s", minutes=60))
    j.onsets = [{"t": 600, "kind": "run"}, {"t": 2400, "kind": "stop"}]
    p = np.zeros(len(j.t))
    p[int(540 / 5) : int(560 / 5)] = 0.9  # 60 s ahead of the first sign
    p[int(1200 / 5)] = 0.9  # nothing follows: a false alarm
    out = study.events([j], [p], threshold=0.5, horizon_s=120)
    assert (out["warned"], out["missed"], out["false_alarms"]) == (1, 1, 1)
    assert out["lead_s"]["p50"] == 60
    assert out["false_alarms_per_hour"] == round(1 / j.hours, 3)


def test_calibration() -> None:
    y = np.array([0, 0, 1, 1.0])
    assert study.calibration(y, y)["brier"] == 0
    assert study.calibration(y, np.full(4, 0.5))["ece"] == pytest.approx(0.0)


def test_nothing_is_trained_without_enough_real_data(tmp_path: Path) -> None:
    (tmp_path / "j").mkdir()
    (tmp_path / "o").mkdir()
    for i in range(3):
        (tmp_path / "j" / f"{i}.json").write_text(
            json.dumps(journey_record(f"p-{i}", f"s-{i}", run_at=300))
        )
        for a in ("a-01", "a-02"):
            (tmp_path / "o" / f"{i}{a}.json").write_text(json.dumps(onsets(f"s-{i}", a, [300])))
    out = tmp_path / "report.json"
    assert (
        study.main(
            ["--journeys", str(tmp_path / "j"), "--onsets", str(tmp_path / "o"), "--out", str(out)]
        )
        == 0
    )
    report = json.loads(out.read_text())
    assert report["trained"] == [] and not report["readiness"]["ready"]
    assert "3 of 10 participants" in report["why_not"]


def test_the_plumbing_runs_end_to_end_on_made_up_journeys() -> None:
    """Checks the code path only. These journeys are invented, so the numbers mean nothing."""
    js = []
    for i in range(12):
        j = study.read_journey(journey_record(f"p-{i % 6}", f"s-{i}", run_at=300 + 10 * i))
        j.onsets = [{"t": 300 + 10 * i, "kind": "run"}]
        js.append(j)
    out = study.cross_validate(js, "lr", horizon_s=60, folds=3)
    assert out["folds"] == "by participant" and out["events"]["onsets"] == 12
    assert 0 <= out["calibration"]["ece"] <= 1


def test_a_volunteers_download_is_read_and_blinded_for_annotators(tmp_path: Path) -> None:
    (tmp_path / "j").mkdir()
    download = [journey_record("p-1", "s-1", run_at=300), journey_record("p-1", "s-2")]
    download[0]["checkIns"] = [{"t": 310, "signs": ["run"]}]
    download[0]["decisions"] = {"levels": [{"t": 310, "level": 2}]}
    (tmp_path / "j" / "vigilia-journeys.json").write_text(json.dumps(download))
    assert study.main(["--journeys", str(tmp_path / "j"), "--blind-to", str(tmp_path / "b")]) == 0
    seen = json.loads((tmp_path / "b" / "s-1.json").read_text())
    assert seen["schema"].endswith("-blind")
    text = json.dumps(seen)
    for hidden in ("participant", "checkIns", "decisions", "level", "signs", "p-1"):
        assert hidden not in text
    assert len(list((tmp_path / "b").glob("*.json"))) == 2
