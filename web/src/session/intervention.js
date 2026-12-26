/**
 * Objective 2: the five states VIGILIA can be in and why. A fixed table with no model in it, so every
 * step can be explained and tested. It reads the concern (../forecast/concern.js), what the person did,
 * and what is known about a help request; it carries nothing out itself.
 *
 *   0 routine   1 monitor   2 check-in   3 assistance recommended   4 assistance requested
 *
 * - Only the person's own request leads to 4, or a countdown they switched on beforehand, which runs
 *   only while the signs last and can be cancelled the whole time.
 * - Silence alone recommends nothing: 3 needs an unanswered question and signs that are still there.
 * - Nothing here calls 112.
 */

export const STEPS = Object.freeze(["routine", "monitor", "check", "recommended", "requested"]);
export const ANSWER_WAIT_S = 60; // an unanswered question becomes a recommendation after this
export const COUNTDOWN_S = 30;

export class Intervention {
  /** `countdown`: the person switched automatic help requests on, and has an accepted contact. */
  constructor({ countdown = false } = {}) {
    this.countdown = countdown;
    this.state = 0;
    this.askedAt = null;
    this.endsAt = null; // when the countdown runs out
    this.cancelled = false;
    this.requested = false;
    this.history = [{ timeS: 0, state: 0, because: "start" }];
  }

  go(state, timeS, because) {
    if (state !== this.state) this.history.push({ timeS, state, because });
    this.state = state;
  }

  /** The question is on the screen. */
  asked(timeS) {
    if (this.requested) return;
    this.askedAt = timeS;
    this.cancelled = false;
    this.go(2, timeS, "asked");
  }

  /** The person answered that they are okay, or cancelled or resolved a request. */
  okay(timeS) {
    this.askedAt = null;
    this.endsAt = null;
    this.requested = false;
    this.go(0, timeS, "okay");
  }

  /** The person asked for help themself. */
  help(timeS) {
    this.endsAt = null;
    this.askedAt = null;
    this.requested = true;
    this.go(4, timeS, "help");
  }

  /** Stop the countdown but keep the recommendation on the screen. */
  cancelCountdown() {
    this.endsAt = null;
    this.cancelled = true;
  }

  /**
   * One update. Returns { state, name, countdownS, send }: `send` is true once, when a countdown the
   * person allowed has run out and the signs are still there.
   */
  update(timeS, concern) {
    let send = false;
    if (!this.requested) {
      const there = concern?.ask === true;
      if (this.askedAt !== null) {
        if (timeS - this.askedAt >= ANSWER_WAIT_S && there) this.go(3, timeS, "no-answer");
        if (this.state === 3) {
          if (!there) {
            this.endsAt = null; // the signs went away: nothing more is due, the question stays
            this.go(2, timeS, "signs-gone");
          } else if (this.countdown && !this.cancelled) {
            this.endsAt ??= timeS + COUNTDOWN_S;
            if (timeS >= this.endsAt) {
              send = true;
              this.endsAt = null;
              this.requested = true;
              this.go(4, timeS, "countdown");
            }
          }
        }
      } else this.go(concern?.signs?.length ? 1 : 0, timeS, concern?.signs?.length ? "sign" : "nothing");
    }
    return {
      state: this.state, name: STEPS[this.state], send,
      countdownS: this.endsAt === null ? null : Math.max(0, Math.ceil(this.endsAt - timeS)),
    };
  }
}
