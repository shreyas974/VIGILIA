/** How much the companion says by itself, and when it stays quiet. Chosen in Settings and kept on this device. */

import { clockAt } from "./awareness.js";

const KEY = "vigiliaAhead";
export const TALK = Object.freeze({ quiet: "Quiet", normal: "Normal", talkative: "Talkative" });
/** Quiet hours are off until somebody chooses them: at night a check-in should be heard as well as seen. */
const USUAL = { talk: "normal", quietHours: false, from: "22:00", to: "07:00" };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Storage of the browser, or null where it is blocked. */
export const storage = (name) => {
  try {
    return globalThis[name] ?? null;
  } catch {
    return null;
  }
};
/** Quiet, Normal or Talkative, and the quiet hours. On this device. */
export const manner = {
  read(store = storage("localStorage")) {
    try {
      const kept = { ...USUAL, ...JSON.parse(store?.getItem(KEY) ?? "{}") };
      return { talk: kept.talk in TALK ? kept.talk : USUAL.talk, quietHours: kept.quietHours !== false, from: TIME.test(kept.from) ? kept.from : USUAL.from, to: TIME.test(kept.to) ? kept.to : USUAL.to };
    } catch {
      return { ...USUAL };
    }
  },
  set(change, store = storage("localStorage")) {
    try {
      store?.setItem(KEY, JSON.stringify({ ...this.read(store), ...change }));
    } catch {
      /* storage blocked: the usual manner */
    }
  },
};
/** Whether these are quiet hours. They may cross midnight. */
export function quietNow({ quietHours, from, to } = manner.read(), time = clockAt().text.slice(-5)) {
  if (!quietHours || from === to) return false;
  return from < to ? time >= from && time < to : time >= from || time < to;
}
