/**
 * Pace from positions: how far the person moved in 15 seconds. As in `vigilia.forecast.walks`,
 * positions are joined by straight lines and the pace is taken at the newest one. Positions stay in
 * the page.
 */

const LAG_S = 15;
const MAX_GAP_S = 60; // an older position says nothing about now
const PRECISE_M = 50; // a rougher position jumps more than a person walks
const M_PER_DEG = 111195;

export class PaceTracker {
  constructor() {
    this.fixes = []; // [seconds, north, east] in metres from the first position
    this.origin = null;
  }

  add({ timeS, lat, lon, accuracy }) {
    if (accuracy > PRECISE_M || (this.fixes.length && timeS <= this.fixes.at(-1)[0])) return;
    this.origin ??= [lat, lon, Math.cos((lat * Math.PI) / 180)];
    const [lat0, lon0, narrow] = this.origin;
    if (this.fixes.length && timeS - this.fixes.at(-1)[0] > MAX_GAP_S) this.fixes = [];
    this.fixes.push([timeS, (lat - lat0) * M_PER_DEG, (lon - lon0) * M_PER_DEG * narrow]);
    while (this.fixes.length > 2 && this.fixes[1][0] < timeS - LAG_S) this.fixes.shift();
  }

  /** { available, speed } in metres per second. */
  update(timeS) {
    const last = this.fixes.at(-1);
    const past = last && last[0] - LAG_S;
    if (!last || timeS - last[0] > MAX_GAP_S || this.fixes[0][0] > past) return { available: false, speed: 0 };
    const next = this.fixes.findIndex((f) => f[0] >= past);
    const b = this.fixes[next];
    const a = this.fixes[Math.max(next - 1, 0)];
    const share = b[0] > a[0] ? (past - a[0]) / (b[0] - a[0]) : 0;
    const north = a[1] + (b[1] - a[1]) * share;
    const east = a[2] + (b[2] - a[2]) * share;
    return { available: true, speed: Math.hypot(last[1] - north, last[2] - east) / LAG_S };
  }
}
