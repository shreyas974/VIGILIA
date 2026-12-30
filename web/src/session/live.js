/**
 * A live journey: sound, movement and position, read on this device and put together every UPDATE_S
 * seconds. The page calls `step()` and draws what comes back.
 *
 * - The concern (../forecast/concern-v2.js) is the only thing that decides when to ask "Are you okay?". The
 *   engine and its guard keep the rules about alerts; an alert of their own is recorded, never sent.
 * - No audio is recorded, kept or sent: the worker turns each 0.96 s of sound into one number, and only
 *   the highest of each update is used. Movement and positions stay in the page; a position reaches
 *   contacts only when the person approves sharing after asking for help.
 * - Every sensor is optional, but at least one must work. One that is missing is named, lowers the
 *   confidence, and is never read as "all is well".
 * - `corridor` is a route the person usually takes or one planned for this journey. The route expert and
 *   the forecast of leaving it were learned on usual routes only, so for a planned route VIGILIA just
 *   measures the distance.
 * - A fall is not recognised: there was no data to learn it from.
 */

import { sunAt } from "../environment/sun.js";
import { ConcernMonitorV2 } from "../forecast/concern-v2.js";
import { MotionSensor } from "../forecast/movement.js";
import { PaceTracker } from "../forecast/pace.js";
import { ShortForecast } from "../forecast/short.js";
import { USABLE_M, distanceM } from "../nearby.js";
import { SessionController, UPDATE_S } from "./controller.js";
import { worthAsking } from "./decision.js";
import { RouteTracker, distanceToLine, routeLength } from "./route.js";
import { LocationSensor, SoundSensor, microphoneErrorMessage } from "./sensors.js";

/** A live session ends by itself after this long (a forgotten tab should not listen all day). */
export const LIVE_MAX_S = 3 * 3600;
const FIRST_FIX_MS = 6000;
const DARK_BELOW = -6; // degrees: the end of civil twilight
const EVENT_KINDS = new Set([
  "start", "check", "reply_ok", "reply_help", "sos", "alert", "location_approved",
  "location_declined", "emergency_confirmed", "dialler_opened", "end",
]);

export class LiveSession {
  /**
   * `rules` are the concern rules; `movementModel`, `shortModel` and `routeModel` may be null to go
   * without them. `corridor` is { id, name, points, planned? } or null; `mode` "walk" or "ride";
   * `listen` whether to use the microphone; `motion` a promise of whether the person allows the motion
   * sensor (MotionSensor.ask, called straight from their tap); `onFix` gets each usable position.
   */
  constructor({
    config, rules, routeModel = null, movementModel = null, shortModel = null, corridor = null, mode = "walk",
    contacts = [], listen = true, motion = null, onFix = () => {}, policy = () => null,
  }) {
    // `policy()`: the page's decision object (../session/response-aware.js), asked whether a question is worth it.
    Object.assign(this, { config, rules, routeModel, movementModel, shortModel, corridor, mode, contacts, listen, onFix, policy });
    this.live = true;
    this.motionAllowed = motion;
    this.timeS = 0;
    this.events = [{ time_s: 0, kind: "start" }];
    this.path = []; // this journey's positions, for the map and "remember this route"
    this.keptFix = null; // the last position added to the path
    this.lastFix = null; // the newest position good enough to use (within USABLE_M)
    this.rough = null; // the newest position that was too rough (a laptop's network guess)
    this.offRouteM = null;
    this.notes = [];
    this.route = null;
  }

  /** Start the sensors, then the engine. Fails when none of them works. */
  async start() {
    this.t0 = performance.now();
    const clock = () => (performance.now() - this.t0) / 1000;
    const { corridor } = this, usual = corridor && !corridor.planned;
    const toRoute = (lat, lon) => distanceToLine(lat, lon, corridor.points);
    const tracker = usual && this.routeModel ? new RouteTracker(this.routeModel, corridor) : null;
    const pace = new PaceTracker();
    const short = this.shortModel && new ShortForecast(this.shortModel, usual ? toRoute : null);
    let refused = null;
    if (this.listen) {
      this.sound = new SoundSensor(clock);
      try {
        await this.sound.start();
      } catch (error) {
        refused = error;
        this.sound.stop();
        this.sound = null;
        this.notes.push(`Sound is off. ${microphoneErrorMessage(error)}`);
      }
    } else this.notes.push("Sound is off for this journey, as you chose.");
    this.location = new LocationSensor(clock, (fix) => {
      if (fix.accuracy > USABLE_M) {
        this.rough = fix; // never drawn, tracked or shared: it could be kilometres off
        return;
      }
      this.rough = null;
      this.lastFix = fix;
      // A position closer to the last kept one than their GPS errors is wobble: keeping it would add metres a phone
      // lying still never walked.
      const kept = this.keptFix;
      if (!kept || distanceM(kept.lat, kept.lon, fix.lat, fix.lon) > Math.max(kept.accuracy, fix.accuracy)) {
        this.path.push([fix.lat, fix.lon]);
        this.keptFix = fix;
      }
      if (corridor) this.offRouteM = toRoute(fix.lat, fix.lon);
      tracker?.addFix(fix.timeS, fix.lat, fix.lon);
      pace.add(fix);
      short?.add(fix);
      this.onFix(fix);
    });
    const moving = this.startMotion();
    try {
      // Permission is answered at once; a first position indoors can take long, and may come later.
      await Promise.race([this.location.start(), new Promise((resolve) => setTimeout(resolve, FIRST_FIX_MS))]);
    } catch (error) {
      this.location.stop();
      this.location = null;
      this.notes.push(`Location is off (${error.message}), so stops and your route are not followed and your place cannot be shared.`);
    }
    this.motion = await moving;
    if (!this.sound && !this.location && !this.motion) {
      throw refused ?? new Error("No sensor is available, so VIGILIA has nothing to go on. Allow the microphone or your location, then try again.");
    }
    if (tracker && this.location) this.route = { tracker, update: (t) => tracker.update(t) };
    const experts = {};
    if (this.sound) experts.sound = this.sound;
    if (this.route) experts.route = this.route;
    this.controller = new SessionController({
      config: { ...this.config, experts: this.config.experts.filter((name) => experts[name]) },
      experts,
      forecast: new ConcernMonitorV2({
        rules: this.rules,
        motion: this.motion,
        pace: this.location && pace,
        routeM: () => this.offRouteM,
        dark: () => sunAt(new Date()).altitude < DARK_BELOW,
        short: this.location && short,
        mode: this.mode,
        rough: () => Boolean(this.location) && Boolean(this.rough ?? this.lastFix),
      }),
      worth: (c) => this.policy()?.worth?.(c) ?? worthAsking(c),
      alsoAsk: (c) => this.policy()?.alsoAsk?.(c) ?? false,
      place: () => 1, // no Indian data supports a forecast by place
      contacts: () => this.contacts,
      onDecision: (d) => this.note(d),
    });
    this.clock = clock;
    try {
      this.wakeLock = await navigator.wakeLock?.request("screen"); // keep the screen on while walking
    } catch {
      /* not allowed or not supported: the session still runs while the page is open */
    }
  }

  /** The motion sensor, or null where there is none or the person said no. */
  async startMotion() {
    if (!this.movementModel || !(await this.motionAllowed)) return null;
    const sensor = new MotionSensor(this.movementModel);
    if (await sensor.start()) return sensor;
    sensor.stop();
    this.notes.push("This device has no motion sensor, so walking and running are not recognised.");
    return null;
  }

  note(decision) {
    for (const a of decision.actions) {
      if (decision.update.sessionEnd !== null) continue;
      if (a.kind === "send_check") this.events.push({ time_s: decision.timeS, kind: "check" });
      if (a.kind === "alert_contacts" && a.recipients.length) this.events.push({ time_s: decision.timeS, kind: "alert" });
    }
  }

  /** Decide on everything heard and seen since the last update (real time). */
  step() {
    this.timeS = Math.max(this.timeS + 0.001, this.clock());
    return this.controller.update(this.timeS);
  }

  /** `because`: why the person is okay (ANSWERS in concern-v2.js), or null. It stays on this device. */
  reply(answer, because = null) {
    this.timeS = Math.max(this.timeS, this.clock());
    this.events.push({ time_s: this.timeS, kind: answer === "ok" ? "reply_ok" : "reply_help" });
    return this.controller.reply(this.timeS, answer, because);
  }

  sos() {
    this.timeS = Math.max(this.timeS, this.clock());
    this.events.push({ time_s: this.timeS, kind: "sos" });
    return this.controller.sos(this.timeS);
  }

  confirm() {
    this.timeS = Math.max(this.timeS, this.clock());
    this.events.push({ time_s: this.timeS, kind: "emergency_confirmed" });
    return this.controller.confirm(this.timeS);
  }

  record(kind) {
    if (!EVENT_KINDS.has(kind)) throw new Error(`unknown event ${kind}`);
    this.events.push({ time_s: Math.max(this.timeS, this.clock()), kind });
  }

  end() {
    this.timeS = Math.max(this.timeS, this.clock());
    this.events.push({ time_s: this.timeS, kind: "end" });
    const decision = this.controller.end(this.timeS + 0.001);
    this.stop();
    return decision;
  }

  /** Release the microphone, location and screen. */
  stop() {
    this.sound?.stop();
    this.location?.stop();
    this.motion?.stop();
    this.wakeLock?.release?.().catch(() => {});
  }

  /** The decision that sent the most recent check, for "Why this check-in?". */
  lastCheck() {
    return [...this.controller.decisions].reverse().find((d) => d.actions.some((a) => a.kind === "send_check")) ?? null;
  }

  /** Length of this journey in metres. */
  walkedM() {
    return this.path.length > 1 ? routeLength(this.path) : 0;
  }
}

export { UPDATE_S };
