// Research Mode (/study): consent, an anonymous code, sensor checks, a planned journey with marks and study
// check-ins, a questionnaire, and a researcher review with export and withdrawal. No login and no Firebase:
// everything is kept in this browser (IndexedDB) until it is exported by hand. Exact positions are encrypted with a
// key that cannot leave this browser, and they are never exported. Nothing is sent to anyone.

import { language, setLanguage, t } from "../i18n.js";
import { SoundSensor } from "../session/sensors.js";
import {
  ACTIVITIES, AREAS, ENVIRONMENTS, LEVELS, RouteTrack, SCENARIOS, SoundLevels, checkInTimes, motionFeatures, participantId,
  period, quality, questionnaire, rate, seeded, sessionFile, shuffle, wardOf,
} from "../research/fieldwork.js";

const $ = (s) => document.querySelector(s);
const STEPS = ["info", "consent", "checks", "plan", "record", "after"];
const HERE = "vigilia-fieldwork-participant";
const NO_ANSWER_S = 60;

// ------------------------------------------------------------------ storage (this browser only)
let dbPromise = null;
function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("vigilia-fieldwork", 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore("participants", { keyPath: "id" });
      d.createObjectStore("sessions", { keyPath: "id" });
      d.createObjectStore("positions", { keyPath: "session" });
      d.createObjectStore("keys", { keyPath: "participant" });
      d.createObjectStore("withdrawals", { keyPath: "participant" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
async function store(name, mode, work) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(name, mode), out = work(tx.objectStore(name));
    tx.oncomplete = () => resolve(out?.result);
    tx.onerror = () => reject(tx.error);
  });
}
const put = (name, value) => store(name, "readwrite", (s) => s.put(value));
const get = (name, key) => store(name, "readonly", (s) => s.get(key));
const all = (name) => store(name, "readonly", (s) => s.getAll());
const remove = (name, key) => store(name, "readwrite", (s) => s.delete(key));

// ------------------------------------------------------------------ encrypted positions
async function keyOf(participant) {
  const found = await get("keys", participant);
  if (found) return found.key;
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  await put("keys", { participant, key });
  return key;
}
async function seal(participant, session, points) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyOf(participant), new TextEncoder().encode(JSON.stringify(points)));
  await put("positions", { session, iv, data });
}
async function unseal(participant, session) {
  const box = await get("positions", session);
  if (!box) return null;
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: box.iv }, await keyOf(participant), box.data);
  return JSON.parse(new TextDecoder().decode(plain));
}

// ------------------------------------------------------------------ page state
let me = null; // the participant record
let rec = null; // the journey being recorded
let wards = null;
let deviceCheck = {};
$("#language").value = language();
$("#language").addEventListener("change", (e) => setLanguage(e.target.value));

function show(step) {
  for (const id of STEPS) $(`#${id}`).hidden = id !== step;
  for (const li of document.querySelectorAll("#steps li")) {
    if (li.dataset.step === step) li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
  }
  $("#review").hidden = step === "record";
  $("#stopbar").hidden = step !== "record";
  window.scrollTo({ top: 0 });
}
const say = (id, text) => ($(id).textContent = t(text));

if (!window.isSecureContext) {
  say("#enrol-status", "This address is not secure, so the phone blocks its sensors. Open http://127.0.0.1:5050/study through the USB cable (see the collection guide).");
}

// ------------------------------------------------------------------ information and consent
$("#to-consent").addEventListener("click", () => show("consent"));
const agrees = [...document.querySelectorAll(".agree")];
const consentReady = () => {
  $("#enrol").disabled = !(agrees.every((c) => c.checked) && ($("#approval").value.trim() || $("#self-test").checked));
};
for (const box of [...agrees, $("#self-test")]) box.addEventListener("change", consentReady);
$("#approval").addEventListener("input", consentReady);

$("#enrol").addEventListener("click", async () => {
  const id = participantId();
  const seed = [...id].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7);
  me = {
    id, enrolledAt: new Date().toISOString(), approval: $("#approval").value.trim(), selfTest: $("#self-test").checked,
    consent: { version: 1, items: agrees.length }, scenarioOrder: shuffle(SCENARIOS.map((s) => s.id), seeded(seed)), scenarioNext: 0, usualSession: null,
  };
  await put("participants", me);
  localStorage.setItem(HERE, id);
  enterChecks();
});
$("#participant").addEventListener("change", async (e) => {
  if (!e.target.value) return;
  me = await get("participants", e.target.value);
  localStorage.setItem(HERE, me.id);
  enterChecks();
});

function enterChecks() {
  $("#who").textContent = `${t("Your anonymous code")}: ${me.id}${me.selfTest ? ` · ${t("self-test")}` : ""}`;
  $("#withdraw").disabled = false;
  show("checks");
  review();
}

// ------------------------------------------------------------------ sensor checks
async function motionPermission() {
  if (typeof DeviceMotionEvent === "undefined") throw new Error("This browser has no movement sensors.");
  // Some browsers ask first (iOS Safari; some desktop builds answer "denied" when there is no sensor). The answer is
  // kept, and whether readings really arrive is what the checks and the quality report rely on.
  if (typeof DeviceMotionEvent.requestPermission === "function") {
    deviceCheck.motionPermission = await DeviceMotionEvent.requestPermission().catch(() => "error");
  }
}
$("#check-motion").addEventListener("click", async () => {
  try {
    await motionPermission();
    say("#motion-status", "Measuring… keep the phone still.");
    const rows = [];
    let gyro = false;
    const on = (e) => {
      const a = e.accelerationIncludingGravity, r = e.rotationRate;
      if (a?.x == null) return;
      if (r?.alpha != null) gyro = true;
      rows.push([e.timeStamp / 1000, a.x, a.y, a.z, r?.beta ?? 0, r?.gamma ?? 0, r?.alpha ?? 0]);
    };
    addEventListener("devicemotion", on);
    await new Promise((r) => setTimeout(r, 10000));
    removeEventListener("devicemotion", on);
    if (rows.length < 20) throw new Error("No movement readings arrived. This browser or phone may not give them.");
    const hz = rate(rows.map((r) => r[0])), f = motionFeatures(rows);
    deviceCheck = { ...deviceCheck, motionHz: Math.round(hz), gyroscope: gyro, gravity: +f.accMag.toFixed(2), stillNoise: +f.variability.toFixed(3) };
    $("#motion-status").textContent = `${t("Readings per second")}: ${deviceCheck.motionHz} · ${t(gyro ? "gyroscope present" : "no gyroscope")} · ${t("gravity")} ${deviceCheck.gravity} m/s² · ${t("noise")} ${deviceCheck.stillNoise}`;
  } catch (error) {
    say("#motion-status", error.message);
  }
});

$("#check-gps").addEventListener("click", () => {
  if (!navigator.geolocation) return say("#gps-status", "This browser has no location.");
  say("#gps-status", "Looking for GPS…");
  let best = Infinity;
  const watch = navigator.geolocation.watchPosition((p) => {
    best = Math.min(best, p.coords.accuracy);
    $("#gps-status").textContent = `${t("Accuracy")}: ±${Math.round(p.coords.accuracy)} m (${t("best")} ±${Math.round(best)} m) · ${t(best <= 25 ? "good enough" : "still weak: move away from tall buildings")}`;
    deviceCheck.gpsBestM = Math.round(best);
  }, (error) => say("#gps-status", error.code === 1 ? "Location was not allowed." : "No position yet."), { enableHighAccuracy: true, maximumAge: 0 });
  setTimeout(() => navigator.geolocation.clearWatch(watch), 30000);
});

$("#check-sound").addEventListener("click", async () => {
  const sensor = new SoundSensor(() => performance.now() / 1000);
  try {
    say("#sound-status", "Loading the sound model…");
    await sensor.start();
    const analyser = sensor.context.createAnalyser();
    sensor.source.connect(analyser);
    const levels = [];
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 500));
      levels.push(level(analyser));
    }
    deviceCheck.soundFrames = sensor.frames.length;
    $("#sound-status").textContent = `${t("Sound level")}: ${Math.round(Math.max(...levels))} dB · ${t("sound model frames")}: ${sensor.frames.length}`;
  } catch (error) {
    say("#sound-status", error.message || "The microphone is blocked.");
  } finally {
    sensor.stop();
  }
});
$("#wake-status").textContent = t("wakeLock" in navigator ? "The screen will stay on while recording." : "This browser cannot keep the screen on: set the screen timeout to 10 minutes or more.");

function level(analyser) {
  const buf = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(buf);
  const rms = Math.sqrt(buf.reduce((s, x) => s + x * x, 0) / buf.length);
  return 20 * Math.log10(Math.max(rms, 1e-6)); // dB relative to full scale
}

// ------------------------------------------------------------------ planning
for (const [region, places] of Object.entries(AREAS)) {
  const group = document.createElement("optgroup");
  group.label = t(region);
  for (const place of places) group.append(new Option(place, `${region}|${place}`));
  $("#area").append(group);
}
$("#area").append(new Option(t("Somewhere else (the ward is read from the map)"), "Other|"));
for (const [value, label] of ENVIRONMENTS) $("#environment").append(new Option(t(label), value));
$("#scenario").append(new Option(t("None"), ""));
for (const s of SCENARIOS) $("#scenario").append(new Option(`${s.id} · ${t(s.name)}`, s.id));
for (const a of ACTIVITIES) {
  const label = document.createElement("label");
  label.className = "check";
  label.innerHTML = `<input type="checkbox" name="activity" value="${a.id}"><span><b></b><br><span class="small muted"></span></span>`;
  label.querySelector("b").textContent = `${a.id} · ${t(a.name)}`;
  label.querySelector(".muted").textContent = t(a.truth);
  $("#activities").append(label);
}
$("#to-plan").addEventListener("click", () => {
  $("#use-usual-wrap").hidden = !me?.usualSession;
  const now = period(new Date());
  $("#plan-status").textContent = now === "outside-study-hours" ? t("It is outside study hours (6:00 to 19:00). Plan the journey for daylight or early evening.") : "";
  show("plan");
});
$("#suggest").addEventListener("click", () => {
  $("#scenario").value = me.scenarioOrder[me.scenarioNext % me.scenarioOrder.length];
});

// ------------------------------------------------------------------ recording
const clock = () => (performance.now() - rec.startPerf - rec.pausedMs) / 1000;
let wake = null;
async function keepAwake() {
  try {
    wake = await navigator.wakeLock?.request("screen");
  } catch {
    wake = null;
  }
}

$("#start").addEventListener("click", async () => {
  const activities = [...document.querySelectorAll('input[name="activity"]:checked')].map((c) => c.value);
  const [region, place] = $("#area").value.split("|");
  const plannedMin = Number($("#minutes").value);
  if (period(new Date()) === "outside-study-hours" && !me.selfTest) return say("#plan-status", "Recording is for study hours only (6:00 to 19:00).");
  try {
    await motionPermission();
  } catch (error) {
    return say("#plan-status", error.message);
  }
  const usual = $("#use-usual").checked && me.usualSession ? await unseal(me.id, me.usualSession).catch(() => null) : null;
  rec = {
    id: `${me.id}-${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}`,
    participant: me.id, selfTest: me.selfTest, approval: me.approval, startedAt: new Date().toISOString(),
    weekday: new Date().getDay(), period: period(new Date()), plannedMin, region, area: place || null, environment: $("#environment").value,
    activities, scenario: $("#scenario").value || null, checkInPlan: checkInTimes(plannedMin, Number($("#checkins").value)),
    usualRoute: Boolean(usual), saveUsual: $("#save-usual").checked, device: { ...deviceCheck, platform: navigator.userAgentData?.platform ?? null },
    language: language(), ward: null,
    startPerf: performance.now(), pausedMs: 0, pausedAt: null, pauses: [], hidden: [],
    movement: { t: [], ax: [], ay: [], az: [], gx: [], gy: [], gz: [] }, route: [], positions: [], sound: [], soundModel: [],
    marks: [], checkins: [], nextCheckIn: 0, track: new RouteTrack(usual), levels: new SoundLevels(),
  };
  rec.onMotion = (e) => {
    if (rec.pausedAt !== null) return;
    const a = e.accelerationIncludingGravity, r = e.rotationRate;
    if (a?.x == null) return;
    const m = rec.movement;
    m.t.push(+((e.timeStamp - rec.startPerf - rec.pausedMs) / 1000).toFixed(3));
    m.ax.push(+a.x.toFixed(3)); m.ay.push(+a.y.toFixed(3)); m.az.push(+a.z.toFixed(3));
    m.gx.push(+(r?.beta ?? NaN).toFixed(2)); m.gy.push(+(r?.gamma ?? NaN).toFixed(2)); m.gz.push(+(r?.alpha ?? NaN).toFixed(2));
  };
  addEventListener("devicemotion", rec.onMotion);
  if (navigator.geolocation) {
    rec.watch = navigator.geolocation.watchPosition((p) => {
      if (rec.pausedAt !== null) return;
      const fix = { t: +clock().toFixed(2), lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, speed: p.coords.speed, heading: p.coords.heading };
      rec.positions.push([fix.t, fix.lat, fix.lon, Math.round(fix.accuracy)]);
      rec.route.push(rec.track.add(fix));
      if (!rec.ward && fix.accuracy <= 50) findWard(fix);
    }, () => {}, { enableHighAccuracy: true, maximumAge: 0 });
  }
  rec.sensor = new SoundSensor(clock);
  rec.sensor.start().then(() => {
    rec.soundStartS = clock();
    rec.analyser = rec.sensor.context.createAnalyser();
    rec.sensor.source.connect(rec.analyser);
  }).catch(() => (rec.soundError = "microphone unavailable"));
  await keepAwake();
  drawMarks();
  $("#practice-help").hidden = !activities.includes("A11");
  rec.tick = setInterval(tick, 500);
  rec.autosave = setInterval(() => saveDraft().catch(() => {}), 60000);
  show("record");
});

async function findWard(fix) {
  try {
    wards ??= await (await fetch("/models/citymap/boundaries.geojson")).json();
    rec.ward = wardOf(fix, wards) ?? { corporation: null, ward: null, wardName: "outside the GBA wards" };
  } catch {
    rec.ward = null;
  }
}

function tick() {
  if (!rec || rec.pausedAt !== null) return;
  const now = clock();
  if (rec.analyser) rec.sound.push(rec.levels.add(+now.toFixed(1), level(rec.analyser)));
  rec.sensor?.update(now);
  const s = Math.floor(now);
  $("#clock").textContent = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  const last = rec.route.at(-1), m = rec.movement.t;
  const recent = m.filter((x) => x > now - 2);
  $("#live").replaceChildren(...[
    ["Movement", `${Math.round(recent.length / 2)} /s`],
    ["GPS", last ? `±${Math.round(last.accuracyM)} m` : t("waiting")],
    ["Sound", rec.sound.length ? `${Math.round(rec.sound.at(-1).db)} dB` : t(rec.soundError ? "off" : "starting")],
    ["Ward", rec.ward ? `${rec.ward.wardName ?? "—"}` : t("not known yet")],
  ].flatMap(([k, v]) => [Object.assign(document.createElement("dt"), { textContent: t(k) }), Object.assign(document.createElement("dd"), { textContent: v })]));
  const due = rec.checkInPlan[rec.nextCheckIn];
  if (due !== undefined && now >= due && !$("#checkin").open) {
    rec.nextCheckIn++;
    deliver({ plannedS: due, source: "study check-in" });
  }
  const open = rec.checkins.at(-1);
  if (open && open.answer === null && now - open.deliveredS >= NO_ANSWER_S) close(open, "no-answer");
}

function drawMarks() {
  $("#marks").replaceChildren();
  for (const id of rec.activities) {
    const a = ACTIVITIES.find((x) => x.id === id), row = document.createElement("div");
    row.className = "study-row";
    const name = document.createElement("span");
    name.textContent = `${id} · ${t(a.name)}`;
    const start = Object.assign(document.createElement("button"), { type: "button", textContent: t("Starts now") });
    const end = Object.assign(document.createElement("button"), { type: "button", textContent: t("Ends now"), disabled: true });
    start.addEventListener("click", () => mark({ activity: id, edge: "start" }, start, end));
    end.addEventListener("click", () => mark({ activity: id, edge: "end" }, end, null));
    row.append(name, start, end);
    $("#marks").append(row);
  }
}
function mark(what, used, next) {
  rec.marks.push({ ...what, t: +clock().toFixed(2), by: "participant" });
  if (used) used.disabled = true;
  if (next) next.disabled = false;
  navigator.vibrate?.(60);
}
$("#uneasy").addEventListener("click", () => mark({ kind: "discomfort" }));
$("#practice-help").addEventListener("click", () => deliver({ plannedS: null, source: "practice help button", level: 3 }));

// Study check-ins (Objective 2): delivery and answer times, and what the person chose. Levels 3 and 4 are practice
// screens with a mock contact; nothing is ever sent, and silence is recorded as silence, never as consent or danger.
function deliver({ plannedS, source, level = 2 }) {
  const c = { n: rec.checkins.length + 1, plannedS, source, deliveredS: +clock().toFixed(2), visible: document.visibilityState === "visible", levels: [level], answer: null, answeredS: null, delayS: null, language: language() };
  rec.checkins.push(c);
  navigator.vibrate?.([200, 100, 200]);
  screen(c, level);
  $("#checkin").showModal();
}
function screen(c, level) {
  const actions = $("#checkin-actions");
  actions.replaceChildren();
  const add = (label, fn, cls = "") => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: t(label), className: cls });
    b.addEventListener("click", fn);
    actions.append(b);
  };
  $("#checkin-title").textContent = `${t("Level")} ${level} · ${t(LEVELS[level])}`;
  if (level === 2) {
    say("#checkin-text", "Study check-in: are you all right?");
    add("I am fine", () => close(c, "fine"), "primary");
    add("Not sure", () => step(c, "unsure", 3));
    add("I want help (practice)", () => step(c, "help", 3));
  } else if (level === 3) {
    say("#checkin-text", "Practice: VIGILIA would offer to tell your study contact. Nothing is sent.");
    add("Yes, tell my study contact (practice)", () => step(c, "accept-contact", 4), "primary");
    add("No, thank you", () => close(c, "refuse-contact"));
  } else {
    say("#checkin-text", "Practice emergency options. A real request would need your confirmation. Nothing is sent now.");
    add("Confirm (practice: nothing is sent)", () => close(c, "confirmed-practice"), "danger");
    add("Cancel the request", () => close(c, "cancelled"));
  }
}
function step(c, answer, level) {
  if (c.answeredS === null) {
    c.answeredS = +clock().toFixed(2);
    c.delayS = +(c.answeredS - c.deliveredS).toFixed(2);
  }
  c.steps = [...(c.steps ?? []), answer];
  c.levels.push(level);
  screen(c, level);
}
function close(c, answer) {
  if (c.answeredS === null && answer !== "no-answer") {
    c.answeredS = +clock().toFixed(2);
    c.delayS = +(c.answeredS - c.deliveredS).toFixed(2);
  }
  c.answer = answer;
  c.sent = false; // the study never sends anything
  if ($("#checkin").open) $("#checkin").close();
  if (answer === "no-answer") say("#record-title", "Recording · a study check-in went unanswered. Nothing was sent.");
}

$("#pause").addEventListener("click", () => {
  if (rec.pausedAt === null) {
    rec.pausedAt = performance.now();
    rec.pauses.push({ fromS: +clock().toFixed(2) });
    say("#pause", "Resume");
  } else {
    rec.pausedMs += performance.now() - rec.pausedAt;
    rec.pausedAt = null;
    rec.pauses.at(-1).toS = +clock().toFixed(2);
    say("#pause", "Pause recording");
  }
});
document.addEventListener("visibilitychange", () => {
  if (!rec || rec.stopped) return;
  if (document.visibilityState === "hidden") rec.hidden.push({ fromS: +clock().toFixed(2) });
  else {
    if (rec.hidden.at(-1)) rec.hidden.at(-1).toS = +clock().toFixed(2);
    keepAwake();
  }
});

$("#stop").addEventListener("click", () => {
  if (rec.pausedAt !== null) $("#pause").click();
  rec.stopped = true;
  rec.durationS = +clock().toFixed(2);
  clearInterval(rec.tick);
  clearInterval(rec.autosave);
  removeEventListener("devicemotion", rec.onMotion);
  if (rec.watch !== undefined) navigator.geolocation.clearWatch(rec.watch);
  rec.sensor?.stop();
  wake?.release?.().catch?.(() => {});
  const open = rec.checkins.at(-1);
  if (open && open.answer === null) close(open, "journey-stopped");
  show("after");
});

// ------------------------------------------------------------------ saving
function fileOf(r, answers = null) {
  const offset = r.soundStartS ?? 0;
  const meta = {
    session: r.id, participant: r.participant, selfTest: r.selfTest, approval: r.approval, startedAt: r.startedAt, weekday: r.weekday,
    period: r.period, plannedMin: r.plannedMin, durationS: r.durationS ?? (r === rec && !r.stopped ? +clock().toFixed(2) : null), region: r.region, area: r.area, environment: r.environment,
    ward: r.ward, activities: r.activities, scenario: r.scenario, checkInPlan: r.checkInPlan, usualRoute: r.usualRoute, device: r.device,
    language: r.language, pauses: r.pauses, hidden: r.hidden, soundError: r.soundError ?? null,
  };
  const streams = {
    movement: r.movement, route: r.route, sound: r.sound,
    soundModel: (r.sensor?.frames ?? r.soundModel).map((f) => ({ t: +(f.startS + offset).toFixed(2), llr: +f.llr.toFixed(3) })),
    marks: r.marks, checkins: r.checkins, questionnaire: answers,
  };
  return sessionFile(meta, streams);
}
async function saveDraft() {
  const file = fileOf(rec);
  await put("sessions", { id: rec.id, participant: rec.participant, status: "interrupted", file, quality: quality(file), review: { accepted: false, reason: "interrupted" } });
}
$("#save").addEventListener("click", async () => {
  try {
    const n = (id) => ($(id).value === "" ? null : Number($(id).value));
    const answers = questionnaire({
      comfort: n("#q-comfort"), outcome: $("#q-outcome").value, unneededCheckIns: $("#q-unneeded").value, satisfaction: n("#q-satisfaction"),
      carried: $("#q-carried").value, note: $("#q-note").value,
    });
    const file = fileOf(rec, answers);
    await put("sessions", { id: rec.id, participant: rec.participant, status: "saved", file, quality: quality(file), review: { accepted: !rec.selfTest, reason: rec.selfTest ? "self-test" : "" } });
    await seal(rec.participant, rec.id, rec.positions);
    if (rec.scenario) me.scenarioNext++;
    if (rec.saveUsual) me.usualSession = rec.id;
    await put("participants", me);
    rec = null;
    say("#after-status", "Saved on this phone.");
    show("checks");
    review();
  } catch (error) {
    say("#after-status", error.message);
  }
});
$("#discard").addEventListener("click", async () => {
  await remove("sessions", rec.id).catch(() => {});
  rec = null;
  show("checks");
  review();
});

// ------------------------------------------------------------------ researcher review, export and withdrawal
async function review() {
  const sessions = (await all("sessions")).sort((a, b) => b.id.localeCompare(a.id));
  $("#sessions").replaceChildren();
  if (!sessions.length) {
    $("#sessions").append(Object.assign(document.createElement("p"), { className: "small muted", textContent: t("No journeys on this phone yet.") }));
  }
  for (const s of sessions) {
    const q = s.quality, f = s.file, row = document.createElement("div");
    row.className = "study-session";
    const head = document.createElement("p");
    head.className = "small";
    head.textContent = [
      f.session, f.selfTest ? t("self-test") : null, t(s.status), `${Math.round((q.durationS ?? 0) / 60)} min`, f.ward?.wardName ?? f.area ?? "",
      `${t("quality")} ${q.score}`, `${t("movement")} ${q.motionHz ?? "—"}/s`, `GPS ±${q.gpsMedianAccuracyM ?? "—"} m`,
    ].filter(Boolean).join(" · ");
    const keep = Object.assign(document.createElement("input"), { type: "checkbox", checked: s.review.accepted });
    const keepLabel = Object.assign(document.createElement("label"), { className: "check" });
    keepLabel.append(keep, t("Accepted for the study"));
    const reason = Object.assign(document.createElement("input"), { value: s.review.reason ?? "", maxLength: 120, placeholder: t("Reason if not accepted") });
    const reasonWrap = Object.assign(document.createElement("span"), { className: "input" });
    reasonWrap.append(reason);
    const persist = () => put("sessions", { ...s, review: { accepted: keep.checked, reason: reason.value, by: "researcher", at: new Date().toISOString() } });
    keep.addEventListener("change", persist);
    reason.addEventListener("change", persist);
    const out = Object.assign(document.createElement("button"), { type: "button", textContent: t("Export") });
    out.addEventListener("click", () => download([s], `vigilia-${f.session}`));
    const del = Object.assign(document.createElement("button"), { type: "button", className: "ghost", textContent: t("Delete") });
    del.addEventListener("click", async () => {
      if (!confirm(t("Delete this journey from this phone? It cannot be undone."))) return;
      await remove("sessions", s.id);
      await remove("positions", s.id);
      review();
    });
    const actions = Object.assign(document.createElement("div"), { className: "study-row" });
    actions.append(out, del);
    row.append(head, keepLabel, reasonWrap, actions);
    $("#sessions").append(row);
  }
  const people = await all("participants");
  $("#participant").replaceChildren(new Option(t("Choose a code"), ""), ...people.map((p) => new Option(`${p.id}${p.selfTest ? ` (${t("self-test")})` : ""}`, p.id)));
  $("#pick-wrap").hidden = !people.length;
}

async function download(sessions, name) {
  const bundle = { schema: "vigilia-fieldwork-bundle-1", exportedAt: new Date().toISOString(), sessions: sessions.map((s) => ({ ...s.file, review: s.review, quality: s.quality })) };
  const text = new Blob([JSON.stringify(bundle)]).stream().pipeThrough(new CompressionStream("gzip"));
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await new Response(text).blob());
  link.download = `${name}.json.gz`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  say("#review-status", "Exported. Copy the file to the study laptop's data/raw/consented_sessions folder.");
}
$("#export-all").addEventListener("click", async () => {
  const sessions = (await all("sessions")).filter((s) => s.review.accepted && s.status === "saved");
  if (!sessions.length) return say("#review-status", "No accepted journeys to export.");
  download(sessions, `vigilia-journeys-${new Date().toISOString().slice(0, 10)}`);
});
$("#export-withdrawals").addEventListener("click", async () => {
  const list = await all("withdrawals");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify({ schema: "vigilia-withdrawals-1", withdrawals: list }, null, 1)], { type: "application/json" }));
  link.download = "vigilia-withdrawals.json";
  link.click();
});
$("#withdraw").addEventListener("click", async () => {
  if (!me || !confirm(t("Withdraw this participant? Every journey of this code on this phone is deleted, and the study laptop deletes its copies too. It cannot be undone."))) return;
  for (const s of (await all("sessions")).filter((x) => x.participant === me.id)) {
    await remove("sessions", s.id);
    await remove("positions", s.id);
  }
  await remove("keys", me.id);
  await remove("participants", me.id);
  await put("withdrawals", { participant: me.id, at: new Date().toISOString() });
  localStorage.removeItem(HERE);
  me = null;
  $("#withdraw").disabled = true;
  say("#review-status", "Withdrawn. Export the withdrawal list for the study laptop.");
  show("info");
  review();
});

// ------------------------------------------------------------------ start
const remembered = localStorage.getItem(HERE);
if (remembered) {
  get("participants", remembered).then((p) => {
    if (p) {
      me = p;
      enterChecks();
    }
  });
}
review();
