"""One engine update: evidence, belief with its uncertainty, proposal, guard, new state.

Belief (ADR-0001): log-odds = base + place term + sum of each expert's leaky evidence + silence.

- Each expert's evidence fades with time constant ``leak_tau_s`` and adds the expert's LLR when it
  is available; an unavailable expert adds exactly zero (P6). It never falls below
  ``evidence_floor`` (0): ordinary-life evidence returns the belief to the prior instead of
  piling up against a later event.
- The place term is log(place relative risk), clipped so the place moves the odds at most
  ``place_cap`` times up or down.
- Silence: while a discreet check is unanswered, log(1 / S0(t)) under assumption A1.
- Uncertainty: the interval is log-odds +/- z * sqrt(sum of each expert's variance), where an
  unavailable expert has the larger variance, so losing a sensor never narrows it (P6).
- Persistence: a CUSUM of the summed evidence (Page, 1954); contact alerts need it at or over its
  threshold.

L1 is proposed when the upper end of the interval reaches the L1 threshold (ask when a concern is
plausible); L2 and L3 when the lower end reaches theirs (alert only when it is likely). Where the
early forecast runs beside the engine (ADR-0004), the forecast takes the place of the upper end: it
can propose L1 and nothing else.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, replace

from vigilia.engine.guard import Facts, decide
from vigilia.engine.policy import thresholds
from vigilia.engine.types import Action, Config, Decision, Level, State, Update


def _sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x)) if x >= 0 else math.exp(x) / (1.0 + math.exp(x))


@dataclass(frozen=True)
class Belief:
    """Log-odds of a developing concern and its interval."""

    log_odds: float
    half_width: float
    silence_llr: float
    place_term: float

    @property
    def p(self) -> float:
        """Risk p_t."""
        return _sigmoid(self.log_odds)


def belief(state: State, update: Update, config: Config) -> Belief:
    """Belief from the (already updated) state and this update's inputs."""
    cap = math.log(config.place_cap)
    rr = update.place_relative_risk
    place = min(max(math.log(rr), -cap), cap) if rr > 0 else -cap
    silence = 0.0
    if state.check_sent_at is not None:
        silence = config.reply_model.silence_llr(update.time_s - state.check_sent_at)
    evidence = sum(state.evidence_of(e) for e in config.experts)
    variance = 0.0
    for expert in config.experts:
        reading = update.experts.get(expert)
        available = reading is not None and reading.available
        variance += (config.available_sd if available else config.missing_sd) ** 2
    return Belief(
        log_odds=config.base_log_odds + place + evidence + silence,
        half_width=config.interval_z * math.sqrt(variance),
        silence_llr=silence,
        place_term=place,
    )


def _accumulate(state: State, update: Update, config: Config) -> State:
    unknown = set(update.experts) - set(config.experts)
    if unknown:
        raise ValueError(f"unknown experts: {sorted(unknown)}")
    dt = update.time_s - state.time_s
    if dt < 0:
        raise ValueError("updates must not go back in time")
    fade = math.exp(-dt / config.leak_tau_s)
    evidence = []
    total = 0.0
    positive = state.positive_evidence_seen
    last = dict(state.last_available)
    for expert in config.experts:
        reading = update.experts.get(expert)
        llr = reading.llr if reading is not None and reading.available else 0.0
        if not math.isfinite(llr):
            raise ValueError(f"{expert} sent a non-finite LLR")
        evidence.append(
            (expert, max(fade * state.evidence_of(expert) + llr, config.evidence_floor))
        )
        total += llr
        positive = positive or llr > 0
        if reading is not None and reading.available:
            last[expert] = update.time_s
    cusum = max(0.0, state.cusum + total - config.cusum_drift)
    return replace(
        state,
        time_s=update.time_s,
        evidence=tuple(evidence),
        cusum=cusum,
        positive_evidence_seen=positive,
        last_available=tuple(sorted(last.items())),
    )


def _apply_reply(state: State, update: Update, config: Config) -> State:
    if update.reply == "ok":
        return replace(
            state,
            evidence=tuple((e, min(v, 0.0)) for e, v in state.evidence),
            cusum=0.0,
            check_sent_at=None,
            cooldown_until=update.time_s + config.check_cooldown_s,
            contacts_alerted=False,
            location_requested=False,
        )
    if update.reply == "help":
        return replace(state, check_sent_at=None)
    return state


def _monitoring(state: State, update: Update, config: Config) -> tuple[State, tuple[Action, ...]]:
    """Report any expert unavailable for longer than the limit, once per outage (P7)."""
    last = dict(state.last_available)
    reported = set(state.loss_reported)
    actions = []
    for expert in config.experts:
        reading = update.experts.get(expert)
        if reading is not None and reading.available:
            reported.discard(expert)
            continue
        since = last.get(expert, 0.0)  # never available: count from the session start
        if update.time_s - since > config.monitoring_loss_s and expert not in reported:
            actions.append(Action("notify_monitoring_loss", (), expert))
            reported.add(expert)
    return replace(state, loss_reported=tuple(sorted(reported))), tuple(actions)


def step(state: State, update: Update, config: Config) -> tuple[State, Decision]:
    """Advance the session by one update and decide."""
    state = _accumulate(state, update, config)
    state = _apply_reply(state, update, config)
    now = belief(state, update, config)
    limits = thresholds(config)
    low = limits.level(now.log_odds - now.half_width)
    plausible = now.log_odds + now.half_width >= limits.l1
    ask = int(plausible if update.forecast_ask is None else update.forecast_ask)
    verdict = decide(
        Facts(
            proposal=max(low, ask),
            manual_sos=update.manual_sos,
            human_confirmation=update.human_confirmation,
            reply=update.reply,
            positive_evidence_seen=state.positive_evidence_seen,
            persistent=state.cusum >= config.cusum_threshold,
            check_pending=state.check_sent_at is not None,
            in_cooldown=update.time_s < state.cooldown_until,
            contacts_alerted=state.contacts_alerted,
            location_requested=state.location_requested,
            contacts=update.contacts,
        )
    )
    kinds = {a.kind for a in verdict.actions}
    state = replace(
        state,
        check_sent_at=update.time_s if "send_check" in kinds else state.check_sent_at,
        contacts_alerted=state.contacts_alerted or "alert_contacts" in kinds,
        location_requested=state.location_requested or "request_location_approval" in kinds,
    )
    state, loss = _monitoring(state, update, config)
    actions = verdict.actions + loss
    if update.session_end is not None:
        if update.session_end == "unexpected":
            actions = (*actions, Action("notify_session_lost"))
        state = replace(state, ended=True)
    decision = Decision(
        time_s=update.time_s,
        level=Level(verdict.level),
        reason=verdict.reason,
        log_odds=now.log_odds,
        p=now.p,
        p_low=_sigmoid(now.log_odds - now.half_width),
        p_high=_sigmoid(now.log_odds + now.half_width),
        silence_llr=now.silence_llr,
        contributions=(
            ("base", config.base_log_odds),
            ("place", now.place_term),
            *((e, state.evidence_of(e)) for e in config.experts),
            ("silence", now.silence_llr),
        ),
        actions=actions,
        update=update,
    )
    return state, decision
