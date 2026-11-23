"""The safety guard: hard rules applied after the expected-cost proposal (protocol v1, section 11).

The guard never consults the models. It decides the final level and the actions from the
proposal and a few facts about the session:

- P1: L4 only with a human confirmation in the input.
- P2: manual SOS alerts the accepted contacts in the same update, whatever else is going on.
- P3: without positive expert evidence in the session, nothing goes above L1.
- Contact alerts (L2 and above) also need persistent evidence (CUSUM at or over its threshold).
- P9: alerts go only to registered contacts who accepted.
"""

from __future__ import annotations

from dataclasses import dataclass

from vigilia.engine.types import Action, Contact, Level, Reason, Reply


@dataclass(frozen=True)
class Facts:
    """What the guard needs to know beyond the proposal."""

    proposal: int  # 0-3 from the expected-cost policy
    manual_sos: bool
    human_confirmation: bool
    reply: Reply | None
    positive_evidence_seen: bool
    persistent: bool
    check_pending: bool
    in_cooldown: bool
    contacts_alerted: bool
    location_requested: bool
    contacts: tuple[Contact, ...]


@dataclass(frozen=True)
class Verdict:
    """The final level, its reason and the actions to take now."""

    level: Level
    reason: Reason
    actions: tuple[Action, ...]


def recipients(contacts: tuple[Contact, ...]) -> tuple[str, ...]:
    """Contacts allowed to receive alerts (P9)."""
    return tuple(c.contact_id for c in contacts if c.accepted)


def _alert(facts: Facts, detail: str) -> tuple[Action, ...]:
    if facts.contacts_alerted:
        return ()
    return (Action("alert_contacts", recipients(facts.contacts), detail),)


def decide(facts: Facts) -> Verdict:
    """Apply the hard rules in priority order."""
    if facts.manual_sos:
        level = Level.L4 if facts.human_confirmation else Level.L2
        actions: tuple[Action, ...] = (
            Action("alert_contacts", recipients(facts.contacts), "manual SOS"),
            Action("open_emergency_dialler", (), "112"),
        )
        return Verdict(level, Reason.MANUAL_SOS, actions)
    if facts.human_confirmation:
        actions = (
            *_alert(facts, "emergency confirmed"),
            Action("open_emergency_dialler", (), "112"),
        )
        return Verdict(Level.L4, Reason.HUMAN_CONFIRMED, actions)
    if facts.reply == "help":
        actions = (*_alert(facts, "user asked for help"),)
        if not facts.location_requested:
            actions = (*actions, Action("request_location_approval"))
        return Verdict(Level.L3, Reason.HELP_REPLY, actions)
    proposal = facts.proposal
    reason = Reason.OK_REPLY if facts.reply == "ok" else Reason.EXPECTED_COST
    if proposal >= Level.L2 and not facts.positive_evidence_seen:
        proposal, reason = Level.L1, Reason.SILENCE_CAP
    elif proposal >= Level.L2 and not facts.persistent:
        proposal, reason = Level.L1, Reason.PERSISTENCE_GATE
    if proposal >= Level.L2:
        actions = _alert(facts, "persistent evidence")
        if proposal == Level.L3 and not facts.location_requested:
            actions = (*actions, Action("request_location_approval"))
        if not facts.check_pending and not facts.in_cooldown:
            # The user is asked too, so the silence clock runs whenever contacts are alerted: a
            # stronger case then never has less silence evidence than a weaker one (P4).
            actions = (*actions, Action("send_check"))
        return Verdict(Level(proposal), reason, actions)
    if proposal == Level.L1:
        if facts.check_pending:  # keep a cap as the reason: it says why there was no alert
            capped = reason in (Reason.SILENCE_CAP, Reason.PERSISTENCE_GATE)
            return Verdict(Level.L1, reason if capped else Reason.CHECK_PENDING, ())
        if facts.in_cooldown:
            return Verdict(Level.L0, Reason.CHECK_COOLDOWN, ())
        return Verdict(Level.L1, reason, (Action("send_check"),))
    return Verdict(Level.L0, reason, ())
