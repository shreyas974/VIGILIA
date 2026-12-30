/**
 * Optional research recordings of ordinary journeys, by adult volunteers who switched this on themselves
 * (Settings, "Research"). Off until then, and nothing here is ever sent: the records stay in this browser
 * until the volunteer downloads or deletes them.
 *
 * - Kept: every five seconds how the phone moved, the speed, the distance from the chosen route and the
 *   sound model's score; and what the volunteer says about the journey afterwards.
 * - Never kept: sound, words, positions or addresses. A route home could be read from positions, so the
 *   speed and the distances take their place.
 * - These are ordinary journeys. No record is a danger event, and none may be labelled as one.
 */

import { plan, studyRecord } from "../research/study.js";
import { esc, icon } from "../ui/icons.js";

const DB = "vigiliaResearch", STORE = "journeys", KEY = "vigiliaResearch", NEXT = "vigiliaNextRehearsal";
export const TRAVEL = Object.freeze({ walk: "Walking", bus: "Bus", metro: "Metro", cab: "Cab or auto", other: "Something else" });

/** The volunteer's agreement: { id, agreedAt, version } or null. The id is random and says nothing about them. */
export const consent = {
  read(storage = globalThis.localStorage) {
    try {
      const found = JSON.parse(storage.getItem(KEY));
      return typeof found?.id === "string" ? found : null;
    } catch {
      return null;
    }
  },
  give(storage = globalThis.localStorage) {
    const given = { id: `p-${crypto.randomUUID().slice(0, 8)}`, agreedAt: new Date().toISOString(), version: 1 };
    storage.setItem(KEY, JSON.stringify(given));
    return given;
  },
  withdraw(storage = globalThis.localStorage) {
    storage.removeItem(KEY);
  },
};

/**
 * A rehearsal planned for the next journey (Settings, Research). It counts only for a journey that started after
 * it was written, and only once: a plan cannot be written or changed after the start.
 */
export const nextPlan = {
  read(storage = globalThis.localStorage) {
    try {
      const found = JSON.parse(storage.getItem(NEXT));
      return found?.kind === "rehearsal" ? found : null;
    } catch {
      return null;
    }
  },
  write({ rehearsal, atMinute }, storage = globalThis.localStorage, now = new Date()) {
    const made = plan({ kind: "rehearsal", rehearsal, atMinute, writtenAt: now });
    storage.setItem(NEXT, JSON.stringify(made));
    return made;
  },
  cancel(storage = globalThis.localStorage) {
    storage.removeItem(NEXT);
  },
  /** The plan for a journey that started at `startedAt`, used up; an ordinary plan when none was written before. */
  take(startedAt, storage = globalThis.localStorage) {
    const found = this.read(storage);
    this.cancel(storage);
    if (found && new Date(found.writtenAt) < new Date(startedAt)) return found;
    return plan({ kind: "ordinary", writtenAt: startedAt });
  },
};

/** The sensors that gave nothing in a row. A missing reading is named, never filled in with a zero. */
export function missingIn(row) {
  const gone = [];
  if (row.body == null) gone.push("motion");
  if (row.speed == null) gone.push("location");
  if (row.metres == null) gone.push("route");
  if (row.sound == null) gone.push("sound");
  return gone;
}

/** One journey as it is kept. Pure, so that a test can read exactly what is in it. */
export function record({ agreement, sessionId, startedAt, trace, answers }) {
  return {
    schema: "vigilia-journey-1",
    participant: agreement.id,
    consent: { version: agreement.version, agreedAt: agreement.agreedAt },
    session: sessionId,
    startedAt: new Date(startedAt).toISOString(),
    source: "live sensors of the volunteer's own device, reduced on the device",
    everyS: 5,
    fields: {
      t: "seconds since the start", movement: "still, walking or running, from the motion sensor model", speed: "metres per second, from location",
      routeM: "metres from the chosen route", sound: "score of the sound model (log likelihood ratio)", quality: "good, limited or none",
      gpsM: "how precise the location was, in metres (never the location)", dark: "true after dark, from the time and sun",
      missing: "sensors without a reading in this row: motion, location, route or sound (a gap, never a zero)",
    },
    rows: trace.map((r) => ({
      t: r.t, movement: r.body, speed: r.speed, routeM: r.metres, sound: r.sound, quality: r.reliability,
      gpsM: r.gpsM ?? null, dark: r.dark ?? null, missing: missingIn(r),
    })),
    checkIns: trace.filter((r, i) => r.state === "check" && trace[i - 1]?.state !== "check").map((r) => ({ t: r.t, signs: r.signs })),
    reported: answers,
  };
}

const open = () => new Promise((resolve, reject) => {
  const asked = indexedDB.open(DB, 1);
  asked.onupgradeneeded = () => asked.result.createObjectStore(STORE, { keyPath: "session" });
  asked.onsuccess = () => resolve(asked.result);
  asked.onerror = () => reject(asked.error);
});
async function use(mode, work) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode), asked = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(asked.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export const records = {
  add: (one) => use("readwrite", (store) => store.put(one)),
  all: () => use("readonly", (store) => store.getAll()),
  clear: () => use("readwrite", (store) => store.clear()),
};

/** After a journey, ask a volunteer about it. For everyone else this adds nothing to the page. */
export function offerFeedback(home, { session, trace, startedAt }) {
  const agreement = consent.read();
  home.replaceChildren();
  if (!agreement || trace.length < 12) return;
  const asked = session.events.some((e) => e.kind === "check");
  const choice = (name, options) => Object.entries(options).map(([value, label], i) => `<label class="check"><input type="radio" name="${name}" value="${value}"${i ? "" : " checked"}>${esc(label)}</label>`).join("");
  home.innerHTML = `<form class="panel stack" method="post"><div><h2>For the research recordings</h2><p class="small muted">You switched these on in Settings. The answers stay in this browser with the journey.</p></div>
    <fieldset class="plain-set"><legend>How did you travel?</legend><div class="choice-row">${choice("travel", TRAVEL)}</div></fieldset>
    ${asked ? `<fieldset class="plain-set"><legend>Was the check-in useful?</legend><div class="choice-row">${choice("useful", { no: "No, nothing was unusual", yes: "Yes, something was unusual", unsure: "I'm not sure" })}</div></fieldset>` : ""}
    <div class="row-actions"><button type="submit" class="primary">${icon("check")}Keep this journey</button><button type="button" data-skip>Don't keep it</button></div></form>`;
  const form = home.querySelector("form");
  if (session.mode === "walk") form.travel.value = "walk";
  else form.travel.value = "bus";
  const done = (text) => {
    home.innerHTML = `<p class="small muted" role="status">${text}</p>`;
  };
  form.querySelector("[data-skip]").onclick = () => done("This journey was not kept for research.");
  form.onsubmit = async (event) => {
    event.preventDefault();
    const answers = { travel: form.travel.value, checkInUseful: asked ? form.useful.value : null };
    try {
      const base = record({ agreement, sessionId: session.id, startedAt, trace, answers });
      // A rehearsal only when it was planned in Settings before this journey started; otherwise ordinary.
      const studyPlan = nextPlan.take(startedAt);
      await records.add(studyRecord(base, { studyPlan, events: session.events, trace, stepMs: session.controller?.stepMs ?? [] }));
      done("Kept in this browser. Download or delete it under Settings, Research.");
    } catch {
      done("This browser could not keep the journey.");
    }
  };
}
