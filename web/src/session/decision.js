/**
 * Objective 2: which of five levels VIGILIA is at, and why that one and not the next.
 *
 *   0 passive observation   1 preventive guidance (a hint)   2 check-in   3 trusted contacts   4 emergency
 *
 * What always holds, whatever the numbers below say:
 * - Silence alone never raises the level. An unanswered question leads to an offer of help only while the
 *   signs are still there; with few or easing signs it is asked once more, and then left.
 * - Nothing is sent except on the person's own press, or after a countdown they switched on beforehand,
 *   which runs only while the signs last and can be cancelled the whole time.
 * - Level 4 only shows the step of calling 112. The call is always the person's own press.
 *
 * How long to wait, and whether to wait, ask or offer help, is weighed with COSTS. All numbers here are
 * engineering choices, not measured results (docs/decisions/ADR-0005-trend-and-five-levels.md).
 * The earlier fixed table is kept in ./intervention.js, to compare with.
 */

export const LEVEL_NAMES = Object.freeze(["observe", "guidance", "check", "contacts", "emergency"]);
export const COUNTDOWN_S = 30;
export const WAIT = Object.freeze({ least: 30, usual: 60, most: 120, answersNeeded: 5 });
const LASTING_S = 180;
const SEEN_S = 120; // a request nobody has seen for this long brings the 112 step forward

/** What a wrong choice costs: when nothing is the matter, and when help is needed. */
export const COSTS = Object.freeze({
  wait: { unneeded: 0, needed: 10 }, // help comes late
  ask: { unneeded: 1, needed: 3 }, // an interruption; a little time lost
  offer: { unneeded: 4, needed: 1 }, // an alarm for nothing
});
/** How far the evidence speaks for help being needed, 0 to 1. A weight for the table above, not a chance. */
export const WEIGHTS = Object.freeze({
  none: 0, few: 0.1, one: 0.35, several: 0.5,
  rising: 0.05, lasting: 0.05, easing: -0.2, unsure: -0.1, unanswered: [0, 0.25, 0.4],
});

/** How much there is: "none", "few" (not enough to ask), "one" or "several" causes worth asking about. */
export const evidence = (c) => (!c?.signs.length && !c?.ask ? "none" : !c.ask ? "few" : c.causes > 1 ? "several" : "one");
const easing = (c) => c?.trend?.is === "easing";
const lasting = (c) => c.askForS >= LASTING_S || c.signs.some((s) => s.forS >= LASTING_S);

export function weight(concern, unanswered = 0) {
  const much = evidence(concern);
  let w = WEIGHTS[much];
  if (much === "one" || much === "several") {
    if (easing(concern)) w += WEIGHTS.easing;
    if (much === "several" && concern.trend.is === "rising") w += WEIGHTS.rising;
    if (much === "several" && lasting(concern)) w += WEIGHTS.lasting;
    if (concern.confidence.level === "low") w += WEIGHTS.unsure;
    w += WEIGHTS.unanswered[Math.min(unanswered, 2)]; // silence counts only together with signs
  }
  return Math.min(1, Math.max(0, w));
}

/** The cheapest of "wait", "ask" and "offer"; the quieter one when two cost the same. */
export function choose(concern, unanswered = 0) {
  const w = weight(concern, unanswered);
  const cost = ({ unneeded, needed }) => (1 - w) * unneeded + w * needed;
  return Object.keys(COSTS).reduce((best, name) => (cost(COSTS[name]) < cost(COSTS[best]) - 1e-9 ? name : best), "wait");
}
/** Whether to put the question now. The rules must allow it (`ask`) and it must be worth an interruption. */
export const worthAsking = (concern) => Boolean(concern?.ask) && choose(concern) !== "wait";

/** Seconds to wait for an answer. `usual` is the person's own usual wait, or null. */
export function waitFor(concern, usual = null) {
  const base = usual ?? WAIT.usual;
  const urgent = evidence(concern) === "several" && (concern.trend.is === "rising" || lasting(concern) || concern.because === "strong" || concern.because === "sequence");
  const factor = !concern?.ask || easing(concern) ? 2 : urgent ? 0.5 : 1;
  return Math.min(WAIT.most, Math.max(WAIT.least, Math.round(base * factor)));
}

export class Decision {
  /** `countdown`: automatic help requests are switched on, with an accepted contact; `usual`: see waitFor. */
  constructor({ countdown = false, usual = null } = {}) {
    Object.assign(this, { countdown, usual });
    this.level = 0;
    this.because = "nothing";
    this.askedAt = null; // the question now on the screen
    this.firstAskedAt = null;
    this.repeated = false;
    this.endsAt = null; // when the countdown runs out
    this.cancelled = false;
    this.open = false; // the person opened the help options without sending yet
    this.requested = false;
    this.confirmed = false; // the person chose the step of calling 112
    this.help = "offered"; // offered, sending, sent, seen, failed
    this.sentAt = null;
    this.hinting = false;
    this.history = [{ timeS: 0, state: 0, because: "start" }];
  }

  go(level, timeS, because) {
    if (level !== this.level || because !== this.because) this.history.push({ timeS, state: level, because });
    this.level = level;
    this.because = because;
  }

  settle() {
    this.askedAt = this.firstAskedAt = this.endsAt = null;
    this.repeated = this.cancelled = false;
  }

  /** The question is on the screen. */
  asked(timeS) {
    if (this.requested || this.open) return;
    this.settle();
    this.askedAt = this.firstAskedAt = timeS;
    this.go(2, timeS, "asked");
  }

  /** The person is okay, or took a request back. Returns the seconds an answer took, or null. */
  okay(timeS) {
    const took = this.firstAskedAt === null ? null : timeS - this.firstAskedAt;
    this.settle();
    this.open = this.requested = this.confirmed = false;
    this.help = "offered";
    this.go(0, timeS, "okay");
    return took;
  }

  /** "Someone is following me": the help options are open. Nothing is sent until the person presses. */
  options(timeS) {
    if (this.requested) return;
    this.settle();
    this.open = true;
    this.go(3, timeS, "options");
  }

  /** The person asked their contacts for help. */
  request(timeS, because = "own-request") {
    this.settle();
    this.open = false;
    this.requested = true;
    this.help = "sending";
    this.sentAt = timeS;
    this.go(3, timeS, because);
  }

  /** The person chose the 112 step. */
  confirm(timeS) {
    this.confirmed = true;
    this.go(4, timeS, "confirmed");
  }

  /** The help options were closed without a request. */
  close(timeS) {
    if (this.requested) return;
    this.settle();
    this.open = this.confirmed = false;
    this.go(0, timeS, "closed");
  }

  /** What is known about the request: "sending", "sent", "seen" or "failed". */
  delivery(state, timeS) {
    if (state === "sent" && this.help !== "sent") this.sentAt = timeS;
    this.help = state;
  }

  cancelCountdown() {
    this.endsAt = null;
    this.cancelled = true;
  }

  /** The latest moment to answer, or null while nothing is asked. */
  answerBy(concern) {
    return this.askedAt === null || this.level !== 2 ? null : this.askedAt + waitFor(concern, this.usual);
  }

  /**
   * One update. `send`, `repeat` and `lapsed` are each true once: send the request the person allowed;
   * put the question a second time; stop asking and go back to observing.
   */
  update(timeS, concern) {
    const out = { send: false, repeat: false, lapsed: false };
    if (this.requested) {
      const unseen = this.help === "sent" && timeS - this.sentAt >= SEEN_S;
      if (this.confirmed) this.go(4, timeS, "confirmed");
      else if (this.help === "failed") this.go(4, timeS, "not-sent");
      else if (unseen) this.go(4, timeS, "not-seen");
      else if (this.level !== 3) this.go(3, timeS, "own-request");
    } else if (this.confirmed) this.go(4, timeS, "confirmed");
    else if (this.open) this.go(3, timeS, "options");
    else if (this.askedAt !== null) this.waiting(timeS, concern, out);
    else if (this.hinting) this.go(1, timeS, "hint");
    else this.go(0, timeS, this.idle(concern));
    return {
      ...out, level: this.level, name: LEVEL_NAMES[this.level],
      countdownS: this.endsAt === null ? null : Math.max(0, Math.ceil(this.endsAt - timeS)),
    };
  }

  idle(concern) {
    if (concern?.ask) return worthAsking(concern) ? "asked-before" : "unsure";
    if (concern?.signs.length) return "one-sign";
    return ["okay", "lapsed", "closed"].includes(this.because) ? this.because : "nothing";
  }

  /** The question is there and has not been answered. */
  waiting(timeS, concern, out) {
    const there = concern?.ask === true;
    if (this.level === 3) {
      if (!there) {
        this.endsAt = null; // the signs went away: nothing more is due, the question stays a while
        this.askedAt = timeS;
        this.repeated = true;
        this.go(2, timeS, "signs-gone");
      } else if (this.countdown && !this.cancelled) {
        this.endsAt ??= timeS + COUNTDOWN_S;
        if (timeS >= this.endsAt) {
          out.send = true;
          this.request(timeS, "countdown");
        }
      }
      return;
    }
    if (timeS - this.askedAt < waitFor(concern, this.usual)) return;
    if (there && !easing(concern) && this.mayOffer(concern) && choose(concern, this.repeated ? 2 : 1) === "offer") {
      this.go(3, timeS, "no-answer");
      if (this.countdown && !this.cancelled) this.endsAt = timeS + COUNTDOWN_S;
    } else if (!this.repeated) {
      this.repeated = true;
      this.askedAt = timeS;
      out.repeat = true;
      this.go(2, timeS, "asked-again");
    } else {
      this.settle();
      out.lapsed = true;
      this.go(0, timeS, "lapsed");
    }
  }

  /** Whether an unanswered question may turn into an offer of help. Always here; see ./response-aware.js. */
  mayOffer() {
    return true;
  }

  /** What this moment rests on, for the page to put into words. */
  explain(concern) {
    return {
      level: this.level, because: this.because, evidence: evidence(concern),
      lastedS: concern ? Math.max(concern.askForS, ...concern.signs.map((s) => s.forS), 0) : 0,
      confidence: concern?.confidence ?? null,
      waitS: this.level === 2 ? waitFor(concern, this.usual) : null,
      willOffer: this.level === 2 && Boolean(concern?.ask) && !easing(concern),
      repeated: this.repeated, countdown: this.countdown,
    };
  }
}

const KEY = "vigiliaReplyTimes", KEPT = 20, LONGEST_S = 300;
/** How long this person usually takes to answer. In this browser only; Settings can delete it. */
export const replyTimes = {
  read(storage = globalThis.localStorage) {
    try {
      const kept = JSON.parse(storage.getItem(KEY));
      return Array.isArray(kept) ? kept.filter((s) => Number.isFinite(s) && s >= 0) : [];
    } catch {
      return [];
    }
  },
  add(seconds, storage = globalThis.localStorage) {
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > LONGEST_S) return;
    try {
      storage.setItem(KEY, JSON.stringify([...this.read(storage), Math.round(seconds)].slice(-KEPT)));
    } catch {
      /* storage blocked: the fixed wait is used */
    }
  },
  clear(storage = globalThis.localStorage) {
    try {
      storage.removeItem(KEY);
    } catch {
      /* storage blocked */
    }
  },
  /** Twice the usual (middle) reply time, or null before there are enough answers. */
  wait(storage = globalThis.localStorage) {
    const kept = this.read(storage).sort((a, b) => a - b);
    if (kept.length < WAIT.answersNeeded) return null;
    const half = kept.length >> 1, middle = kept.length % 2 ? kept[half] : (kept[half - 1] + kept[half]) / 2;
    return Math.min(WAIT.most, Math.max(WAIT.least, Math.round(2 * middle)));
  },
};
