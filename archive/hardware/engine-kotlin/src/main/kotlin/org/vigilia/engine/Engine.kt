package org.vigilia.engine

import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * One engine update: evidence, belief with its uncertainty, proposal, guard, new state.
 * A line-by-line port of src/vigilia/engine/engine.py; the arithmetic is done in the same order so
 * the results match the Python reference to within 1e-6 (protocol v1, section 11).
 */
object Engine {
    private fun sigmoid(x: Double): Double = if (x >= 0) 1.0 / (1.0 + exp(-x)) else exp(x) / (1.0 + exp(x))

    data class Belief(val logOdds: Double, val halfWidth: Double, val silenceLlr: Double, val placeTerm: Double)

    fun belief(state: State, update: Update, config: Config): Belief {
        val cap = ln(config.placeCap)
        val rr = update.placeRelativeRisk
        val place = if (rr > 0) min(max(ln(rr), -cap), cap) else -cap
        var silence = 0.0
        val sentAt = state.checkSentAt
        if (sentAt != null) silence = config.replyModel.silenceLlr(update.timeS - sentAt)
        var evidence = 0.0
        for (expert in config.experts) evidence += state.evidenceOf(expert)
        var variance = 0.0
        for (expert in config.experts) {
            val available = update.experts[expert]?.available ?: false
            val sd = if (available) config.availableSd else config.missingSd
            variance += sd * sd
        }
        return Belief(
            logOdds = config.baseLogOdds + place + evidence + silence,
            halfWidth = config.intervalZ * sqrt(variance),
            silenceLlr = silence,
            placeTerm = place,
        )
    }

    private fun accumulate(state: State, update: Update, config: Config): State {
        val unknown = update.experts.keys - config.experts.toSet()
        require(unknown.isEmpty()) { "unknown experts: ${unknown.sorted()}" }
        val dt = update.timeS - state.timeS
        require(dt >= 0) { "updates must not go back in time" }
        val fade = exp(-dt / config.leakTauS)
        val evidence = LinkedHashMap<String, Double>()
        var total = 0.0
        var positive = state.positiveEvidenceSeen
        val last = state.lastAvailable.toMutableMap()
        for (expert in config.experts) {
            val reading = update.experts[expert]
            val llr = if (reading != null && reading.available) reading.llr else 0.0
            require(llr.isFinite()) { "$expert sent a non-finite LLR" }
            evidence[expert] = max(fade * state.evidenceOf(expert) + llr, config.evidenceFloor)
            total += llr
            positive = positive || llr > 0
            if (reading != null && reading.available) last[expert] = update.timeS
        }
        val cusum = max(0.0, state.cusum + total - config.cusumDrift)
        return state.copy(
            timeS = update.timeS,
            evidence = evidence,
            cusum = cusum,
            positiveEvidenceSeen = positive,
            lastAvailable = last,
        )
    }

    private fun applyReply(state: State, update: Update, config: Config): State = when (update.reply) {
        Reply.OK -> state.copy(
            evidence = state.evidence.mapValues { min(it.value, 0.0) },
            cusum = 0.0,
            checkSentAt = null,
            cooldownUntil = update.timeS + config.checkCooldownS,
            contactsAlerted = false,
            locationRequested = false,
        )
        Reply.HELP -> state.copy(checkSentAt = null)
        null -> state
    }

    /** Report any expert unavailable for longer than the limit, once per outage (P7). */
    private fun monitoring(state: State, update: Update, config: Config): Pair<State, List<Action>> {
        val reported = state.lossReported.toMutableSet()
        val actions = mutableListOf<Action>()
        for (expert in config.experts) {
            val reading = update.experts[expert]
            if (reading != null && reading.available) {
                reported.remove(expert)
                continue
            }
            val since = state.lastAvailable[expert] ?: 0.0
            if (update.timeS - since > config.monitoringLossS && expert !in reported) {
                actions.add(Action("notify_monitoring_loss", emptyList(), expert))
                reported.add(expert)
            }
        }
        return Pair(state.copy(lossReported = reported), actions)
    }

    /** Advance the session by one update and decide. */
    fun step(previous: State, update: Update, config: Config): Pair<State, Decision> {
        var state = accumulate(previous, update, config)
        state = applyReply(state, update, config)
        val now = belief(state, update, config)
        val low = config.thresholds.level(now.logOdds - now.halfWidth)
        val ask = if (now.logOdds + now.halfWidth >= config.thresholds.l1) 1 else 0
        val verdict = decide(
            Facts(
                proposal = max(low, ask),
                manualSos = update.manualSos,
                humanConfirmation = update.humanConfirmation,
                reply = update.reply,
                positiveEvidenceSeen = state.positiveEvidenceSeen,
                persistent = state.cusum >= config.cusumThreshold,
                checkPending = state.checkSentAt != null,
                inCooldown = update.timeS < state.cooldownUntil,
                contactsAlerted = state.contactsAlerted,
                locationRequested = state.locationRequested,
                contacts = update.contacts,
            ),
        )
        val kinds = verdict.actions.map { it.kind }.toSet()
        state = state.copy(
            checkSentAt = if ("send_check" in kinds) update.timeS else state.checkSentAt,
            contactsAlerted = state.contactsAlerted || "alert_contacts" in kinds,
            locationRequested = state.locationRequested || "request_location_approval" in kinds,
        )
        val (afterMonitoring, loss) = monitoring(state, update, config)
        state = afterMonitoring
        var actions = verdict.actions + loss
        if (update.sessionEnd != null) {
            if (update.sessionEnd == SessionEnd.UNEXPECTED) actions = actions + Action("notify_session_lost")
            state = state.copy(ended = true)
        }
        val contributions = buildList {
            add("base" to config.baseLogOdds)
            add("place" to now.placeTerm)
            for (expert in config.experts) add(expert to state.evidenceOf(expert))
            add("silence" to now.silenceLlr)
        }
        val decision = Decision(
            timeS = update.timeS,
            level = verdict.level,
            reason = verdict.reason,
            logOdds = now.logOdds,
            p = sigmoid(now.logOdds),
            pLow = sigmoid(now.logOdds - now.halfWidth),
            pHigh = sigmoid(now.logOdds + now.halfWidth),
            silenceLlr = now.silenceLlr,
            contributions = contributions,
            actions = actions,
            update = update,
        )
        return Pair(state, decision)
    }
}
