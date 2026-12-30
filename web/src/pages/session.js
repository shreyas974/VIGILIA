// A live journey. Plan it (../session/plan.js), follow it on the real map, see how concerned VIGILIA is
// and why, answer its question, ask for help, and look back at the end. The sensors and the decisions are
// in ../session/live.js, the five levels in ../session/decision.js and the words in ../ui/journey.js. Help
// goes out only when the person asks for it, or after a countdown they switched on and did not cancel.

import { configFromJson } from "../types.js";
import { rulesV2FromJson } from "../forecast/concern-v2.js";
import { shortFromJson } from "../forecast/short.js";
import { MotionSensor } from "../forecast/movement.js";
import { UPDATE_S } from "../session/controller.js";
import { LIVE_MAX_S, LiveSession } from "../session/live.js";
import { replyTimes } from "../session/decision.js";
import { ResponseAware } from "../session/response-aware.js";
import { Hints } from "../session/hints.js";
import { SpokenCheck, speaks } from "../session/spoken-check.js";
import { mountPlan } from "../session/plan.js";
import { mountSteps, peopleHtml } from "../session/plan-steps.js";
import { journeyMap } from "../session/journey-map.js";
import { corridorStore } from "../session/route.js";
import { HelpDelivery, backgroundAlert, explicitAlert } from "../session/help-request.js";
import { HelpStatus } from "../session/help-status.js";
import { SharedAlerts } from "../session/shared-alerts.js";
import { rememberLeft } from "../session/left-walk.js";
import { guardLeaving } from "../session/leave-guard.js";
import { mountWalkCompanion } from "../session/walk-companion.js";
import { LocationSharing } from "../session/location-share.js";
import { offerFeedback } from "../session/collect.js";
import { formatDistance, loadPlaces, nearest } from "../nearby.js";
import { lightingAt, loadMap } from "../route/planner.js";
import { connection } from "../connection.js";
import { call, contacts as loadContacts, watchSeen } from "../firebase.js";
import { t } from "../i18n.js";
import { recipients } from "../guard.js";
import { readings } from "../environment/readings.js";
import { showIn, statusStack } from "../ui/connection-banner.js";
import { mountHelpStrip } from "../ui/help-strip.js";
import { appShell, esc, icon, toast } from "../ui/shell.js";
import {
  LEVELS, confidenceText, contactStates, hintText, historyRows, lastJourney, lastedText, nextHtml, reasons, recentHtml, recentRows, sensorRows, sensorsHtml,
  spokenQuestion, statesHtml, stepsHtml, traceRow, trendText, whyLevel, STATUS,
} from "../ui/journey.js";
import { insightHtml as signalsHtml } from "../ui/insight.js";
import { play } from "../ui/motion.js";
import { provide } from "../assistant/state.js";

const { user, profileKnown } = await appShell("journey");
const $ = (s) => document.querySelector(s);
for (const el of document.querySelectorAll("main [data-icon]")) if (!el.firstChild) el.innerHTML = icon(el.dataset.icon);

const plan = mountPlan($("[data-view=choose]"));
const map = journeyMap($("#route-map"), $("#recenter"));
const companion = mountWalkCompanion({
  options: $("#walk-companion-options"), panel: $("#walk-companion-live"),
});
/** What the assistant said a while ago takes no room from the next question or from a walk. */
const putAway = () => document.querySelector(".voice-strip [data-close]:not([hidden])")?.click();
// One question at a time; the last page repeats the answers.
const questions = mountSteps($("[data-view=choose]"), {
  read() {
    const { mode, corridor, destination } = plan.read(), to = corridor?.name ?? destination?.n;
    const names = people?.filter((c) => c.status === "accepted").map((c) => c.name) ?? [];
    const check = $("[data-interval]").value;
    return [
      [1, "Going to", to ?? (mode === "ride" ? "By bus, metro or cab" : "No destination"), Boolean(to)],
      [2, "Told if you ask", names.length ? names.join(", ") : people ? "Nobody yet" : "Your accepted contacts", names.length > 0],
      [3, "Notices", $("#listen-on").checked ? "Sound, movement and location" : "Movement and location"],
      [3, "Timed check-in", check === "0" ? "None" : `After ${check} minutes`],
    ];
  },
  onPeople: () => showPeople(),
  onShow() {
    putAway();
    plan.shown();
  },
});

let autoHelp = false; // the person switched automatic help requests on (Settings)
profileKnown.then(({ me }) => {
  autoHelp = me.autoHelp === true;
  allowCountdown();
});

let accepted = null; // the accepted contacts, or null while they are not known
let people = null; // every contact, for the names
let shown = "choose"; // the view on screen
let models = null;
let session = null;
let steps = null; // this journey's Decision
const explained = new WeakMap(); // for a decision that asked: why that level, as it was then
let hints = null;
let hint = null; // the hint on the screen
let timer = null;
let startedAt = null;
let trace = []; // what the insights draw: numbers and states, never a position
let helpDelivery = null; // this session's help requests and record-only alerts
let deliveredAlerts = new Set();
let helpTicket = null; // the newest help request (a promise), the one Share is for
let lastHelp = null; // the alert of that request, to send it again when the person presses for it
let shareDeclined = false;
let locationSharing = null;
let seen = null; // { count, stop } for the newest delivered request
const everySharing = []; // and those of earlier sessions on this page, which may have something to clear
const sharedAlerts = new SharedAlerts();
let hiddenAt = null;
let heardOnce = false;

const EVENT_TEXT = {
  start: ["Journey started", "Monitoring on this device.", "play", ""],
  check: ["Check-in recorded", "VIGILIA asked if you are okay.", "chat", ""],
  reply_ok: ["User response", "I'm okay.", "check", ""],
  reply_help: ["User response", "Asked for help options.", "lifebuoy", "coral"],
  sos: ["Help requested", "You asked for help now.", "lifebuoy", "coral"],
  alert: ["Contact alert", "Recorded in your account. Contacts get only requests you made or allowed.", "bell", "coral"],
  location_approved: ["Sharing decision", "You approved sharing your location.", "pin", ""],
  location_declined: ["Sharing decision", "Declined.", "pin", ""],
  emergency_confirmed: ["Emergency confirmed", "You confirmed an emergency.", "phone", "coral"],
  dialler_opened: ["Dialler opened", "You chose to call 112.", "phone", "coral"],
  end: ["Journey ended", "You ended the journey.", "stop", ""],
};

const insightHtml = (rows) => signalsHtml(rows, { soundLimit: models.rules.sound.llr });
const clockText = (s) => `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const running = () => Boolean(session?.controller && !session.controller.ended);
const lastDecision = () => session?.controller?.decisions.at(-1) ?? null;
/** New words for a place that is read out when it changes; the same words are left alone. */
function put(place, words) {
  const el = $(place);
  if (el.dataset.words !== words) el.dataset.words = el.textContent = words;
}
function draw(place, html) {
  const el = $(place);
  if (el.drawn !== html) el.innerHTML = el.drawn = html;
}

function view(name) {
  let section = null;
  for (const v of document.querySelectorAll("[data-view]")) {
    v.hidden = v.dataset.view !== name;
    if (!v.hidden) section = v;
  }
  shown = name;
  if (name !== "next") $("#check-waiting").hidden = true;
  drawHelp();
  const active = running() && name !== "ended" && name !== "choose";
  document.body.classList.toggle("walk-active", active);
  dispatchEvent(new CustomEvent("vigilia:walk-state", { detail: { active, view: name } }));
  scrollTo({ top: 0, behavior: "instant" });
  if (name === "check" || name === "next") document.querySelector(".drawer:not([hidden]) .sheet-head button")?.click(); // an open conversation makes room for the answer
  if (name === "check") play(section.querySelector(".check-card"), "arrive");
  if (name === "choose") plan.shown();
  document.body.classList.toggle("is-asking", name === "check");
}

/** The accepted contacts, from the server. Fails when it cannot be reached; never guesses "none". */
async function refreshContacts() {
  people = await loadContacts(user.uid);
  accepted = people.filter((c) => c.status === "accepted").map((c) => ({ id: c.id, accepted: true }));
  if (session) session.contacts = accepted;
  companion.setContacts(accepted.length);
  allowCountdown();
  return accepted;
}
/** Who would get a request, on the plan's second question. The answer of the server, never a guess. */
async function showPeople() {
  try {
    await refreshContacts();
  } catch {
    people = null;
  }
  $("#plan-people").innerHTML = peopleHtml(people);
  $("#plan-when").textContent = autoHelp && accepted?.length
    ? "Nothing is sent when you start. A request goes out when you ask for help, or when the countdown you switched on in Settings runs out."
    : "Nothing is sent when you start. A request goes out only when you ask for help.";
}
/** The countdown runs only for somebody who switched it on and has an accepted contact. */
function allowCountdown() {
  if (steps) steps.countdown = autoHelp && Boolean(accepted?.length);
}

// 1. Start
const CONTACTS_WAIT_MS = 4000; // a walk is not held up for longer than this
const settings = (name) => fetch(`/models/${name}`, { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
async function prepare() {
  if (models) return;
  const [engine, rules, movement, short, route] = await Promise.all(
    ["engine_v1.json", "concern_rules_v2.json", "movement_v1.json", "short_forecast_v1.json", "route_web.json"].map(settings));
  if (!engine || !rules) throw new Error("Could not load the journey model. Check your connection and try again.");
  models = {
    config: configFromJson(engine.config), rules: rulesV2FromJson(rules),
    movementModel: movement?.model ?? null, shortModel: short && shortFromJson(short), routeModel: route,
  };
}

$("#start").onclick = async () => {
  const button = $("#start");
  button.disabled = true;
  $("#choose-error").hidden = true;
  try {
    // An iPhone lets a page ask for motion only straight after the tap, so this comes first.
    const motion = $("#live-consent").checked ? MotionSensor.ask() : null;
    if (!motion) throw new Error("Please tick the box to confirm you understand how live sessions work.");
    await prepare();
    accepted = null;
    await Promise.race([refreshContacts().catch(() => {}), new Promise((resolve) => setTimeout(resolve, CONTACTS_WAIT_MS))]);
    if (!accepted) toast("Your contacts could not be loaded. VIGILIA will look again when you ask for help.");
    button.lastChild.textContent = "Starting… answer your browser's questions";
    const { mode, corridor, destination } = plan.read();
    const next = new LiveSession({ ...models, corridor, mode, motion, listen: $("#listen-on").checked, contacts: accepted ?? [], policy: () => steps });
    session = next;
    try {
      await next.start();
    } catch (error) {
      next.stop();
      session = null;
      throw error;
    }
    begin(destination);
  } catch (error) {
    $("#choose-error").textContent = error?.message || "The journey could not start. Check your microphone and try again.";
    $("#choose-error").hidden = false;
  } finally {
    button.disabled = false;
    button.lastChild.textContent = "Start monitoring";
  }
};

/** The sensors run: set everything of the last journey back and follow this one. */
function begin(destination) {
  session.contacts = accepted ?? []; // they may have arrived while the sensors were starting
  if (session.notes.length) toast(session.notes.join(" "));
  steps = new ResponseAware({ usual: replyTimes.wait() }); // Objective 2: see OBJECTIVE_2_RESULTS.md
  hints = new Hints({ lighting: streetLighting, openPlace });
  hint = null;
  allowCountdown();
  trace = [];
  deliveredAlerts = new Set();
  [helpTicket, lastHelp] = [null, null];
  seen?.stop();
  seen = null;
  session.id = `s${Date.now().toString(36)}`;
  const sessionId = session.id;
  helpDelivery = new HelpDelivery((alert) => call("recordAlert", { ...alert, sessionId, live: true }));
  locationSharing = new LocationSharing({
    share: (payload) => {
      sharedAlerts.remember(user.uid, payload.alertId);
      return call("shareLocation", payload);
    },
    stop: async (payload) => {
      await call("stopSharingLocation", payload);
      sharedAlerts.forget(payload.alertId);
    },
  });
  everySharing.push(locationSharing);
  helpStatus.reset();
  session.save = $("#save").checked;
  startedAt = new Date();
  heardOnce = false;
  hiddenAt = null;
  for (const id of ["mic-banner", "hidden-banner", "cap-banner", "gps-notice", "sharing-banner", "hint"]) $(`#${id}`).hidden = true;
  $("#ended-sub").textContent = "What VIGILIA noticed and what you answered.";
  $("#journey-sub").textContent = destination ? `To ${destination.n}` : session.corridor ? session.corridor.name : session.mode === "ride" ? "By bus, metro or cab" : "Walking, no route chosen";
  putAway();
  view("active");
  companion.start(accepted?.length ?? null);
  map.start(session.corridor);
  clearInterval(timer);
  timer = setInterval(tick, UPDATE_S * 1000);
  tick();
}

// 2. Every five seconds
function tick() {
  if (!running()) return;
  companion.draw();
  if (session.timeS >= LIVE_MAX_S) {
    finish({ autoEnded: true });
    return;
  }
  const decision = session.step();
  render(decision);
  for (const action of decision.actions) act(action, decision);
}

function render(decision) {
  const concern = decision.ahead;
  giveHint(concern);
  const step = steps.update(session.timeS, concern);
  if (!trace.length || trace.at(-1).t !== Math.round(concern.timeS)) trace.push(traceRow(concern, step.level, session.lastFix));
  carryOut(step, concern);
  $("#clock-text").textContent = clockText(session.timeS);
  const remainingS = Math.max(0, LIVE_MAX_S - session.timeS);
  $("#cap-banner").hidden = remainingS > 900;
  if (remainingS <= 900) $("#cap-banner-text").textContent = `This journey will end automatically in ${Math.max(1, Math.ceil(remainingS / 60))} min (3-hour limit).`;

  // How concerned, and why
  const level = steps.requested ? "requested" : concern.state;
  $("#concern").dataset.state = level;
  put("#now-status", STATUS[level]);
  put("#level-name", LEVELS[level][0]);
  draw("#level-why", (level === "requested" ? [LEVELS.requested[1]] : reasons(concern)).map((r) => `<li>${esc(r)}</li>`).join(""));
  const [trend, trendWhy] = trendText(concern.trend), sure = confidenceText(concern.confidence);
  put("#trend", trend);
  put("#trend-why", trendWhy);
  put("#confidence", sure.name);
  draw("#confidence-why", sure.why.map((w) => `<span>${esc(w)}</span>`).join(" "));
  draw("#recent", recentHtml(recentRows(concern, session.events, session.timeS)));
  $("#concern-more").hidden = !session.lastCheck();
  drawDecision(concern);
  drawCountdown(step.countdownS);

  // Sensors, the next minute and the numbers under the map
  const voicePaused = Boolean(session.sound?.voicePaused);
  draw("#sensors", sensorsHtml(sensorRows(concern, {
    sound: session.sound, motion: session.motion, location: session.location, route: session.corridor, voicePaused, rough: session.rough,
  }), icon));
  draw("#next-events", nextHtml(concern.short));
  const fix = session.lastFix;
  const number = (value, unit) => (Number.isFinite(value) ? `${value}${unit}` : "—");
  put("#f-body", { still: "Standing", walking: "Walking", running: "Running" }[concern.body] ?? "—");
  put("#f-speed", concern.speed === null ? "—" : number(Number((concern.speed * 3.6).toFixed(1)), " km/h"));
  put("#f-walked", session.path.length > 1 ? formatDistance(session.walkedM()) : "—");
  put("#f-route", Number.isFinite(concern.metres) ? formatDistance(concern.metres) : "—");
  put("#f-gps", fix ? `±${Math.round(fix.accuracy)} m` : "—");
  put("#f-around", concern.dark ? "Dark" : "Daylight");

  if (concern.sensors.sound) heardOnce = true;
  $("#mic-banner").hidden = !(heardOnce && !voicePaused && !concern.sensors.sound);
  put("#route-progress", fix ? map.show(fix, session.path) : session.location ? "Waiting for your position." : "Location is off, so the map cannot follow you.");
  $("#gps-notice").hidden = Boolean(fix) || !session.rough;
  if (!fix && session.rough) $("#gps-notice").textContent = `Rough network location (~${Math.max(1, Math.round(session.rough.accuracy / 1000))} km) ignored: positions worse than 500 m are never used or shared.`;
  locationSharing.update(fix);
  drawSharing();
  draw("#log", timelineItems(session.events));
  if ($("#insight-more").open) draw("#insight", insightHtml(trace));
}
$("#insight-more").ontoggle = () => {
  if (trace.length) draw("#insight", insightHtml(trace));
};

/** The level, what is known about a request, and why this level and not the next one. */
function drawDecision(concern) {
  draw("#steps", stepsHtml(steps.level));
  const states = contactStates(steps, seen?.count ?? 0);
  $("#help-states").hidden = !states.length;
  draw("#help-states", statesHtml(states));
  draw("#explain", explainHtml(steps.explain(concern), concern, false)); // the confidence stands right above it
  $("[data-view=next]").dataset.level = String(steps.level);
}
function explainHtml(e, concern, withConfidence = true) {
  const { why, next } = whyLevel(e), lasted = lastedText(e.lastedS), sure = confidenceText(e.confidence);
  return [
    ["Noticed", reasons(concern)], ["Lasted", [lasted ?? "Nothing to measure"]], ...(withConfidence ? [["Confidence", [sure.name, ...sure.why]]] : []),
    ["This level", [why]], ["Not the next", [next]],
  ].map(([name, parts]) => `<div><dt>${name}</dt><dd>${parts.map((p) => `<span>${esc(p)}</span>`).join(" ")}</dd></div>`).join("");
}

/** What a decision asks the page to do. Each comes once. */
function carryOut(step, concern) {
  if (step.send) automaticHelp();
  if (step.repeat) putQuestion(concern);
  if (step.lapsed) {
    session.controller.leave(session.timeS);
    spoken.stop();
    $("#check-waiting").hidden = true;
    if (shown === "check") {
      view("active");
      toast("You did not answer, and there is little to go on. VIGILIA goes on observing. Nothing was sent.");
    }
  }
}

// Level 1: a hint now and then (../session/hints.js). The street map is fetched only after dark.
let streets = null, places = null;
const streetLighting = (lat, lon) => streets && lightingAt(streets, lat, lon);
const NEAR_M = 1500;
function openPlace(lat, lon) {
  const found = places && nearest(places, lat, lon, ["hospital", "police", "pharmacy", "clinic", "fuel"], 1)[0];
  return found && found.distance <= NEAR_M ? { name: found.n ?? null, kind: found.k, metres: found.distance, lat: found.lat, lon: found.lon } : null;
}
function giveHint(concern) {
  const fix = session.lastFix;
  if (concern.dark && fix && !streets) loadMap().then((map) => (streets = map)).catch(() => {});
  if (fix && !places) loadPlaces().then((data) => (places = { places: data.places.filter((p) => p.oh === "24/7") })).catch(() => {});
  const before = hint;
  hint = hints.update({ timeS: session.timeS, fix, dark: concern.dark, concern, busy: steps.askedAt !== null || steps.open || steps.requested || steps.confirmed });
  steps.hinting = Boolean(hint);
  if (hint === before) return;
  $("#hint").hidden = !hint;
  if (!hint) return;
  $("#hint-text").textContent = hintText(hint);
  $("#hint-map").hidden = hint.kind !== "place";
}
$("#hint-close").onclick = () => {
  hints.dismiss();
  if (running()) render(lastDecision());
};
$("#hint-map").onclick = () => {
  if (!hint?.place) return;
  map.point(hint.place);
  $("#route-map").scrollIntoView({ block: "center" });
};

function timelineItems(events) {
  return events
    .map((e) => {
      const [title, text, ic, tint] = EVENT_TEXT[e.kind];
      return `<li class="${tint}"><span class="ic">${icon(ic)}</span><span class="what"><b>${title}</b><span>${text}</span></span><time>${clockText(e.time_s)}</time></li>`;
    })
    .join("");
}

function drawCountdown(seconds) {
  $("#countdown").hidden = seconds === null;
  if (seconds !== null) $("#countdown-text").textContent = `Your contacts will be asked for help in ${seconds} s`;
  const { level, because, willOffer, waitS } = steps.explain(lastDecision()?.ahead);
  $("#check-offer").hidden = !(level === 3 && because === "no-answer");
  $("#silence-note").textContent = level === 3
    ? (seconds === null ? "Nothing is sent until you press." : "Nothing is sent if you cancel the countdown.")
    : willOffer
      ? steps.countdown
        ? `If you don't answer within ${waitS} s and the signs stay, a countdown starts. You can cancel it the whole time.`
        : `If you don't answer within ${waitS} s, VIGILIA offers help here, and nobody is contacted.`
      : "If you don't answer, VIGILIA asks once more and then goes on observing, and nobody is contacted.";
}
// The countdown moves every second, between the updates.
setInterval(() => {
  if (running() && steps && steps.endsAt !== null) {
    session.timeS = Math.max(session.timeS, session.clock());
    const step = steps.update(session.timeS, lastDecision().ahead);
    carryOut(step, lastDecision().ahead);
    drawCountdown(step.countdownS);
  }
}, 1000);
$("#countdown-cancel").onclick = () => {
  steps.cancelCountdown();
  drawCountdown(null);
  toast("Countdown cancelled. Nothing was sent.");
};

/** The countdown the person allowed ran out while the signs were still there. */
function automaticHelp() {
  spoken.stop();
  session.record("alert");
  sendHelp({ level: 2, reason: "COUNTDOWN", recipients: recipients(session.contacts) });
  view("next");
}

function act(action, decision) {
  if (action.kind === "send_check") {
    if (steps.requested || steps.open) return; // help is on the screen already
    steps.asked(session.timeS);
    if (shown === "next") {
      $("#check-waiting").hidden = false; // never in place of the help the person asked for
      return;
    }
    drawCountdown(null);
    drawDecision(decision.ahead);
    explained.set(decision, explainHtml(steps.explain(decision.ahead), decision.ahead));
    putQuestion(decision.ahead);
    view("check");
    $("#ok").focus();
  } else if (action.kind === "alert_contacts") {
    // The engine raised this one on its own: recorded only, never delivered.
    helpDelivery.background(backgroundAlert(decision)).catch(() => {});
  }
}

/** Put the question, or put it a second time: on the screen, by vibration and, if chosen, aloud. */
function putQuestion(concern) {
  $("#check-cause").innerHTML = reasons(concern).map((sign) => `<li>${esc(sign)}</li>`).join("");
  try {
    navigator.vibrate?.([200, 100, 200]); // discreet: no sound
  } catch {
    /* not supported */
  }
  spoken.ask(spokenQuestion(concern));
}

// The spoken check-in, on the copy that has the local voice service (../session/spoken-check.js)
const VOICE_TEXT = { speaking: "Asking aloud", listening: "Listening for your answer", unclear: "I did not understand. Please use the buttons.", off: "" };
const spoken = new SpokenCheck({
  onAnswer: (meant) => {
    if (!running() || shown !== "check") return;
    if (meant === "following" || meant === "help") openHelp();
    else {
      sayOkay(meant === "okay" ? null : meant);
      dispatchEvent(new CustomEvent("vigilia:say", { detail: { key: `answer-${Math.round(session.timeS)}`, kind: "safety", checkIn: true, text: understood(meant) } }));
    }
  },
  onState: (state) => {
    $("#check-voice").hidden = state === "off";
    $("#check-voice-text").textContent = VOICE_TEXT[state];
    $("#check-hush").hidden = state === "unclear";
  },
  quiet: () => session?.sound?.pauseForVoice() ?? null,
});
spoken.available().then((can) => {
  $("#speak-row").hidden = !can;
  $("#speak-on").checked = spoken.on = can && speaks.read();
});
$("#speak-on").onchange = ({ target }) => {
  speaks.set(target.checked);
  spoken.on = target.checked;
};
$("#check-hush").onclick = () => spoken.stop();

// 3. Help
$("#stop").onclick = () => finish();
$("#help-now").onclick = $("#why-help").onclick = () => askForHelp(session.sos());
$("#live-call").onclick = () => session.record("dialler_opened");

/** The help options, with nothing sent: "someone is following me", or a spoken call for help. */
function openHelp() {
  answered();
  steps.options(session.timeS);
  render(session.reply("help"));
  session.controller.leave(session.timeS);
  drawHelp();
  view("next");
  $("#offer-send").focus();
}
$("#followed").onclick = openHelp;
$("#offer-send").onclick = () => askForHelp(session.sos());

function askForHelp(decision) {
  answered();
  steps.request(session.timeS);
  actOnRequest(decision);
  view("next");
}

/** A decision from the person's own action: its help request goes only through sendHelp. */
function actOnRequest(decision) {
  render(decision);
  for (const action of decision.actions) if (action.kind !== "alert_contacts") act(action, decision);
  requestHelp(decision);
}

/** Help the person asked for (help reply, SOS, confirmed emergency), even after a record-only alert. */
function requestHelp(decision) {
  const alert = explicitAlert(decision, session.contacts);
  if (alert) sendHelp(alert);
}

/**
 * Send a help request and keep the person told about it, on every view. `helpTicket` becomes a
 * promise of HelpDelivery's { status, outcome }, which rejects when it could not be sent. Also for
 * "Try again", which may be pressed after the session ended.
 */
function sendHelp(alert) {
  const delivery = helpDelivery;
  const press = helpStatus.press();
  lastHelp = alert;
  shareDeclined = false;
  locationSharing.unseen = false; // this request can be followed by sharing again
  drawSharing();
  helpStrip.focus();
  helpTicket = (async () => {
    // Nobody to send it to? The contacts may not have loaded, or someone accepted since: look first.
    const to = accepted?.length ? accepted : await refreshContacts();
    return delivery.explicit({ ...alert, recipients: recipients(to) });
  })();
  helpTicket.then((result) => {
    if (delivery !== helpDelivery) return; // a later session's page by now
    if (result.outcome?.deliveredTo > 0) {
      deliveredAlerts.add(result.outcome.alertId);
      followSeen(result.outcome.alertId);
    }
    helpStatus.answered(press, result);
  }, (error) => {
    if (delivery === helpDelivery) helpStatus.failed(press, error.message);
  });
}

/** Contacts mark a request as seen in their own app: say so when they do, and only then. */
function followSeen(alertId) {
  if (seen?.alertId === alertId) return;
  seen?.stop();
  seen = { alertId, count: 0 };
  const own = seen;
  own.stop = watchSeen(alertId, (count) => {
    own.count = count;
    if (seen === own) drawHelp();
  });
}

/** The "you are sharing" banner, which must not claim more than what arrived. */
const UNSEEN = "Your contacts can no longer see your location: they marked your help request as seen, or left your circle. If you still need help, ask again.";
function drawSharing() {
  const { alertId, arrived, unseen } = locationSharing;
  $("#sharing-banner").hidden = !alertId && !unseen;
  $("#stop-sharing").hidden = unseen;
  $("#sharing-text").textContent = unseen
    ? UNSEEN
    : arrived
      ? "Sharing your live location with accepted contacts during this journey."
      : "Your position has not reached your contacts yet. VIGILIA keeps trying during this journey.";
}

/** Sharing the location is offered once a help request is with someone, while the session runs. */
const canShare = () =>
  helpStatus.reached && running() && Boolean(session.location) && !shareDeclined && !locationSharing.alertId && !locationSharing.pending && !locationSharing.unseen;

const DELIVERY = { sending: "sending", slow: "sending", sent: "sent", partial: "sent", none: "failed", "no-contacts": "failed", failed: "failed", "failed-online": "failed" };
/** Draw what is known about the newest help request, and offer what can be done about it now. */
function drawHelp() {
  if (steps?.requested && helpStatus.phase in DELIVERY) {
    steps.delivery(helpStatus.reached && seen?.count ? "seen" : DELIVERY[helpStatus.phase], session.timeS);
    if (running() && lastDecision()) {
      steps.update(session.timeS, lastDecision().ahead);
      drawDecision(lastDecision().ahead);
    }
  }
  const asked = !steps || steps.requested || !running();
  $("#offer-card").hidden = asked;
  $("#next-sub").textContent = asked ? "What is known about your help request is shown above. Nothing else happens without you." : "Choose what you need. Nothing has been sent, and nothing happens without your press.";
  helpStrip.draw(helpStatus, { canShare: shown !== "next" && canShare(), seen: helpStatus.reached ? seen?.count ?? 0 : 0 });
  $("#l3-card").hidden = !canShare();
  $("#resolve-card").hidden = !(helpStatus.reached && deliveredAlerts.size);
}
const helpStatus = new HelpStatus(drawHelp);
const helpStrip = mountHelpStrip({
  onCall: () => {
    if (running()) session.record("dialler_opened");
  },
  onRetry: () => sendHelp(lastHelp),
  onHide: () => helpStatus.hide(),
  onShare: () => {
    view("next");
    $("#share-yes").focus();
  },
});

$("#resolve").onclick = async () => {
  const button = $("#resolve");
  button.disabled = true;
  try {
    locationSharing.decline().catch(showLeftBehind);
    await Promise.all([...deliveredAlerts].map((alertId) => call("withdrawAlert", { alertId })));
    seen?.stop();
    seen = null;
    helpStatus.reset();
    helpDelivery.delivered = null; // a new request is a new one
    if (running()) {
      steps.okay(session.timeS);
      render(session.reply("ok"));
      view("active");
    }
    toast("Your request was removed from your contacts' app.");
  } catch (error) {
    toast(`Your request could not be removed: ${error.message}`);
  } finally {
    button.disabled = false;
  }
};

// Without a connection a position cannot be taken back: say so until it is gone.
const leftBehind = document.createElement("div");
leftBehind.className = "session-banner";
leftBehind.hidden = true;
leftBehind.setAttribute("role", "status");
leftBehind.innerHTML = "<p>Sharing has stopped, but your last position is still visible to your contacts. It will be removed when you are back online.</p>";
statusStack().append(leftBehind);
const showLeftBehind = () => showIn(statusStack(), leftBehind, everySharing.some((sharing) => sharing.uncleared.size));

connection.subscribe(async (state) => {
  if (state === "unknown") return;
  helpStatus.connection(state === "online");
  if (state === "offline") return;
  if (running() && !accepted) refreshContacts().catch(() => {});
  const cleared = await Promise.all(everySharing.map((sharing) => sharing.retryClear()));
  showLeftBehind();
  if (cleared.some(Boolean)) toast("Location sharing stopped. Your position was cleared from your contacts' inbox.");
});
if (connection.state === "offline") helpStatus.connection(false);

// 4. Check-in
/** An answer came: stop speaking, and remember how long it took (on this device only). */
function answered() {
  spoken.stop();
  session.timeS = Math.max(session.timeS, session.clock());
  if (steps.firstAskedAt !== null) replyTimes.add(session.timeS - steps.firstAskedAt);
}
const ASIDE = { bus: "I'll leave the running aside for a while.", exercise: "I'll leave the running aside for a while.", "other-way": "I'll leave the route aside for a while.", waiting: "I'll leave the standing still aside for a while." };
const understood = (meant) => ["Understood.", ASIDE[meant] ?? "The journey goes on."];
/** "I'm okay", perhaps with a reason, which quiets only the signs it explains. */
function sayOkay(because = null) {
  companion.acknowledge();
  answered();
  steps.okay(session.timeS);
  render(session.reply("ok", because));
  view("active");
}
$("#ok").onclick = () => sayOkay();
for (const button of document.querySelectorAll("[data-because]")) button.onclick = () => sayOkay(button.dataset.because);
$("#help").onclick = () => askForHelp(session.reply("help"));
$("#help-share").onclick = () => {
  askForHelp(session.reply("help"));
  $("#share-yes").onclick();
};
$("#check-call").onclick = () => session.record("dialler_opened");
$("#who-link").onclick = async () => {
  const who = $("#who"), open = who.hidden;
  who.hidden = !open;
  $("#who-link").setAttribute("aria-expanded", String(open));
  if (!open) return;
  if (!people) await refreshContacts().catch(() => {});
  const names = people?.filter((c) => c.status === "accepted").map((c) => c.name);
  who.textContent = !names ? "Your contacts could not be loaded." : names.length ? names.join(", ") : "You have no accepted contacts yet.";
};

function showWhy(back) {
  const d = session?.lastCheck();
  if (!d) return;
  $("#why-sub").textContent = `At ${clockText(d.timeS)} into the journey. Level: ${LEVELS[d.ahead.state][0]}.`;
  $("#why-signals").innerHTML = reasons(d.ahead).map((r) => `<li>${esc(r)}</li>`).join("");
  $("#why-explain").innerHTML = explained.get(d) ?? "";
  $("#why-sensors").innerHTML = sensorsHtml(sensorRows(d.ahead, { sound: session.sound, motion: session.motion, location: session.location, route: session.corridor }), icon);
  const reply = session.events.find((e) => e.time_s >= d.timeS && e.kind.startsWith("reply"));
  const because = { strong: "One sign was strong", together: "Two signs came together", sequence: "The signs came in a telling order" }[d.ahead.because] ?? "Signs were there";
  $("#why-line").innerHTML = `<li><b>VIGILIA noticed</b><span>${because}</span></li>
    <li class="on"><b>VIGILIA asked</b><span>${clockText(d.timeS)}</span></li>
    <li><b>You answered</b><span>${reply ? (reply.kind === "reply_ok" ? "I'm okay" : "I need help") : "Not yet"}</span></li>`;
  $("#why-back").onclick = () => view(back);
  view("why");
}
$("#why-link").onclick = () => showWhy("check");
$("#ended-why").onclick = () => showWhy("ended");
$("#concern-more").onclick = () => showWhy("active");

// 5. Next step
// Share sends only for the newest help request, after its outcome is known, and only if this session
// still runs and the person has not stopped or declined meanwhile (location-share.js).
$("#share-yes").onclick = async () => {
  session.record("location_approved");
  const sharing = locationSharing;
  const sending = sharing.approve(helpTicket, session.lastFix);
  drawHelp(); // the offer is taken
  let answer;
  try {
    answer = await sending;
  } catch (error) {
    answer = { status: "error", error };
  }
  if (sharing !== locationSharing || sharing.ended) return;
  drawSharing();
  drawHelp();
  const { status, result, error } = answer;
  if (status === "nobody") {
    toast("No help request reached anyone (no accepted contact), so there is nobody to share with. Call 112 if you are in danger.");
  } else if (status === "unseen") {
    toast(UNSEEN);
  } else if (status === "waiting") {
    toast("Your position isn't known yet. It will be shared as soon as it is.");
  } else if (status === "shared") {
    toast(`Your location was shared with ${result.shared} contact${result.shared === 1 ? "" : "s"}. It updates every minute during this journey.`);
  } else if (status === "error") {
    toast(error.message);
  }
};

async function stopSharing() {
  $("#sharing-banner").hidden = true;
  try {
    if (await locationSharing?.revoke()) toast("Location sharing stopped. Your position was cleared from your contacts' inbox.");
  } catch {
    showLeftBehind();
  }
}
$("#stop-sharing").onclick = () => stopSharing();

$("#share-no").onclick = () => {
  session.record("location_declined");
  shareDeclined = true;
  $("#sharing-banner").hidden = true;
  locationSharing.decline().catch(showLeftBehind);
  drawHelp();
};
$("#dial-cancel").onclick = () => toast("Cancelled. Nothing was dialled.");
$("#dial-confirm").onclick = () => {
  steps.confirm(session.timeS);
  render(session.confirm()); // it opens the dialler and sends nothing: asking contacts is a press of its own
  $("#call-ready").hidden = false;
  session.record("dialler_opened");
  leaving.pass(); // the dialler is not leaving the journey
  location.href = "tel:112"; // the person confirmed: open the phone's dialler
};
$("#real-call").onclick = () => session.record("dialler_opened");
$("#resume").onclick = () => {
  if (!running()) return view(session ? "ended" : "choose");
  if (!steps.requested && (steps.open || steps.confirmed)) {
    steps.close(session.timeS);
    render(lastDecision());
  }
  const waiting = session.controller.state.checkSentAt !== null; // a check-in came meanwhile
  if (waiting) $("#check-cause").innerHTML = reasons(session.lastCheck().ahead).map((sign) => `<li>${esc(sign)}</li>`).join("");
  view(waiting ? "check" : "active");
  if (waiting) $("#ok").focus();
};

// 6. Ended
async function finish({ autoEnded = false } = {}) {
  clearInterval(timer);
  timer = null;
  if (!running()) return;
  companion.end();
  spoken.stop();
  session.end(); // also releases the microphone, location and screen
  $("#sharing-banner").hidden = true;
  locationSharing.end().catch(showLeftBehind); // clears the shared alert's location; nothing is sent after
  if (autoEnded) $("#ended-sub").textContent = "This journey ended automatically after 3 hours.";
  offerRemember();
  $("#ended-log").innerHTML = timelineItems(session.events);
  const minutes = Math.max(1, Math.round(session.timeS / 60));
  const checks = session.events.filter((e) => e.kind === "check").length;
  $("#s-length").textContent = `${minutes} min`;
  $("#s-walked").textContent = session.path.length > 1 ? formatDistance(session.walkedM()) : "Unknown";
  $("#s-checks").textContent = String(checks);
  $("#s-delivered").textContent = String(deliveredAlerts.size);
  $("#ended-why").hidden = !session.lastCheck();
  $("#decisions").innerHTML = `<thead><tr><th>Time</th><th>Level</th><th>Why</th></tr></thead><tbody>${historyRows(steps.history)
    .map((h) => `<tr><td class="num">${clockText(h.timeS)}</td><td>${h.level}</td><td>${esc(h.why)}</td></tr>`)
    .join("")}</tbody>`;
  lastJourney.save({ at: startedAt.toISOString(), mode: session.mode, minutes, checks, trace, rules: 2, steps: steps.history });
  offerFeedback($("#feedback-home"), { session, trace, startedAt });
  view("ended");
  $("#save-retry").hidden = true;
  if (!session.save) {
    $("#saved").textContent = "Not saved: you chose to keep this journey on this page only.";
    return;
  }
  await save({
    sessionId: session.id,
    decisions: session.controller.records(),
    events: session.events.map((e) => ({ time_s: Math.round(e.time_s * 1000) / 1000, kind: e.kind })),
    monitoringShare: monitoredShare(),
    demo: false,
    startedAt: startedAt.toISOString(),
  });
}

/** Save a finished session. If it fails, the person can press again, and it is tried once more by itself. */
async function save(record, { again = true } = {}) {
  const say = (text, failed = false) => {
    if (session?.id !== record.sessionId) return; // another session is on the page by now
    $("#saved").textContent = text;
    $("#save-retry").hidden = !failed;
  };
  say("Saving to your account…");
  try {
    await call("saveSession", record);
    say("Saved to your account: times, levels and reasons only. See it under History.");
  } catch (error) {
    let done = false;
    const once = (options) => {
      if (done) return;
      done = true;
      save(record, options);
    };
    say(`Not saved: ${error.message}`, true);
    $("#save-again").onclick = () => once({ again });
    if (again) connection.nextOnline().then(() => once({ again: false }));
  }
}
$("#again").onclick = () => {
  session = null;
  $("#remember").hidden = true;
  view("choose");
  questions.go(1);
};

/** Share of updates in which at least one sensor reported. */
function monitoredShare() {
  const { decisions } = session.controller;
  if (!decisions.length) return 0;
  return Math.round((1000 * decisions.filter((d) => d.ahead.reliability !== "none").length) / decisions.length) / 1000;
}

/** After a walk of 200 m or more, offer to remember it as a usual route (this browser only). */
function offerRemember() {
  const form = $("#remember");
  form.hidden = session.mode !== "walk" || !(session.walkedM() >= 200);
  form.onsubmit = (event) => {
    event.preventDefault();
    try {
      const saved = corridorStore.save(form.name.value.trim() || t("My usual route"), session.path);
      plan.added(saved);
      form.hidden = true;
      toast(`Remembered "${saved.name}". Choose it next time so VIGILIA notices if you leave it.`);
    } catch (error) {
      toast(`It could not be remembered: ${error.message}.`);
    }
  };
}

$("#dismiss-hidden").onclick = () => {
  $("#hidden-banner").hidden = true;
};

// Page hidden: browsers throttle timers and audio in background tabs; tell the user on return.
document.addEventListener("visibilitychange", () => {
  if (!running()) return;
  if (document.hidden) {
    hiddenAt = Date.now();
    return;
  }
  if (hiddenAt && Date.now() - hiddenAt >= 3000) $("#hidden-banner").hidden = false;
  hiddenAt = null;
  companion.draw();
  navigator.wakeLock?.request?.("screen").then((lock) => {
    if (running()) session.wakeLock = lock;
  }).catch(() => {});
});

// A link that would leave the page asks first while a journey runs (../session/leave-guard.js).
const leaving = guardLeaving({ running: () => running() });

// Leaving the page ends monitoring and sharing at once. Clearing the shared location is only
// attempted: the browser may close the page before the request leaves.
let left = false; // Back brings this page here a second time, before it is loaded afresh
addEventListener("pagehide", () => {
  if (!session) return;
  if (running() && !left) rememberLeft(); // the next page says that the session is over
  left = true;
  companion.end();
  spoken.stop();
  locationSharing?.end().catch(() => {});
  if (running()) session.stop();
});

/** The way the assistant is asked about: the planned one, or the one that is being walked. */
function routeNow() {
  if (!running()) return plan.route();
  const { corridor } = session;
  return corridor ? { name: corridor.name, points: corridor.points } : null;
}
// What the assistant may say and press here (../assistant/state.js).
provide({
  journey: () => (running() ? {
    timeS: session.timeS, concern: lastDecision()?.ahead ?? null, asked: shown === "check", requested: steps.requested,
    sensors: { sound: Boolean(session.sound), location: Boolean(session.location), motion: Boolean(session.motion) },
    lastCheck: session.lastCheck()?.ahead ?? null, sharing: Boolean(locationSharing.alertId),
  } : null),
  press: {
    help: () => (running() ? (shown === "check" ? $("#help") : $("#help-now")).click() : null),
    okay: () => shown === "check" && $("#ok").click(),
    stop: () => finish(),
    start() {
      if (shown !== "choose") return;
      questions.go(4); // where the agreement is
      $("#start").click();
    },
    share: () => running() && $("#help-share").onclick(),
    route: () => $("#route-map").scrollIntoView({ block: "center" }),
    /** Words of danger: the options, with nothing sent. */
    options: () => {
      if (!running()) $("#top-help").click();
      else if (steps.requested) view("next");
      else openHelp();
    },
    /** The person's own clear answer to a check-in. Returns what to say. */
    answer: (meant) => {
      if (running() && shown === "check") {
        sayOkay(meant === "okay" ? null : meant);
        return understood(meant);
      }
      return companion.acknowledge() ? ["Good.", "I'll ask again after the same time."] : ["There is no check-in waiting."];
    },
  },
  route: routeNow,
  here: () => (running() && session.lastFix ? { lat: session.lastFix.lat, lon: session.lastFix.lon, accuracy: session.lastFix.accuracy } : null),
  tools: {
    point: (place) => (running() ? (map.point(place), true) : shown === "choose" && plan.point(place)),
    planTo(place) {
      if (questions.at() !== 1) questions.go(1, { focus: false });
      return plan.planTo(place);
    },
    setMode(mode) {
      if (questions.at() !== 1) questions.go(1, { focus: false });
      return plan.setMode(mode);
    },
    setCheckIn: (minutes) => companion.set(minutes, running()),
  },
  timed: () => running() && shown !== "check" && companion.due(),
  seen: () => (running() ? seen?.count ?? 0 : 0),
  helping: () => Boolean(steps?.requested || steps?.open || shown === "next") && running(),
  /** Speech for the assistant is not weighed as a sound of the surroundings. */
  quiet: () => session?.sound?.pauseForVoice() ?? null,
});

globalThis.vigiliaSession = { get session() { return session; }, get steps() { return steps; }, finish }; // for the browser test
