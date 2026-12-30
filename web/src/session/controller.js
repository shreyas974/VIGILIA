/**
 * One monitoring session in the browser (software plan W5): every 5 seconds the experts' readings,
 * the place prior and anything the person did (a reply to a check, SOS, a confirmation, ending the
 * session) become one engine update; the engine and its safety guard decide the level and actions.
 * The page carries the actions out (`page.js`). This module has no browser dependencies, so the
 * tests drive it with a simulated clock.
 *
 * - SOS, replies and confirmations run an update at once instead of waiting for the next tick
 *   (P2: manual SOS alerts the accepted contacts in the same update).
 * - A sensor that stops reporting is unavailable; after 30 s the engine asks the page to say so
 *   (P7). An update that comes late because the browser paused the page counts the gap as time
 *   without monitoring (SC8 counts monitoring as active only when updates arrive on time).
 * - Decisions keep only the allowlisted fields the server accepts (time, level, reason, p).
 */

import { step } from "../engine.js";
import { initialState } from "../types.js";

export const UPDATE_S = 5;
const LATE_S = 2 * UPDATE_S; // an update this late means the page was paused

export class SessionController {
  /**
   * `experts` maps the engine's expert names to objects with `update(timeS)` returning
   * { available, llr }; `place(timeS)` returns the place relative risk; `contacts()` returns
   * [{ id, accepted }]. `forecast` is the early forecast (../forecast/session.js), if there is one:
   * it sees the same readings and says whether to ask now. With `worth(ahead)` a question needs both: the
   * engine alone, which one loud sound can move, then puts none. `alsoAsk(ahead)` may propose a question the
   * forecast's rules would not (./response-aware.js); `worth` still has the last word, then the engine.
   */
  constructor({ config, experts, place = () => 1, contacts = () => [], onDecision = () => {}, forecast = null, worth = null, alsoAsk = null }) {
    const unknown = Object.keys(experts).filter((name) => !config.experts.includes(name));
    if (unknown.length) throw new Error(`unknown experts: ${unknown.join(", ")}`);
    this.config = config;
    this.experts = experts;
    this.place = place;
    this.contacts = contacts;
    this.onDecision = onDecision;
    this.forecast = forecast;
    this.worth = worth;
    this.alsoAsk = alsoAsk;
    this.answeredAt = null; // the last answer, or the question that was left
    this.calmSince = false; // whether nothing was worth asking at some time after that
    this.state = initialState();
    this.decisions = [];
    this.stepMs = []; // time spent in the engine per update (the sound worker is measured apart)
    this.lastTimeS = 0;
    this.monitoredS = 0;
    this.ended = false;
    this.pending = { reply: null, because: null, manualSos: false, humanConfirmation: false };
  }

  /**
   * After an answer the engine asks nothing for ten minutes. New or different signs still count: when there
   * was nothing to ask about in between, a question may come again after `ask_again_s` (concern rules v2).
   */
  reopen(timeS, ahead) {
    const again = this.forecast?.rules?.ask_again_s;
    if (this.answeredAt === null || !ahead || !again) return;
    if (!ahead.ask) this.calmSince = true;
    else if (this.calmSince && timeS - this.answeredAt >= again) this.state = { ...this.state, cooldownUntil: timeS };
  }

  /** Nobody answered, and there is no reason to go on asking: the question is closed, not answered. */
  leave(timeS) {
    this.state = { ...this.state, checkSentAt: null, cooldownUntil: timeS + this.config.checkCooldownS };
    [this.answeredAt, this.calmSince] = [timeS, false];
  }

  /** Readings of every expert the engine knows; experts the page lacks are unavailable. */
  readings(timeS) {
    const out = {};
    for (const name of this.config.experts) {
      const expert = this.experts[name];
      out[name] = expert ? expert.update(timeS) : { available: false, llr: 0 };
    }
    return out;
  }

  /** Run one update at `timeS` (seconds since the start); returns the decision. */
  update(timeS, { sessionEnd = null } = {}) {
    if (this.ended) throw new Error("the journey has ended");
    const gap = timeS - this.lastTimeS;
    if (gap < 0) throw new Error("updates must not go back in time");
    const experts = this.readings(timeS);
    const anyAvailable = Object.values(experts).some((r) => r.available);
    if (anyAvailable && gap <= LATE_S) this.monitoredS += gap;
    if (this.pending.reply === "ok") {
      this.forecast?.reset(this.pending.because); // the person explained the signs
      [this.answeredAt, this.calmSince] = [timeS, false];
    }
    const ahead = this.forecast?.update(timeS, experts) ?? null;
    this.reopen(timeS, ahead);
    const may = (Boolean(ahead?.ask) || Boolean(ahead && this.alsoAsk?.(ahead))) && (this.worth?.(ahead) ?? true);
    const update = {
      timeS,
      experts,
      forecastAsk: ahead ? may : null,
      placeRelativeRisk: this.place(timeS),
      reply: this.pending.reply,
      humanConfirmation: this.pending.humanConfirmation,
      manualSos: this.pending.manualSos,
      sessionEnd,
      contacts: this.contacts(),
    };
    this.pending = { reply: null, because: null, manualSos: false, humanConfirmation: false };
    const started = globalThis.performance?.now() ?? Date.now();
    let [state, engine] = step(this.state, update, this.config);
    if (this.worth && ahead && !may && engine.actions.some((a) => a.kind === "send_check")) {
      state = { ...state, checkSentAt: this.state.checkSentAt, cooldownUntil: this.state.cooldownUntil };
      engine = { ...engine, actions: engine.actions.filter((a) => a.kind !== "send_check") };
    }
    const decision = ahead ? Object.freeze({ ...engine, ahead }) : engine;
    this.stepMs.push((globalThis.performance?.now() ?? Date.now()) - started);
    this.state = state;
    this.lastTimeS = timeS;
    this.decisions.push(decision);
    if (sessionEnd !== null) this.ended = true;
    this.onDecision(decision);
    return decision;
  }

  /** The person answered a check ("ok", perhaps with a reason, or "help"); applied at once. */
  reply(timeS, answer, because = null) {
    if (answer !== "ok" && answer !== "help") throw new Error("a reply is ok or help");
    this.pending.reply = answer;
    this.pending.because = because;
    return this.update(timeS);
  }

  /** Manual SOS; `confirmed` when the person also confirmed emergency escalation. */
  sos(timeS, confirmed = false) {
    this.pending.manualSos = true;
    this.pending.humanConfirmation = confirmed;
    return this.update(timeS);
  }

  /** The person confirmed escalation after the engine asked (L3) . */
  confirm(timeS) {
    this.pending.humanConfirmation = true;
    return this.update(timeS);
  }

  /** End the session: "user" when the person ended it, "unexpected" otherwise. */
  end(timeS, how = "user") {
    return this.update(timeS, { sessionEnd: how });
  }

  /** Share of session time with monitoring active (SC8 target: at least 95%). */
  monitoringShare() {
    return this.lastTimeS > 0 ? this.monitoredS / this.lastTimeS : 1;
  }

  /** Decision records in the server's allowlist (`DecisionRecord`). */
  records() {
    return this.decisions.map((d) => ({
      time_s: Math.round(d.timeS * 1000) / 1000,
      level: d.level,
      reason: d.reason,
      p: Math.min(Math.max(d.p, 0), 1),
    }));
  }
}
