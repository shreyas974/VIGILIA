package org.vigilia.engine

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.util.zip.GZIPInputStream
import kotlin.math.abs

/**
 * Python-Kotlin conformance (protocol v1, section 11): replays the reference sessions written by
 * `python -m vigilia.engine.reference` and requires every log-odds and probability to match within
 * the tolerance stored with the cases (1e-6), and every level, reason and action to match exactly.
 */
class ConformanceTest {
    private val cases: JsonObject = run {
        val stream = javaClass.getResourceAsStream("/reference_cases.json.gz") ?: error("reference cases missing")
        val text = GZIPInputStream(stream).bufferedReader().use { it.readText() }
        Json.parseToJsonElement(text).jsonObject
    }

    private fun JsonElement.d(): Double = jsonPrimitive.double

    private fun config(json: JsonObject): Config {
        val reply = json["reply_model"]!!.jsonObject
        val thresholds = json["thresholds"]!!.jsonObject
        return Config(
            experts = json["experts"]!!.jsonArray.map { it.jsonPrimitive.content },
            baseLogOdds = json["base_log_odds"]!!.d(),
            placeCap = json["place_cap"]!!.d(),
            leakTauS = json["leak_tau_s"]!!.d(),
            evidenceFloor = json["evidence_floor"]!!.d(),
            cusumDrift = json["cusum_drift"]!!.d(),
            cusumThreshold = json["cusum_threshold"]!!.d(),
            availableSd = json["available_sd"]!!.d(),
            missingSd = json["missing_sd"]!!.d(),
            intervalZ = json["interval_z"]!!.d(),
            checkCooldownS = json["check_cooldown_s"]!!.d(),
            monitoringLossS = json["monitoring_loss_s"]!!.d(),
            replyModel = ReplyModel(reply["scale_s"]!!.d(), reply["shape"]!!.d(), reply["censor_s"]!!.d()),
            thresholds = Thresholds(thresholds["l1"]!!.d(), thresholds["l2"]!!.d(), thresholds["l3"]!!.d()),
        )
    }

    private fun update(json: JsonObject): Update = Update(
        timeS = json["time_s"]!!.d(),
        experts = json["experts"]!!.jsonObject.mapValues { (_, v) ->
            ExpertReading(v.jsonObject["available"]!!.jsonPrimitive.boolean, v.jsonObject["llr"]!!.d())
        },
        placeRelativeRisk = json["place_relative_risk"]!!.d(),
        reply = when (json["reply"]) {
            null, JsonNull -> null
            else -> Reply.valueOf(json["reply"]!!.jsonPrimitive.content.uppercase())
        },
        humanConfirmation = json["human_confirmation"]!!.jsonPrimitive.boolean,
        manualSos = json["manual_sos"]!!.jsonPrimitive.boolean,
        sessionEnd = when (json["session_end"]) {
            null, JsonNull -> null
            else -> SessionEnd.valueOf(json["session_end"]!!.jsonPrimitive.content.uppercase())
        },
        contacts = json["contacts"]!!.jsonArray.map {
            Contact(it.jsonObject["id"]!!.jsonPrimitive.content, it.jsonObject["accepted"]!!.jsonPrimitive.boolean)
        },
    )

    @Test
    fun `every decision matches the Python reference`() {
        val tolerance = cases["tolerance"]!!.d()
        val sessions = cases["sessions"]!!.jsonArray
        var decisions = 0
        var worst = 0.0
        for ((s, session) in sessions.withIndex()) {
            val cfg = config(session.jsonObject["config"]!!.jsonObject)
            val updates = session.jsonObject["updates"]!!.jsonArray
            val expected = session.jsonObject["decisions"]!!.jsonArray
            var state = State()
            for ((i, u) in updates.withIndex()) {
                val (next, got) = Engine.step(state, update(u.jsonObject), cfg)
                state = next
                val want = expected[i].jsonObject
                val where = "session $s, update $i"
                assertEquals(want["level"]!!.jsonPrimitive.int, got.level.ordinal, "$where: level")
                assertEquals(want["reason"]!!.jsonPrimitive.content, got.reason.name, "$where: reason")
                val numbers = listOf(
                    "log_odds" to got.logOdds,
                    "p" to got.p,
                    "p_low" to got.pLow,
                    "p_high" to got.pHigh,
                    "silence_llr" to got.silenceLlr,
                )
                for ((name, value) in numbers) {
                    val diff = abs(want[name]!!.d() - value)
                    worst = maxOf(worst, diff)
                    assertTrue(diff <= tolerance, "$where: $name differs by $diff")
                }
                val contributions = want["contributions"]!!.jsonArray
                assertEquals(contributions.size, got.contributions.size, "$where: contributions")
                for ((j, c) in contributions.withIndex()) {
                    val pair = c.jsonArray
                    assertEquals(pair[0].jsonPrimitive.content, got.contributions[j].first, "$where: contribution name")
                    val diff = abs(pair[1].d() - got.contributions[j].second)
                    worst = maxOf(worst, diff)
                    assertTrue(diff <= tolerance, "$where: contribution ${pair[0]} differs by $diff")
                }
                val actions = (want["actions"] as JsonArray).map {
                    val a = it.jsonObject
                    Action(
                        a["kind"]!!.jsonPrimitive.content,
                        a["recipients"]!!.jsonArray.map { r -> r.jsonPrimitive.content },
                        a["detail"]!!.jsonPrimitive.content,
                    )
                }
                assertEquals(actions, got.actions, "$where: actions")
                decisions++
            }
        }
        println("conformance: $decisions decisions in ${sessions.size} sessions, largest difference $worst")
    }

    @Test
    fun `guard rules hold on hand-made inputs`() {
        val cfg = config(cases["sessions"]!!.jsonArray[0].jsonObject["config"]!!.jsonObject)
        val readings = mapOf("sound" to ExpertReading(true, 0.0), "movement" to ExpertReading(true, 0.0), "route" to ExpertReading(true, 0.0))
        val contacts = listOf(Contact("alice", true), Contact("bob", false))
        val (_, sos) = Engine.step(State(), Update(5.0, readings, manualSos = true, contacts = contacts), cfg)
        assertEquals(Level.L2, sos.level)
        assertEquals(listOf("alice"), sos.actions.first { it.kind == "alert_contacts" }.recipients)
        val (_, plain) = Engine.step(State(), Update(5.0, readings, contacts = contacts), cfg)
        assertTrue(plain.level < Level.L4)
        val (_, confirmed) = Engine.step(State(), Update(5.0, readings, humanConfirmation = true), cfg)
        assertEquals(Level.L4, confirmed.level)
    }
}
