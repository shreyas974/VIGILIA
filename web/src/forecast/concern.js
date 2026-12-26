/**
 * Evidence fusion for objective 1: which signs are there, for how long, how far the sensors can be
 * trusted, and one of four plain states. No percentage of danger is computed, because no recording
 * of real incidents exists that could check one.
 *
 * - The readings come from models trained on real recordings (sound, movement) and from arithmetic
 *   on positions (stops, route, vehicle). How they are combined is a set of written rules
 *   (`web/models/concern_rules_v1.json`): engineering choices, not learned weights.
 * - One sign on its own only makes VIGILIA watch more closely. It asks when a sign is strong (it
 *   came back, or lasted very long) or when two different signs are there together.
 * - Darkness, rain and a missing sensor never raise the concern, and a missing sensor is never read
 *   as "all is well": with nothing to go on the state is "not enough information".
 * - It can only make VIGILIA ask "Are you okay?". It never alerts anyone (engine.js, guard.js).
 */

export const STATES = Object.freeze(["insufficient", "routine", "monitor", "check"]);
const KINDS = ["sound", "running", "stop", "vehicle", "route"];
// Two signs from the same group are one piece of evidence: a bus is both "vehicle" and "off route" only
// if the route says so, but running and riding are both read from how the phone moves.
const GROUP = { sound: "sound", running: "movement", vehicle: "movement", stop: "stop", route: "route" };

export function rulesFromJson(json) {
  if (json?.version !== 1 || !json.sound || !json.stop || !json.route) throw new Error("the concern rules are not version 1");
  return Object.freeze(json);
}

export class ConcernMonitor {
  /**
   * `motion` and `pace` are the sensors (./movement.js, ./pace.js) or null; `routeM()` the distance to
   * the usual route, or null; `dark()` whether the sun is down; `short` a ShortForecast or null;
   * `mode` "walk", or "ride" for a journey by bus, metro or cab, where speed and stops are normal.
   */
  constructor({ rules, motion = null, pace = null, routeM = () => null, dark = () => false, short = null, mode = "walk" }) {
    Object.assign(this, { rules, motion, pace, routeM, dark, short, mode });
    this.since = Object.fromEntries(KINDS.map((k) => [k, null])); // when each sign began
    this.lastSeen = Object.fromEntries(KINDS.map((k) => [k, null]));
    this.aside = Object.fromEntries(KINDS.map((k) => [k, -Infinity])); // explained by the person until then
    this.loud = []; // times of distress-like sounds
    this.movedFor = 0;
    this.moved = false;
    this.togetherSince = null;
    this.last = null;
    this.lastS = -Infinity;
  }

  /** The person said they are okay: what is there now is explained and not asked about again soon. */
  reset() {
    const until = (this.last?.timeS ?? 0) + this.rules.quiet_after_ok_s;
    for (const k of KINDS) if (this.last?.signs.some((s) => s.kind === k)) this.aside[k] = until;
    this.loud = [];
    this.togetherSince = null;
  }

  /** Begin, keep or end a sign. `now` is true, false, or null when the sensor says nothing. */
  hold(kind, now, timeS, rememberS = 0) {
    if (now) {
      this.since[kind] ??= timeS;
      this.lastSeen[kind] = timeS;
    } else if (now === null || this.lastSeen[kind] === null || timeS - this.lastSeen[kind] > rememberS) {
      this.since[kind] = null;
    }
    return this.since[kind] === null ? 0 : timeS - this.since[kind];
  }

  update(timeS, experts) {
    const { rules: r } = this;
    if (this.last && timeS - this.lastS < r.step_s / 2) return this.last; // an answer makes an extra update
    const stepS = Number.isFinite(this.lastS) ? Math.min(timeS - this.lastS, 60) : r.step_s;
    this.lastS = timeS;
    const sound = experts.sound?.available ? experts.sound.llr : null;
    const body = this.motion?.update() ?? { available: false };
    const place = this.pace?.update(timeS) ?? { available: false };
    const speed = place.available ? place.speed : null;
    const metres = speed === null ? null : this.routeM();
    const walk = this.mode === "walk";

    if (sound !== null && sound >= r.sound.llr) this.loud.push(timeS);
    this.loud = this.loud.filter((t) => timeS - t <= r.sound.remember_s);
    if (speed !== null && speed >= r.stop.speed) {
      this.movedFor += stepS;
      if (this.movedFor >= r.stop.after_moving_s) this.moved = true;
    } else this.movedFor = 0;

    const lasted = {
      running: this.hold("running", body.available ? body.running >= r.running.p : null, timeS, r.running.remember_s),
      stop: this.hold("stop", speed === null ? null : walk && this.moved && speed < r.stop.speed, timeS),
      vehicle: this.hold("vehicle", speed === null ? null : walk && speed >= r.vehicle.speed, timeS),
      route: this.hold("route", metres === null ? null : metres > r.route.metres, timeS),
    };
    const signs = [];
    const add = (kind, strength, sinceS) => {
      if (timeS >= this.aside[kind]) signs.push(Object.freeze({ kind, strength, forS: Math.round(sinceS) }));
    };
    if (this.loud.length) add("sound", this.loud.length >= r.sound.repeats ? 2 : 1, timeS - this.loud[0]);
    if (walk && lasted.running >= r.running.for_s) add("running", 1, lasted.running);
    if (lasted.stop >= r.stop.for_s) add("stop", lasted.stop >= r.stop.strong_s ? 2 : 1, lasted.stop);
    if (lasted.vehicle >= r.vehicle.for_s) add("vehicle", 1, lasted.vehicle);
    if (lasted.route >= r.route.for_s) add("route", lasted.route >= r.route.strong_s ? 2 : 1, lasted.route);

    const groups = new Set(signs.map((s) => GROUP[s.kind]));
    if (groups.size >= 2) this.togetherSince ??= timeS;
    else this.togetherSince = null;
    const together = this.togetherSince !== null && timeS - this.togetherSince >= r.together_s;
    const strong = signs.some((s) => s.strength === 2);

    const sensors = { sound: sound !== null, movement: body.available, location: speed !== null, route: metres !== null };
    const working = [sensors.sound, sensors.movement, sensors.location].filter(Boolean).length;
    const ask = strong || together;
    const state = ask ? "check" : signs.length ? "monitor" : working ? "routine" : "insufficient";
    this.last = Object.freeze({
      timeS, state, ask, signs, sensors,
      because: strong ? "strong" : together ? "together" : signs.length ? "one-sign" : working ? "nothing" : "no-sensors",
      reliability: working === 3 ? "good" : working ? "limited" : "none",
      body: body.available ? ["still", "walking", "running"].reduce((a, b) => (body[b] > body[a] ? b : a)) : null,
      speed, metres, dark: this.dark(), mode: this.mode, soundLlr: sound,
      short: this.short?.update(timeS) ?? null,
    });
    return this.last;
  }
}
