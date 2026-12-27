"""The concern rules v2: trend, order of the signs, and confidence (objective 1).

The twin of ``web/src/forecast/concern-v2.js``. The browser runs that one; this one exists so that a
second, separately written version has to give the same answers. ``main`` writes the shared cases to
``tests/reference_cases/concern_v2.json.gz``. Their readings are made up: they check the software
and say nothing about how well danger is noticed.
"""

from __future__ import annotations

import gzip
import json
import math
import random
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from vigilia.data.paths import repo_root

RULES = Path("docs") / "models" / "browser" / "concern_rules_v2.json"
CASES = Path("tests") / "reference_cases" / "concern_v2.json.gz"
CAUSE = {
    "sound": "sound",
    "running": "movement",
    "sudden": "movement",
    "vehicle": "movement",
    "stop": "stop",
    "route": "route",
}
SENSORS = ("sound", "movement", "location")
NEVER = -math.inf


@dataclass(frozen=True)
class Reading:
    """What the sensors say at one moment; None where one says nothing."""

    sound: float | None = None
    body: tuple[float, float, float] | None = None  # still, walking, running
    speed: float | None = None
    metres: float | None = None
    rough: bool = False


@dataclass(frozen=True)
class Sign:
    """One unusual thing, how strong it is and for how long."""

    kind: str
    strength: int
    for_s: int


def _mean(rows: list[tuple[float, float, str]]) -> float:
    total = 0.0
    for _, load, _ in rows:
        total += load
    return total / len(rows)


class Concern:
    """The rules, one reading at a time."""

    def __init__(self, rules: dict[str, Any], mode: str = "walk") -> None:
        if rules.get("version") != 2:
            raise ValueError("the concern rules are not version 2")
        self.r = rules
        self.walk = mode == "walk"
        self.since: dict[str, float | None] = dict.fromkeys(CAUSE)
        self.seen: dict[str, float | None] = dict.fromkeys(CAUSE)
        self.aside = dict.fromkeys(CAUSE, NEVER)
        self.loud: list[float] = []
        self.moved_for = 0.0
        self.moved = False
        self.ran_at = NEVER
        self.together_since: float | None = None
        self.ask_since: float | None = None
        self.events: list[tuple[str, float]] = []
        self.present: set[str] = set()
        self.rows: list[tuple[float, float, str]] = []
        self.had: set[str] = set()
        self.complete_at = NEVER
        self.trend = "unknown"
        self.turning: tuple[str, float] | None = None
        self.conflict_since: float | None = None
        self.reading_since: float | None = None
        self.signs: list[Sign] = []
        self.now: float | None = None

    def okay(self, answer: str | None = None) -> None:
        """The person said they are okay, perhaps with a reason that explains some of the signs."""
        now = self.now or 0.0
        if answer is None:
            quiet = {s.kind: self.r["quiet_after_ok_s"] for s in self.signs}
            if "sudden" in quiet:
                quiet["stop"] = quiet["sudden"]
        else:
            quiet = self.r["answers"][answer]
        for kind, for_s in quiet.items():
            self.aside[kind] = max(self.aside[kind], now + for_s)
        if "sound" in quiet:
            self.loud = []
        self.events = [e for e in self.events if e[0] not in quiet]
        self.together_since = self.ask_since = None
        self.rows = []
        self.trend, self.turning = "unknown", None

    def _hold(self, kind: str, on: bool | None, t: float, remember_s: float = 0) -> float:
        seen = self.seen[kind]
        if on:
            if self.since[kind] is None:
                self.since[kind] = t
            self.seen[kind] = t
        elif on is None or seen is None or t - seen > remember_s:
            self.since[kind] = None
        since = self.since[kind]
        return 0.0 if since is None else t - since

    def _lasted(self, t: float, now: Reading, step_s: float) -> dict[str, float]:
        r, speed = self.r, now.speed
        if speed is not None and speed >= r["stop"]["speed"]:
            self.moved_for += step_s
            self.moved = self.moved or self.moved_for >= r["stop"]["after_moving_s"]
        else:
            self.moved_for = 0.0
        runs = None if now.body is None else now.body[2] >= r["running"]["p"]
        known = speed is not None
        out = {
            "running": self._hold("running", runs, t, r["running"]["remember_s"]),
            "stop": self._hold(
                "stop",
                self.walk and self.moved and speed < r["stop"]["speed"]
                if speed is not None
                else None,
                t,
            ),
            "vehicle": self._hold(
                "vehicle",
                self.walk and speed >= r["vehicle"]["speed"] if speed is not None else None,
                t,
            ),
            "route": self._hold(
                "route", None if now.metres is None else now.metres > r["route"]["metres"], t
            ),
        }
        if runs and out["running"] >= r["running"]["for_s"]:
            self.ran_at = t
        still: bool | None = None
        if speed is not None:
            still = not runs and speed < r["stop"]["speed"]
        elif now.body is not None:
            still = not runs and now.body[0] >= r["sudden"]["still_p"]
        after = self.since["sudden"] is not None or t - self.ran_at <= r["sudden"]["within_s"]
        out["sudden"] = self._hold(
            "sudden",
            None if still is None and not known else self.walk and bool(still) and after,
            t,
        )
        return out

    def _find(self, t: float, now: Reading, lasted: dict[str, float]) -> tuple[list[Sign], bool]:
        r = self.r
        if now.sound is not None and now.sound >= r["sound"]["llr"]:
            self.loud.append(t)
        self.loud = [x for x in self.loud if t - x <= r["sound"]["remember_s"]]
        suddenly = lasted["sudden"] >= r["sudden"]["for_s"]
        found: list[tuple[str, int, float]] = []
        if self.loud:
            repeated = len(self.loud) >= r["sound"]["repeats"]
            found.append(("sound", 1 + repeated, t - self.loud[0]))
        if self.walk and lasted["running"] >= r["running"]["for_s"] and not suddenly:
            found.append(("running", 1, lasted["running"]))
        if lasted["stop"] >= r["stop"]["for_s"]:
            found.append(("stop", 1 + (lasted["stop"] >= r["stop"]["strong_s"]), lasted["stop"]))
        elif suddenly:
            found.append(("sudden", 1, lasted["sudden"]))
        if lasted["vehicle"] >= r["vehicle"]["for_s"]:
            found.append(("vehicle", 1, lasted["vehicle"]))
        if lasted["route"] >= r["route"]["for_s"]:
            found.append(
                ("route", 1 + (lasted["route"] >= r["route"]["strong_s"]), lasted["route"])
            )
        signs = [Sign(k, n, math.floor(s + 0.5)) for k, n, s in found if t >= self.aside[k]]
        return signs, suddenly and t >= self.aside["sudden"]

    def _pattern(self, t: float, signs: list[Sign], stopped: bool) -> list[str] | None:
        present = {s.kind for s in signs}
        for s in signs:
            if s.kind not in self.present and not (s.kind == "stop" and stopped):
                self.events.append((s.kind, t - s.for_s))
        if stopped:
            present.add("sudden")
        self.present = present
        keep = self.r["sequence"]["remember_s"]
        self.events = sorted(
            (e for e in self.events if e[0] in present or t - e[1] <= keep), key=lambda e: e[1]
        )
        for pattern in self.r["sequence"]["patterns"]:
            if pattern[-1] in present and self._in_order(pattern):
                return list(pattern)
        return None

    def _in_order(self, pattern: list[str]) -> bool:
        times: list[float] = []
        left = len(self.events)
        for kind in reversed(pattern):
            at = next((i for i in range(left - 1, -1, -1) if self.events[i][0] == kind), None)
            if at is None:
                return False
            times.append(self.events[at][1])
            left = at
        return times[0] - times[-1] <= float(self.r["sequence"]["within_s"])

    def _load(self, signs: list[Sign], causes: set[str]) -> float:
        total, lasting = 0.0, self.r["trend"]["lasting_s"]
        for cause in ("sound", "movement", "stop", "route"):
            if cause in causes:
                own = [
                    s.strength + 0.5 * min(s.for_s / lasting, 1)
                    for s in signs
                    if CAUSE[s.kind] == cause
                ]
                total += max(own) if own else 1
        return total

    def _follow(self, t: float, on: list[str], load: float) -> tuple[str, str | None]:
        r, key = self.r["trend"], "+".join(on)
        self.had.update(on)
        self.rows = [
            x for x in [*self.rows, (t, load, key)] if t - x[0] < r["recent_s"] + r["before_s"]
        ]
        if len(on) < len(self.had):
            self.turning = None
            if t - self.complete_at >= r["lost_s"] or self.trend == "easing":
                self.trend = "unknown"
            return self.trend, "lost-sensor" if self.trend == "unknown" else None
        self.complete_at = t
        alike = [x for x in self.rows if x[2] == key]
        recent = [x for x in alike if t - x[0] < r["recent_s"]]
        before = [x for x in alike if t - x[0] >= r["recent_s"]]
        if not on or len(before) < r["least_s"] / self.r["step_s"]:
            self.turning, self.trend = None, "unknown"
            return "unknown", "little-time" if on else "lost-sensor"
        change = _mean(recent) - _mean(before)
        if change >= (r["hold"] if self.trend == "rising" else r["change"]):
            to = "rising"
        elif -change >= (r["hold"] if self.trend == "easing" else r["change"]):
            to = "easing"
        else:
            to = "steady"
        if to == self.trend:
            self.turning = None
        elif self.trend == "unknown":
            self.trend = to
        else:
            if self.turning is None or self.turning[0] != to:
                self.turning = (to, t)
            if t - self.turning[1] >= r["persist_s"]:
                self.trend, self.turning = to, None
        return self.trend, None

    def _confidence(self, t: float, now: Reading, on: list[str]) -> tuple[str, list[str]]:
        r = self.r["confidence"]
        why = [
            "rough" if s == "location" and now.rough else f"missing:{s}"
            for s in SENSORS
            if s not in on
        ]
        apart = False
        if self.walk and now.body is not None and now.speed is not None:
            still, _, running = now.body
            apart = (running >= self.r["running"]["p"] and now.speed < self.r["stop"]["speed"]) or (
                still >= self.r["sudden"]["still_p"]
                and r["walking_speed"] <= now.speed < self.r["vehicle"]["speed"]
            )
        if not apart:
            self.conflict_since = None
        elif self.conflict_since is None:
            self.conflict_since = t
        if self.conflict_since is not None and t - self.conflict_since >= r["disagree_s"]:
            why.append("disagree")
        if len(why) < len(SENSORS) and self.reading_since is None:
            self.reading_since = t
        if self.reading_since is None or t - self.reading_since < r["settle_s"]:
            why.append("little-time")
        points = sum(r["points"][w.split(":")[0]] for w in why)
        return ("high", "medium", "low")[min(points, 2)], why

    def judge(self, t: float, now: Reading) -> dict[str, Any]:
        """What this reading means, given those before it."""
        step_s = self.r["step_s"] if self.now is None else min(t - self.now, 60)
        self.now = t
        signs, stopped = self._find(t, now, self._lasted(t, now, step_s))
        self.signs = signs
        pattern = self._pattern(t, signs, stopped)
        in_pattern = {CAUSE[k] for k in pattern or []}
        ordered = pattern is not None and len(pattern) >= 3 and len(in_pattern) >= 2
        causes = {CAUSE[s.kind] for s in signs}
        if len(causes) < 2:
            self.together_since = None
        elif self.together_since is None:
            self.together_since = t
        together = (
            self.together_since is not None and t - self.together_since >= self.r["together_s"]
        )
        strong = any(s.strength == 2 for s in signs)
        ask = strong or together or ordered
        if not ask:
            self.ask_since = None
        elif self.ask_since is None:
            self.ask_since = t
        has = {
            "sound": now.sound is not None,
            "movement": now.body is not None,
            "location": now.speed is not None,
        }
        on = [name for name in SENSORS if has[name]]
        every = causes | in_pattern if ordered else causes
        because = [
            name
            for name, holds in (
                ("strong", strong),
                ("sequence", ordered),
                ("together", together),
                ("one-sign", bool(signs)),
                ("nothing", bool(on)),
            )
            if holds
        ]
        trend, trend_why = self._follow(t, on, self._load(signs, every))
        level, why = self._confidence(t, now, on)
        return {
            "state": "check"
            if ask
            else "monitor"
            if signs
            else "routine"
            if on
            else "insufficient",
            "because": because[0] if because else "no-sensors",
            "signs": [[s.kind, s.strength, s.for_s] for s in signs],
            "causes": len(every),
            "ask_for_s": 0 if self.ask_since is None else t - self.ask_since,
            "trend": [trend, trend_why],
            "confidence": [level, why],
            "pattern": pattern,
            "steps": [list(e) for e in self.events],
        }


# --- The shared cases ---------------------------------------------------------------------------

WALKS = (0.02, 0.96, 0.02)
RUNS = (0.01, 0.07, 0.92)
STILL = (0.97, 0.02, 0.01)
Row = tuple[float, Reading, str | None]  # time, reading, and an answer given just before it


def _script(*parts: tuple[int, dict[str, Any]], answers: dict[int, str] | None = None) -> list[Row]:
    """Parts of a journey, each lasting some seconds and changing some of the readings."""
    now: dict[str, Any] = {
        "sound": -3.0,
        "body": WALKS,
        "speed": 1.3,
        "metres": 10.0,
        "rough": False,
    }
    rows: list[Row] = []
    t = 0
    for seconds, change in parts:
        now |= change
        for _ in range(seconds // 5):
            rows.append((t, Reading(**now), (answers or {}).get(t)))
            t += 5
    return rows


def _wild(seed: int) -> list[Row]:
    """Readings that jump about, come and go: what the rules must survive."""
    rng = random.Random(seed)  # noqa: S311 - made-up readings, not a secret
    now: dict[str, Any] = {
        "sound": -3.0,
        "body": WALKS,
        "speed": 1.3,
        "metres": 10.0,
        "rough": False,
    }
    rows: list[Row] = []
    t = 0.0
    for _ in range(260):
        if rng.random() < 0.12:
            now["body"] = rng.choice([WALKS, RUNS, RUNS, STILL, None])
        if rng.random() < 0.12:
            now["speed"] = rng.choice([0.0, 0.2, 1.3, 3.2, 6.0, None])
        if rng.random() < 0.08:
            now["metres"] = rng.choice([10.0, 150.0, 400.0])
        now["sound"] = rng.choice([None, 4.0]) if rng.random() < 0.05 else -3.0
        now["rough"] = now["speed"] is None and rng.random() < 0.5
        seen = now | {"metres": None if now["speed"] is None else now["metres"]}
        answer = (
            rng.choice(["", "bus", "exercise", "other-way", "waiting"])
            if rng.random() < 0.02
            else None
        )
        rows.append((t, Reading(**seen), answer))
        t += rng.choice([5, 5, 5, 5, 6, 12, 70]) if rng.random() < 0.2 else 5
    return rows


def _named() -> Iterator[tuple[str, list[Row], str]]:
    quiet: dict[str, Any] = {"sound": -3.0}
    stop: dict[str, Any] = {"body": STILL, "speed": 0.0}
    run: dict[str, Any] = {"body": RUNS, "speed": 3.0}
    yield "ordinary walk", _script((600, {})), "walk"
    yield "one loud sound", _script((200, {}), (5, {"sound": 5.0}), (400, quiet)), "walk"
    away, back = {"metres": 250.0}, {"metres": 10.0}
    yield "left the route and came back", _script((200, {}), (200, away), (400, back)), "walk"
    left = _script((200, {}), (90, away), (60, run), (300, stop))
    yield "left the route, ran, stopped", left, "walk"
    cry = _script((200, {}), (40, run), (5, {"sound": 5.0}), (20, quiet), (400, stop))
    yield "ran, a cry, stopped", cry, "walk"
    bus = _script(
        (200, {}), (90, away | run), (300, {"body": STILL, "speed": 7.0}), answers={280: "bus"}
    )
    yield "running for a bus", bus, "walk"
    lost = _script((200, {}), (100, away), (300, {"sound": None}), (300, quiet))
    yield "the microphone is lost and comes back", lost, "walk"
    easing = _script((200, {}), (200, away), (30, back), (100, {"body": None}))
    yield "a sensor is lost while things ease", easing, "walk"
    apart = _script((200, {}), (200, {"body": RUNS, "speed": 0.1}))
    yield "the sensors disagree", apart, "walk"
    rough = _script((300, {"speed": None, "metres": None, "rough": True}))
    yield "rough positions only", rough, "walk"
    nothing = _script((100, {"sound": None, "body": None, "speed": None, "metres": None}))
    yield "no sensor at all", nothing, "walk"
    yield "a ride", _script((100, {}), (300, {"speed": 9.0}), (300, stop)), "ride"
    for seed in range(6):
        yield f"wild {seed}", _wild(seed), "walk" if seed % 3 else "ride"


def run_case(rules: dict[str, Any], rows: list[Row], mode: str) -> list[dict[str, Any]]:
    """The answer to every reading."""
    concern, out = Concern(rules, mode), []
    for t, reading, answer in rows:
        if answer is not None:
            concern.okay(answer or None)
        out.append(concern.judge(t, reading))
    return out


def cases(rules: dict[str, Any]) -> list[dict[str, Any]]:
    """Every case: its rows [t, sound, body, speed, metres, rough, answer] and what to expect."""
    return [
        {
            "name": name,
            "mode": mode,
            "rows": [
                [t, r.sound, r.body and list(r.body), r.speed, r.metres, r.rough, answer]
                for t, r, answer in rows
            ],
            "expect": run_case(rules, rows, mode),
        }
        for name, rows, mode in _named()
    ]


def main() -> int:
    """Write the shared cases."""
    repo = repo_root()
    rules = json.loads((repo / RULES).read_text(encoding="utf-8"))
    made = cases(rules)
    lines = ",\n".join(json.dumps(c, separators=(",", ":")) for c in made)
    (repo / CASES).write_bytes(gzip.compress(f"[\n{lines}\n]\n".encode(), mtime=0))
    print(f"{len(made)} cases, {sum(len(c['rows']) for c in made)} readings")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
