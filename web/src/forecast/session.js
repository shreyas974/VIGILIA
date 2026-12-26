/**
 * The early forecast during a walk: collects the five signals at every update and asks the model
 * (./model.js) what the next minutes look like. It has no page of its own and needs no network.
 */

import { Forecast } from "./model.js";

const STEP_S = 5;
const LONGEST_PAUSE = 60; // updates: five minutes with no reading empties every memory

export class EarlyForecast {
  /**
   * `motion` and `pace` are the sensors (./movement.js, ./pace.js) or null when they are off;
   * `dark()` says whether the sun is down.
   */
  constructor({ model, motion = null, pace = null, dark = () => false }) {
    this.model = model;
    this.motion = motion;
    this.pace = pace;
    this.dark = dark;
    this.forecast = new Forecast(model);
    this.last = null;
    this.lastS = 0;
  }

  /** The person said they are okay: what was noticed before no longer counts. */
  reset() {
    this.forecast.reset();
    this.last = null;
  }

  /** One engine update. `experts` are the engine's readings of sound and route. */
  update(timeS, experts) {
    // An answer or a call for help makes an extra update between two regular ones.
    if (this.last && timeS - this.lastS < STEP_S / 2) return this.last;
    const missed = Math.min(Math.round((timeS - this.lastS) / STEP_S) - 1, LONGEST_PAUSE);
    this.lastS = timeS;
    const quiet = { sound: 0, running: 0, speed: null, route: null };
    for (let i = 0; i < missed; i++) this.forecast.update(quiet); // the page was paused
    const body = this.motion?.update() ?? { available: false };
    const place = this.pace?.update(timeS) ?? { available: false };
    const dark = this.dark();
    const ahead = this.forecast.update({
      sound: experts.sound?.available ? experts.sound.llr : null,
      running: body.available ? body.running : null,
      speed: place.available ? place.speed : null,
      route: experts.route?.available ? experts.route.llr : null,
    }, dark);
    this.last = ahead && Object.freeze({
      ...ahead,
      dark,
      body: body.available ? ["still", "walking", "running"].reduce((a, b) => (body[b] > body[a] ? b : a)) : null,
      speed: place.available ? place.speed : null,
    });
    return this.last;
  }
}
