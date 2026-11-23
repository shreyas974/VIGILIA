"""Reference cases for the Kotlin port of the decision engine (protocol v1, section 11).

Generates seeded sessions, runs the Python engine on them, and writes the inputs and every
decision to JSON. The Kotlin tests replay the same inputs and must reproduce every log-odds and
probability to within 1e-6 and every level, reason and action exactly.

The level thresholds are written into the cases: the phone receives them as configuration rather
than recomputing them, so both implementations compare against the same numbers. Cases whose
log-odds land within 1e-9 of a threshold are regenerated, because a rounding difference there
could flip a level legitimately.

Usage::

    python -m vigilia.engine.reference engine-kotlin/src/test/resources/reference_cases.json.gz
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
from dataclasses import asdict
from pathlib import Path
from typing import Any

import numpy as np

from vigilia.engine.engine import step
from vigilia.engine.policy import thresholds
from vigilia.engine.types import (
    Config,
    Contact,
    Decision,
    ExpertReading,
    Reply,
    State,
    Update,
)

SEED = 20_261_113
SESSIONS = 200
MARGIN = 1e-9


def _config_json(config: Config) -> dict[str, Any]:
    limits = thresholds(config)
    data = asdict(config)
    data["experts"] = list(config.experts)
    data["thresholds"] = {"l1": limits.l1, "l2": limits.l2, "l3": limits.l3}
    return data


def _update_json(update: Update) -> dict[str, Any]:
    return {
        "time_s": update.time_s,
        "experts": {k: {"available": v.available, "llr": v.llr} for k, v in update.experts.items()},
        "place_relative_risk": update.place_relative_risk,
        "reply": update.reply,
        "human_confirmation": update.human_confirmation,
        "manual_sos": update.manual_sos,
        "session_end": update.session_end,
        "contacts": [{"id": c.contact_id, "accepted": c.accepted} for c in update.contacts],
    }


def _decision_json(decision: Decision) -> dict[str, Any]:
    return {
        "level": int(decision.level),
        "reason": decision.reason.name,
        "log_odds": decision.log_odds,
        "p": decision.p,
        "p_low": decision.p_low,
        "p_high": decision.p_high,
        "silence_llr": decision.silence_llr,
        "contributions": [[name, value] for name, value in decision.contributions],
        "actions": [
            {"kind": a.kind, "recipients": list(a.recipients), "detail": a.detail}
            for a in decision.actions
        ],
    }


def _session(rng: np.random.Generator, config: Config, *, quiet: bool) -> list[Update]:
    """One session; a quiet session has no positive expert evidence (silence-cap cases)."""
    contacts = tuple(
        Contact(f"c{i}", accepted=bool(rng.random() < 0.7)) for i in range(int(rng.integers(0, 4)))
    )
    strength = float(rng.choice([0.5, 1.5, 3.0]))
    updates = []
    t = 0.0
    for _ in range(int(rng.integers(5, 60))):
        t += float(rng.choice([30.0, 60.0, 120.0] if quiet else [1.0, 5.0, 5.0, 5.0, 15.0]))
        experts = {}
        for name in config.experts:
            if quiet:  # mostly unavailable, never positive: only silence can raise the risk
                reading = ExpertReading(rng.random() < 0.3, -abs(float(rng.normal(0.0, 0.2))))
            else:
                reading = ExpertReading(rng.random() < 0.85, float(rng.normal(0.3, strength)))
            experts[name] = reading
        draw = rng.random()
        reply: Reply | None = "ok" if draw < 0.04 else "help" if draw < 0.05 and not quiet else None
        updates.append(
            Update(
                time_s=t,
                experts=experts,
                place_relative_risk=float(np.exp(rng.normal(0.0, 1.0))),
                reply=reply,
                human_confirmation=not quiet and bool(rng.random() < 0.01),
                manual_sos=not quiet and bool(rng.random() < 0.01),
                contacts=contacts,
            )
        )
    if rng.random() < 0.3:
        last = updates[-1]
        updates[-1] = Update(
            time_s=last.time_s,
            experts=last.experts,
            place_relative_risk=last.place_relative_risk,
            contacts=last.contacts,
            session_end="unexpected" if rng.random() < 0.5 else "user",
        )
    return updates


def _near_threshold(decision: Decision, config: Config) -> bool:
    limits = thresholds(config)
    if 0 < decision.p_low < 1:
        width = decision.log_odds - float(np.log(decision.p_low / (1 - decision.p_low)))
    elif 0 < decision.p_high < 1:
        width = float(np.log(decision.p_high / (1 - decision.p_high))) - decision.log_odds
    else:
        return False  # the risk rounds to 0 or 1: far from every threshold
    points = (decision.log_odds - width, decision.log_odds + width)
    return any(abs(x - t) < MARGIN for x in points for t in (limits.l1, limits.l2, limits.l3))


def cases(sessions: int = SESSIONS, seed: int = SEED) -> dict[str, Any]:
    """Sessions under two configurations, with the Python engine's decisions."""
    rng = np.random.default_rng(seed)
    configs = [
        Config(),
        Config(base_log_odds=-4.0, leak_tau_s=30.0, cusum_threshold=2.0),
        Config(base_log_odds=0.5, cusum_threshold=40.0),  # silence cap and persistence gate
    ]
    out: list[dict[str, Any]] = []
    while len(out) < sessions:
        config = configs[len(out) % len(configs)]
        updates = _session(rng, config, quiet=len(out) % 6 == 2)
        state = State()
        decisions = []
        for update in updates:
            state, decision = step(state, update, config)
            decisions.append(decision)
        if any(_near_threshold(d, config) for d in decisions):
            continue
        out.append(
            {
                "config": _config_json(config),
                "updates": [_update_json(u) for u in updates],
                "decisions": [_decision_json(d) for d in decisions],
            }
        )
    return {"seed": seed, "tolerance": 1e-6, "sessions": out}


def main(argv: list[str] | None = None) -> int:
    """Write the reference cases (gzip-compressed JSON) and print their SHA-256."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("out", type=Path)
    args = parser.parse_args(argv)
    data = gzip.compress(json.dumps(cases(), separators=(",", ":")).encode(), mtime=0)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(data)
    print(f"{args.out}: {hashlib.sha256(data).hexdigest()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
