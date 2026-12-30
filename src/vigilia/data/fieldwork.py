"""Research Mode files from phones (web /study, schema vigilia-fieldwork-1) into the study dataset.

    .venv/bin/python -m vigilia.data.fieldwork            # check every exported file and report
    .venv/bin/python -m vigilia.data.fieldwork --write    # also write the processed dataset

Exported files (``*.json.gz`` or ``*.json``) go by hand into ``data/raw/consented_sessions/`` with the phone's
``vigilia-withdrawals.json``. None of it enters Git. The importer:

- checks the schema, times, value ranges and that nothing locates or names a person (no positions, no audio);
- drops withdrawn participants, developer self-tests, journeys the researcher did not accept, and duplicates;
- writes Parquet per session (movement, route, sound, a 1-second multimodal grid with missing-sensor masks), the
  check-ins and questionnaires for Objective 2, the participants' own marks, a coverage matrix, a quality report,
  a manifest with file hashes, and a participant-grouped split fixed before any model is trained.

Labels for training come from independent blind annotation (web /annotate), never from these thresholds or from a
model's output. The participant's own marks are kept as a separate source.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
import re
import shutil
from collections import defaultdict
from collections.abc import Iterable, Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np
import polars as pl

ROOT = Path(__file__).resolve().parents[3]
RAW = ROOT / "data" / "raw" / "consented_sessions"
DATA = ROOT / "data"
DICTIONARY = ROOT / "docs" / "research" / "data_dictionary.md"
SCHEMA = "vigilia-fieldwork-1"
VERSION = "1.0.0"
MOVEMENT = ("t", "ax", "ay", "az", "gx", "gy", "gz")
FORBIDDEN = re.compile(
    r"^(lat|lon|lng|latitude|longitude|coords?|position|audio|wave|samples|name|email|phone)$", re.I
)
REQUIRED: dict[str, type | tuple[type, ...]] = {
    "session": str,
    "participant": str,
    "selfTest": bool,
    "startedAt": str,
    "durationS": (int, float),
    "period": str,
    "environment": str,
    "activities": list,
    "movement": dict,
    "route": list,
    "sound": list,
    "soundModel": list,
    "marks": list,
    "checkins": list,
}
SPLITS = (("train", 0.60), ("validation", 0.15), ("calibration", 0.10), ("test", 0.15))
WINDOWS_S = (10, 20, 30, 60)
HORIZONS_S = (5, 10, 15, 30)


# ---------------------------------------------------------------- reading
def read_file(path: Path) -> list[dict[str, Any]]:
    """The sessions in one exported file: a bundle (several) or a single session."""
    raw = gzip.decompress(path.read_bytes()) if path.suffix == ".gz" else path.read_bytes()
    data = json.loads(raw)
    if data.get("schema") == "vigilia-fieldwork-bundle-1":
        return list(data.get("sessions", []))
    return [data] if data.get("schema") == SCHEMA else []


def read_all(folder: Path = RAW) -> tuple[list[dict[str, Any]], set[str], list[str]]:
    """Every session under the folder, the withdrawn participant codes, and files that could not be read."""
    sessions, withdrawn, unreadable = [], set(), []
    for path in sorted(folder.glob("*")) if folder.exists() else []:
        if not path.is_file():
            continue
        try:
            if path.name.startswith("vigilia-withdrawals"):
                withdrawn |= {
                    w["participant"] for w in json.loads(path.read_text()).get("withdrawals", [])
                }
                continue
            if path.suffix in (".gz", ".json"):
                for s in read_file(path):
                    s["_file"] = path.name
                    sessions.append(s)
        except (OSError, ValueError, KeyError, gzip.BadGzipFile) as error:
            unreadable.append(f"{path.name}: {error!r}"[:200])
    return sessions, withdrawn, unreadable


# ---------------------------------------------------------------- checking
def _forbidden(value: Any, path: str = "") -> list[str]:
    if isinstance(value, list):
        return [p for i, v in enumerate(value[:50]) for p in _forbidden(v, f"{path}[{i}]")]
    if isinstance(value, dict):
        out = []
        for k, v in value.items():
            if FORBIDDEN.match(k):
                out.append(f"{path}.{k}")
            out += _forbidden(v, f"{path}.{k}")
        return out
    return []


def validate(s: dict[str, Any]) -> list[str]:
    """Problems with one session; an empty list means it can be used."""
    problems = []
    if s.get("schema") != SCHEMA:
        problems.append(f"schema is {s.get('schema')!r}")
    for key, kind in REQUIRED.items():
        if not isinstance(s.get(key), kind):
            problems.append(f"{key} missing or wrong type")
    if problems:
        return problems
    problems += [
        f"not exportable: {p}"
        for p in _forbidden({k: v for k, v in s.items() if not k.startswith("_")})
    ]
    m = s["movement"]
    lengths = {k: len(m.get(k, [])) for k in MOVEMENT}
    if len(set(lengths.values())) != 1:
        problems.append(f"movement columns differ in length: {lengths}")
    t = np.asarray(m.get("t", []), dtype=float)
    if t.size and np.any(np.diff(t) < 0):
        problems.append("movement times go backwards")
    duration = float(s["durationS"])
    if not 0 < duration <= 4 * 3600:
        problems.append(f"duration {duration} s is not plausible")
    late = duration + 5
    for name, rows in (("route", s["route"]), ("sound", s["sound"]), ("marks", s["marks"])):
        if any(not (-1 <= float(r.get("t", 0)) <= late) for r in rows):
            problems.append(f"{name} has times outside the journey")
    if t.size and (t[0] < -1 or t[-1] > late):
        problems.append("movement has times outside the journey")
    acc = np.asarray([m.get(k, []) for k in ("ax", "ay", "az")], dtype=float)
    if acc.size and np.nanmax(np.abs(acc)) > 160:
        problems.append("acceleration beyond 16 g")
    if not s.get("selfTest") and not s.get("approval"):
        problems.append("no study approval reference")
    return problems


def digest(s: dict[str, Any]) -> str:
    """A hash of the recorded signals, so the same journey exported twice is found."""
    body = json.dumps(
        {"m": s.get("movement"), "r": s.get("route"), "s": s.get("sound")}, sort_keys=True
    )
    return hashlib.sha256(body.encode()).hexdigest()


# ---------------------------------------------------------------- tables
def movement_frame(s: dict[str, Any]) -> pl.DataFrame:
    m = s["movement"]
    return pl.DataFrame({k: np.asarray(m[k], dtype=float) for k in MOVEMENT})


def aligned(s: dict[str, Any], step: float = 1.0) -> pl.DataFrame:
    """One row per second: movement, route and sound over the past second only, with masks for missing sensors.

    A sensor with no reading in a second gives null values and a mask of 0; it never becomes a zero reading.
    """
    duration = float(s["durationS"])
    grid = np.arange(0.0, math.floor(duration) + step, step)
    m = movement_frame(s)
    t = m["t"].to_numpy()
    mag = np.sqrt(m["ax"].to_numpy() ** 2 + m["ay"].to_numpy() ** 2 + m["az"].to_numpy() ** 2)
    turn = np.sqrt(
        np.nan_to_num(m["gx"].to_numpy()) ** 2
        + np.nan_to_num(m["gy"].to_numpy()) ** 2
        + np.nan_to_num(m["gz"].to_numpy()) ** 2
    )
    rows: dict[str, list[Any]] = defaultdict(list)
    route = sorted(s["route"], key=lambda r: r["t"])
    rt = np.asarray([r["t"] for r in route], dtype=float)
    sound = sorted(s["sound"], key=lambda r: r["t"])
    st = np.asarray([r["t"] for r in sound], dtype=float)
    model = sorted(s["soundModel"], key=lambda r: r["t"])
    mt = np.asarray([r["t"] for r in model], dtype=float)
    blocked = [
        (p.get("fromS", 0), p.get("toS", duration))
        for p in s.get("pauses", []) + s.get("hidden", [])
    ]
    for end in grid:
        start = end - step
        rows["t"].append(float(end))
        i0, i1 = np.searchsorted(t, start, "right"), np.searchsorted(t, end, "right")
        n = int(i1 - i0)
        rows["motion_n"].append(n)
        rows["motion_ok"].append(int(n >= 10))
        rows["acc_mag"].append(float(mag[i0:i1].mean()) if n >= 10 else None)
        rows["acc_sd"].append(float(mag[i0:i1].std()) if n >= 10 else None)
        rows["turn_rate"].append(float(turn[i0:i1].mean()) if n >= 10 else None)
        j = (
            int(np.searchsorted(rt, end, "right")) - 1
        )  # the last fix at or before this second, if recent
        fix = route[j] if j >= 0 and end - rt[j] <= 3 else None
        good = bool(fix and fix.get("reliable"))
        rows["gps_ok"].append(int(good))
        rows["gps_accuracy_m"].append(fix.get("accuracyM") if fix else None)
        for key, col in (
            ("speed", "speed"),
            ("routeM", "route_m"),
            ("fromStartM", "from_start_m"),
            ("turnDeg", "turn_deg"),
            ("stoppedS", "stopped_s"),
        ):
            rows[col].append(fix.get(key) if good else None)
        k0, k1 = np.searchsorted(st, start, "right"), np.searchsorted(st, end, "right")
        chunk = sound[k0:k1]
        rows["sound_ok"].append(int(bool(chunk)))
        rows["sound_db"].append(max(c["db"] for c in chunk) if chunk else None)
        rows["sound_floor_db"].append(chunk[-1]["floorDb"] if chunk else None)
        rows["sound_sudden"].append(int(any(c["sudden"] for c in chunk)) if chunk else None)
        q0, q1 = np.searchsorted(mt, start, "right"), np.searchsorted(mt, end, "right")
        rows["sound_llr"].append(max(c["llr"] for c in model[q0:q1]) if q1 > q0 else None)
        rows["paused_or_hidden"].append(
            int(any(a <= end and (b is None or end <= b) for a, b in blocked))
        )
    return pl.DataFrame(rows, strict=False)


def windows(
    grid: pl.DataFrame, onsets: Sequence[float], window_s: int, horizon_s: int
) -> tuple[np.ndarray, np.ndarray, np.ndarray, list[str]]:
    """Features from the past ``window_s`` seconds at each 1-second step; label 1 if an onset falls in (t, t + h].

    Only rows at or before t are used for t's features, so no future reading leaks in. Steps that already lie
    inside or right after a labelled onset (within the horizon) are dropped, so the task stays "before it begins".
    """
    cols = [
        "acc_mag",
        "acc_sd",
        "turn_rate",
        "speed",
        "route_m",
        "turn_deg",
        "stopped_s",
        "sound_db",
        "sound_llr",
    ]
    masks = ["motion_ok", "gps_ok", "sound_ok"]
    data = {c: grid[c].cast(pl.Float64).to_numpy() for c in cols + masks}
    t = grid["t"].to_numpy()
    on = np.asarray(sorted(onsets), dtype=float)
    names = [f"{c}_{stat}" for c in cols for stat in ("mean", "max", "last", "trend")] + [
        f"{m}_share" for m in masks
    ]
    X, y, keep = [], [], []
    for i in range(len(t)):
        if t[i] < window_s:
            continue
        if on.size and np.any((on <= t[i]) & (on > t[i] - horizon_s)):
            continue
        lo = int(np.searchsorted(t, t[i] - window_s, "right"))
        row = []
        for c in cols:
            w = data[c][lo : i + 1]
            ok = w[~np.isnan(w)]
            if ok.size:
                trend = float(ok[-1] - ok[0]) if ok.size > 1 else 0.0
                row += [float(ok.mean()), float(ok.max()), float(ok[-1]), trend]
            else:
                row += [np.nan] * 4
        row += [float(np.nanmean(data[m][lo : i + 1])) for m in masks]
        X.append(row)
        y.append(int(bool(on.size and np.any((on > t[i]) & (on <= t[i] + horizon_s)))))
        keep.append(t[i])
    return (
        np.asarray(X, dtype=float).reshape(-1, len(names)),
        np.asarray(y, dtype=int),
        np.asarray(keep),
        names,
    )


def split_of(participant: str, seed: str = "vigilia-2027") -> str:
    """A participant's split from a hash of the code: fixed in advance, every journey of a person in one split."""
    u = int(hashlib.sha256(f"{seed}:{participant}".encode()).hexdigest()[:12], 16) / 16**12
    acc = 0.0
    for name, share in SPLITS:
        acc += share
        if u < acc:
            return name
    return SPLITS[-1][0]


def checkin_rows(s: dict[str, Any]) -> list[dict[str, Any]]:
    q = s.get("questionnaire") or {}
    return [
        {
            "participant": s["participant"],
            "session": s["session"],
            "scenario": s.get("scenario"),
            "n": c.get("n"),
            "source": c.get("source"),
            "planned_s": c.get("plannedS"),
            "delivered_s": c.get("deliveredS"),
            "answered_s": c.get("answeredS"),
            "delay_s": c.get("delayS"),
            "answer": c.get("answer"),
            "steps": "|".join(c.get("steps") or []),
            "levels": "|".join(str(x) for x in c.get("levels") or []),
            "visible": c.get("visible"),
            "sent": c.get("sent", False),
            "language": c.get("language"),
            "unneeded_checkins": q.get("unneededCheckIns"),
            "satisfaction": q.get("satisfaction"),
        }
        for c in s["checkins"]
    ]


def coverage(sessions: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """The coverage matrix: per corporation, ward, area, kind of place and period."""
    groups: dict[tuple, dict[str, Any]] = {}
    for s in sessions:
        w = s.get("ward") or {}
        key = (
            w.get("corporation") or "unknown",
            w.get("ward") or "",
            w.get("wardName") or "unknown",
            s.get("area") or "",
            s.get("environment"),
            s.get("period"),
        )
        g = groups.setdefault(
            key,
            {
                "participants": set(),
                "journeys": 0,
                "seconds": 0.0,
                "motion": 0,
                "gps": 0,
                "sound": 0,
                "quality": [],
            },
        )
        q = s.get("quality") or {}
        g["participants"].add(s["participant"])
        g["journeys"] += 1
        g["seconds"] += float(s["durationS"])
        g["motion"] += int((q.get("motionCover") or 0) > 0.5)
        g["gps"] += int((q.get("gpsCover") or 0) > 0.5)
        g["sound"] += int((q.get("soundCover") or 0) > 0.5)
        g["quality"].append(q.get("score") or 0)
    return [
        {
            "corporation": k[0],
            "ward": k[1],
            "ward_name": k[2],
            "locality": k[3],
            "environment": k[4],
            "period": k[5],
            "participants": len(g["participants"]),
            "journeys": g["journeys"],
            "hours": round(g["seconds"] / 3600, 2),
            "with_movement": g["motion"],
            "with_gps": g["gps"],
            "with_sound": g["sound"],
            "mean_quality": round(float(np.mean(g["quality"])), 3),
        }
        for k, g in sorted(groups.items())
    ]


# ---------------------------------------------------------------- building
def check(folder: Path = RAW) -> dict[str, Any]:
    sessions, withdrawn, unreadable = read_all(folder)
    seen: dict[str, str] = {}
    kept, dropped = [], defaultdict(list)
    for s in sessions:
        sid = str(s.get("session"))
        problems = validate(s)
        if problems:
            dropped["invalid"].append({"session": sid, "problems": problems})
        elif s["participant"] in withdrawn:
            dropped["withdrawn"].append(sid)
        elif s.get("selfTest"):
            dropped["self-test"].append(sid)
        elif not (s.get("review") or {}).get("accepted", False):
            dropped["not accepted"].append(sid)
        elif (h := digest(s)) in seen or sid in seen.values():
            dropped["duplicate"].append(sid)
        else:
            seen[h] = sid
            kept.append(s)
    people = sorted({s["participant"] for s in kept})
    return {
        "kept": kept,
        "summary": {
            "files_unreadable": unreadable,
            "sessions_found": len(sessions),
            "sessions_kept": len(kept),
            "participants": len(people),
            "hours": round(sum(float(s["durationS"]) for s in kept) / 3600, 2),
            "dropped": {k: v for k, v in dropped.items()},
            "withdrawn_codes": len(withdrawn),
        },
    }


def write(kept: list[dict[str, Any]], summary: dict[str, Any], root: Path = DATA) -> dict[str, Any]:
    """Write the processed dataset; returns the manifest."""
    folders = {
        name: root / "processed" / name
        for name in ("movement", "acoustic", "route", "environmental", "multimodal", "intervention")
    }
    for name in (
        "annotations/events",
        "annotations/intervention_labels",
        "annotations/reviewer_agreement",
        "metadata",
        *(f"splits/{n}" for n, _ in SPLITS),
    ):
        (root / name).mkdir(parents=True, exist_ok=True)
    for f in folders.values():
        f.mkdir(parents=True, exist_ok=True)
    files, checkins, marks, quality_rows, splits = [], [], [], [], defaultdict(list)
    for s in kept:
        sid = s["session"]
        movement_frame(s).write_parquet(folders["movement"] / f"{sid}.parquet")
        pl.DataFrame(s["route"] or [{"t": None}], strict=False).write_parquet(
            folders["route"] / f"{sid}.parquet"
        )
        sound = pl.DataFrame(s["sound"] or [{"t": None}], strict=False)
        model = pl.DataFrame(s["soundModel"] or [{"t": None, "llr": None}], strict=False)
        sound.write_parquet(folders["acoustic"] / f"{sid}.levels.parquet")
        model.write_parquet(folders["acoustic"] / f"{sid}.model.parquet")
        aligned(s).with_columns(
            pl.lit(sid).alias("session"), pl.lit(s["participant"]).alias("participant")
        ).write_parquet(folders["multimodal"] / f"{sid}.parquet")
        w = s.get("ward") or {}
        (folders["environmental"] / f"{sid}.json").write_text(
            json.dumps(
                {
                    "session": sid,
                    "ward": w,
                    "weekday": s.get("weekday"),
                    "period": s.get("period"),
                    "environment": s.get("environment"),
                    "note": "Ward-level context only; joined later with results/bengaluru_wards.csv. Missing values stay unknown.",
                },
                indent=1,
            )
        )
        checkins += checkin_rows(s)
        marks += [{"session": sid, "participant": s["participant"], **m} for m in s["marks"]]
        quality_rows.append(
            {"session": sid, "participant": s["participant"], **(s.get("quality") or {})}
        )
        splits[split_of(s["participant"])].append(sid)
    pl.DataFrame(checkins or [{"session": None}], strict=False).write_csv(
        folders["intervention"] / "checkins.csv"
    )
    pl.DataFrame(marks or [{"session": None}], strict=False).write_csv(
        root / "annotations/events/participant_marks.csv"
    )
    for name, _ in SPLITS:
        (root / "splits" / name / "sessions.txt").write_text(
            "".join(f"{x}\n" for x in sorted(splits[name]))
        )
    cov = coverage(kept)
    pl.DataFrame(cov or [{"corporation": None}], strict=False).write_csv(
        root / "metadata" / "coverage_matrix.csv"
    )
    (root / "metadata" / "quality_report.json").write_text(
        json.dumps(
            {"summary": {k: v for k, v in summary.items()}, "sessions": quality_rows}, indent=1
        )
        + "\n"
    )
    if DICTIONARY.exists():
        shutil.copyfile(DICTIONARY, root / "metadata" / "data_dictionary.md")
    for path in sorted((root / "processed").rglob("*")) + sorted(
        (root / "annotations").rglob("*.csv")
    ):
        if path.is_file():
            files.append(
                {
                    "path": str(path.relative_to(root)),
                    "bytes": path.stat().st_size,
                    "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                }
            )
    manifest = {
        "schema": "vigilia-dataset-manifest-1",
        "version": VERSION,
        "built": datetime.now(UTC).isoformat(timespec="seconds"),
        "source_schema": SCHEMA,
        "participants": summary["participants"],
        "sessions": summary["sessions_kept"],
        "hours": summary["hours"],
        "splits": {k: len(v) for k, v in splits.items()},
        "split_rule": "sha256 of the participant code; every journey of a person in one split",
        "windows_s": list(WINDOWS_S),
        "horizons_s": list(HORIZONS_S),
        "stride_s": 1,
        "files": files,
    }
    (root / "metadata" / "dataset_manifest.json").write_text(json.dumps(manifest, indent=1) + "\n")
    return manifest


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Check and build the Research Mode dataset")
    parser.add_argument("--folder", type=Path, default=RAW)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args(argv)
    found = check(args.folder)
    print(json.dumps(found["summary"], indent=1))
    if not found["summary"]["sessions_found"]:
        print(
            f"No exported journeys in {args.folder}. Copy the phone's export files there (see docs/research/data_collection_guide.md)."
        )
    if args.write and found["kept"]:
        manifest = write(found["kept"], found["summary"])
        print("written:", len(manifest["files"]), "files; splits", manifest["splits"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
