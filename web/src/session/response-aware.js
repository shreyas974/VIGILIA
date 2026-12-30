/**
 * Objective 2, the response-aware variant of ./decision.js. Everything in decision.js holds (nothing is sent
 * without a press or a countdown the person switched on; 112 is always their own press). Two changes, both
 * about the person's responses:
 *
 * 1. Silence and one indirect sign are not enough to offer help. With a single kind of sign (a route change, a
 *    stop, running, however long), an unanswered question is asked once more and then left. Silence has many
 *    ordinary causes (a phone in a bag), and so has one such sign. A strong distress sound, or signs of
 *    different kinds together, still lead to an offer, as before.
 * 2. One sign that lasts LASTING_S is worth one quiet question, even when the rules alone would not ask.
 * 3. An answer is remembered. After "I'm okay" or a reason ("bus"), the same signs are not asked about again
 *    for REMEMBER_S, unless a new kind of sign appears.
 *
 * Built on the development half of the made-up journeys (test/scenarios.js) and reported on the other half.
 */

import { Decision, evidence, worthAsking } from "./decision.js";

export const REMEMBER_S = 600;
export const LASTING_S = 180;
const DIRECT = (s) => s.kind === "sound" && s.strength === 2;

export class ResponseAware extends Decision {
  constructor(options = {}) {
    super(options);
    this.answered = null; // { timeS, kinds }: the signs the person last answered about
    this.seen = null; // the concern of the latest update
  }

  update(timeS, concern) {
    this.seen = concern ?? null;
    return super.update(timeS, concern);
  }

  okay(timeS) {
    const took = super.okay(timeS);
    this.answered = { timeS, kinds: new Set((this.seen?.signs ?? []).map((s) => s.kind)) };
    return took;
  }

  /** The person already answered about exactly these signs, recently. */
  covered(concern, timeS) {
    if (!this.answered || timeS - this.answered.timeS > REMEMBER_S) return false;
    const kinds = (concern?.signs ?? []).map((s) => s.kind);
    return kinds.length > 0 && kinds.every((k) => this.answered.kinds.has(k));
  }

  /** For the controller: one sign that has lasted LASTING_S may be asked about, though the rules would not. */
  alsoAsk(concern) {
    return (concern?.signs ?? []).some((s) => s.forS >= LASTING_S);
  }

  /** For the controller: ask only when decision.js would (or alsoAsk), and the person has not just answered about it. */
  worth(concern, timeS = concern?.timeS ?? 0) {
    const lasting = (concern?.signs ?? []).some((s) => s.forS >= LASTING_S);
    return (worthAsking(concern) || lasting) && !this.covered(concern, timeS);
  }

  mayOffer(concern) {
    const signs = concern?.signs ?? [];
    return !(evidence(concern) === "one" && !signs.some(DIRECT));
  }
}

/**
 * A candidate (30 Dec 2026), not used by the app: built on the development half only, and not yet scored on the
 * held-out half, which stays frozen as the historical benchmark. It changes one thing. After "I'm okay", a sign
 * that was already going on is not asked about again while it lasts (the same episode), even after REMEMBER_S.
 * A sign that stops and starts again, or a new kind of sign, is asked about as before.
 *
 * Why: on the development half, two of the 22 questions were asked about a route change or a stop that the person
 * had answered "okay" to ten minutes earlier and that never stopped. No decision changed (results/evidence).
 */
export class ResponseAwareEpisodes extends ResponseAware {
  okay(timeS) {
    const took = super.okay(timeS);
    this.answered.began = new Map((this.seen?.signs ?? []).map((s) => [s.kind, timeS - (s.forS ?? 0)]));
    return took;
  }

  covered(concern, timeS) {
    if (super.covered(concern, timeS)) return true;
    const signs = concern?.signs ?? [], began = this.answered?.began;
    if (!began || !signs.length) return false;
    // the same episode: each sign was answered about, and has been going on since before that answer
    return signs.every((s) => began.has(s.kind) && timeS - (s.forS ?? 0) <= began.get(s.kind) + 5);
  }
}
