/**
 * Help requests that may still carry the person's position, remembered in this browser.
 *
 * Sharing ends with the session, but a page that is closed, or that has no connection, cannot
 * remove the last position from the contacts' inbox any more. The next VIGILIA page does
 * (shell.js). Only the request's id is kept here, never a position.
 */

const KEY = "vigiliaSharedAlerts";
/** Held by a page that is sharing, so that another tab does not take its position away. */
const LOCK = "vigilia-sharing";

const browserStorage = () => {
  try {
    return globalThis.localStorage;
  } catch {
    return null; // blocked in this browser
  }
};
const read = (storage) => {
  try {
    const list = JSON.parse(storage.getItem(KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
const write = (storage, list) => {
  try {
    if (list.length) storage.setItem(KEY, JSON.stringify(list));
    else storage.removeItem(KEY);
  } catch {
    /* storage blocked: only this page can remove the position then */
  }
};

export class SharedAlerts {
  constructor({ storage = browserStorage(), locks = globalThis.navigator?.locks } = {}) {
    Object.assign(this, { storage, locks, held: false });
  }

  /** Before a position is sent with this request. */
  remember(uid, alertId) {
    if (!this.held) this.locks?.request(LOCK, { mode: "shared" }, () => new Promise(() => {})).catch(() => {}); // until the page closes
    this.held = true;
    const list = read(this.storage).filter((entry) => entry.alertId !== alertId);
    write(this.storage, [...list, { uid, alertId }].slice(-20));
  }

  /** The position is gone from this request. */
  forget(alertId) {
    write(this.storage, read(this.storage).filter((entry) => entry.alertId !== alertId));
  }

  /** Remove positions that earlier pages left behind; `stop({ alertId })` fails without a connection. */
  async clearLeftovers(uid, stop) {
    const left = read(this.storage).filter((entry) => entry.uid === uid);
    if (!left.length || !this.locks) return;
    await this.locks.request(LOCK, { ifAvailable: true }, async (lock) => {
      if (!lock) return; // another tab is sharing right now
      for (const { alertId } of left) {
        try {
          await stop({ alertId });
        } catch (error) {
          if (!error.code) throw error; // no connection: later. A code means the request is gone.
        }
        this.forget(alertId);
      }
    });
  }
}
