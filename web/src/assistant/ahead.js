/**
 * Speaking first. Only for a real event, in the order safety, journey, everything else, and never the same thing twice
 * within ten minutes (a check-in may repeat). `Ahead` decides, without a page, so that it can be tested; `watchAhead`
 * finds the events on the page. The question "Are you okay?" itself belongs to the journey
 * (../session/spoken-check.js) and is only told about quiet hours here.
 */

import { rainSay } from "./tools.js";
import { clockAt, weatherNow } from "./awareness.js";
import { manner, quietNow, storage } from "./manner.js";
import { situation } from "./state.js";

const AGAIN_MS = 10 * 60000, OFFLINE_MS = 8000, STOPPED = 2;
export const RANK = Object.freeze({ safety: 0, journey: 1, other: 2 });

export class Ahead {
  /** @param told { key: ms } kept for the visit, so that a new page does not say it again */
  constructor({ told = {}, now = () => Date.now(), how = () => manner.read(), quiet = () => quietNow() } = {}) {
    Object.assign(this, { told, now, how, quiet });
  }

  /**
   * Whether to say it, and how: null, or { rank, aloud, vibrate }.
   * @param event { key, kind: "safety" | "journey" | "other", checkIn, chatty: only when Talkative }
   */
  decide({ key, kind, checkIn = false, chatty = false }) {
    const rank = RANK[kind], { talk } = this.how(), last = this.told[key];
    if (!checkIn) {
      if (last !== undefined && this.now() - last < AGAIN_MS) return null;
      if (talk === "quiet" && rank > 0) return null;
      if (chatty && talk !== "talkative") return null;
    }
    this.told[key] = this.now();
    const quiet = this.quiet();
    return { rank, aloud: !quiet, vibrate: quiet && rank === 0 };
  }
}

/** At most two sentences for the first opening of the day, only from what is known. */
export function briefing({ name, readings, waiting = readings.alerts, now = Date.now() }) {
  const w = weatherNow(readings, now), { part } = clockAt(now), hello = `Good ${part === "night" ? "evening" : part}${name ? `, ${name}` : ""}.`;
  const rain = rainSay(readings, now)[0];
  if (waiting > 0) return [hello, `${waiting} help request${waiting === 1 ? " is" : "s are"} waiting for you in Contacts.`];
  if (rain) return [hello, rain];
  if (w.known) return [hello, `It is ${w.temperature} °C in Bengaluru, and the chance of rain in the next three hours is ${w.rainChance}%.`];
  return [hello, "Tell me where you are going, and I'll plan the way."];
}

const SENSOR = {
  sound: "Sound has stopped arriving, so I can't notice sounds. The other sensors go on.",
  motion: "Movement has stopped arriving, so I can't tell walking from running.",
  location: "Your position has stopped arriving, so I can't follow your route.",
};

const HEARD_AS = { motion: "movement" }; // its name in the concern rules

/** What changed on the page since the last look: a list of events. Pure, for the tests. */
export function changes(before, now) {
  const events = [];
  const add = (key, kind, text, more = {}) => events.push({ key, kind, text, ...more });
  if (now.timed && !before.timed) add("timed", "safety", ["It's time to check in. How are you doing?"], { checkIn: true });
  if (now.journey) {
    for (const [name, text] of Object.entries(SENSOR)) if (now.gone[name] === STOPPED) add(`sensor-${name}`, "safety", text.split(/(?<=\.)\s/));
  }
  if (now.rain && !now.asked && now.rain !== before.rain) add("rain", "journey", [now.rain], { chatty: !now.route });
  if (now.offline && !before.offline) add("offline", now.journey ? "safety" : "journey", ["The connection was lost.", "Until it is back, a help request cannot be sent.", "Calling 112 does not need the internet."]);
  if (before.offline && !now.offline && before.known) add("online", "other", ["The connection is back."], { chatty: true });
  if (before.accepted && now.accepted) for (const name of now.accepted.filter((n) => !before.accepted.includes(n))) add(`accepted-${name}`, "other", [`${name} is now your trusted contact.`]);
  if (now.seen > before.seen) add(`seen-${now.seen}`, "safety", [`Seen by ${now.seen} contact${now.seen === 1 ? "" : "s"}.`, "In danger, still call 112."], { helping: true });
  return events;
}

/**
 * Follow the page and tell the companion.
 * @param readings ../environment/readings.js · @param uid · @param watchSeen (alertId, onChange) from ../firebase.js
 */
export function watchAhead(companion, { readings, uid, watchSeen }) {
  const { talk } = companion, store = storage("localStorage");
  const ahead = new Ahead({ told: talk.now.told });
  const known = `vigiliaAccepted:${uid}`, briefed = `vigiliaBriefed:${uid}`;
  const read = (key) => {
    try {
      return JSON.parse(store?.getItem(key) ?? "null");
    } catch {
      return null;
    }
  };
  const keep = (key, value) => {
    try {
      store?.setItem(key, JSON.stringify(value));
    } catch {
      /* storage blocked */
    }
  };
  let offlineAt = 0, seen = 0, watched = null, hush = null;
  let before = { timed: false, offline: false, known: true, accepted: read(known), seen: 0 };
  const gone = { sound: -1, motion: -1, location: -1 }; // looks since it stopped; -1 while it has not worked yet

  function say(event) {
    const how = ahead.decide(event);
    if (!how) return;
    talk.save();
    if (how.vibrate) navigator.vibrate?.([200, 100, 200]);
    companion.notice({ ...how, text: event.text, checkIn: event.checkIn, actions: event.actions, keep: !event.helping });
  }

  function look() {
    if (document.hidden) return; // a page in the background says nothing
    const now = readings.now, journey = situation().journey(), paused = companion.resume !== null && companion.resume !== undefined;
    for (const name of Object.keys(gone)) {
      const works = journey?.concern?.sensors[HEARD_AS[name] ?? name];
      if (!journey?.sensors[name]) gone[name] = -1;
      else if (works) gone[name] = 0;
      else if (gone[name] >= 0 && !(name === "sound" && paused)) gone[name] += 1;
    }
    if (now.online) offlineAt = 0;
    else offlineAt ||= Date.now();
    const accepted = now.contacts?.filter((c) => c.accepted).map((c) => String(c.name).slice(0, 40)) ?? null;
    const state = {
      journey: Boolean(journey), asked: Boolean(journey?.asked), timed: Boolean(situation().timed?.()), gone, known: true, seen: Math.max(seen, situation().seen?.() ?? 0),
      offline: offlineAt > 0 && Date.now() - offlineAt >= OFFLINE_MS, accepted, route: Boolean(situation().route?.()), rain: rainSay(now)[0] ?? null,
    };
    for (const event of changes(before, state)) say(event);
    if (accepted) keep(known, accepted);
    before = { ...state, accepted: accepted ?? before.accepted };
    followRequest();
  }

  /** A request sent from the "I need help" sheet: say when a contact has seen it, also on a later page. */
  function followRequest() {
    const open = read("vigiliaOpenRequest"), alertId = open?.uid === uid ? open.alertId : null;
    if (alertId === watched) return;
    hush?.();
    [watched, seen, hush] = [alertId, 0, null];
    before.seen = 0;
    if (!alertId) return;
    let first = true;
    hush = watchSeen(alertId, (count) => {
      if (first) before.seen = count; // known already
      [first, seen] = [false, count];
    });
  }

  /** Once a day, when the weather is known or cannot be. */
  async function open() {
    const day = clockAt().text.split(",")[0];
    if (manner.read().talk === "quiet" || read(briefed) === day || situation().journey() || talk.now.pending) return;
    for (let i = 0; i < 12 && readings.now.live === undefined && readings.now.allowed; i += 1) await new Promise((r) => setTimeout(r, 250));
    if (document.hidden || talk.now.lines.length || !companion.idle) return;
    keep(briefed, day);
    talk.set({ greeted: true });
    companion.notice({ rank: 3, aloud: !quietNow(), text: briefing({ name: companion.called, readings: readings.now }) });
  }

  const timer = setInterval(look, 2500);
  addEventListener("vigilia:say", ({ detail }) => say(detail)); // the journey's own words after an answer
  open();
  return () => clearInterval(timer);
}
