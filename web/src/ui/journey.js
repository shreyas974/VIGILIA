/**
 * What the journey page says about the concern (../forecast/concern.js), in words and small drawings.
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

/** The five steps of the intervention, as the page lists them. */
export const STEP_TEXT = Object.freeze([
  ["Routine", "Nothing needs you"],
  ["Monitor", "Watching more closely"],
  ["Check-in", "“Are you okay?”"],
  ["Assistance recommended", "Your options, nothing sent"],
  ["Assistance requested", "Sent to your contacts"],
]);

const minutes = (s) => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);

/** One sign in a sentence. */
export function signText(sign, concern) {
  const lasted = minutes(sign.forS);
  switch (sign.kind) {
    case "sound": return sign.strength > 1 ? "Sounds like distress were heard more than once." : "A sound like distress was heard.";
    case "running": return `You have been running for ${lasted}.`;
    case "stop": return `You have been standing still for ${lasted}.`;
    case "vehicle": return `You have been moving as fast as a vehicle for ${lasted}.`;
    case "route": return Number.isFinite(concern.metres)
      ? `You are ${formatDistance(concern.metres)} from your route, for ${lasted}.`
      : `You have been away from your route for ${lasted}.`;
    default: throw new Error(`unknown sign ${sign.kind}`);
  }
}

/** Every reason for the present level, most important first. */
export function reasons(concern) {
  if (!concern) return [];
  const signs = [...concern.signs].sort((a, b) => b.strength - a.strength).map((s) => signText(s, concern));
  if (signs.length) return signs;
  return [LEVELS[concern.state][1]];
}

const RELIABILITY = {
  good: "Good: sound, movement and location all report.",
  limited: "Limited: some sensors are off, so signs can be missed.",
  none: "Unknown: no sensor reports.",
};
export const reliabilityText = (concern) => RELIABILITY[concern?.reliability ?? "none"];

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
    return { note: short.reason === "warming-up" ? "Needs one minute of positions first." : "Needs steady positions, accurate to 50 m." };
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
export function traceRow(concern) {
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
