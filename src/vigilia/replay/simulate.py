"""Run the decision engine over a session of expert evidence and count what it does.

A session is a set of per-expert log-likelihood-ratio streams on the engine's 5-second grid, with
availability flags, a place relative risk, and (for timed-event replays, tier T4) the steps at
which labelled events begin. When the engine sends a discreet check, a reply is drawn from a reply
policy: in everyday replays the user answers "I'm OK" after a delay drawn from the reply model; in
timed-event scenario R1 the user answers "I need help" after such a delay; in R2 never.

Measures (protocol v1, section 6): discreet checks (L1) and contact alerts (L2 or above) per
session-hour; for each event, the delay from onset to the first decision at L1 or above, and
whether it was missed (no such decision within W = 60 s, with 30 s and 120 s as sensitivity
analyses).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

import numpy as np
import numpy.typing as npt

from vigilia.engine.engine import step
from vigilia.engine.types import Config, Contact, ExpertReading, Level, ReplyModel, State, Update

STEP_S = 5.0
WINDOWS_S = (30.0, 60.0, 120.0)
Scenario = Literal["everyday", "R1", "R2"]


@dataclass
class Stream:
    """One expert's evidence on the 5-second grid."""

    llr: npt.NDArray[np.float64]
    available: npt.NDArray[np.bool_]


@dataclass
class Session:
    """Evidence for one replayed session."""

    session_id: str
    person: str
    streams: dict[str, Stream]
    place_relative_risk: npt.NDArray[np.float64]
    event_steps: list[int] = field(default_factory=list)

    @property
    def steps(self) -> int:
        """Number of 5-second updates."""
        return int(self.place_relative_risk.size)

    @property
    def hours(self) -> float:
        """Session length in hours."""
        return self.steps * STEP_S / 3600


@dataclass(frozen=True)
class Outcome:
    """What the engine did in one session."""

    session_id: str
    person: str
    hours: float
    checks: int
    contact_alerts: int
    delays_s: tuple[float | None, ...]  # per event: onset to first L1+ (None if never)
    levels: tuple[int, ...]


def draw_delay(model: ReplyModel, rng: np.random.Generator) -> float:
    """A reply delay from S0 by inverse transform; inf beyond the censoring time (no reply)."""
    u = float(rng.random())
    if u < model.survival(model.censor_s):
        return float("inf")
    return float(model.scale_s * (-np.log(u)) ** (1.0 / model.shape))


def run(
    session: Session,
    config: Config,
    *,
    scenario: Scenario,
    reply_model: ReplyModel,
    rng: np.random.Generator,
    contacts: tuple[Contact, ...] = (Contact("contact", accepted=True),),
) -> Outcome:
    """Replay one session through the engine."""
    state = State()
    reply_at: float | None = None
    reply_kind: Literal["ok", "help"] = "help" if scenario == "R1" else "ok"
    checks = alerts = 0
    levels: list[int] = []
    first_alert_step: list[int] = []
    for k in range(session.steps):
        t = (k + 1) * STEP_S
        reply = None
        if reply_at is not None and t >= reply_at:
            reply, reply_at = reply_kind, None
        experts = {
            name: ExpertReading(bool(s.available[k]), float(s.llr[k]) if s.available[k] else 0.0)
            for name, s in session.streams.items()
        }
        update = Update(
            time_s=t,
            experts=experts,
            place_relative_risk=float(session.place_relative_risk[k]),
            reply=reply,
            contacts=contacts,
        )
        state, decision = step(state, update, config)
        levels.append(int(decision.level))
        if decision.level >= Level.L1:
            first_alert_step.append(k)
        for action in decision.actions:
            if action.kind == "send_check":
                checks += 1
                if scenario != "R2":
                    delay = draw_delay(reply_model, rng)
                    reply_at = t + delay if np.isfinite(delay) else None
            elif action.kind == "alert_contacts":
                alerts += 1
    delays: list[float | None] = []
    raised = np.asarray(first_alert_step, dtype=np.int64)
    for onset in session.event_steps:
        after = raised[raised >= onset]
        delays.append(float((after[0] - onset) * STEP_S) if after.size else None)
    return Outcome(
        session_id=session.session_id,
        person=session.person,
        hours=session.hours,
        checks=checks,
        contact_alerts=alerts,
        delays_s=tuple(delays),
        levels=tuple(levels),
    )


def burden(outcomes: list[Outcome]) -> dict[str, float]:
    """Pooled checks and contact alerts per session-hour."""
    hours = sum(o.hours for o in outcomes)
    return {
        "session_hours": hours,
        "checks_per_hour": sum(o.checks for o in outcomes) / hours if hours else float("nan"),
        "alerts_per_hour": sum(o.contact_alerts for o in outcomes) / hours
        if hours
        else float("nan"),
    }


def timeliness(outcomes: list[Outcome], window_s: float = 60.0) -> dict[str, float]:
    """Missed-event rate and delay percentiles among detected events, for one window W."""
    delays = [d for o in outcomes for d in o.delays_s]
    if not delays:
        return {
            "events": 0,
            "missed_rate": float("nan"),
            "median_s": float("nan"),
            "p90_s": float("nan"),
        }
    caught = np.array([d for d in delays if d is not None and d <= window_s])
    return {
        "events": len(delays),
        "missed_rate": 1 - caught.size / len(delays),
        "median_s": float(np.median(caught)) if caught.size else float("nan"),
        "p90_s": float(np.percentile(caught, 90)) if caught.size else float("nan"),
    }
