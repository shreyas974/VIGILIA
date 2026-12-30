// Research Mode on a phone (/study): the pure parts, kept apart from the page so they can be tested.
//
// What a session file holds (schema vigilia-fieldwork-1):
// - movement: every DeviceMotion event (time, acceleration with gravity x/y/z, rotation rate x/y/z);
// - route: per GPS fix only derived values (accuracy, speed, heading, step, distance from the start and from the
//   usual route, turn, stopped time). The exact positions are kept encrypted on the phone and never exported;
// - sound: per half second the level (dB), the background level, a sudden-change flag and the app's own sound
//   model score. No audio, no words;
// - the participant's own marks (activity start and end, "I feel uncomfortable"), the study check-ins with their
//   delivery and answer times, and the questionnaire.
// Nothing here sends anything anywhere.

export const SCHEMA = "vigilia-fieldwork-1";

/** The safe activities a journey may include. Each has its own ground-truth description, written in advance. */
export const ACTIVITIES = Object.freeze([
  { id: "A01", name: "Normal walking", truth: "Walking at your usual pace on a footpath.", kind: "ordinary" },
  { id: "A02", name: "Standing still for a short period", truth: "Standing still for about 30 seconds.", kind: "ordinary" },
  { id: "A03", name: "Walking slightly faster on a safe path", truth: "Walking faster than usual for about 30 seconds on a clear footpath. Never running into a road.", kind: "unusual-benign" },
  { id: "A04", name: "A planned route deviation", truth: "Leaving the usual route on purpose for one block, then going on.", kind: "unusual-benign" },
  { id: "A05", name: "Taking a different permitted route", truth: "Walking a different public route chosen before the start.", kind: "unusual-benign" },
  { id: "A06", name: "Stopping to check the phone", truth: "Stopping for about 20 seconds to look at the phone.", kind: "ordinary" },
  { id: "A07", name: "Walking in a normal commercial environment", truth: "Walking along shops or offices during opening hours.", kind: "ordinary" },
  { id: "A08", name: "Walking in a quiet residential environment", truth: "Walking along a quiet residential street in daylight.", kind: "ordinary" },
  { id: "A09", name: "Waiting at a safe designated location", truth: "Waiting about one minute at a bus stop, gate or other public place chosen in advance.", kind: "ordinary" },
  { id: "A10", name: "Returning to the original route", truth: "Coming back to the usual route after a planned deviation.", kind: "ordinary" },
  { id: "A11", name: "Voluntary assistance request during a controlled rehearsal", truth: "Pressing the practice help button at the planned minute. Nothing is sent to anyone.", kind: "rehearsal" },
  { id: "A12", name: "Planned non-response to a study check-in", truth: "Not answering one study check-in on purpose while safe, with a supervisor nearby.", kind: "rehearsal" },
]);

/** What the participant says happened, after the journey. Unusual movement is never labelled danger by itself. */
export const OUTCOMES = Object.freeze(["ordinary", "unusual-benign", "discomfort", "rehearsal", "unknown"]);

export const ENVIRONMENTS = Object.freeze([
  ["residential", "Residential street"],
  ["commercial", "Commercial street"],
  ["campus", "College campus"],
  ["park", "Park"],
  ["transit", "Near public transport"],
  ["footpath", "Pedestrian footpath"],
]);

/** Candidate study areas from the plan; the ward actually walked is read from the ward map on the phone. */
export const AREAS = Object.freeze({
  North: ["Yelahanka", "Hebbal", "Sahakara Nagar", "Jakkur"],
  South: ["Jayanagar", "JP Nagar", "Banashankari", "BTM Layout"],
  East: ["Whitefield", "KR Puram", "Marathahalli", "Indiranagar"],
  West: ["Rajajinagar", "Vijayanagar", "Nagarbhavi", "Basaveshwaranagar"],
  Central: ["MG Road", "Cubbon Park surroundings", "Majestic", "Shivajinagar"],
});

/** The 20 Objective 2 rehearsal scenarios. Rehearsals only: nothing is sent and no one is put at risk. */
export const SCENARIOS = Object.freeze([
  "Normal walking and immediate response",
  "Normal walking and delayed response",
  "Notification delivery failure",
  "Temporary GPS loss",
  "Microphone permission denied",
  "Planned route deviation",
  "Walking faster voluntarily",
  "User confirms they are comfortable",
  "User requests assistance",
  "User cancels a request",
  "User refuses a suggested contact",
  "User gives an ambiguous response",
  "User requests help in Kannada",
  "User requests help in English",
  "Kannada-English mixed response",
  "Contradictory speech",
  "Planned silence during a study check-in",
  "Multiple benign sensor abnormalities",
  "Controlled repeated assistance requests",
  "User asks for help without sharing their location",
].map((name, i) => Object.freeze({ id: `S${String(i + 1).padStart(2, "0")}`, name })));

/** Intervention levels. In the study, levels 3 and 4 are practice screens with a mock contact: nothing is sent. */
export const LEVELS = Object.freeze([
  "Passive observation",
  "Preventive guidance",
  "Discreet user check-in",
  "Offer trusted-contact assistance",
  "Present emergency assistance options requiring explicit human confirmation",
]);

const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L

/** An anonymous participant code such as P-7KQ2MX. Random, so it says nothing about the person. */
export function participantId(randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  return `P-${[...randomBytes(6)].map((b) => LETTERS[b % LETTERS.length]).join("")}`;
}

/** The part of the day; the study plan collects only in the morning, afternoon and early evening. */
export function period(date) {
  const h = date.getHours();
  if (h >= 6 && h < 12) return "morning";
  if (h >= 12 && h < 16) return "afternoon";
  if (h >= 16 && h < 19) return "early-evening";
  return "outside-study-hours";
}

/** A seeded shuffle (Fisher-Yates), so a participant's scenario order can be written down and repeated. */
export function shuffle(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** A small seeded random generator (mulberry32). */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Study check-in times (seconds): `count` random times, at least 2 minutes from either end and 90 s apart. */
export function checkInTimes(plannedMin, count = 2, random = Math.random) {
  const first = 120, last = plannedMin * 60 - 120;
  if (last <= first || count < 1) return [];
  for (let tries = 0; tries < 200; tries++) {
    const times = Array.from({ length: count }, () => Math.round(first + random() * (last - first))).sort((a, b) => a - b);
    if (times.every((t, i) => i === 0 || t - times[i - 1] >= 90)) return times;
  }
  return [Math.round((first + last) / 2)];
}

/** The achieved rate (Hz) from event times in seconds: the median gap, so one long pause does not hide it. */
export function rate(times) {
  if (times.length < 3) return null;
  const gaps = [];
  for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  gaps.sort((a, b) => a - b);
  const mid = gaps[Math.floor(gaps.length / 2)];
  return mid > 0 ? 1 / mid : null;
}

/** Share of a span covered by gaps longer than `limit` seconds (a missing sensor, not a zero reading). */
export function gapShare(times, start, end, limit = 1) {
  if (end <= start) return 1;
  if (!times.length) return 1;
  let missing = Math.max(0, times[0] - start) + Math.max(0, end - times.at(-1));
  for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] > limit) missing += times[i] - times[i - 1];
  return Math.min(1, missing / (end - start));
}

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const sd = (xs) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

/**
 * Movement features of one window of motion rows [t, ax, ay, az, gx, gy, gz] (m/s², deg/s): acceleration size,
 * its variability, turning speed, walking cadence (steps per minute from peaks of the size) and whether still.
 */
export function motionFeatures(rows) {
  if (rows.length < 10) return null;
  const mag = rows.map((r) => Math.hypot(r[1], r[2], r[3]));
  const turn = rows.map((r) => Math.hypot(r[4], r[5], r[6]));
  const m = mean(mag), variability = sd(mag);
  // steps: upward crossings of mean + 0.5 sd, at least 0.25 s apart
  let steps = 0, lastStep = -1, above = false;
  for (let i = 0; i < rows.length; i++) {
    const high = mag[i] > m + 0.5 * variability;
    if (high && !above && rows[i][0] - lastStep >= 0.25) {
      steps++;
      lastStep = rows[i][0];
    }
    above = high;
  }
  const span = rows.at(-1)[0] - rows[0][0];
  const cadence = span > 0 && variability > 0.5 ? (steps / span) * 60 : 0;
  return { accMag: m, variability, turnRate: mean(turn), cadence, still: variability < 0.3 && mean(turn) < 15 };
}

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;

/** Great-circle distance in metres between {lat, lon} points. */
export function haversine(a, b) {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing in degrees (0 = north) from a to b. */
export function bearing(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Shortest distance in metres from a point to a path of points (flat projection, fine at street scale). */
export function distanceToPath(p, path) {
  if (!path?.length) return null;
  const kx = R * Math.cos(rad(p.lat)) * (Math.PI / 180), ky = R * (Math.PI / 180);
  const xy = (q) => [(q.lon - p.lon) * kx, (q.lat - p.lat) * ky];
  let best = Infinity;
  for (let i = 0; i < path.length; i++) {
    const [ax, ay] = xy(path[i]);
    if (i === path.length - 1 || path.length === 1) {
      best = Math.min(best, Math.hypot(ax, ay));
      continue;
    }
    const [bx, by] = xy(path[i + 1]);
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const u = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(ax + u * dx, ay + u * dy));
  }
  return best;
}

/** Turning between two headings, 0..180 degrees. */
export function turn(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** A fix counts as reliable when its accuracy is 25 m or better. */
export const GOOD_FIX_M = 25;

/**
 * GPS fixes in, derived route rows out. Positions stay inside this object (and encrypted storage); only the
 * derived values leave it.
 */
export class RouteTrack {
  constructor(usualRoute = null) {
    this.usual = usualRoute; // [{lat, lon}] of the participant's own usual route, or null
    this.start = null;
    this.last = null;
    this.lastHeading = null;
    this.totalM = 0;
    this.stoppedSince = null;
  }

  add(fix) {
    const { t, lat, lon, accuracy } = fix;
    const reliable = accuracy <= GOOD_FIX_M;
    const here = { lat, lon };
    let stepM = 0, heading = Number.isFinite(fix.heading) ? fix.heading : null, speed = Number.isFinite(fix.speed) ? fix.speed : null;
    if (this.last && reliable) {
      stepM = haversine(this.last.p, here);
      const dt = t - this.last.t;
      if (speed === null && dt > 0) speed = stepM / dt;
      if (heading === null && stepM >= 3) heading = bearing(this.last.p, here);
      this.totalM += stepM;
    }
    if (reliable && !this.start) this.start = here;
    const moving = speed !== null && speed >= 0.3;
    if (moving) this.stoppedSince = null;
    else if (this.stoppedSince === null) this.stoppedSince = t;
    const turnDeg = heading !== null && this.lastHeading !== null ? turn(heading, this.lastHeading) : null;
    if (heading !== null) this.lastHeading = heading;
    if (reliable) this.last = { t, p: here };
    return {
      t,
      accuracyM: round(accuracy, 1),
      reliable,
      speed: speed === null ? null : round(speed, 2),
      heading: heading === null ? null : round(heading, 0),
      stepM: round(stepM, 1),
      totalM: round(this.totalM, 1),
      fromStartM: this.start && reliable ? round(haversine(this.start, here), 1) : null,
      routeM: this.usual && reliable ? round(distanceToPath(here, this.usual), 1) : null,
      turnDeg: turnDeg === null ? null : round(turnDeg, 0),
      stoppedS: this.stoppedSince === null ? 0 : round(t - this.stoppedSince, 1),
    };
  }
}

function round(x, digits) {
  const k = 10 ** digits;
  return Math.round(x * k) / k;
}

/**
 * Sound level features per half second from a level in dB: the level, a background level (the 10th percentile of
 * the last 20 s) and whether it jumped by 12 dB or more over the background (a sudden change, not a danger).
 */
export class SoundLevels {
  constructor() {
    this.recent = [];
  }

  add(t, db) {
    this.recent.push(db);
    if (this.recent.length > 40) this.recent.shift();
    const sorted = [...this.recent].sort((a, b) => a - b);
    const floor = sorted[Math.floor(sorted.length * 0.1)];
    return { t, db: round(db, 1), floorDb: round(floor, 1), sudden: db - floor >= 12 };
  }
}

/** Quality of one session: how much of each sensor is there and how good it is, with a score from 0 to 1. */
export function quality(session) {
  const start = 0, end = session.durationS ?? 0;
  const motionT = session.movement?.t ?? [];
  const fixes = session.route ?? [];
  const sound = session.sound ?? [];
  const motionHz = rate(motionT);
  const motionCover = 1 - gapShare(motionT, start, end, 0.5);
  const goodFixes = fixes.filter((f) => f.reliable).length;
  const gpsCover = 1 - gapShare(fixes.filter((f) => f.reliable).map((f) => f.t), start, end, 5);
  const accuracies = fixes.map((f) => f.accuracyM).sort((a, b) => a - b);
  const soundCover = 1 - gapShare(sound.map((s) => s.t), start, end, 2);
  const parts = { movement: motionCover * Math.min(1, (motionHz ?? 0) / 40), route: gpsCover, sound: soundCover };
  return {
    durationS: end,
    motionHz: motionHz === null ? null : round(motionHz, 1),
    motionCover: round(motionCover, 3),
    gpsFixes: fixes.length,
    gpsReliableShare: fixes.length ? round(goodFixes / fixes.length, 3) : 0,
    gpsMedianAccuracyM: accuracies.length ? accuracies[Math.floor(accuracies.length / 2)] : null,
    gpsCover: round(gpsCover, 3),
    soundCover: round(soundCover, 3),
    score: round((parts.movement + parts.route + parts.sound) / 3, 3),
  };
}

/** Even-odd test of a point against GeoJSON polygon rings ([lon, lat] pairs). */
function inRings(lon, lat, rings) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** The GBA ward that contains a point, from the ward map (web/models/citymap/boundaries.geojson), or null. */
export function wardOf(point, geojson) {
  for (const f of geojson.features ?? []) {
    if (f.properties?.kind !== "ward") continue;
    const g = f.geometry, polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    if (polys.some((rings) => inRings(point.lon, point.lat, rings))) {
      return { corporation: f.properties.corporation, ward: f.properties.ref, wardName: f.properties.name };
    }
  }
  return null;
}

const FORBIDDEN = /^(lat|lon|lng|latitude|longitude|coords?|position|audio|wave|samples|name|email|phone)$/i;

/** Throws if anything that could locate or identify the person is about to leave the phone. */
export function assertExportable(value, path = "") {
  if (Array.isArray(value)) value.forEach((v, i) => assertExportable(v, `${path}[${i}]`));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN.test(k)) throw new Error(`Not exported: ${path}.${k}`);
      assertExportable(v, `${path}.${k}`);
    }
  }
  return true;
}

/** The questionnaire after a journey; every answer is a choice except an optional note without names. */
export function questionnaire(answers) {
  const scale = (x) => Number.isInteger(x) && x >= 1 && x <= 5;
  if (!scale(answers.comfort) || !scale(answers.satisfaction)) throw new Error("Choose a value from 1 to 5.");
  if (!OUTCOMES.includes(answers.outcome)) throw new Error("Choose what happened.");
  if (!["none", "some", "all"].includes(answers.unneededCheckIns)) throw new Error("Say whether any check-in was unnecessary.");
  if (!["hand", "pocket", "bag"].includes(answers.carried)) throw new Error("Say where the phone was carried.");
  return { ...answers, note: String(answers.note ?? "").slice(0, 300) };
}

/** The file for one session, checked: schema, times in order, nothing that locates or names the person. */
export function sessionFile(meta, streams) {
  const file = { schema: SCHEMA, ...meta, ...streams };
  const t = streams.movement?.t ?? [];
  for (let i = 1; i < t.length; i++) if (t[i] < t[i - 1]) throw new Error("Movement times are out of order.");
  assertExportable(file);
  return file;
}
