/**
 * Level 1: one quiet, useful hint, at most now and then. A hint is not a sign and raises nothing.
 *
 * - An unlit street: only where the map says "not lit", after dark. Where the map does not know, which is
 *   almost everywhere, nothing is said. Nothing is ever called safe or dangerous.
 * - One sign that lasts: the way back to the route, or the nearest place mapped as open 24 hours.
 */

export const LIMITS = Object.freeze({ gapS: 600, sameS: 1800, most: 4, shownS: 60, precise: 25, lookS: 15 });

export class Hints {
  /**
   * `lighting(lat, lon)` gives { lit: "yes" | "no" | "unknown", toLitM: metres or null } or null;
   * `openPlace(lat, lon)` gives { name, kind, metres, lat, lon } or null.
   */
  constructor({ lighting = () => null, openPlace = () => null } = {}) {
    Object.assign(this, { lighting, openPlace });
    this.now = null; // the hint on the screen: { kind, timeS, ... }
    this.given = [];
    this.unlit = 0; // how often in a row the street was mapped as not lit
    this.lookedS = -Infinity;
  }

  may(kind, timeS) {
    if (this.given.length >= LIMITS.most) return false;
    if (this.given.some((g) => timeS - g.timeS < LIMITS.gapS)) return false;
    return !this.given.some((g) => g.kind === kind && timeS - g.timeS < LIMITS.sameS);
  }

  give(hint, timeS) {
    this.now = Object.freeze({ ...hint, timeS });
    this.given.push(this.now);
  }

  dismiss() {
    this.now = null;
  }

  /** `busy` while VIGILIA is asking or help is being sought: no hint then. Returns the hint or null. */
  update({ timeS, fix, dark, concern, busy }) {
    if (busy || (this.now && timeS - this.now.timeS >= LIMITS.shownS)) this.now = null;
    if (busy || this.now || !fix || timeS - this.lookedS < LIMITS.lookS) return this.now;
    this.lookedS = timeS;
    if (dark && fix.accuracy <= LIMITS.precise && this.may("unlit", timeS)) {
      const street = this.lighting(fix.lat, fix.lon);
      this.unlit = street?.lit === "no" ? this.unlit + 1 : 0; // twice in a row: not a street just crossed
      if (this.unlit >= 2) this.give({ kind: "unlit", metres: street.toLitM }, timeS);
    } else this.unlit = 0;
    const sign = concern?.state === "monitor" ? concern.signs[0] : null;
    if (!this.now && sign) {
      if (concern.signs.some((s) => s.kind === "route")) {
        if (this.may("route", timeS)) this.give({ kind: "route" }, timeS);
      } else if (this.may("place", timeS)) {
        const place = this.openPlace(fix.lat, fix.lon);
        if (place) this.give({ kind: "place", place }, timeS);
      }
    }
    return this.now;
  }
}
