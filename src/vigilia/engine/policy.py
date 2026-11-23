"""Expected-cost level choice with value-of-information asking (protocol v1, section 4).

For a risk p, acting now at level l costs ``p * concern[l] + (1 - p) * no_concern[l]``. Asking
(L1) is valued by a one-step look-ahead: the check itself costs ``concern[1]`` or
``no_concern[1]``; while it waits ``ask_horizon_s`` a developing concern costs ``delay_per_s`` per
second; in ordinary life the user answers within the horizon with probability 1 - S0(horizon) and
nothing more is needed; otherwise (always, under a concern, by assumption A1) the engine then acts
on the updated risk.

Because the best level as a function of p need not be monotone once asking is included, the
engine uses its monotone envelope (the highest level chosen at any lower risk), which guarantees
property P5. The envelope is summarised by three log-odds thresholds: the level is the number of
thresholds at or below the log-odds.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from functools import lru_cache

from vigilia.engine.types import Config

GRID_LOW, GRID_HIGH, GRID_STEP = -20.0, 20.0, 0.01


def _sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x)) if x >= 0 else math.exp(x) / (1.0 + math.exp(x))


def act_cost(level: int, p: float, config: Config) -> float:
    """Expected cost of acting at ``level`` now."""
    costs = config.costs
    return p * costs.concern[level] + (1 - p) * costs.no_concern[level]


def ask_cost(p: float, config: Config) -> float:
    """Expected cost of a discreet check followed by the best action if it goes unanswered."""
    costs = config.costs
    horizon = config.ask_horizon_s
    no_reply = config.reply_model.survival(horizon)
    silent = p + (1 - p) * no_reply
    after = p / silent if silent > 0 else 1.0
    follow_up = min(act_cost(level, after, config) for level in (0, 2, 3))
    return act_cost(1, p, config) + p * costs.delay_per_s * horizon + silent * follow_up


def best_level(p: float, config: Config) -> int:
    """The cheapest of L0, ask (L1), L2 and L3; ties go to the lower level."""
    options = [
        (act_cost(0, p, config), 0),
        (ask_cost(p, config), 1),
        (act_cost(2, p, config), 2),
        (act_cost(3, p, config), 3),
    ]
    return min(options)[1]


@dataclass(frozen=True)
class Thresholds:
    """Log-odds at which the monotone envelope first reaches L1, L2 and L3 (inf if never)."""

    l1: float
    l2: float
    l3: float

    def level(self, log_odds: float) -> int:
        """Number of thresholds at or below ``log_odds``."""
        return sum(log_odds >= t for t in (self.l1, self.l2, self.l3))


@lru_cache(maxsize=64)
def thresholds(config: Config) -> Thresholds:
    """Scan the risk on a fine log-odds grid and take the monotone envelope of the best level."""
    found = [math.inf, math.inf, math.inf]
    envelope = 0
    steps = round((GRID_HIGH - GRID_LOW) / GRID_STEP)
    for i in range(steps + 1):
        x = GRID_LOW + i * GRID_STEP
        level = max(envelope, best_level(_sigmoid(x), config))
        for target in range(envelope + 1, level + 1):
            found[target - 1] = x
        envelope = level
    return Thresholds(*found)
