/**
 * Inputs, state, configuration and output of the decision engine: the browser port of
 * `vigilia.engine.types` (protocol v1.3, section 11).
 *
 * Levels (ADR-0002): L0 keep monitoring; L1 a discreet check to the user; L2 notify the user's
 * accepted trusted contacts; L3 ask the user to approve location sharing or an assistance request;
 * L4 emergency escalation (the dialler with 112 filled in), only after a human confirmation.
 *
 * Shapes (plain objects; the engine never mutates them):
 *
 * - Update: { timeS, experts: { [name]: { available, llr } }, placeRelativeRisk = 1,
 *   reply = null ("ok" | "help"), humanConfirmation = false, manualSos = false,
 *   sessionEnd = null ("user" | "unexpected"), contacts = [{ id, accepted }],
 *   forecastAsk = null (whether the early forecast asks for a check; null: no forecast) }
 * - Action: { kind, recipients, detail }
 * - Decision: { timeS, level, reason, logOdds, p, pLow, pHigh, silenceLlr, contributions,
 *   actions, update }, where contributions is a list of [name, value] pairs.
 */

/** Intervention levels, ordered by strength. */
export const Level = Object.freeze({ L0: 0, L1: 1, L2: 2, L3: 3, L4: 4 });

/** Why the level was chosen; every decision carries one (property P8). */
export const Reason = Object.freeze({
  EXPECTED_COST: "EXPECTED_COST",
  MANUAL_SOS: "MANUAL_SOS",
  HUMAN_CONFIRMED: "HUMAN_CONFIRMED",
  HELP_REPLY: "HELP_REPLY",
  OK_REPLY: "OK_REPLY",
  SILENCE_CAP: "SILENCE_CAP", // silence alone may not go above L1 (P3)
  PERSISTENCE_GATE: "PERSISTENCE_GATE", // contact alerts need persistent evidence
  CHECK_PENDING: "CHECK_PENDING",
  CHECK_COOLDOWN: "CHECK_COOLDOWN",
});

/** Something the app must do now. */
export function action(kind, recipients = [], detail = "") {
  return Object.freeze({ kind, recipients: Object.freeze([...recipients]), detail });
}

/**
 * Probability of no reply by t in ordinary life, S0(t) = exp(-(t / scale) ** shape), held at
 * S0(censor) after the censoring time. ASSUMED VALUES until the response model is fitted.
 */
export function survival(replyModel, t) {
  const u = Math.min(Math.max(t, 0), replyModel.censorS);
  return Math.exp(-Math.pow(u / replyModel.scaleS, replyModel.shape));
}

/** Evidence from no reply by t under assumption A1: log(1 / S0(t)). */
export function silenceLlr(replyModel, t) {
  return -Math.log(survival(replyModel, t));
}

/** Number of level thresholds (L1, L2, L3) at or below the log-odds. */
export function levelOf(thresholds, logOdds) {
  return [thresholds.l1, thresholds.l2, thresholds.l3].filter((t) => logOdds >= t).length;
}

/**
 * Engine settings from the JSON the Python side writes (`docs/models/engine_v1.json`, field
 * `config`, and the reference cases). The level thresholds come with them: the browser never
 * recomputes them, so both implementations compare against the same numbers.
 */
export function configFromJson(json) {
  const { thresholds } = json;
  if (!thresholds) throw new Error("the engine settings carry no level thresholds");
  const config = {
    experts: Object.freeze([...json.experts]),
    baseLogOdds: json.base_log_odds,
    placeCap: json.place_cap,
    leakTauS: json.leak_tau_s,
    evidenceFloor: json.evidence_floor,
    cusumDrift: json.cusum_drift,
    cusumThreshold: json.cusum_threshold,
    availableSd: json.available_sd,
    missingSd: json.missing_sd,
    intervalZ: json.interval_z,
    checkCooldownS: json.check_cooldown_s,
    monitoringLossS: json.monitoring_loss_s,
    replyModel: Object.freeze({
      scaleS: json.reply_model.scale_s,
      shape: json.reply_model.shape,
      censorS: json.reply_model.censor_s,
    }),
    thresholds: Object.freeze({ l1: thresholds.l1, l2: thresholds.l2, l3: thresholds.l3 }),
  };
  if (config.missingSd < config.availableSd) {
    throw new Error("a missing expert must not be more certain than an available one");
  }
  if (!(config.leakTauS > 0) || !(config.placeCap >= 1)) {
    throw new Error("invalid leak time constant or place cap");
  }
  return Object.freeze(config);
}

/** What the engine remembers between updates, at the start of a session. */
export function initialState() {
  return Object.freeze({
    timeS: 0,
    evidence: Object.freeze({}), // leaky sum of each expert's LLR
    cusum: 0, // persistence of the summed evidence
    positiveEvidenceSeen: false, // some expert gave LLR > 0 this session (P3)
    checkSentAt: null, // pending discreet check
    cooldownUntil: -Infinity,
    contactsAlerted: false,
    locationRequested: false,
    lastAvailable: Object.freeze({}),
    lossReported: Object.freeze([]),
    ended: false,
  });
}

/** Accumulated evidence of one expert (0 if none yet). */
export function evidenceOf(state, expert) {
  return Object.hasOwn(state.evidence, expert) ? state.evidence[expert] : 0;
}
