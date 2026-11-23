package org.vigilia.engine

/**
 * The safety guard: hard rules applied after the expected-cost proposal (protocol v1, section 11).
 * A line-by-line port of src/vigilia/engine/guard.py.
 */
data class Facts(
    val proposal: Int,
    val manualSos: Boolean,
    val humanConfirmation: Boolean,
    val reply: Reply?,
    val positiveEvidenceSeen: Boolean,
    val persistent: Boolean,
    val checkPending: Boolean,
    val inCooldown: Boolean,
    val contactsAlerted: Boolean,
    val locationRequested: Boolean,
    val contacts: List<Contact>,
)

data class Verdict(val level: Level, val reason: Reason, val actions: List<Action>)

/** Contacts allowed to receive alerts (P9). */
fun recipients(contacts: List<Contact>): List<String> = contacts.filter { it.accepted }.map { it.id }

private fun alert(facts: Facts, detail: String): List<Action> =
    if (facts.contactsAlerted) emptyList() else listOf(Action("alert_contacts", recipients(facts.contacts), detail))

/** Apply the hard rules in priority order. */
fun decide(facts: Facts): Verdict {
    if (facts.manualSos) {
        val level = if (facts.humanConfirmation) Level.L4 else Level.L2
        val actions = listOf(
            Action("alert_contacts", recipients(facts.contacts), "manual SOS"),
            Action("open_emergency_dialler", emptyList(), "112"),
        )
        return Verdict(level, Reason.MANUAL_SOS, actions)
    }
    if (facts.humanConfirmation) {
        val actions = alert(facts, "emergency confirmed") + Action("open_emergency_dialler", emptyList(), "112")
        return Verdict(Level.L4, Reason.HUMAN_CONFIRMED, actions)
    }
    if (facts.reply == Reply.HELP) {
        var actions = alert(facts, "user asked for help")
        if (!facts.locationRequested) actions = actions + Action("request_location_approval")
        return Verdict(Level.L3, Reason.HELP_REPLY, actions)
    }
    var proposal = facts.proposal
    var reason = if (facts.reply == Reply.OK) Reason.OK_REPLY else Reason.EXPECTED_COST
    if (proposal >= 2 && !facts.positiveEvidenceSeen) {
        proposal = 1
        reason = Reason.SILENCE_CAP
    } else if (proposal >= 2 && !facts.persistent) {
        proposal = 1
        reason = Reason.PERSISTENCE_GATE
    }
    if (proposal >= 2) {
        var actions = alert(facts, "persistent evidence")
        if (proposal == 3 && !facts.locationRequested) actions = actions + Action("request_location_approval")
        if (!facts.checkPending && !facts.inCooldown) actions = actions + Action("send_check")
        return Verdict(Level.entries[proposal], reason, actions)
    }
    if (proposal == 1) {
        if (facts.checkPending) {
            val capped = reason == Reason.SILENCE_CAP || reason == Reason.PERSISTENCE_GATE
            return Verdict(Level.L1, if (capped) reason else Reason.CHECK_PENDING, emptyList())
        }
        if (facts.inCooldown) return Verdict(Level.L0, Reason.CHECK_COOLDOWN, emptyList())
        return Verdict(Level.L1, reason, listOf(Action("send_check")))
    }
    return Verdict(Level.L0, reason, emptyList())
}
