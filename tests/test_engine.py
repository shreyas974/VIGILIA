"""Scenario tests of the decision engine: each path of the guard is reached on purpose.

SYNTHETIC DATA: the sessions below are hand-written.
"""

from __future__ import annotations

import math
from dataclasses import replace

import pytest

from vigilia.engine.engine import step
from vigilia.engine.policy import best_level, thresholds
from vigilia.engine.types import (
    Config,
    Contact,
    Costs,
    Decision,
    ExpertReading,
    Level,
    Reason,
    ReplyModel,
    State,
    Update,
)

CONFIG = Config()
ALICE, BOB = Contact("alice", accepted=True), Contact("bob", accepted=False)


def readings(sound: float = 0.0, available: bool = True) -> dict[str, ExpertReading]:
    return {
        "sound": ExpertReading(available, sound),
        "movement": ExpertReading(True, 0.0),
        "route": ExpertReading(True, 0.0),
    }


def play(updates: list[Update], state: State | None = None) -> tuple[State, list[Decision]]:
    state = state or State()
    decisions = []
    for update in updates:
        state, decision = step(state, update, CONFIG)
        decisions.append(decision)
    return state, decisions


def test_thresholds_rise_and_match_the_expected_cost_choice() -> None:
    limits = thresholds(CONFIG)
    assert limits.l1 <= limits.l2 <= limits.l3 < math.inf
    for x in (-5.0, limits.l1 - 0.5, (limits.l2 + limits.l3) / 2, limits.l3 + 2):
        p = 1 / (1 + math.exp(-x))
        assert limits.level(x) >= best_level(p, CONFIG) or limits.level(x) == 0
    expensive_checks = Config(costs=Costs(no_concern=(0.0, 50.0, 60.0, 80.0)))
    assert thresholds(expensive_checks).l1 == thresholds(expensive_checks).l2  # never worth asking


def test_invalid_settings_are_refused() -> None:
    with pytest.raises(ValueError):
        Costs(concern=(1.0, 2.0, 0.0, 0.0))
    with pytest.raises(ValueError):
        Costs(no_concern=(5.0, 1.0, 6.0, 8.0))
    with pytest.raises(ValueError):
        Config(available_sd=3.0, missing_sd=1.0)
    with pytest.raises(ValueError, match="unknown"):
        step(State(), Update(1.0, {"camera": ExpertReading(True, 1.0)}), CONFIG)
    with pytest.raises(ValueError, match="back in time"):
        step(State(time_s=10.0), Update(5.0, readings()), CONFIG)
    with pytest.raises(ValueError, match="non-finite"):
        step(State(), Update(1.0, readings(math.inf)), CONFIG)


def test_persistent_sound_evidence_alerts_accepted_contacts_once() -> None:
    updates = [Update(5.0 * i, readings(3.0), contacts=(ALICE, BOB)) for i in range(1, 9)]
    _, decisions = play(updates)
    levels = [d.level for d in decisions]
    assert levels == sorted(levels)  # steady evidence only ever raises the level
    alerts = [a for d in decisions for a in d.actions if a.kind == "alert_contacts"]
    assert len(alerts) == 1 and alerts[0].recipients == ("alice",)
    assert decisions[-1].level >= Level.L2
    first = next(d for d in decisions if d.level >= Level.L2)
    assert first.reason == Reason.EXPECTED_COST


def test_strong_but_brief_evidence_is_held_by_the_persistence_gate() -> None:
    config = replace(CONFIG, cusum_threshold=50.0)
    state, decision = step(State(), Update(5.0, readings(6.0)), config)
    for i in range(2, 6):
        state, decision = step(state, Update(5.0 * i, readings(6.0)), config)
    assert decision.level == Level.L1 and decision.reason in (
        Reason.PERSISTENCE_GATE,
        Reason.CHECK_PENDING,
    )


def test_silence_after_a_check_without_positive_evidence_stays_at_l1() -> None:
    config = replace(CONFIG, base_log_odds=0.0)  # the prior alone asks for a check
    state, first = step(State(), Update(5.0, readings(0.0)), config)
    assert first.level == Level.L1 and first.actions[0].kind == "send_check"
    for minute in range(1, 61):
        state, decision = step(state, Update(5.0 + 60.0 * minute, readings(-0.1)), config)
        assert decision.level <= Level.L1
    assert decision.silence_llr == pytest.approx(config.reply_model.silence_llr(3600.0))
    assert decision.reason in (Reason.SILENCE_CAP, Reason.CHECK_PENDING)


def test_ok_reply_resets_evidence_and_starts_a_cooldown() -> None:
    config = replace(CONFIG, base_log_odds=0.0)
    state, _ = step(State(), Update(5.0, readings(0.0)), config)
    assert state.check_sent_at == 5.0
    state, decision = step(state, Update(10.0, readings(0.0), reply="ok"), config)
    assert state.check_sent_at is None and state.cooldown_until == 10.0 + config.check_cooldown_s
    assert decision.level == Level.L0 and decision.reason == Reason.CHECK_COOLDOWN
    state, decision = step(state, Update(10.0 + config.check_cooldown_s, readings(0.0)), config)
    assert decision.level == Level.L1 and decision.actions[0].kind == "send_check"


def test_help_reply_sos_and_confirmation() -> None:
    state, help_decision = step(
        State(), Update(5.0, readings(), reply="help", contacts=(ALICE,)), CONFIG
    )
    kinds = [a.kind for a in help_decision.actions]
    assert help_decision.level == Level.L3 and kinds == [
        "alert_contacts",
        "request_location_approval",
    ]
    state, again = step(state, Update(10.0, readings(), reply="help", contacts=(ALICE,)), CONFIG)
    assert again.actions == ()  # contacts already alerted, approval already requested
    _, sos = step(state, Update(15.0, readings(), manual_sos=True, contacts=(ALICE, BOB)), CONFIG)
    assert sos.level == Level.L2 and sos.reason == Reason.MANUAL_SOS
    assert [a.kind for a in sos.actions] == ["alert_contacts", "open_emergency_dialler"]
    _, confirmed = step(State(), Update(5.0, readings(), human_confirmation=True), CONFIG)
    assert confirmed.level == Level.L4 and confirmed.reason == Reason.HUMAN_CONFIRMED


def test_monitoring_loss_is_reported_once_per_outage_and_session_loss() -> None:
    updates = [Update(5.0 * i, readings(available=i < 3)) for i in range(1, 12)]
    updates.append(Update(60.0, readings(available=True)))
    updates.append(Update(100.0, readings(available=False), session_end="unexpected"))
    state, decisions = play(updates)
    reports = [
        (d.time_s, a.detail)
        for d in decisions
        for a in d.actions
        if a.kind == "notify_monitoring_loss"
    ]
    assert reports == [(45.0, "sound"), (100.0, "sound")]
    assert decisions[-1].actions[-1].kind == "notify_session_lost" and state.ended


def test_place_prior_is_capped_at_three_times_the_odds() -> None:
    _, high = step(State(), Update(5.0, readings(), place_relative_risk=100.0), CONFIG)
    _, low = step(State(), Update(5.0, readings(), place_relative_risk=0.0), CONFIG)
    assert high.log_odds - CONFIG.base_log_odds == pytest.approx(math.log(3))
    assert low.log_odds - CONFIG.base_log_odds == pytest.approx(-math.log(3))


def test_reply_model_holds_after_censoring() -> None:
    model = ReplyModel()
    assert model.survival(0.0) == 1.0
    assert model.survival(7200.0) == model.survival(3600.0)
    assert model.silence_llr(600.0) > model.silence_llr(60.0) > 0
