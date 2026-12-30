"""Objective 1 on real journeys: does a forecast warn before a sign begins, and how early?

Input (both stay on the study lead's computer, see docs/research/objective1_study.md):
- journey records downloaded by consenting volunteers (web/src/session/collect.js, ``vigilia-journey-*``): every
  5 s the movement, speed, distance from the route, sound score, GPS precision, darkness and the sensors that gave
  no reading. Never a position, sound or words.
- onset annotations made blind on the annotation page (web/annotate.html, ``vigilia-onsets-1``): the second at which
  each sign began, by at least two annotators. Only onsets both annotators marked (same kind, within 15 s) are
  ground truth (``agreed``), as in web/src/research/study.js ``agreeOnsets``.

What this module does:
- loads and checks the files, and refuses simulated or unconsented records;
- puts each journey on a regular 5 s clock, and keeps a missing reading missing (never a zero);
- makes features over the last minute, and labels "a sign begins within the next H seconds";
- splits by participant, so nobody is in training and testing at once;
- scores lead time, event-level F1, false alarms per hour, AUPRC and calibration;
- trains logistic regression or LightGBM (GRU and temporal CNN: ``onset_networks.py``) **only when enough real,
  agreed data exists** (``readiness``). Without it the command says what is missing and trains nothing.

Simulated demonstrations are never loaded here: a record must come from live sensors.
"""

from __future__ import annotations

import argparse
import itertools
import json
import math
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

EVERY_S = 5
TOLERANCE_S = 15
SIGNALS = ("speed", "routeM", "sound", "gpsM")
MOVES = ("still", "walking", "running")
SENSORS = ("motion", "location", "route", "sound")
LIVE = "live sensors"
# Enough for a first participant-independent estimate; below this nothing is trained (and the report says so).
MIN_PARTICIPANTS = 10
MIN_AGREED_ONSETS = 30
MIN_HOURS = 5.0


class NotReadyError(RuntimeError):
    """There is not yet enough real, agreed data to train."""


@dataclass
class Journey:
    participant: str
    session: str
    every_s: int
    t: np.ndarray  # seconds since the start, on a regular clock
    values: dict[str, np.ndarray]  # each signal, NaN where there was no reading
    movement: list[str | None]
    dark: np.ndarray  # 1, 0 or NaN
    missing: dict[str, np.ndarray]  # per sensor, 1 where it gave no reading
    kind: str = "ordinary"
    onsets: list[dict[str, Any]] = field(default_factory=list)  # agreed onsets: {"t", "kind"}

    @property
    def hours(self) -> float:
        return float(self.t[-1] - self.t[0] + self.every_s) / 3600 if len(self.t) else 0.0


def _num(value: Any) -> float:
    return float(value) if isinstance(value, int | float) and math.isfinite(value) else math.nan


def read_journey(data: dict[str, Any]) -> Journey:
    """One downloaded record on a regular clock. Raises ValueError for a record that may not be used."""
    schema = str(data.get("schema", ""))
    if not schema.startswith("vigilia-journey-") or schema.endswith("-blind"):
        raise ValueError(f"not a full journey record: {schema!r}")
    if not str(data.get("source", "")).startswith(LIVE):
        raise ValueError(
            "only records from live sensors are used; simulated journeys are kept apart"
        )
    if not data.get("participant") or not data.get("consent"):
        raise ValueError("a record without the volunteer's agreement is not used")
    every = int(data.get("everyS") or EVERY_S)
    rows = sorted(
        (r for r in data.get("rows", []) if isinstance(r.get("t"), int | float)),
        key=lambda r: r["t"],
    )
    if not rows:
        raise ValueError("a journey without rows")
    end = int(rows[-1]["t"])
    clock = np.arange(0, end + every, every, dtype=float)
    at = {round(r["t"] / every): r for r in rows}  # the row nearest each tick
    get = [at.get(i) for i in range(len(clock))]
    values = {s: np.array([_num(r.get(s)) if r else math.nan for r in get]) for s in SIGNALS}
    movement = [r.get("movement") if r and r.get("movement") in MOVES else None for r in get]
    dark = np.array(
        [
            (1.0 if r["dark"] else 0.0) if r and isinstance(r.get("dark"), bool) else math.nan
            for r in get
        ]
    )
    missing = {}
    for sensor, signal in zip(SENSORS, ("movement", "speed", "routeM", "sound"), strict=True):
        missing[sensor] = np.array(
            [
                1.0
                if r is None or sensor in (r.get("missing") or []) or r.get(signal) is None
                else 0.0
                for r in get
            ]
        )
    plan = data.get("plan") or {}
    return Journey(
        participant=str(data["participant"]),
        session=str(data["session"]),
        every_s=every,
        t=clock,
        values=values,
        movement=movement,
        dark=dark,
        missing=missing,
        kind=str(plan.get("kind", "ordinary")),
    )


def agree(
    a: dict[str, Any], b: dict[str, Any], tolerance_s: int = TOLERANCE_S
) -> tuple[list[dict[str, Any]], int]:
    """Onsets both annotators marked: same kind within ``tolerance_s``, the mean time. And how many did not match."""
    left, agreed, unmatched = list(b["onsets"]), [], 0
    for one in a["onsets"]:
        match = next(
            (
                i
                for i, o in enumerate(left)
                if o["kind"] == one["kind"] and abs(o["t"] - one["t"]) <= tolerance_s
            ),
            None,
        )
        if match is None:
            unmatched += 1
            continue
        agreed.append({"t": round((one["t"] + left[match]["t"]) / 2), "kind": one["kind"]})
        left.pop(match)
    return agreed, unmatched + len(left)


def ground_truth(annotations: Iterable[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Per journey: the agreed onsets of its first two annotators, or nothing when fewer than two annotated it."""
    by: dict[str, list[dict[str, Any]]] = {}
    for one in annotations:
        if one.get("schema") != "vigilia-onsets-1":
            continue
        by.setdefault(one["session"], []).append(one)
    truth = {}
    for session, found in by.items():
        found = sorted(
            {a["annotator"]: a for a in found}.values(), key=lambda a: a["annotator"]
        )  # one per annotator
        if len(found) < 2:
            continue
        agreed, unmatched = agree(found[0], found[1])
        truth[session] = {
            "onsets": agreed,
            "unmatched": unmatched,
            "annotators": [a["annotator"] for a in found[:2]],
        }
    return truth


def records(folder: Path) -> Iterable[tuple[str, Any]]:
    """Every record in a folder: one per file, or a list per file (a volunteer's download from Settings)."""
    for path in sorted(folder.glob("*.json")):
        try:
            found = json.loads(path.read_text("utf-8"))
        except json.JSONDecodeError:
            yield path.name, None
            continue
        if isinstance(found, list):
            yield from ((f"{path.name}[{i}]", one) for i, one in enumerate(found))
        else:
            yield path.name, found


def blind(record: dict[str, Any]) -> dict[str, Any]:
    """What an annotator sees, as web/src/research/study.js ``blind``: the sensor rows, the plan and the clock. No
    participant, no levels, check-ins, signs, states or decisions."""
    keep = ("t", "movement", "speed", "routeM", "sound", "quality", "gpsM", "dark", "missing")
    return {
        "schema": f"{record['schema']}-blind",
        "session": record["session"],
        "plan": record.get("plan"),
        "everyS": record.get("everyS", EVERY_S),
        "startedAt": record.get("startedAt"),
        "rows": [
            {k: r.get(k, [] if k == "missing" else None) for k in keep} for r in record["rows"]
        ],
        "reported": {"travel": (record.get("reported") or {}).get("travel")},
    }


def load(journeys: Path, onsets: Path) -> tuple[list[Journey], dict[str, Any]]:
    """Journeys that two annotators labelled, with their agreed onsets; and what was left out and why."""
    truth = ground_truth(one for _, one in records(onsets) if isinstance(one, dict))
    kept, skipped = [], {}
    for name, found in records(journeys):
        try:
            if not isinstance(found, dict):
                raise ValueError("not a journey record")
            journey = read_journey(found)
        except (ValueError, KeyError) as error:
            skipped[name] = str(error)
            continue
        if journey.session not in truth:
            skipped[name] = "not yet annotated by two annotators"
            continue
        journey.onsets = truth[journey.session]["onsets"]
        kept.append(journey)
    unmatched = sum(t["unmatched"] for t in truth.values())
    return kept, {"skipped": skipped, "unmatched_onsets": unmatched}


def readiness(journeys: Sequence[Journey]) -> dict[str, Any]:
    """Whether there is enough real, agreed data to train, and if not, what is missing."""
    people = {j.participant for j in journeys}
    onsets = sum(len(j.onsets) for j in journeys)
    hours = sum(j.hours for j in journeys)
    missing = []
    if len(people) < MIN_PARTICIPANTS:
        missing.append(f"{len(people)} of {MIN_PARTICIPANTS} participants")
    if onsets < MIN_AGREED_ONSETS:
        missing.append(f"{onsets} of {MIN_AGREED_ONSETS} agreed onsets")
    if hours < MIN_HOURS:
        missing.append(f"{hours:.1f} of {MIN_HOURS:.0f} hours")
    return {
        "ready": not missing,
        "participants": len(people),
        "journeys": len(journeys),
        "agreed_onsets": onsets,
        "hours": round(hours, 2),
        "missing": missing,
    }


def _window(x: np.ndarray, end: int, rows: int) -> np.ndarray:
    return x[max(0, end - rows + 1) : end + 1]


def _stats(x: np.ndarray) -> list[float]:
    """last, mean, std, min, max and change over the window, from the readings there are (NaN when none)."""
    seen = x[np.isfinite(x)]
    if not len(seen):
        return [math.nan] * 6
    return [
        float(seen[-1]),
        float(seen.mean()),
        float(seen.std()),
        float(seen.min()),
        float(seen.max()),
        float(seen[-1] - seen[0]),
    ]


FEATURES = [
    *(f"{s}_{k}" for s in SIGNALS for k in ("last", "mean", "std", "min", "max", "change")),
    *(f"move_{m}" for m in MOVES),
    "move_none",
    *(f"missing_{s}" for s in SENSORS),
    "dark",
    "minutes",
]


def features(journey: Journey, window_s: int = 60) -> np.ndarray:
    """One row of features per tick, from the last ``window_s`` seconds only (never the future)."""
    rows = max(1, window_s // journey.every_s)
    out = []
    for i in range(len(journey.t)):
        row: list[float] = []
        for s in SIGNALS:
            row += _stats(_window(journey.values[s], i, rows))
        moves = journey.movement[max(0, i - rows + 1) : i + 1]
        row += [moves.count(m) / len(moves) for m in MOVES] + [moves.count(None) / len(moves)]
        row += [float(_window(journey.missing[s], i, rows).mean()) for s in SENSORS]
        row += [float(journey.dark[i]), float(journey.t[i] / 60)]
        out.append(row)
    return np.array(out, dtype=float)


def labels(journey: Journey, horizon_s: int) -> tuple[np.ndarray, np.ndarray]:
    """y: a sign begins within the next ``horizon_s`` seconds. use: False during and just after a sign (60 s), where
    warning "ahead" means nothing."""
    y = np.zeros(len(journey.t))
    use = np.ones(len(journey.t), dtype=bool)
    for onset in journey.onsets:
        y[(journey.t < onset["t"]) & (journey.t >= onset["t"] - horizon_s)] = 1
        use[(journey.t >= onset["t"]) & (journey.t < onset["t"] + 60)] = False
    return y, use


def participant_folds(
    journeys: Sequence[Journey], folds: int = 5
) -> list[tuple[list[int], list[int]]]:
    """Journeys split so that each participant is in one test fold only (and never in its own training)."""
    people = sorted({j.participant for j in journeys})
    folds = max(2, min(folds, len(people)))
    group = {p: i % folds for i, p in enumerate(people)}
    out = []
    for k in range(folds):
        test = [i for i, j in enumerate(journeys) if group[j.participant] == k]
        train = [i for i, j in enumerate(journeys) if group[j.participant] != k]
        out.append((train, test))
    return out


def alarms(t: np.ndarray, p: np.ndarray, threshold: float, refractory_s: int = 120) -> list[float]:
    """The times a warning would start: the score crosses the threshold, at most once per ``refractory_s``."""
    out: list[float] = []
    above = False
    for when, value in zip(t, p, strict=True):
        now = bool(value >= threshold)
        if now and not above and (not out or when - out[-1] >= refractory_s):
            out.append(float(when))
        above = now
    return out


def events(
    journeys: Sequence[Journey], scores: Sequence[np.ndarray], threshold: float, horizon_s: int
) -> dict[str, Any]:
    """Event-level scores: a sign is warned when a warning started within ``horizon_s`` before its onset; the lead time
    is how long before. A warning with no onset within ``horizon_s`` after it is a false alarm."""
    warned, missed, false, lead, hours = 0, 0, 0, [], 0.0
    for journey, p in zip(journeys, scores, strict=True):
        hours += journey.hours
        starts = alarms(journey.t, p, threshold)
        onsets = [o["t"] for o in journey.onsets]
        for onset in onsets:
            before = [a for a in starts if onset - horizon_s <= a <= onset]
            if before:
                warned += 1
                lead.append(onset - before[0])
            else:
                missed += 1
        false += sum(1 for a in starts if not any(a <= o <= a + horizon_s for o in onsets))
    alarms_total = warned + false
    precision = warned / alarms_total if alarms_total else None
    recall = warned / (warned + missed) if warned + missed else None
    f1 = (
        2 * precision * recall / (precision + recall)
        if precision and recall
        else 0.0
        if precision is not None and recall is not None
        else None
    )
    return {
        "threshold": threshold,
        "horizon_s": horizon_s,
        "onsets": warned + missed,
        "warned": warned,
        "missed": missed,
        "false_alarms": false,
        "false_alarms_per_hour": round(false / hours, 3) if hours else None,
        "event_precision": precision,
        "event_recall": recall,
        "event_f1": f1,
        "lead_s": {"p50": float(np.median(lead)), "min": float(min(lead)), "max": float(max(lead))}
        if lead
        else None,
    }


def calibration(y: np.ndarray, p: np.ndarray, bins: int = 10) -> dict[str, float]:
    """Brier score and expected calibration error (equal-width bins)."""
    edges = np.linspace(0, 1, bins + 1)
    ece = 0.0
    for lo, hi in itertools.pairwise(edges):
        inside = (p >= lo) & ((p < hi) | (hi == 1))
        if inside.any():
            ece += inside.mean() * abs(float(p[inside].mean()) - float(y[inside].mean()))
    return {"brier": float(np.mean((p - y) ** 2)), "ece": float(ece)}


def model(name: str) -> Any:
    """Logistic regression (with the missing readings marked, not filled silently) or LightGBM (which keeps NaN)."""
    if name == "lr":
        from sklearn.impute import SimpleImputer
        from sklearn.linear_model import LogisticRegression
        from sklearn.pipeline import make_pipeline
        from sklearn.preprocessing import StandardScaler

        return make_pipeline(
            SimpleImputer(strategy="median", add_indicator=True, keep_empty_features=True),
            StandardScaler(),
            LogisticRegression(max_iter=2000, class_weight="balanced"),
        )
    if name == "lgbm":
        from lightgbm import LGBMClassifier

        return LGBMClassifier(
            n_estimators=200,
            learning_rate=0.05,
            num_leaves=15,
            min_child_samples=20,
            class_weight="balanced",
            verbose=-1,
        )
    raise ValueError(f"unknown model {name!r}; the networks are in onset_networks.py")


def cross_validate(
    journeys: Sequence[Journey],
    name: str,
    horizon_s: int = 120,
    threshold: float = 0.5,
    folds: int = 5,
) -> dict[str, Any]:
    """Participant-independent cross-validation. The caller checks ``readiness`` first (``main`` always does)."""
    from sklearn.metrics import average_precision_score

    x = [features(j) for j in journeys]
    yu = [labels(j, horizon_s) for j in journeys]
    scores = [np.zeros(len(j.t)) for j in journeys]
    for train, test in participant_folds(journeys, folds):
        xs = np.vstack([x[i][yu[i][1]] for i in train])
        ys = np.concatenate([yu[i][0][yu[i][1]] for i in train])
        if len(set(ys)) < 2:
            raise NotReadyError("a training fold has no sign at all")
        fitted = model(name).fit(xs, ys)
        for i in test:
            scores[i] = fitted.predict_proba(x[i])[:, 1]
    used_y = np.concatenate([yu[i][0][yu[i][1]] for i in range(len(journeys))])
    used_p = np.concatenate([scores[i][yu[i][1]] for i in range(len(journeys))])
    return {
        "model": name,
        "horizon_s": horizon_s,
        "folds": "by participant",
        "auprc": float(average_precision_score(used_y, used_p)) if used_y.any() else None,
        "positive_rate": float(used_y.mean()),
        "calibration": calibration(used_y, used_p),
        "events": events(journeys, scores, threshold, horizon_s),
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument(
        "--journeys", type=Path, required=True, help="folder of downloaded journey records"
    )
    parser.add_argument("--onsets", type=Path, help="folder of onset annotations")
    parser.add_argument("--out", type=Path, help="the report (JSON)")
    parser.add_argument(
        "--blind-to", type=Path, help="only write blinded copies for the annotators, here"
    )
    parser.add_argument("--models", default="lr,lgbm")
    parser.add_argument("--horizon", type=int, default=120)
    args = parser.parse_args(argv)
    if args.blind_to:
        args.blind_to.mkdir(parents=True, exist_ok=True)
        made = 0
        for _, one in records(args.journeys):
            try:
                read_journey(one)  # only usable records are handed to annotators
            except (ValueError, KeyError, TypeError):
                continue
            (args.blind_to / f"{one['session']}.json").write_text(
                json.dumps(blind(one), indent=1) + "\n"
            )
            made += 1
        print(f"{made} blinded journeys written to {args.blind_to}")
        return 0
    if not (args.onsets and args.out):
        parser.error("--onsets and --out are needed (or --blind-to)")
    journeys, notes = load(args.journeys, args.onsets)
    ready = readiness(journeys)
    report: dict[str, Any] = {"kind": "real-world", "readiness": ready, **notes}
    if not ready["ready"]:
        report["trained"] = []
        report["why_not"] = "not enough real, agreed data: " + "; ".join(ready["missing"])
        args.out.write_text(json.dumps(report, indent=1) + "\n")
        print(report["why_not"])
        return 0
    report["results"] = [
        cross_validate(journeys, name, args.horizon) for name in args.models.split(",")
    ]
    args.out.write_text(json.dumps(report, indent=1) + "\n")
    print(json.dumps(report["results"], indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
