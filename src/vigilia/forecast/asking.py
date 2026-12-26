"""When would the person have been asked? A fast replay of the engine's "ask" rule with the
forecast beside it.

It keeps only what decides a discreet question (L1): the engine's fading evidence and the upper
end of its interval, the forecast's memories and its threshold, the reply and the pause after an
"I'm OK". :mod:`tests.test_forecast` checks it against the full engine.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
import numpy.typing as npt

from vigilia.engine.policy import thresholds
from vigilia.engine.types import Config, ReplyModel
from vigilia.forecast.model import ASK_HORIZON, KEEP, ForecastModel, inputs
from vigilia.forecast.walks import Walk
from vigilia.replay.simulate import STEP_S, draw_delay

Array = npt.NDArray[np.float64]


@dataclass(frozen=True)
class Asked:
    """Questions of one walk: the step of each, and whether the forecast alone caused it."""

    steps: tuple[int, ...]
    early: tuple[bool, ...]


@dataclass(frozen=True)
class Rule:
    """The engine's asking rule for the experts a walk has, and the forecast's threshold."""

    config: Config
    available: tuple[str, ...]
    model: ForecastModel | None = None
    threshold: float = np.inf
    row: int = ASK_HORIZON
    replaces: bool = True  # the forecast decides instead of the upper end of the engine's interval

    @property
    def experts(self) -> tuple[str, ...]:
        """The engine's own experts among the available signals."""
        return tuple(e for e in ("sound", "route") if e in self.available)


def replay(walk: Walk, rule: Rule, rng: np.random.Generator, *, answers: bool = True) -> Asked:
    """Questions during one walk. With ``answers`` the person says "I'm OK" after a drawn delay."""
    cfg = rule.config
    reply = ReplyModel()
    limit = thresholds(cfg).l1 - cfg.base_log_odds
    margin = cfg.interval_z * cfg.available_sd * np.sqrt(len(rule.experts))
    # The engine alone asks when the upper end of its interval reaches the limit. With a forecast,
    # the forecast decides that, and the engine still asks by itself when the lower end does.
    limit += margin if rule.model is not None and rule.replaces else -margin
    fade = np.exp(-STEP_S / cfg.leak_tau_s)
    llr = np.column_stack([getattr(walk, e) for e in rule.experts])
    if rule.model is None:
        weights, x, shift = np.zeros(1), np.zeros((walk.steps, 1)), 0.0
        state = np.zeros((1, 1))
        keep = np.zeros(1)
    else:
        weights = rule.model.masked(rule.available)[rule.row]
        x = inputs(walk)
        shift = float(np.log(rule.model.dark_ratio)) if walk.dark else 0.0
        keep = KEEP
        state = np.zeros((x.shape[1], keep.size))
    evidence = np.zeros(len(rule.experts))
    pending, reply_at, pause_until = False, np.inf, -np.inf
    steps: list[int] = []
    early: list[bool] = []
    for k in range(walk.steps):
        t = (k + 1) * STEP_S
        evidence = np.maximum(fade * evidence + llr[k], cfg.evidence_floor)
        state = state * keep + x[k][:, np.newaxis] * (1.0 - keep)
        if pending and t >= reply_at:
            evidence = np.minimum(evidence, 0.0)
            state = np.zeros_like(state)
            pending, pause_until = False, t + cfg.check_cooldown_s
        if pending or t < pause_until:
            continue
        by_engine = bool(evidence.sum() >= limit)
        by_forecast = rule.model is not None and bool(
            state.ravel() @ weights + shift >= rule.threshold
        )
        if by_engine or by_forecast:
            steps.append(k)
            early.append(not by_engine)
            pending = True
            delay = draw_delay(reply, rng) if answers else np.inf
            reply_at = t + delay
    return Asked(tuple(steps), tuple(early))


def questions_per_hour(walks: Sequence[Walk], rule: Rule, seed: int) -> float:
    """Questions per hour on everyday walks."""
    rng = np.random.default_rng(seed)
    asked = sum(len(replay(w, rule, rng).steps) for w in walks)
    return asked / (sum(w.steps for w in walks) * STEP_S / 3600)
