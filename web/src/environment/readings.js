/**
 * What is known right now, in one place: the weather (checked, with its age), who is in the circle, open
 * help requests and the connection. The pages and the assistant's answers all read
 * it here, so they can never say different things.
 */
import { connection } from "../connection.js";
import { loadWeather, weatherAllowed } from "./weather.js";

const MINUTE = 60000;
/** undefined: being asked for · null: not known, or switched off */
const state = { live: undefined, contacts: undefined, alerts: 0 };
const listeners = new Set();
let started = false;

export const readings = {
  /** { live, contacts: [{ name, accepted }], alerts, online, allowed } */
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
    if (contacts !== undefined) state.contacts = contacts && contacts.map((c) => ({ name: c.name, accepted: c.status === "accepted" }));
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
