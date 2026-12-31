/**
 * What the journey page says about the concern (../forecast/concern-v2.js) and the decision
 * (../session/decision.js), in words and small drawings.
 * Everything here is made from the values of one update; nothing is filled in when a value is missing.
 */

import { formatDistance } from "../nearby.js";

/** Name and meaning of each level. "requested" comes from the help request, not from the sensors. */
export const LEVELS = Object.freeze({
  insufficient: ["Insufficient information", "No sensor is giving VIGILIA anything to go on."],
  routine: ["Routine", "Nothing unusual in what the sensors report."],
  monitor: ["Monitor", "One sign is there. On its own it often means nothing."],
  check: ["Check-in recommended", "The signs are strong enough for VIGILIA to ask you."],
  requested: ["Assistance requested", "You asked for help. See below what is known about your request."],
});

/** The one large sentence of the live page for each level. None of them says that a person or a place is safe. */
export const STATUS = Object.freeze({
  insufficient: "Too little to go on",
  routine: "Observing your journey",
  monitor: "Watching something unusual",
  check: "Unusual signs noticed",
  requested: "You asked for help",
});

/** The five levels of the decision, as the page lists them. */
export const STEP_TEXT = Object.freeze([
  ["Observing", "No interruption"],
  ["Guidance", "One quiet hint"],
  ["Check-in", "“Are you okay?”"],
  ["Trusted contacts", "Offered before anything is sent"],
  ["Emergency", "The 112 step, by your own press"],
]);

const minutes = (s) => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);

/** One sign in a sentence. */
export function signText(sign, concern) {
  const lasted = minutes(sign.forS);
  switch (sign.kind) {
    case "sound": return sign.strength > 1 ? "Sounds like distress were heard more than once." : "A sound like distress was heard.";
    case "running": return `You have been running for ${lasted}.`;
    case "sudden": return "You stopped suddenly after running.";
    case "stop": return `You have been standing still for ${lasted}.`;
    case "vehicle": return `You have been moving as fast as a vehicle for ${lasted}.`;
    case "route": return Number.isFinite(concern.metres)
      ? `You are ${formatDistance(concern.metres)} from your route, for ${lasted}.`
      : `You have been away from your route for ${lasted}.`;
    default: throw new Error(`unknown sign ${sign.kind}`);
  }
}

/** Signs that came in an order that says more than each of them. */
const ORDER = {
  "route running sudden": "You left your route, ran, and then stopped suddenly.",
  "running sound sudden": "You ran, there was a sound like distress, and then you stopped suddenly.",
  "sound running sudden": "There was a sound like distress, you ran, and then you stopped suddenly.",
  "route running": "You left your route and then ran.",
};

/** Every reason for the present level, most important first. */
export function reasons(concern) {
  if (!concern) return [];
  const signs = [...concern.signs].sort((a, b) => b.strength - a.strength).map((s) => signText(s, concern));
  const order = ORDER[concern.sequence?.pattern?.join(" ")];
  if (signs.length) return order ? [order, ...signs] : signs;
  return [LEVELS[concern.state][1]];
}

const TREND = {
  rising: ["Rising", "There is more than a few minutes ago."],
  steady: ["Steady", "About the same as a few minutes ago."],
  easing: ["Easing", "There is less than a few minutes ago."],
};
/** The trend: [name, what it means]. */
export function trendText(trend) {
  if (trend?.is in TREND) return TREND[trend.is];
  return ["Unknown", trend?.why === "lost-sensor" ? "A sensor stopped, so nothing can be compared." : "Too little time to compare yet."];
}

const CONFIDENCE = { high: "High", medium: "Medium", low: "Low" };
const WHY_UNSURE = {
  sound: "The microphone gives nothing.",
  movement: "The motion sensor gives nothing.",
  location: "There is no position.",
  rough: "The position is too rough to use.",
  disagree: "Movement and position do not agree.",
  "little-time": "The readings are less than a minute old.",
};
/** How sure this is: { name, why: [sentences] }. */
export function confidenceText(confidence) {
  if (!confidence) return { name: "Low", why: ["No sensor reports."] };
  const why = confidence.why.map((w) => WHY_UNSURE[w.sensor ?? w.what]);
  return { name: CONFIDENCE[confidence.level], why: why.length ? why : ["Sound, movement and location all report."] };
}

const BEGAN = {
  sound: "A sound like distress", running: "You started running", sudden: "Stopped suddenly after running", stop: "You stood still",
  vehicle: "Moving as fast as a vehicle", route: "You left your route",
  check: "VIGILIA asked you", reply_ok: "You said you are okay", reply_help: "You opened the help options", sos: "You asked for help", hint: "VIGILIA gave a hint",
};
const RECENT_S = 600, RECENT_N = 6;
/** The last ten minutes, newest first: what began and what was asked and answered. */
export function recentRows(concern, events, nowS) {
  return [...concern.sequence.steps.map((s) => ({ kind: s.kind, atS: s.atS })), ...events.filter((e) => e.kind in BEGAN).map((e) => ({ kind: e.kind, atS: e.time_s }))]
    .filter((e) => nowS - e.atS <= RECENT_S)
    .sort((a, b) => b.atS - a.atS)
    .slice(0, RECENT_N)
    .map(({ kind, atS }) => ({ text: BEGAN[kind], when: nowS - atS < 5 ? "just now" : nowS - atS < 90 ? `${Math.round((nowS - atS) / 5) * 5} s ago` : `${Math.round((nowS - atS) / 60)} min ago` }));
}
export const recentHtml = (rows) => (rows.length
  ? rows.map((r) => `<li><span>${r.text}</span><time>${r.when}</time></li>`).join("")
  : '<li class="muted"><span>Nothing unusual in the last ten minutes.</span></li>');

const WHY_LEVEL = {
  start: "The journey has just begun.",
  nothing: "Nothing unusual is there, so VIGILIA stays quiet.",
  "one-sign": "One sign alone often means nothing, so it is only watched.",
  unsure: "The signs are uncertain and easing, so a question now would more likely disturb you than help.",
  "asked-before": "You answered a short while ago, so VIGILIA does not ask again yet.",
  okay: "You said you are okay.",
  lapsed: "You did not answer, but the signs were few or easing. Silence alone means nothing.",
  closed: "You closed the help options.",
  hint: "A hint may be useful. It does not mean that something is wrong.",
  asked: "The signs were strong enough to ask you.",
  "asked-again": "You did not answer. The signs are few, easing or uncertain, so VIGILIA asks once more.",
  "signs-gone": "The signs have gone, so nothing more is due. The question stays for a while.",
  "no-answer": "You did not answer, and the signs are still there.",
  options: "You asked to see the help options.",
  "own-request": "You asked your contacts for help.",
  countdown: "The countdown you switched on ran out.",
  "not-sent": "Your request reached nobody, so calling 112 comes first.",
  "not-seen": "No contact has seen your request yet, so calling 112 comes first.",
  confirmed: "You chose the step of calling 112.",
};
/** Why this level, and why not the next one: two sentences from Decision.explain(). */
export function whyLevel(e) {
  const asked = { none: "The signs have gone, but the question is still open.", few: "The signs are weaker now, but the question is still open.", one: "One sign is strong enough to ask you about.", several: "Signs from different causes came together." };
  const why = e.because === "asked" ? asked[e.evidence] : WHY_LEVEL[e.because];
  let next;
  if (e.level === 0) next = e.because === "one-sign" ? "It asks when a sign is strong, or when different signs come together." : "There is nothing to ask about.";
  else if (e.level === 1) next = "A hint never leads to a question. Only signs do.";
  else if (e.level === 2) next = e.willOffer ? `Help is offered only if you have not answered after ${e.waitS} s and the signs are still there.` : "Without clear signs VIGILIA stops asking. Silence alone never leads to more.";
  else if (e.level === 3) next = ["own-request", "countdown"].includes(e.because) ? "The 112 step comes first if your request reaches nobody or stays unseen." : e.countdown && e.because === "no-answer" ? "Nothing is sent unless the countdown you switched on runs out." : "Nothing is sent until you press.";
  else next = "This is the last level. VIGILIA never calls 112 by itself.";
  return { why, next };
}
/** What VIGILIA did over a journey, from Decision.history: [{ timeS, level, why }]. */
export const historyRows = (history) => history.map((h) => ({ timeS: h.timeS, level: STEP_TEXT[h.state][0], why: WHY_LEVEL[h.because] ?? "" }));
export const lastedText = (s) => (s > 0 ? minutes(s) : null);

/** Offered, sent, seen and failed are four different things: [{ id, name, on, text }]. */
export function contactStates({ help, level, open, requested }, seen = 0) {
  if (level < 3 && !requested) return [];
  const sent = help === "sent" || help === "seen";
  return [
    { id: "offered", name: "Offered", on: open || !requested, text: requested ? "You decided" : "Waiting for your press" },
    { id: "sent", name: "Sent", on: sent, text: sent ? "It is in their VIGILIA app" : help === "sending" ? "Being sent" : "Nothing sent" },
    { id: "seen", name: "Seen", on: seen > 0, text: seen > 0 ? `Seen by ${seen} contact${seen === 1 ? "" : "s"}` : "Seen by nobody yet" },
    { id: "failed", name: "Failed", on: help === "failed", text: help === "failed" ? "It reached nobody" : "No failure known" },
  ];
}
export const statesHtml = (rows) => rows.map((r) => `<li data-state="${r.id}"${r.on ? ' class="on"' : ""}><b>${r.name}</b><span>${r.text}</span></li>`).join("");

const PLACE = { police: "police station", hospital: "hospital", pharmacy: "pharmacy", clinic: "clinic", fuel: "fuel station", bus_stop: "bus stop" };
/** One quiet hint (../session/hints.js). It says what the map says, and no more. */
export function hintText(hint) {
  if (hint.kind === "route") return "You are off your route. The line on the map shows the way back.";
  if (hint.kind === "place") return `Mapped as open 24 hours: a ${PLACE[hint.place.kind]}, ${formatDistance(hint.place.metres)} away.`;
  return hint.metres === null
    ? "The map marks this street as not lit. The map can be out of date."
    : `The map marks this street as not lit. A street mapped as lit is ${formatDistance(hint.metres)} away. The map can be out of date.`;
}

/** What VIGILIA says aloud at a check-in, made only from what was noticed. English, like the local voice. */
export function spokenQuestion(concern) {
  const doing = { route: "left your route", running: "started running", sudden: "stopped suddenly after running", vehicle: "started moving as fast as a vehicle" };
  const there = new Set([...concern.signs.map((s) => s.kind), ...(concern.sequence.pattern ?? [])]);
  const parts = concern.sequence.steps.filter((s, i, all) => there.has(s.kind) && all.findIndex((o) => o.kind === s.kind) === i).map((s) => s.kind);
  const did = parts.filter((k) => k in doing && !(k === "running" && there.has("sudden"))).map((k) => doing[k]);
  const still = concern.signs.find((s) => s.kind === "stop");
  const said = [];
  if (did.length) said.push(`You ${did.length > 1 ? `${did.slice(0, -1).join(", ")} and ${did.at(-1)}` : did[0]}.`);
  if (still) said.push(`You have been standing still for ${Math.max(1, Math.round(still.forS / 60))} minutes.`);
  if (there.has("sound")) said.push("I heard a sound like distress.");
  return `${said.join(" ")} Are you okay?`.trim();
}

const BODY = { still: "Standing", walking: "Walking", running: "Running" };

/**
 * The sensors: [{ id, icon, name, on, text }]. `has` says what this journey has:
 * { sound, motion, location, route, voicePaused, rough }.
 */
export function sensorRows(concern, has) {
  const s = concern?.sensors ?? {};
  const row = (id, icon, name, on, text) => ({ id, icon, name, on: Boolean(on), text });
  return [
    row("sound", "mic", "Sound", s.sound, s.sound
      ? concern.signs.some((sign) => sign.kind === "sound") ? "Distress-like sound heard" : "Listening"
      : has.voicePaused ? "Paused while you talk to the assistant" : has.sound ? "No sound arrives" : "Sensor unavailable"),
    row("movement", "walk", "Movement", s.movement, s.movement ? BODY[concern.body] : has.motion ? "No readings arrive" : "Sensor unavailable"),
    row("location", "pin", "Location", s.location, s.location
      ? `${(concern.speed * 3.6).toFixed(1)} km/h`
      : has.location ? (has.rough ? "Too rough to use" : "Waiting for steady positions") : "Sensor unavailable"),
    row("route", "route", "Route", s.route, !has.route
      ? "No route chosen"
      : Number.isFinite(concern?.metres) ? `${formatDistance(concern.metres)} from the line` : "Needs your location"),
  ];
}

const EVENTS = {
  stop: "Coming to a standstill",
  stay: "Still standing",
  leave: "Leaving your usual route",
};
export const percent = (p) => (p < 0.01 ? "<1%" : p > 0.99 ? ">99%" : `${Math.round(100 * p)}%`);

/** The next minute: { note } when nothing can be said, or { rows: [{ name, cells }] }. */
export function nextRows(short) {
  if (!short) return { note: "Needs your location." };
  if (!short.available) {
    const notes = {
      "warming-up": "Needs one minute of positions first.",
      gap: "Positions stopped for more than 20 seconds, so the minute of positions starts again.",
    };
    return { note: notes[short.reason] ?? "Needs steady positions, accurate to 50 m." };
  }
  return {
    rows: short.events.map((event) => ({
      name: EVENTS[event.task],
      cells: event.chances.map((c) => ({ horizonS: c.horizonS, checked: Boolean(c.checked), text: c.checked ? percent(c.p) : "Not validated", usual: percent(c.base), share: c.checked ? c.p : 0 })),
    })),
  };
}

export function nextHtml(short) {
  const { note, rows } = nextRows(short);
  if (note) return `<p class="small muted">${note}</p>`;
  return `<table class="next-table"><thead><tr><td></td>${rows[0].cells.map((c) => `<th scope="col">${c.horizonS} s</th>`).join("")}</tr></thead><tbody>${rows
    .map((row) => `<tr><th scope="row">${row.name}</th>${row.cells
      .map((c) => `<td class="${c.checked ? "" : "unchecked"}"><b>${c.text}</b>${c.checked ? `<span>usually ${c.usual}</span>` : ""}</td>`)
      .join("")}</tr>`)
    .join("")}</tbody></table>`;
}

export function sensorsHtml(rows, icon) {
  return rows
    .map((r) => `<li class="sensor${r.on ? "" : " off"}" data-sensor="${r.id}">${icon(r.icon)}<b>${r.name}</b><span>${r.text}</span></li>`)
    .join("");
}

export function stepsHtml(state) {
  return STEP_TEXT.map(([name, text], i) => `<li${i === state ? ' aria-current="step"' : ""}><b>${name}</b><span>${text}</span></li>`).join("");
}

/** Small records of a journey for the insights: numbers and states only, never a position. */
export function traceRow(concern, level = null, fix = null) {
  const round = (v, n = 2) => (Number.isFinite(v) ? Number(v.toFixed(n)) : null);
  const next = concern.short?.available ? concern.short.events[0] : null;
  return {
    t: Math.round(concern.timeS),
    state: concern.state,
    signs: concern.signs.map((s) => s.kind),
    sound: concern.sensors.sound ? round(concern.soundLlr) : null,
    body: concern.body,
    speed: round(concern.speed),
    metres: round(concern.metres, 0),
    reliability: concern.reliability,
    trend: concern.trend?.is ?? null,
    confidence: concern.confidence?.level ?? null,
    level,
    gpsM: fix && Number.isFinite(fix.accuracy) ? Math.round(fix.accuracy) : null, // how sure the location is, never where
    dark: typeof concern.dark === "boolean" ? concern.dark : null,
    next: next ? { task: next.task, p: next.chances.map((c) => (c.checked ? round(c.p, 3) : null)) } : null,
  };
}

const KEEP = "vigiliaLastJourney";
/** The last journey's trace, kept on this device only. */
export const lastJourney = {
  save(record, storage = globalThis.localStorage) {
    try {
      storage.setItem(KEEP, JSON.stringify(record));
    } catch {
      /* storage blocked or full: the insights then have nothing to show */
    }
  },
  read(storage = globalThis.localStorage) {
    try {
      const record = JSON.parse(storage.getItem(KEEP));
      return Array.isArray(record?.trace) ? record : null;
    } catch {
      return null;
    }
  },
  clear(storage = globalThis.localStorage) {
    try {
      storage.removeItem(KEEP);
    } catch {
      /* storage blocked */
    }
  },
};
