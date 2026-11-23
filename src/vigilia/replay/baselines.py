"""Fixed-rule decision baselines (protocol v1, section 5), on the same forecast as the engine.

The forecast p_t is the engine's risk without its silence evidence (silence comes from the
engine's own checks, which the baselines do not send): the sigmoid of base, place and accumulated
expert evidence.

- B-SOS: no automatic action.
- B-THR: when p_t reaches tau, alert contacts at once (once per session).
- B-TIMER: when p_t reaches tau, send a discreet check; with no reply within T minutes, alert
  contacts. A reply ("I'm OK") ends that episode; the rule can fire again later.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import numpy.typing as npt

from vigilia.engine.engine import step
from vigilia.engine.types import Config, ExpertReading, ReplyModel, State, Update
from vigilia.replay.simulate import STEP_S, Scenario, Session, draw_delay


def forecast(session: Session, config: Config) -> npt.NDArray[np.float64]:
    """p_t at every step, without silence evidence."""
    state = State()
    out = np.empty(session.steps)
    for k in range(session.steps):
        experts = {
            name: ExpertReading(bool(s.available[k]), float(s.llr[k]) if s.available[k] else 0.0)
            for name, s in session.streams.items()
        }
        update = Update(
            time_s=(k + 1) * STEP_S,
            experts=experts,
            place_relative_risk=float(session.place_relative_risk[k]),
        )
        state, decision = step(state, update, config)
        log_odds = sum(v for name, v in decision.contributions if name != "silence")
        out[k] = 1.0 / (1.0 + np.exp(-log_odds))
    return out


@dataclass(frozen=True)
class RuleOutcome:
    """What a fixed rule did in one session."""

    checks: int
    contact_alerts: int
    first_action_steps: tuple[int, ...]  # steps at which the rule acted (check or alert)


def threshold_rule(p: npt.NDArray[np.float64], tau: float) -> RuleOutcome:
    """B-THR: alert once, the first time p_t reaches tau."""
    hits = np.flatnonzero(p >= tau)
    if hits.size == 0:
        return RuleOutcome(0, 0, ())
    return RuleOutcome(0, 1, (int(hits[0]),))


def timer_rule(
    p: npt.NDArray[np.float64],
    tau: float,
    timeout_s: float,
    *,
    scenario: Scenario,
    reply_model: ReplyModel,
    rng: np.random.Generator,
) -> RuleOutcome:
    """B-TIMER: check at tau; alert if no reply within the timeout."""
    checks = alerts = 0
    acted: list[int] = []
    k = 0
    while k < p.size:
        if p[k] < tau:
            k += 1
            continue
        checks += 1
        acted.append(k)
        delay = float("inf") if scenario == "R2" else draw_delay(reply_model, rng)
        if scenario == "R1" and delay <= timeout_s:  # "I need help": alert at the reply
            alerts += 1
            break
        if delay > timeout_s:
            alerts += 1
            acted.append(min(k + int(timeout_s // STEP_S), p.size - 1))
            break
        k += int(np.ceil(delay / STEP_S)) + 1  # an "I'm OK" ends this episode
    return RuleOutcome(checks, alerts, tuple(acted))
