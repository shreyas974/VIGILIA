/**
 * What is known right now, in one place: the weather and the sea level (checked, with their age), who is
 * in the circle, open help requests and the connection. The harbour, the words beside it and the
 * companion's answers all read it here, so they can never say different things.
 */
import { connection } from "../connection.js";
import { loadWeather, weatherAllowed, weatherSign } from "../environment/weather.js";
import { walkingAdvice } from "./facts.js";

const MINUTE = 60000;
/** undefined: being asked for · null: not known, or switched off */
const state = { live: undefined, contacts: undefined, alerts: 0 };
const listeners = new Set();
let started = false;

export const readings = {
  /** { live, contacts: [{ accepted }], alerts, online, allowed } */
  get now() {
    const allowed = weatherAllowed();
    return { ...state, live: allowed ? state.live : null, online: connection.state !== "offline", allowed };
  },
  /** Calls `listener(readings.now)` after every change; returns a function that stops it. */
  on(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** @param part { contacts } as read from the server (or null: could not be read), { alerts: how many } */
  set({ contacts, alerts }) {
    if (contacts !== undefined) state.contacts = contacts && contacts.map((c) => ({ accepted: c.status === "accepted" }));
    if (alerts !== undefined) state.alerts = alerts;
    tell();
  },
  /** Asks for the weather now and again later. Somebody is signed in and can switch it off in Settings. */
  start() {
    if (started) return;
    started = true;
    ask();
    setInterval(() => document.hidden || ask(), 5 * MINUTE); // loadWeather() itself asks at most every 15 minutes
    document.addEventListener("visibilitychange", () => document.hidden || ask());
    addEventListener("vigilia:weather", ask);
    addEventListener("vigilia:connection", tell);
  },
};
function tell() {
  for (const listener of listeners) listener(readings.now);
}
async function ask() {
  if (weatherAllowed()) state.live = await loadWeather();
  tell();
}

/** The same for the scene: also the weather sign and the colour of the walk signal. */
export function forScene({ live = null, contacts = null, online, alerts } = readings.now) {
  const sky = live?.sky ?? null;
  return { live, sign: sky ? weatherSign(sky.code, sky.day) : null, care: walkingAdvice(live).care, contacts, online, alerts };
}
