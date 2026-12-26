/**
 * A live session: VIGILIA's frozen sound expert (v1, the tested one) listens through the
 * microphone in a worker, and, when the person picks a usual route, the route expert follows their
 * GPS. Both feed the decision engine and safety guard in real time: the page calls
 * `step()` every UPDATE_S seconds. Switched back on by the team on 12 Dec 2026.
 *
 * Beside the engine runs the early forecast (../forecast, v2, exploratory): sound, movement, pace,
 * route and darkness, read over time. It decides when to ask "Are you okay?" and nothing else.
 *
 * - No audio is recorded, kept or sent: the worker turns each 0.96 s of sound into one number, and
 *   only the highest number of each 5-second update reaches the engine.
 * - Positions and movement stay in the page. Positions reach contacts only when the person approves
 *   sharing after asking for help.
 * - The engine is told only about the experts this walk has. A sensor that stops on the way still
 *   widens its interval (P6), but one that was never there is not a reason to ask.
 * - A fall is not recognised: there was no data to learn it from.
 */

import { sunAt } from "../environment/sun.js";
import { MotionSensor } from "../forecast/movement.js";
import { PaceTracker } from "../forecast/pace.js";
import { EarlyForecast } from "../forecast/session.js";
import { USABLE_M } from "../nearby.js";
import { SessionController, UPDATE_S } from "./controller.js";
import { RouteTracker, routeLength } from "./route.js";
import { LocationSensor, SoundSensor } from "./sensors.js";

/** A live session ends by itself after this long (a forgotten tab should not listen all day). */
export const LIVE_MAX_S = 3 * 3600;
const DARK_BELOW = -6; // degrees: the end of civil twilight, as in the measured effect
const EVENT_KINDS = new Set([
  "start", "check", "reply_ok", "reply_help", "sos", "alert", "location_approved",
  "location_declined", "emergency_confirmed", "dialler_opened", "end",
]);

export class LiveSession {
  /**
   * `corridor` is a usual route from corridorStore ({ id, name, points }) or null (route evidence
   * off); `forecastModel` the early forecast's settings, or null to go without; `motion` a promise of
   * whether the person allows the motion sensor (MotionSensor.ask, called straight from their tap);
   * `onFix` is called with each position, for the page's map.
   */
  constructor({ config, routeModel = null, corridor = null, contacts = [], forecastModel = null, motion = null, onFix = () => {} }) {
    this.live = true;
    this.config = config;
    this.forecastModel = forecastModel;
    this.motionAllowed = motion;
    this.contacts = contacts;
    this.corridor = corridor && routeModel ? corridor : null;
    this.routeModel = routeModel;
    this.onFix = onFix;
    this.timeS = 0;
    this.events = [{ time_s: 0, kind: "start" }];
    this.inputs = { sound: true, route: Boolean(this.corridor) };
    this.path = []; // this walk's positions, for the map and "remember this route"
    this.lastFix = null; // the newest position good enough to use (within USABLE_M)
    this.rough = null; // the newest position that was too rough (a laptop's network guess)
    this.notes = [];
    this.route = null;
  }

  /** Ask for the microphone (required) and location (optional), then start the engine. */
  async start() {
    this.t0 = performance.now();
    const clock = () => (performance.now() - this.t0) / 1000;
    this.sound = new SoundSensor(clock);
    await this.sound.start(); // throws if the microphone is refused or the model cannot load
    const tracker = this.corridor ? new RouteTracker(this.routeModel, this.corridor) : null;
    const pace = new PaceTracker();
    this.location = new LocationSensor(clock, (fix) => {
      if (fix.accuracy > USABLE_M) {
        this.rough = fix; // never drawn, tracked or shared: it could be kilometres off
        return;
      }
      this.rough = null;
      this.lastFix = fix;
      this.path.push([fix.lat, fix.lon]);
      tracker?.addFix(fix.timeS, fix.lat, fix.lon);
      pace.add(fix);
      this.onFix(fix);
    });
    const moving = this.startMotion();
    try {
      await this.location.start();
    } catch (error) {
      this.location = null;
      this.notes.push(`Location is off (${error.message}), so there is no route evidence and your location cannot be shared.`);
    }
    if (tracker && this.location) {
      this.route = { tracker, lengthM: routeLength(this.corridor.points), update: (t) => tracker.update(t) };
    } else if (this.corridor) {
      this.notes.push("Your usual route needs location, so route evidence is off for this session.");
    }
    const experts = { sound: this.sound };
    if (this.route) experts.route = this.route;
    this.motion = await moving;
    this.controller = new SessionController({
      config: { ...this.config, experts: this.config.experts.filter((name) => experts[name]) },
      experts,
      forecast: this.forecastModel && new EarlyForecast({
        model: this.forecastModel,
        motion: this.motion,
        pace: this.location && pace,
        dark: () => sunAt(new Date()).altitude < DARK_BELOW,
      }),
      place: () => 1, // no Indian data supports a place forecast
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
    if (!this.forecastModel || !(await this.motionAllowed)) return null;
    const sensor = new MotionSensor(this.forecastModel.movement);
    if (await sensor.start()) return sensor;
    sensor.stop();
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

  reply(answer) {
    this.timeS = Math.max(this.timeS, this.clock());
    this.events.push({ time_s: this.timeS, kind: answer === "ok" ? "reply_ok" : "reply_help" });
    return this.controller.reply(this.timeS, answer);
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

  /** Length of this walk in metres. */
  walkedM() {
    return this.path.length > 1 ? routeLength(this.path) : 0;
  }
}

export { UPDATE_S };
