/**
 * Objective 2 baseline: a conventional fixed-threshold system, kept only to compare with (not used by the
 * pages). It asks whenever a rule threshold is crossed (concern.ask), and offers help at once when two or more
 * kinds of sign are present together, whatever the person did or how long they took. No timer, no second
 * question, no memory of answers. The same guarantees as decision.js: nothing is sent without a press or a
 * countdown the person switched on, and 112 is the person's own press.
 */

import { COUNTDOWN_S, Decision } from "./decision.js";

export const fixedWorth = (concern) => Boolean(concern?.ask);

export class FixedThreshold extends Decision {
  waiting(timeS, concern, out) {
    if (this.level === 3) return super.waiting(timeS, concern, out); // the countdown, exactly as decision.js
    if (concern?.ask && concern.causes >= 2) {
      this.go(3, timeS, "threshold");
      if (this.countdown && !this.cancelled) this.endsAt = timeS + COUNTDOWN_S;
    }
  }
}
