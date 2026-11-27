package org.vigilia.engine

import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/** Intervention levels, ordered by strength (ADR-0002). */
enum class Level { L0, L1, L2, L3, L4 }

/** Why the level was chosen; every decision carries one (property P8). */
enum class Reason {
    EXPECTED_COST,
    MANUAL_SOS,
    HUMAN_CONFIRMED,
    HELP_REPLY,
    OK_REPLY,
    SILENCE_CAP,
    PERSISTENCE_GATE,
    CHECK_PENDING,
    CHECK_COOLDOWN,
}

enum class Reply { OK, HELP }

enum class SessionEnd { USER, UNEXPECTED }

/** One expert's output for this update; the LLR is ignored when the expert is unavailable. */
data class ExpertReading(val available: Boolean, val llr: Double = 0.0)

/** A trusted contact the user registered; only accepted contacts receive alerts (P9). */
data class Contact(val id: String, val accepted: Boolean)

/** Everything the engine receives at one update. */
data class Update(
    val timeS: Double,
    val experts: Map<String, ExpertReading>,
    val placeRelativeRisk: Double = 1.0,
    val reply: Reply? = null,
    val humanConfirmation: Boolean = false,
    val manualSos: Boolean = false,
    val sessionEnd: SessionEnd? = null,
    val contacts: List<Contact> = emptyList(),
)

/**
 * Probability of no reply by t in ordinary life, S0(t) = exp(-(t / scale) ^ shape), held constant
 * after the censoring time. ASSUMED VALUES until the response model is fitted (see the Python code).
 */
data class ReplyModel(val scaleS: Double = 300.0, val shape: Double = 0.8, val censorS: Double = 3600.0) {
    fun survival(t: Double): Double {
        val u = min(max(t, 0.0), censorS)
        return exp(-(u / scaleS).pow(shape))
    }

    /** Evidence from no reply by t under assumption A1: log(1 / S0(t)). */
    fun silenceLlr(t: Double): Double = -kotlin.math.ln(survival(t))
}

/** Log-odds at which the level first reaches L1, L2 and L3; computed by the Python policy. */
data class Thresholds(val l1: Double, val l2: Double, val l3: Double) {
    fun level(logOdds: Double): Int = listOf(l1, l2, l3).count { logOdds >= it }
}

/** Engine settings, mirroring the Python Config; the thresholds come with them. */
data class Config(
    val experts: List<String> = listOf("sound", "movement", "route"),
    val baseLogOdds: Double = -9.0,
    val placeCap: Double = 3.0,
    val leakTauS: Double = 60.0,
    val evidenceFloor: Double = 0.0,
    val cusumDrift: Double = 0.5,
    val cusumThreshold: Double = 4.0,
    val availableSd: Double = 0.5,
    val missingSd: Double = 2.0,
    val intervalZ: Double = 1.0,
    val checkCooldownS: Double = 600.0,
    val monitoringLossS: Double = 30.0,
    val replyModel: ReplyModel = ReplyModel(),
    val thresholds: Thresholds,
) {
    init {
        require(missingSd >= availableSd) { "a missing expert must not be more certain than an available one" }
        require(leakTauS > 0 && placeCap >= 1) { "invalid leak time constant or place cap" }
    }
}

/** What the engine remembers between updates. */
data class State(
    val timeS: Double = 0.0,
    val evidence: Map<String, Double> = emptyMap(),
    val cusum: Double = 0.0,
    val positiveEvidenceSeen: Boolean = false,
    val checkSentAt: Double? = null,
    val cooldownUntil: Double = Double.NEGATIVE_INFINITY,
    val contactsAlerted: Boolean = false,
    val locationRequested: Boolean = false,
    val lastAvailable: Map<String, Double> = emptyMap(),
    val lossReported: Set<String> = emptySet(),
    val ended: Boolean = false,
) {
    fun evidenceOf(expert: String): Double = evidence[expert] ?: 0.0
}

/** Something the phone must do now. */
data class Action(val kind: String, val recipients: List<String> = emptyList(), val detail: String = "")

/** The engine's output at one update, logged in full (P8). */
data class Decision(
    val timeS: Double,
    val level: Level,
    val reason: Reason,
    val logOdds: Double,
    val p: Double,
    val pLow: Double,
    val pHigh: Double,
    val silenceLlr: Double,
    val contributions: List<Pair<String, Double>>,
    val actions: List<Action>,
    val update: Update,
)
