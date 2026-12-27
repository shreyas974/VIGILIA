/**
 * Concern rules v2 (objective 1). The signs of v1 (./concern.js), and three things v1 could not say:
 *
 * - the trend: whether the signs of the last half minute weigh more or less than those of the two minutes
 *   before. A lost sensor gives "unknown", never "easing", and a change must last before it is told;
 * - the order: "left the route, then ran, then stopped suddenly" is more than its parts. The last one is
 *   called stopping suddenly after running, never a fall: nothing here can recognise a fall;
 * - the confidence: high, medium or low, always with its reasons.
 *
 * Signs of one cause count once: running, riding and stopping suddenly are all read from how the phone
 * moves. Darkness, rain and a missing sensor never raise the concern. Every number is an engineering
 * choice in docs/models/browser/concern_rules_v2.json. The Python twin is src/vigilia/forecast/concern_v2.py;
 * tests/reference_cases/concern_v2.json holds both to the same answers.
 */

export const TRENDS = Object.freeze(["rising", "steady", "easing", "unknown"]);
export const ANSWERS = Object.freeze(["bus", "exercise", "other-way", "waiting"]);
const KINDS = ["sound", "running", "sudden", "stop", "vehicle", "route"];
const CAUSE = { sound: "sound", running: "movement", sudden: "movement", vehicle: "movement", stop: "stop", route: "route" };
const SENSORS = ["sound", "movement", "location"];

export function rulesV2FromJson(json) {
  if (json?.version !== 2 || !json.trend || !json.sequence || !json.confidence) throw new Error("the concern rules are not version 2");
  return Object.freeze(json);
}

const mean = (rows) => rows.reduce((sum, r) => sum + r.load, 0) / rows.length;

export class ConcernMonitorV2 {
  /** As ConcernMonitor; `rough()` says whether the only positions there are, are too rough to use. */
  constructor({ rules, motion = null, pace = null, routeM = () => null, dark = () => false, short = null, mode = "walk", rough = () => false }) {
    Object.assign(this, { rules, motion, pace, routeM, dark, short, mode, rough });
    this.since = Object.fromEntries(KINDS.map((k) => [k, null]));
    this.lastSeen = Object.fromEntries(KINDS.map((k) => [k, null]));
    this.aside = Object.fromEntries(KINDS.map((k) => [k, -Infinity])); // explained by the person until then
    this.loud = []; // times of distress-like sounds
    this.movedFor = 0;
    this.moved = false;
    this.ranAt = -Infinity; // the last moment of an established run
    this.togetherSince = null;
    this.askSince = null;
    this.events = []; // { kind, atS } in the order the signs began
    this.present = new Set();
    this.rows = []; // { t, load, key } of the last minutes, for the trend
    this.had = new Set(); // sensors that have reported in this journey
    this.completeAt = -Infinity;
    this.trend = "unknown";
    this.turning = null; // { to, sinceS }: a change of trend that has not lasted yet
    this.conflictSince = null;
    this.readingSince = null;
    this.last = null;
    this.lastS = -Infinity;
  }

  /**
   * The person said they are okay. With a reason (ANSWERS) only the signs it explains go quiet, each for
   * its own time; without one, the signs that are there now. Others, and new ones, still count.
   */
  reset(answer = null) {
    const now = this.last?.timeS ?? 0, { rules: r } = this;
    const quiet = answer === null
      ? Object.fromEntries((this.last?.signs ?? []).map((s) => [s.kind, r.quiet_after_ok_s]))
      : r.answers[answer];
    if (!quiet) throw new Error(`unknown answer ${answer}`);
    // Standing still after a sudden stop is the same thing going on.
    if (answer === null && quiet.sudden) quiet.stop = quiet.sudden;
    for (const [kind, forS] of Object.entries(quiet)) this.aside[kind] = Math.max(this.aside[kind], now + forS);
    if (quiet.sound) this.loud = [];
    this.events = this.events.filter((e) => !(e.kind in quiet));
    this.togetherSince = null;
    this.askSince = null;
    this.rows = []; // what was explained is not "easing"
    this.trend = "unknown";
    this.turning = null;
    if (!this.last) return;
    // Until the next reading, show what is left without the signs just explained.
    const signs = this.last.signs.filter((s) => !(s.kind in quiet));
    this.last = Object.freeze({
      ...this.last, signs, ask: false, askForS: 0, causes: new Set(signs.map((s) => CAUSE[s.kind])).size,
      state: signs.length ? "monitor" : this.last.reliability === "none" ? "insufficient" : "routine",
      because: signs.length ? "one-sign" : "nothing", trend: { is: "unknown", why: "little-time" },
      sequence: { pattern: null, steps: this.events.map((e) => ({ ...e })) },
    });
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

  /** One update from the sensors, every `step_s` seconds. */
  update(timeS, experts) {
    if (this.last && timeS - this.lastS < this.rules.step_s / 2) return this.last; // an answer makes an extra update
    const body = this.motion?.update() ?? { available: false };
    const place = this.pace?.update(timeS) ?? { available: false };
    const speed = place.available ? place.speed : null;
    const reading = {
      sound: experts.sound?.available ? experts.sound.llr : null,
      body: body.available ? { still: body.still, walking: body.walking, running: body.running } : null,
      speed,
      metres: speed === null ? null : this.routeM(),
      rough: speed === null && this.rough(),
    };
    this.last = Object.freeze({ ...this.judge(timeS, reading), dark: this.dark(), short: this.short?.update(timeS) ?? null });
    return this.last;
  }

  /** The rules themselves: what one reading means, given those before it. */
  judge(timeS, { sound, body, speed, metres, rough }) {
    const { rules: r } = this, walk = this.mode === "walk";
    const stepS = Number.isFinite(this.lastS) ? Math.min(timeS - this.lastS, 60) : r.step_s;
    this.lastS = timeS;

    // The signs, as in v1
    if (sound !== null && sound >= r.sound.llr) this.loud.push(timeS);
    this.loud = this.loud.filter((t) => timeS - t <= r.sound.remember_s);
    if (speed !== null && speed >= r.stop.speed) {
      this.movedFor += stepS;
      if (this.movedFor >= r.stop.after_moving_s) this.moved = true;
    } else this.movedFor = 0;
    const runs = body === null ? null : body.running >= r.running.p;
    const lasted = {
      running: this.hold("running", runs, timeS, r.running.remember_s),
      stop: this.hold("stop", speed === null ? null : walk && this.moved && speed < r.stop.speed, timeS),
      vehicle: this.hold("vehicle", speed === null ? null : walk && speed >= r.vehicle.speed, timeS),
      route: this.hold("route", metres === null ? null : metres > r.route.metres, timeS),
    };
    if (runs && lasted.running >= r.running.for_s) this.ranAt = timeS;
    // Stopped suddenly: still within seconds of an established run, and for as long as it stays so.
    const still = speed === null && body === null ? null : !runs && (speed === null ? body.still >= r.sudden.still_p : speed < r.stop.speed);
    const after = this.since.sudden !== null || timeS - this.ranAt <= r.sudden.within_s;
    lasted.sudden = this.hold("sudden", still === null ? null : walk && still && after, timeS);

    const signs = [];
    const add = (kind, strength, forS) => {
      if (timeS >= this.aside[kind]) signs.push(Object.freeze({ kind, strength, forS: Math.floor(forS + 0.5) }));
    };
    if (this.loud.length) add("sound", this.loud.length >= r.sound.repeats ? 2 : 1, timeS - this.loud[0]);
    const suddenly = lasted.sudden >= r.sudden.for_s;
    if (walk && lasted.running >= r.running.for_s && !suddenly) add("running", 1, lasted.running);
    if (lasted.stop >= r.stop.for_s) add("stop", lasted.stop >= r.stop.strong_s ? 2 : 1, lasted.stop);
    else if (suddenly) add("sudden", 1, lasted.sudden);
    if (lasted.vehicle >= r.vehicle.for_s) add("vehicle", 1, lasted.vehicle);
    if (lasted.route >= r.route.for_s) add("route", lasted.route >= r.route.strong_s ? 2 : 1, lasted.route);

    // The order in which they began
    const present = new Set(signs.map((s) => s.kind));
    const stillStopped = suddenly && timeS >= this.aside.sudden;
    for (const s of signs) {
      if (this.present.has(s.kind) || (s.kind === "stop" && stillStopped)) continue;
      this.events.push({ kind: s.kind, atS: timeS - s.forS });
    }
    if (stillStopped) present.add("sudden"); // standing still for long is the same stop going on
    this.present = present;
    this.events = this.events.filter((e) => present.has(e.kind) || timeS - e.atS <= r.sequence.remember_s).sort((a, b) => a.atS - b.atS);
    const pattern = r.sequence.patterns.find((p) => this.follows(p, present)) ?? null;
    const patternCauses = new Set((pattern ?? []).map((k) => CAUSE[k]));
    const ordered = pattern !== null && pattern.length >= 3 && patternCauses.size >= 2;

    // Whether to ask
    const causes = new Set(signs.map((s) => CAUSE[s.kind]));
    if (causes.size >= 2) this.togetherSince ??= timeS;
    else this.togetherSince = null;
    const together = this.togetherSince !== null && timeS - this.togetherSince >= r.together_s;
    const strong = signs.some((s) => s.strength === 2);
    const ask = strong || together || ordered;
    if (ask) this.askSince ??= timeS;
    else this.askSince = null;

    const sensors = { sound: sound !== null, movement: body !== null, location: speed !== null, route: metres !== null };
    const working = SENSORS.filter((name) => sensors[name]).length;
    const all = ordered ? new Set([...causes, ...patternCauses]) : causes;
    const trend = this.follow(timeS, sensors, this.load(signs, all));
    return {
      timeS, ask, signs, sensors,
      state: ask ? "check" : signs.length ? "monitor" : working ? "routine" : "insufficient",
      because: strong ? "strong" : ordered ? "sequence" : together ? "together" : signs.length ? "one-sign" : working ? "nothing" : "no-sensors",
      causes: all.size,
      askForS: this.askSince === null ? 0 : timeS - this.askSince,
      trend,
      confidence: this.confidence(timeS, sensors, body, speed, rough),
      sequence: { pattern, steps: this.events.map((e) => ({ ...e })) },
      reliability: working === 3 ? "good" : working ? "limited" : "none", // for the saved records
      body: body === null ? null : ["still", "walking", "running"].reduce((a, b) => (body[b] > body[a] ? b : a)),
      speed, metres, mode: this.mode, soundLlr: sound,
    };
  }

  /** Whether the signs came in this order, close enough together, and the last one is still there. */
  follows(pattern, present) {
    if (!present.has(pattern.at(-1))) return false;
    let i = this.events.length - 1, lastS = null, atS = null;
    for (let p = pattern.length - 1; p >= 0; p -= 1) {
      while (i >= 0 && this.events[i].kind !== pattern[p]) i -= 1;
      if (i < 0) return false;
      atS = this.events[i].atS;
      lastS ??= atS;
      i -= 1;
    }
    return lastS - atS <= this.rules.sequence.within_s;
  }

  /** One number for how much there is: for each cause its strongest sign, and a little for how long. */
  load(signs, causes) {
    let sum = 0;
    for (const cause of ["sound", "movement", "stop", "route"]) {
      if (!causes.has(cause)) continue;
      const of = signs.filter((s) => CAUSE[s.kind] === cause);
      sum += of.length ? Math.max(...of.map((s) => s.strength + 0.5 * Math.min(s.forS / this.rules.trend.lasting_s, 1))) : 1;
    }
    return sum;
  }

  follow(timeS, sensors, load) {
    const { trend: r, step_s: stepS } = this.rules;
    const now = SENSORS.filter((name) => sensors[name]), key = now.join("+");
    for (const name of now) this.had.add(name);
    this.rows.push({ t: timeS, load, key });
    this.rows = this.rows.filter((row) => timeS - row.t < r.recent_s + r.before_s);
    if (now.length === this.had.size) this.completeAt = timeS;
    else {
      // A sensor is lost. For a moment what was known stands, except that things are easing.
      this.turning = null;
      if (timeS - this.completeAt >= r.lost_s || this.trend === "easing") this.trend = "unknown";
      return { is: this.trend, why: this.trend === "unknown" ? "lost-sensor" : null };
    }
    const alike = this.rows.filter((row) => row.key === key); // the same sensors, or nothing can be compared
    const recent = alike.filter((row) => timeS - row.t < r.recent_s), before = alike.filter((row) => timeS - row.t >= r.recent_s);
    if (!now.length || before.length < r.least_s / stepS) {
      this.turning = null;
      this.trend = "unknown";
      return { is: "unknown", why: now.length ? "little-time" : "lost-sensor" };
    }
    const change = mean(recent) - mean(before);
    const to = change >= (this.trend === "rising" ? r.hold : r.change) ? "rising" : -change >= (this.trend === "easing" ? r.hold : r.change) ? "easing" : "steady";
    if (to === this.trend) this.turning = null;
    else if (this.trend === "unknown") this.trend = to;
    else {
      if (this.turning?.to !== to) this.turning = { to, sinceS: timeS };
      if (timeS - this.turning.sinceS >= r.persist_s) {
        this.trend = to;
        this.turning = null;
      }
    }
    return { is: this.trend, why: null };
  }

  /** How far this can be trusted, with every reason: { level, why: [{ what, sensor? }] }. */
  confidence(timeS, sensors, body, speed, rough) {
    const { confidence: r, stop, vehicle, running, sudden } = this.rules, why = [];
    for (const name of SENSORS) if (!sensors[name]) why.push(name === "location" && rough ? { what: "rough" } : { what: "missing", sensor: name });
    const apart = this.mode === "walk" && body !== null && speed !== null
      && ((body.running >= running.p && speed < stop.speed) || (body.still >= sudden.still_p && speed >= r.walking_speed && speed < vehicle.speed));
    if (apart) this.conflictSince ??= timeS;
    else this.conflictSince = null;
    if (apart && timeS - this.conflictSince >= r.disagree_s) why.push({ what: "disagree" });
    if (why.length < SENSORS.length) this.readingSince ??= timeS;
    if (this.readingSince === null || timeS - this.readingSince < r.settle_s) why.push({ what: "little-time" });
    const points = why.reduce((sum, w) => sum + r.points[w.what], 0);
    return { level: points === 0 ? "high" : points === 1 ? "medium" : "low", why };
  }
}
