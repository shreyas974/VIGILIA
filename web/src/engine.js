/**
 * One engine update: evidence, belief with its uncertainty, proposal, guard, new state. The
 * browser port of `vigilia.engine.engine`; it must reproduce the Python engine's reference
 * decisions (`tests/reference_cases/engine.json.gz`) within 1e-6, with identical levels, reasons
 * and actions (protocol v1.3, section 11).
 *
 * Belief (ADR-0001): log-odds = base + place term + sum of each expert's leaky evidence + silence.
 *
 * - Each expert's evidence fades with time constant `leakTauS` and adds the expert's LLR when it
 *   is available; an unavailable expert adds exactly zero (P6). It never falls below
 *   `evidenceFloor` (0).
 * - The place term is log(place relative risk), clipped so the place moves the odds at most
 *   `placeCap` times up or down.
 * - Silence: while a discreet check is unanswered, log(1 / S0(t)) under assumption A1.
 * - Uncertainty: the interval is log-odds +/- z * sqrt(sum of each expert's variance), where an
 *   unavailable expert has the larger variance, so losing a sensor never narrows it (P6).
 * - Persistence: a CUSUM of the summed evidence; contact alerts need it at or over its threshold.
 *
 * L1 is proposed when the upper end of the interval reaches the L1 threshold (ask when a concern is
 * plausible); L2 and L3 when the lower end reaches theirs (alert only when it is likely). Where the
 * early forecast runs beside the engine (ADR-0004), the forecast takes the place of the upper end:
 * it can propose L1 and nothing else.
 */

import { decide } from "./guard.js";
import { action, evidenceOf, levelOf, silenceLlr } from "./types.js";

export function sigmoid(x) {
  return x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));
}

function reading(update, expert) {
  return Object.hasOwn(update.experts, expert) ? update.experts[expert] : undefined;
}

function isAvailable(update, expert) {
  const r = reading(update, expert);
  return r !== undefined && r.available;
}

/** Log-odds of a developing concern and its interval, from the updated state and this update. */
export function belief(state, update, config) {
  const cap = Math.log(config.placeCap);
  const rr = update.placeRelativeRisk ?? 1;
  const place = rr > 0 ? Math.min(Math.max(Math.log(rr), -cap), cap) : -cap;
  let silence = 0;
  if (state.checkSentAt !== null) {
    silence = silenceLlr(config.replyModel, update.timeS - state.checkSentAt);
  }
  let evidence = 0;
  for (const expert of config.experts) evidence += evidenceOf(state, expert);
  let variance = 0;
  for (const expert of config.experts) {
    variance += (isAvailable(update, expert) ? config.availableSd : config.missingSd) ** 2;
  }
  return {
    logOdds: config.baseLogOdds + place + evidence + silence,
    halfWidth: config.intervalZ * Math.sqrt(variance),
    silenceLlr: silence,
    placeTerm: place,
  };
}

function accumulate(state, update, config) {
  const unknown = Object.keys(update.experts).filter((e) => !config.experts.includes(e));
  if (unknown.length) throw new Error(`unknown experts: ${unknown.sort().join(", ")}`);
  const dt = update.timeS - state.timeS;
  if (dt < 0) throw new Error("updates must not go back in time");
  const fade = Math.exp(-dt / config.leakTauS);
  const evidence = {};
  const last = { ...state.lastAvailable };
  let total = 0;
  let positive = state.positiveEvidenceSeen;
  for (const expert of config.experts) {
    const available = isAvailable(update, expert);
    const llr = available ? reading(update, expert).llr : 0;
    if (!Number.isFinite(llr)) throw new Error(`${expert} sent a non-finite LLR`);
    evidence[expert] = Math.max(fade * evidenceOf(state, expert) + llr, config.evidenceFloor);
    total += llr;
    positive = positive || llr > 0;
    if (available) last[expert] = update.timeS;
  }
  return {
    ...state,
    timeS: update.timeS,
    evidence,
    cusum: Math.max(0, state.cusum + total - config.cusumDrift),
    positiveEvidenceSeen: positive,
    lastAvailable: last,
  };
}

function applyReply(state, update, config) {
  if (update.reply === "ok") {
    const evidence = {};
    for (const [e, v] of Object.entries(state.evidence)) evidence[e] = Math.min(v, 0);
    return {
      ...state,
      evidence,
      cusum: 0,
      checkSentAt: null,
      cooldownUntil: update.timeS + config.checkCooldownS,
      contactsAlerted: false,
      locationRequested: false,
    };
  }
  if (update.reply === "help") return { ...state, checkSentAt: null };
  return state;
}

/** Report any expert unavailable for longer than the limit, once per outage (P7). */
function monitoring(state, update, config) {
  const reported = new Set(state.lossReported);
  const actions = [];
  for (const expert of config.experts) {
    if (isAvailable(update, expert)) {
      reported.delete(expert);
      continue;
    }
    // Never available: count from the session start.
    const since = Object.hasOwn(state.lastAvailable, expert) ? state.lastAvailable[expert] : 0;
    if (update.timeS - since > config.monitoringLossS && !reported.has(expert)) {
      actions.push(action("notify_monitoring_loss", [], expert));
      reported.add(expert);
    }
  }
  return [{ ...state, lossReported: [...reported].sort() }, actions];
}

/** Advance the session by one update and decide: returns [state, decision]. */
export function step(state, update, config) {
  state = accumulate(state, update, config);
  state = applyReply(state, update, config);
  const now = belief(state, update, config);
  const low = levelOf(config.thresholds, now.logOdds - now.halfWidth);
  const plausible = now.logOdds + now.halfWidth >= config.thresholds.l1;
  const ask = Number(update.forecastAsk ?? plausible);
  const verdict = decide({
    proposal: Math.max(low, ask),
    manualSos: update.manualSos ?? false,
    humanConfirmation: update.humanConfirmation ?? false,
    reply: update.reply ?? null,
    positiveEvidenceSeen: state.positiveEvidenceSeen,
    persistent: state.cusum >= config.cusumThreshold,
    checkPending: state.checkSentAt !== null,
    inCooldown: update.timeS < state.cooldownUntil,
    contactsAlerted: state.contactsAlerted,
    locationRequested: state.locationRequested,
    contacts: update.contacts ?? [],
  });
  const kinds = new Set(verdict.actions.map((a) => a.kind));
  state = {
    ...state,
    checkSentAt: kinds.has("send_check") ? update.timeS : state.checkSentAt,
    contactsAlerted: state.contactsAlerted || kinds.has("alert_contacts"),
    locationRequested: state.locationRequested || kinds.has("request_location_approval"),
  };
  let loss;
  [state, loss] = monitoring(state, update, config);
  const actions = [...verdict.actions, ...loss];
  const end = update.sessionEnd ?? null;
  if (end !== null) {
    if (end === "unexpected") actions.push(action("notify_session_lost"));
    state = { ...state, ended: true };
  }
  const decision = {
    timeS: update.timeS,
    level: verdict.level,
    reason: verdict.reason,
    logOdds: now.logOdds,
    p: sigmoid(now.logOdds),
    pLow: sigmoid(now.logOdds - now.halfWidth),
    pHigh: sigmoid(now.logOdds + now.halfWidth),
    silenceLlr: now.silenceLlr,
    contributions: [
      ["base", config.baseLogOdds],
      ["place", now.placeTerm],
      ...config.experts.map((e) => [e, evidenceOf(state, e)]),
      ["silence", now.silenceLlr],
    ],
    actions,
    update,
  };
  return [Object.freeze(state), Object.freeze(decision)];
}
