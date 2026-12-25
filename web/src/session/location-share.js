/**
 * Sharing the person's location after they ask for help, at the page's boundary with the backend.
 * One instance per live session; the page ends it when the session ends.
 *
 * - Only a Share press shares, and only with the explicit help request it was pressed for: when
 *   that request is still being sent, its outcome is awaited first. A request that reached nobody,
 *   failed, or was superseded by a newer press shares nothing.
 * - Nothing is sent once the person stopped sharing, declined, or ended the session meanwhile.
 * - While shared, the location stays pinned to the alert approved for sharing; a later help
 *   request never moves it to other recipients.
 * - Stopping clears that alert's location; a write still on its way when sharing stopped is
 *   cleared again once it lands. What could not be cleared (no connection) is kept in `uncleared`
 *   for `retryClear`. Closing the page can only try to clear it (see shared-alerts.js).
 * - A position that could not be sent is tried again soon, whether or not the person moves.
 * - Once no contact can see it any more (each marked the request as seen, or left), sharing is
 *   over and `unseen` says so, until the person asks for help again.
 */

const MOVED_M = 20; // a new position is sent only after moving this far
const EVERY_MS = 60_000; // and at most this often
const AGAIN_MS = 10_000; // after a position could not be sent
const TRAIL = 30; // positions kept in the shared moving trail

export class LocationSharing {
  /** `share({ alertId, lat, lon, accuracy, trail })` and `stop({ alertId })` call the backend. */
  constructor({ share, stop, now = Date.now }) {
    this.share = share;
    this.stop = stop;
    this.now = now;
    this.pending = null; // the newest Share press, waiting for its help request's outcome
    this.approval = null; // { alertId, at, lat, lon, trail, arrived } while sharing is approved
    this.uncleared = new Set(); // alerts whose last position could not be removed yet
    this.unseen = false; // sharing ended because no contact can see it any more
    this.ended = false;
  }

  /** The alert the location is shared with, or null. */
  get alertId() {
    return this.approval?.alertId ?? null;
  }

  /** Whether the contacts have the newest position that was sent to them. */
  get arrived() {
    return Boolean(this.approval?.arrived);
  }

  /**
   * The person pressed Share for the help request `ticket` (a promise of HelpDelivery's
   * { status, outcome }, or null); resolves to { status: "shared" | "waiting" | "nobody" |
   * "unseen" | "cancelled", result? }.
   */
  async approve(ticket, fix) {
    if (this.ended) return { status: "cancelled" };
    const press = (this.pending = {});
    const outcome = this.approval ? null : await Promise.resolve(ticket).then((r) => r?.outcome ?? null, () => null);
    if (this.ended || this.pending !== press) return { status: "cancelled" };
    this.pending = null;
    if (!this.approval) {
      if (!(outcome?.deliveredTo > 0)) return { status: "nobody" };
      this.approval = { alertId: outcome.alertId, at: 0, lat: null, lon: null, trail: [], arrived: false };
      this.uncleared.delete(outcome.alertId);
      this.unseen = false;
    }
    if (!fix) return { status: "waiting" };
    const result = await this.push(fix);
    return { status: this.unseen ? "unseen" : "shared", result };
  }

  /** A new position while sharing is approved: sent about once a minute, if it moved. */
  update(fix) {
    const approval = this.approval;
    if (!approval || !fix) return null;
    const moved = approval.lat === null
      || Math.hypot(fix.lat - approval.lat, (fix.lon - approval.lon) * Math.cos((fix.lat * Math.PI) / 180)) * 111195 > MOVED_M;
    if (!moved || this.now() - approval.at < EVERY_MS) return null;
    return this.push(fix).catch(() => null);
  }

  async push(fix) {
    const approval = this.approval;
    const at = this.now();
    Object.assign(approval, { at, lat: fix.lat, lon: fix.lon });
    approval.trail = [...approval.trail, { lat: fix.lat, lon: fix.lon, accuracy: Math.round(fix.accuracy), at }].slice(-TRAIL);
    let nobody = false;
    try {
      const result = await this.share({ alertId: approval.alertId, lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy, trail: approval.trail });
      nobody = result?.shared === 0;
      approval.arrived = !nobody;
      if (nobody && this.approval === approval) Object.assign(this, { approval: null, unseen: true });
      return result;
    } catch (error) {
      Object.assign(approval, { arrived: false, lat: null, lon: null, at: at - EVERY_MS + AGAIN_MS });
      throw error;
    } finally {
      // Stopped while this write was on its way: it may have landed after the clear.
      if (!nobody && this.approval !== approval && this.alertId !== approval.alertId) this.clear(approval.alertId).catch(() => {});
    }
  }

  /** Remove the position from an alert, or remember that it is still there. */
  async clear(alertId) {
    try {
      await this.stop({ alertId });
      this.uncleared.delete(alertId);
    } catch (error) {
      this.uncleared.add(alertId);
      throw error;
    }
  }

  /** The connection is back: remove what is left. True once something was left and nothing is now. */
  async retryClear() {
    if (!this.uncleared.size) return false;
    await Promise.allSettled([...this.uncleared].map((alertId) => this.clear(alertId)));
    return !this.uncleared.size;
  }

  /** Stop sharing: cancels a pending press and clears the approved alert's location. */
  async revoke() {
    const approval = this.approval;
    this.pending = null;
    this.approval = null;
    this.unseen = false;
    if (!approval) return false;
    await this.clear(approval.alertId);
    return true;
  }

  /** The person declined sharing: nothing more is sent. */
  decline() {
    return this.revoke();
  }

  /** The session ended (or the page is closing): nothing is shared from now on. */
  end() {
    this.ended = true;
    return this.revoke();
  }
}
