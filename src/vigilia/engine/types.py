"""Inputs, state, configuration and output of the decision engine.

Levels (ADR-0002): L0 keep monitoring; L1 a discreet check to the user; L2 notify the user's
accepted trusted contacts; L3 ask the user to approve location sharing or an assistance request;
L4 emergency escalation (the dialler with 112 filled in), only after a human confirmation.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from enum import IntEnum
from typing import Literal

Reply = Literal["ok", "help"]
SessionEnd = Literal["user", "unexpected"]


class Level(IntEnum):
    """Intervention levels, ordered by strength."""

    L0 = 0
    L1 = 1
    L2 = 2
    L3 = 3
    L4 = 4


class Reason(IntEnum):
    """Why the level was chosen; every decision carries one (property P8)."""

    EXPECTED_COST = 1
    MANUAL_SOS = 2
    HUMAN_CONFIRMED = 3
    HELP_REPLY = 4
    OK_REPLY = 5
    SILENCE_CAP = 6  # silence alone may not go above L1 (P3)
    PERSISTENCE_GATE = 7  # contact alerts need persistent evidence
    CHECK_PENDING = 8
    CHECK_COOLDOWN = 9


@dataclass(frozen=True)
class ExpertReading:
    """One expert's output for this update."""

    available: bool
    llr: float = 0.0  # calibrated log-likelihood ratio; ignored when unavailable


@dataclass(frozen=True)
class Contact:
    """A trusted contact the user registered."""

    contact_id: str
    accepted: bool  # accepted the invitation in the companion app (P9)


@dataclass(frozen=True)
class Update:
    """Everything the engine receives at one update."""

    time_s: float  # seconds since the session started
    experts: dict[str, ExpertReading]
    place_relative_risk: float = 1.0  # place-and-time forecast over the city-wide value
    reply: Reply | None = None  # the user's answer to a discreet check, if one arrived
    human_confirmation: bool = False  # the user or a contact confirmed an emergency
    manual_sos: bool = False
    session_end: SessionEnd | None = None
    contacts: tuple[Contact, ...] = ()
    # Whether the early forecast (ADR-0004) asks for a discreet check now. None: there is no
    # forecast, and the upper end of the engine's own interval decides, as in v1.
    forecast_ask: bool | None = None


@dataclass(frozen=True)
class Costs:
    """Expected-cost table (protocol v1, section 4); fixed on validation people (section 7).

    ``concern[i]`` is the cost of level i per update while a concern is developing and
    ``no_concern[i]`` the cost while it is not. Stronger levels must cost no more under concern
    and no less without it, which makes the chosen level rise with the risk (P5).
    """

    concern: tuple[float, float, float, float] = (100.0, 10.0, 5.0, 2.0)  # initial values
    no_concern: tuple[float, float, float, float] = (0.0, 1.0, 60.0, 80.0)  # initial values
    delay_per_s: float = 0.05  # initial; cost of waiting for a reply while a concern develops

    def __post_init__(self) -> None:
        if any(b > a for a, b in zip(self.concern, self.concern[1:], strict=False)):
            raise ValueError("costs under concern must not increase with the level")
        if any(b < a for a, b in zip(self.no_concern, self.no_concern[1:], strict=False)):
            raise ValueError("costs without concern must not decrease with the level")


@dataclass(frozen=True)
class ReplyModel:
    """Probability of no reply by t in ordinary life, S0(t) = exp(-(t / scale) ** shape).

    ASSUMED VALUES until the response model is fitted on StudentLife or K-EmoPhone (M10): no
    reply-delay data is available yet. Beyond the censoring time the curve is held constant, so
    silence never counts for more than the data can support.
    """

    scale_s: float = 300.0
    shape: float = 0.8
    censor_s: float = 3600.0

    def survival(self, t: float) -> float:
        """S0(t), held at S0(censor) after the censoring time."""
        u = min(max(t, 0.0), self.censor_s)
        return math.exp(-((u / self.scale_s) ** self.shape))

    def silence_llr(self, t: float) -> float:
        """Evidence from no reply by t under assumption A1: log(1 / S0(t))."""
        return -math.log(self.survival(t))


@dataclass(frozen=True)
class Config:
    """Engine settings. Values marked initial are tuned on validation people in M9."""

    experts: tuple[str, ...] = ("sound", "movement", "route")
    base_log_odds: float = -9.0  # initial; city-wide prior odds of a developing concern
    place_cap: float = 3.0  # the place prior moves the odds at most 3 times (protocol)
    leak_tau_s: float = 60.0  # initial; time constant of evidence fading
    # Accumulated evidence never falls below this. Per-update ratios overlap in time, so summing
    # ordinary-life negatives buried later events in validation replays (log-odds near -43).
    evidence_floor: float = 0.0
    cusum_drift: float = 0.5  # initial; per-update allowance before evidence counts as persistent
    cusum_threshold: float = 4.0  # initial; persistence needed for L2 and above
    available_sd: float = 0.5  # spread of an available expert's LLR error (log-odds)
    missing_sd: float = 2.0  # spread of an unavailable expert's unknown evidence (log-odds)
    interval_z: float = 1.0  # half-width of the uncertainty interval in standard deviations
    check_cooldown_s: float = 600.0  # no new discreet check this soon after an "I'm OK"
    ask_horizon_s: float = 120.0  # how long a discreet check waits before it counts as silence
    monitoring_loss_s: float = 30.0  # property P7
    costs: Costs = field(default_factory=Costs)
    reply_model: ReplyModel = field(default_factory=ReplyModel)

    def __post_init__(self) -> None:
        if self.missing_sd < self.available_sd:
            raise ValueError("a missing expert must not be more certain than an available one")
        if self.leak_tau_s <= 0 or self.place_cap < 1:
            raise ValueError("invalid leak time constant or place cap")


@dataclass(frozen=True)
class State:
    """What the engine remembers between updates."""

    time_s: float = 0.0
    evidence: tuple[tuple[str, float], ...] = ()  # leaky sum of each expert's LLR
    cusum: float = 0.0  # persistence of the summed evidence
    positive_evidence_seen: bool = False  # some expert gave LLR > 0 this session (P3)
    check_sent_at: float | None = None  # pending discreet check
    cooldown_until: float = -math.inf
    contacts_alerted: bool = False
    location_requested: bool = False
    last_available: tuple[tuple[str, float], ...] = ()
    loss_reported: tuple[str, ...] = ()
    ended: bool = False

    def evidence_of(self, expert: str) -> float:
        """Accumulated evidence of one expert (0 if none yet)."""
        return dict(self.evidence).get(expert, 0.0)


@dataclass(frozen=True)
class Action:
    """Something the phone must do now."""

    kind: Literal[
        "send_check",
        "alert_contacts",
        "request_location_approval",
        "open_emergency_dialler",
        "notify_monitoring_loss",
        "notify_session_lost",
    ]
    recipients: tuple[str, ...] = ()
    detail: str = ""


@dataclass(frozen=True)
class Decision:
    """The engine's output at one update, logged in full (P8)."""

    time_s: float
    level: Level
    reason: Reason
    log_odds: float
    p: float
    p_low: float
    p_high: float
    silence_llr: float
    contributions: tuple[tuple[str, float], ...]
    actions: tuple[Action, ...]
    update: Update
