"""Research Mode importer on MADE-UP sessions shaped like the phone's export: checks, exclusions, alignment with
missing-sensor masks, past-only windows, participant-grouped splits and the written dataset."""

from __future__ import annotations

import copy
import gzip
import json
from pathlib import Path

import numpy as np
import polars as pl
import pytest

from vigilia.data import fieldwork as fw


def session(
    participant: str = "P-AAAAAA",
    sid: str | None = None,
    seconds: int = 120,
    gps_gap: tuple[int, int] | None = None,
    **extra: object,
) -> dict:
    t = np.arange(0, seconds, 0.02)
    route = [
        {
            "t": float(s),
            "accuracyM": 6,
            "reliable": True,
            "speed": 1.3,
            "heading": 0,
            "stepM": 1.3,
            "totalM": 1.3 * s,
            "fromStartM": 1.3 * s,
            "routeM": 4.0,
            "turnDeg": 0,
            "stoppedS": 0,
        }
        for s in range(seconds)
        if not (gps_gap and gps_gap[0] <= s < gps_gap[1])
    ]
    base = {
        "schema": fw.SCHEMA,
        "session": sid or f"{participant}-1",
        "participant": participant,
        "selfTest": False,
        "approval": "TEST-REF",
        "startedAt": "2027-01-10T04:00:00Z",
        "weekday": 0,
        "period": "morning",
        "plannedMin": 10,
        "durationS": float(seconds),
        "region": "North",
        "area": "Yelahanka",
        "environment": "residential",
        "ward": {
            "corporation": "Bengaluru North City Corporation",
            "ward": "3",
            "wardName": "Yelahanka Old Town",
        },
        "activities": ["A01"],
        "scenario": "S01",
        "pauses": [],
        "hidden": [],
        "movement": {
            "t": [round(x, 3) for x in t],
            "ax": [0.1 + sum(map(ord, participant)) % 7 / 100] * len(t),
            "ay": [9.8 + 0.5 * np.sin(x * 12) for x in t],
            "az": [0.2] * len(t),
            "gx": [1.0] * len(t),
            "gy": [1.0] * len(t),
            "gz": [1.0] * len(t),
        },
        "route": route,
        "sound": [
            {"t": i / 2, "db": -40.0, "floorDb": -45.0, "sudden": False} for i in range(seconds * 2)
        ],
        "soundModel": [{"t": i * 0.48, "llr": -2.0} for i in range(int(seconds / 0.48))],
        "marks": [{"activity": "A01", "edge": "start", "t": 5.0, "by": "participant"}],
        "checkins": [
            {
                "n": 1,
                "plannedS": 60,
                "source": "study check-in",
                "deliveredS": 60.2,
                "visible": True,
                "levels": [2],
                "answer": "fine",
                "answeredS": 63.0,
                "delayS": 2.8,
                "language": "kn",
                "sent": False,
            }
        ],
        "questionnaire": {
            "comfort": 4,
            "outcome": "ordinary",
            "unneededCheckIns": "none",
            "satisfaction": 4,
            "carried": "hand",
            "note": "",
        },
        "review": {"accepted": True, "reason": ""},
        "quality": {"score": 0.9, "motionCover": 1, "gpsCover": 1, "soundCover": 1},
    }
    base.update(extra)
    return base


def export(folder: Path, sessions: list[dict], name: str = "bundle.json.gz") -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_bytes(
        gzip.compress(
            json.dumps({"schema": "vigilia-fieldwork-bundle-1", "sessions": sessions}).encode()
        )
    )


def test_a_good_session_passes_and_positions_or_audio_do_not() -> None:
    assert fw.validate(session()) == []
    bad = session()
    bad["route"][3]["lat"] = 13.0
    assert any("not exportable" in p for p in fw.validate(bad))
    noisy = session()
    noisy["audio"] = [0.1]
    assert any("audio" in p for p in fw.validate(noisy))
    backwards = session()
    backwards["movement"]["t"][10] = -5
    assert "movement times go backwards" in fw.validate(backwards)
    unapproved = session(approval="")
    assert "no study approval reference" in fw.validate(unapproved)


def test_exclusions_withdrawn_self_test_not_accepted_and_duplicates(tmp_path: Path) -> None:
    folder = tmp_path / "in"
    a = session("P-AAAAAA")
    export(
        folder,
        [
            a,
            copy.deepcopy(a) | {"session": "P-AAAAAA-copy"},  # the same signals under another id
            session("P-BBBBBB"),
            session("P-CCCCCC", selfTest=True),
            session("P-DDDDDD", review={"accepted": False, "reason": "phone in bag"}),
            session("P-EEEEEE", schema="other"),
        ],
    )
    (folder / "vigilia-withdrawals.json").write_text(
        json.dumps({"withdrawals": [{"participant": "P-BBBBBB", "at": "2027-01-11"}]})
    )
    found = fw.check(folder)
    s = found["summary"]
    assert [x["session"] for x in found["kept"]] == ["P-AAAAAA-1"]
    assert s["dropped"]["duplicate"] == ["P-AAAAAA-copy"]
    assert s["dropped"]["withdrawn"] == ["P-BBBBBB-1"]
    assert s["dropped"]["self-test"] == ["P-CCCCCC-1"]
    assert s["dropped"]["not accepted"] == ["P-DDDDDD-1"]
    assert s["dropped"]["invalid"][0]["session"] == "P-EEEEEE-1"


def test_alignment_masks_missing_gps_instead_of_zero() -> None:
    grid = fw.aligned(session(seconds=60, gps_gap=(20, 40)))
    assert grid.height == 61
    row = grid.filter(pl.col("t") == 30.0).row(0, named=True)
    assert row["gps_ok"] == 0 and row["speed"] is None and row["route_m"] is None
    ok = grid.filter(pl.col("t") == 10.0).row(0, named=True)
    assert ok["gps_ok"] == 1 and ok["speed"] == 1.3 and ok["motion_ok"] == 1 and ok["sound_ok"] == 1
    assert 45 <= ok["motion_n"] <= 51


def test_windows_use_only_the_past_and_label_the_horizon() -> None:
    grid = fw.aligned(session(seconds=120))
    onsets = [80.0]
    X, y, t, names = fw.windows(grid, onsets, window_s=20, horizon_s=10)
    assert X.shape[1] == len(names)
    assert t[0] == 20.0
    positive = t[y == 1]
    assert positive.min() >= 70.0 and positive.max() < 80.0, (
        "labels only in the 10 s before the onset"
    )
    assert not np.any((t >= 80.0) & (t < 90.0)), "steps inside the onset's horizon are dropped"
    # changing a reading after t must not change t's features
    later = grid.with_columns(
        pl.when(pl.col("t") > 50).then(pl.lit(99.0)).otherwise(pl.col("acc_mag")).alias("acc_mag")
    )
    X2, _, t2, _ = fw.windows(later, onsets, 20, 10)
    i = int(np.where(t == 50.0)[0][0])
    assert np.allclose(X[i], X2[int(np.where(t2 == 50.0)[0][0])], equal_nan=True)


@pytest.mark.parametrize("w,h", [(w, h) for w in fw.WINDOWS_S for h in fw.HORIZONS_S])
def test_every_window_and_horizon_runs(w: int, h: int) -> None:
    grid = fw.aligned(session(seconds=150))
    X, y, _, _ = fw.windows(grid, [100.0], w, h)
    assert len(X) == len(y) > 0 and y.sum() == h


def test_splits_are_by_person_and_fixed() -> None:
    codes = [f"P-{i:06d}" for i in range(2000)]
    first = [fw.split_of(c) for c in codes]
    assert first == [fw.split_of(c) for c in codes]
    shares = {name: first.count(name) / len(codes) for name, _ in fw.SPLITS}
    for name, share in fw.SPLITS:
        assert abs(shares[name] - share) < 0.04, shares


def test_the_dataset_is_written_with_a_manifest(tmp_path: Path) -> None:
    folder = tmp_path / "in"
    export(
        folder,
        [
            session("P-AAAAAA"),
            session("P-BBBBBB", sid="P-BBBBBB-1", environment="commercial", period="afternoon"),
        ],
    )
    found = fw.check(folder)
    manifest = fw.write(found["kept"], found["summary"], tmp_path / "data")
    root = tmp_path / "data"
    assert manifest["participants"] == 2 and manifest["sessions"] == 2
    assert sum(manifest["splits"].values()) == 2
    assert (root / "processed/multimodal/P-AAAAAA-1.parquet").exists()
    checkins = pl.read_csv(root / "processed/intervention/checkins.csv")
    assert checkins["sent"].to_list() == [False, False] and checkins["delay_s"].to_list() == [
        2.8,
        2.8,
    ]
    cov = pl.read_csv(root / "metadata/coverage_matrix.csv")
    assert cov["journeys"].sum() == 2 and set(cov["environment"]) == {"residential", "commercial"}
    assert all(len(f["sha256"]) == 64 for f in manifest["files"])
    text = "".join(p.read_text(errors="ignore") for p in (root / "processed").rglob("*.csv"))
    assert "lat" not in text.lower().split(",")


def test_an_empty_folder_reports_nothing_found(tmp_path: Path) -> None:
    assert fw.check(tmp_path / "missing")["summary"]["sessions_found"] == 0
