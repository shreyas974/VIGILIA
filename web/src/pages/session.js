// A live session: the microphone, movement and GPS in real time (../session/live.js) through
// VIGILIA's real forecast and engine. See the five signals and the next ten minutes, answer its
// check-ins, see why it asked, take the next step yourself, and finish with a summary saved to your
// account if you chose so. Help you ask for yourself reaches your accepted
// contacts in their VIGILIA app; alerts from the evidence alone are only recorded.

import { configFromJson } from "../types.js";
import { forecastFromJson } from "../forecast/model.js";
import { MotionSensor } from "../forecast/movement.js";
import { UPDATE_S } from "../session/controller.js";
import { LIVE_MAX_S, LiveSession } from "../session/live.js";
import { microphoneErrorMessage } from "../session/sensors.js";
import { corridorStore } from "../session/route.js";
import { HelpDelivery, backgroundAlert, explicitAlert } from "../session/help-request.js";
import { HelpStatus } from "../session/help-status.js";
import { SharedAlerts } from "../session/shared-alerts.js";
import { rememberLeft } from "../session/left-walk.js";
import { mountLiveVoice } from "../session/live-voice.js";
import { mountWalkCompanion } from "../session/walk-companion.js";
import { LocationSharing } from "../session/location-share.js";
import { formatDistance as distanceText, loadPlaces, nearest } from "../nearby.js";
import { connection } from "../connection.js";
import { call, contacts as loadContacts } from "../firebase.js";
import { t } from "../i18n.js";
import { recipients } from "../guard.js";
import { showIn, statusStack } from "../ui/connection-banner.js";
import { mountHelpStrip } from "../ui/help-strip.js";
import { appShell, esc, icon, toast } from "../ui/shell.js";
import { engineChart } from "../ui/charts.js";
import { aheadChart, causes, drawSignals, signalRows, stepList, timesWords } from "../ui/signals.js";
import { readings } from "../companion/readings.js";
import { play, stagger } from "../ui/motion.js";
import { L, follow, personIcon, streetMap } from "../ui/map.js";
import { setAssistantContext } from "../ui/assistant.js";

const { user } = await appShell("sessions");
setAssistantContext("The session page, before a session starts: the person starts a live session (their microphone, movement and location, and a usual route if they saved one).");
const $ = (s) => document.querySelector(s);
const fill = (root = document) => {
  for (const el of root.querySelectorAll("[data-icon]")) if (!el.firstChild) el.innerHTML = icon(el.dataset.icon);
};
fill();
const companion = mountWalkCompanion({
  options: $("#walk-companion-options"), panel: $("#walk-companion-live"), onArrive: () => finish(),
});

const voicePanel = $("#live-voice");
const liveVoice = mountLiveVoice(voicePanel,{
  getSession: () => session,
  sendHelp: () => {
    if (!session?.controller || session.controller.ended) return;
    if (!$("[data-view=check]").hidden) $("#help").click();
    else if (!$("[data-view=active]").hidden) $("#help-now").click();
  },
  onCommand: (id) => {
    if (!session?.controller || session.controller.ended) return false;
    if (id === "end") { finish(); return true; }
    const safe = id === "okay" ? (!$("[data-view=check]").hidden ? "#ok" : "[data-companion-ok]")
      : id === "stopReminder" ? "[data-companion-stop]" : id === "stopSharing" ? "#stop-sharing" : "";
    const button = safe && $(safe);
    if (!button || button.disabled || button.closest("[hidden]")) return false;
    button.click();
    return true;
  },
});

const BENGALURU = [12.9716, 77.5946];
let deliveredAlerts = new Set(); // help requests delivered in this session
let helpTicket = null; // the newest explicit help request (a promise), the one Share is for
let lastHelp = null; // the alert of that request, to send it again when the person presses for it
let shareDeclined = false; // for that request
let locationSharing = null; // this session's location sharing
const everySharing = []; // and those of earlier sessions on this page, which may have something to clear
const sharedAlerts = new SharedAlerts();
let accepted = null; // the accepted contacts, or null while they are not known
let shown = "choose"; // the view on screen
for (const c of corridorStore.list()) $("#corridor").append(new Option(c.name, c.id));

const LEVEL_NAMES = ["Monitoring", "Check-in", "Contact alert recorded", "Approval requested", "Emergency confirmed"];
const WHY = {
  EXPECTED_COST: "From the evidence so far.",
  OK_REPLY: "You said you are okay.",
  HELP_REPLY: "You asked for help.",
  MANUAL_SOS: "You asked for help.",
  HUMAN_CONFIRMED: "You confirmed an emergency.",
  SILENCE_CAP: "Silence alone cannot go above L1.",
  PERSISTENCE_GATE: "Evidence has not persisted, so no alert.",
  CHECK_PENDING: "Waiting for your reply.",
  CHECK_COOLDOWN: "Checked recently, so not asking again yet.",
};
const EVENT_TEXT = {
  start: ["Session started", "Listening on this device.", "play", ""],
  check: ["Check-in recorded", "VIGILIA asked if you are okay.", "chat", "lime"],
  reply_ok: ["User response", "I'm okay.", "check", ""],
  reply_help: ["User response", "Asked for help options.", "lifebuoy", "coral"],
  sos: ["Help requested", "You asked for help now.", "lifebuoy", "coral"],
  alert: ["Contact alert", "Recorded; delivered only for help you ask for in a live session.", "bell", "coral"],
  location_approved: ["Sharing decision", "You approved sharing your location.", "pin", ""],
  location_declined: ["Sharing decision", "Declined.", "pin", ""],
  emergency_confirmed: ["Emergency confirmed", "L4: you confirmed an emergency.", "phone", "coral"],
  dialler_opened: ["Dialler opened", "You chose to call 112.", "phone", "coral"],
  end: ["Session ended", "You ended the session.", "stop", ""],
};

let config;
let routeModel = null;
let forecastModel = null;
let session = null;
let timer = null;
let startedAt = null; // wall-clock start, for the timeline times
let helpDelivery = null; // this session's help requests and record-only alerts
let hiddenAt = null;
let heardOnce = false;

function view(name) {
  let section = null;
  for (const v of document.querySelectorAll("[data-view]")) {
    v.hidden = v.dataset.view !== name;
    if (!v.hidden) section = v;
  }
  shown = name;
  if (name !== "next") $("#check-waiting").hidden = true;
  drawHelp();
  const walkActive = name === "active" || name === "check";
  document.body.classList.toggle("walk-active", walkActive);
  dispatchEvent(new CustomEvent("vigilia:walk-state", { detail: { active: walkActive, view: name } }));
  liveVoice.close();
  voicePanel.hidden = name !== "active" && name !== "check";
  if (!voicePanel.hidden) {
    $(name === "check" ? "#live-voice-check" : "#live-voice-home").append(voicePanel);
    liveVoice.refresh();
  }
  scrollTo({ top: 0, behavior: "instant" });
  if (name === "check") play(section.querySelector(".prompt"), "arrive"); // state: a check-in arrived
  else play(section, "enter");
}

let lastLevel = 0;
let logged = 0; // timeline entries already on screen; only new ones slide in

/** Append the session's new timeline entries to a list, sliding the new ones in. */
function appendTimeline(list, events) {
  if (events.length < logged) logged = 0;
  if (!logged) list.innerHTML = "";
  const fresh = events.slice(logged);
  list.insertAdjacentHTML("beforeend", timelineItems(fresh));
  if (logged) for (const li of [...list.children].slice(-fresh.length)) play(li, "new");
  logged = events.length;
}

function clockText(s) {
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}


function timelineItems(events) {
  return events
    .map((e) => {
      const [title, text, ic, tint] = EVENT_TEXT[e.kind];
      return `<li class="${tint}"><span class="ic">${icon(ic)}</span><span class="what"><b>${title}</b><span>${text}</span></span><time>${clockText(e.time_s)}</time></li>`;
    })
    .join("");
}

/** The accepted contacts, from the server. Fails when it cannot be reached; never guesses "none". */
async function refreshContacts() {
  accepted = (await loadContacts(user.uid)).filter((c) => c.status === "accepted").map((c) => ({ id: c.id, accepted: true }));
  if (session) session.contacts = accepted;
  companion.setContacts(accepted.length);
  return accepted;
}

// 1. Start
const CONTACTS_WAIT_MS = 4000; // a walk is not held up for longer than this
async function prepare() {
  if (!config) {
    const response = await fetch("/models/engine_v1.json", { credentials: "same-origin" }).catch(() => null);
    if (!response?.ok) throw new Error("Could not load the session model. Check your connection and try again.");
    config = configFromJson((await response.json()).config);
  }
  // Without the forecast a walk still has the engine, which asks by itself.
  forecastModel ??= await fetch("/models/forecast_v2.json", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then((json) => json && forecastFromJson(json)).catch(() => null);
  if (routeModel === null) {
    routeModel = await fetch("/models/route_web.json", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : false)).catch(() => false);
  }
}

$("#start").onclick = async () => {
  const button = $("#start");
  button.disabled = true;
  $("#choose-error").hidden = true;
  try {
    // An iPhone lets a page ask for motion only straight after the tap, so this comes first.
    const motion = $("#live-consent").checked ? MotionSensor.ask() : null;
    if (!$("#live-consent").checked) throw new Error("Please tick the box to confirm you understand how live sessions work.");
    await prepare();
    accepted = null;
    await Promise.race([refreshContacts().catch(() => {}), new Promise((resolve) => setTimeout(resolve, CONTACTS_WAIT_MS))]);
    if (!accepted) toast("Your contacts could not be loaded. VIGILIA will look again when you ask for help.");
    const corridor = corridorStore.list().find((c) => c.id === $("#corridor").value) ?? null;
    button.lastChild.textContent = "Starting… allow the microphone";
    session = new LiveSession({ config, routeModel: routeModel || null, corridor, contacts: accepted ?? [], forecastModel, motion, onFix: () => {} });
    try {
      await session.start();
    } catch (error) {
      session.stop();
      session = null;
      throw new Error(microphoneErrorMessage(error));
    }
    session.contacts = accepted ?? []; // they may have arrived while the microphone was starting
    for (const note of session.notes) toast(note);
    deliveredAlerts = new Set();
    helpTicket = null;
    lastHelp = null;
    $("#sharing-banner").hidden = true;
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
    logged = 0;
    lastLevel = 0;
    heardOnce = false;
    hiddenAt = null;
    $("#mic-banner").hidden = true;
    $("#hidden-banner").hidden = true;
    $("#cap-banner").hidden = true;
    $("#gps-notice").hidden = true;
    $("#ended-sub").textContent = "Here's what happened in this session.";
    appendTimeline($("#log"), session.events);
    view("active");
    companion.start(accepted?.length ?? null);
    routeMap.startLive(session.corridor);
    run();
  } catch (error) {
    $("#choose-error").textContent = error?.message || "The session could not start. Check your microphone and try again.";
    $("#choose-error").hidden = false;
  } finally {
    button.disabled = false;
    button.lastChild.textContent = "Start live session";
  }
};

// 2. Active session
function run() {
  clearInterval(timer);
  timer = setInterval(tick, UPDATE_S * 1000);
  $("#route-live .live-dot").classList.add("on");
  $("[data-view='active']").classList.add("is-listening");
}

function stopTimer() {
  clearInterval(timer);
  timer = null;
  $("#route-live .live-dot").classList.remove("on");
  $("[data-view='active']").classList.remove("is-listening");
}

function tick() {
  companion.draw();
  if (session.timeS >= LIVE_MAX_S) {
    finish({ autoEnded: true });
    return;
  }
  const decision = session.step();
  render(decision);
  for (const action of decision.actions) act(action, decision);
}

/** New words for a place that is read out when it changes; the same words are left alone. */
function put(place, words) {
  const el = $(place);
  if (el.dataset.words !== words) el.dataset.words = el.textContent = words;
}

function render(decision) {
  $("#clock-text").textContent = clockText(session.timeS);
  const remainingS = Math.max(0, LIVE_MAX_S - session.timeS);
  $("#cap-banner").hidden = remainingS > 900;
  if (remainingS <= 900) {
    const minsLeft = Math.max(1, Math.ceil(remainingS / 60));
    $("#cap-banner-text").textContent = `This session will end automatically in ${minsLeft} min (3-hour limit).`;
  }
  const level = decision.level;
  $("#level-tag").textContent = `L${level}`;
  $("#level-tag").className = `tag${level >= 2 ? ` l${level}` : ""}`;
  if (level !== lastLevel) play($("#level-tag"), "changed"); // state: the level changed
  if (level !== lastLevel || !$("#steps").firstChild) $("#steps").innerHTML = stepList(level);
  lastLevel = level;
  put("#level-name", LEVEL_NAMES[level]);
  put("#level-why", WHY[decision.reason] ?? "");
  $(".step-card").classList.toggle("alert", level >= 2);
  $("[data-view='active']").classList.toggle("is-alert", level >= 2);
  // The listening bars rise with the sound model's evidence (0 = ordinary background).
  const evidence = decision.update?.experts?.sound;
  if (evidence?.available) heardOnce = true;
  const micLost = !liveVoice.listening && heardOnce && !evidence?.available;
  $("#mic-banner").hidden = !micLost;
  $("[data-view='active']").classList.toggle("is-paused", micLost);
  $("#listen").style.setProperty("--amp", evidence?.available ? Math.min(1, 0.42 + Math.max(0, evidence.llr) / 6).toFixed(2) : "0.24");
  const fix = session.lastFix;
  const help = fix ? routeMap.live(fix, session.path) : "";
  const where = fix
    ? `Your position: accurate to about ${Math.round(fix.accuracy)} m`
    : session.rough
      ? `Your device can only place you within about ${Math.round(session.rough.accuracy / 1000)} km (no GPS), so the map, route and nearby help stay off. Use a phone for live sessions`
      : session.location ? "Waiting for your position" : "Location is off";
  const route = session.route ? `${formatDistance(session.route.tracker.lastDistance())} from your usual route` : "no usual route chosen";
  $("#route-progress").textContent = `${where} · ${route}${help}`;
  const gpsNotice = $("#gps-notice");
  if (!fix && session.rough) {
    gpsNotice.textContent = `Rough network location (~${Math.round(session.rough.accuracy / 1000)} km) ignored: positions worse than 500 m are never used or shared.`;
    gpsNotice.hidden = false;
  } else {
    gpsNotice.hidden = true;
  }
  locationSharing.update(fix);
  drawSharing();
  drawAhead(decision);
  appendTimeline($("#log"), session.events);
  const checks = session.events.filter((e) => e.kind === "check").length;
  // The assistant never learns the person's position, so not the nearest places either.
  setAssistantContext(`Live session (microphone on) at ${clockText(session.timeS)}. Level L${level} (${LEVEL_NAMES[level]}): ${WHY[decision.reason] ?? decision.reason} Check-ins so far: ${checks}. Location ${session.location ? "on (kept on the phone; you do not know where they are)" : "off"}, ${session.route ? `${formatDistance(session.route.tracker.lastDistance())} from their usual route` : "no usual route chosen"}.`);
}

/**
 * The route map: the person's usual route (if they chose one), their walk so far, and the nearest
 * police station and hospital to where they are now.
 */
const routeMap = (() => {
  let map = null;
  let walker;
  let walked;
  let line; // the usual route
  let placed = false; // the map has been centred on the first position
  let helpLayer;
  let places = null;
  let userMoved = false;
  let helpKey = "";
  loadPlaces().then((data) => (places = data)).catch(() => {});

  function create() {
    map = streetMap($("#route-map"), BENGALURU, 12);
    line = L.polyline([], { className: "map-route", interactive: false }).addTo(map);
    walked = L.polyline([], { className: "map-walked", interactive: false }).addTo(map);
    helpLayer = L.layerGroup().addTo(map);
    walker = L.marker(BENGALURU, { icon: personIcon("coral"), keyboard: false, title: "You are here", zIndexOffset: 1000 }).addTo(map);
    walker.setOpacity(0);
    map.on("dragstart", () => (userMoved = true));
  }

  function nearestHelp([lat, lon]) {
    if (!places) return "";
    const found = ["police", "hospital"].map((kind) => nearest(places, lat, lon, [kind], 1)[0]).filter(Boolean);
    const key = found.map((p) => `${p.lat},${p.lon}`).join("|");
    if (key !== helpKey) {
      helpKey = key;
      helpLayer.clearLayers();
      for (const p of found) {
        L.circleMarker([p.lat, p.lon], { radius: 7, color: "#fff", weight: 2.5, fillColor: p.k === "police" ? "#1f4fe0" : "#1f7a4a", fillOpacity: 1 })
          .bindTooltip(`${p.k === "police" ? "Police" : "Hospital"}: ${p.n ?? "unnamed"}`)
          .addTo(helpLayer);
      }
    }
    return found.map((p) => ` · nearest ${p.k === "police" ? "police" : "hospital"} ${distanceText(p.distance)}`).join("");
  }

  return {
    /** The usual route (if any), and nothing else until the first position. */
    startLive(corridor) {
      if (!map) create();
      userMoved = false;
      placed = false;
      helpKey = "";
      helpLayer.clearLayers();
      line.setLatLngs(corridor?.points ?? []);
      walked.setLatLngs([]);
      walker.setOpacity(0);
      requestAnimationFrame(() => {
        map.invalidateSize();
        if (corridor?.points?.length > 1) map.fitBounds(L.latLngBounds(corridor.points), { padding: [24, 24], animate: false });
      });
    },
    /** A position: move the walker, draw the walk so far, and name the nearest help. */
    live(fix, path) {
      if (!map) create();
      const here = [fix.lat, fix.lon];
      walker.setOpacity(1);
      walker.setLatLng(here);
      walked.setLatLngs(path);
      if (!placed) {
        placed = true;
        map.setView(here, 16, { animate: false });
      } else if (!userMoved && !map.getBounds().pad(-0.2).contains(here)) follow(map, here);
      return fix.accuracy <= 500 ? nearestHelp(here) : "";
    },
  };
})();

function formatDistance(d) {
  return d === null || !Number.isFinite(d) ? "—" : `${Math.round(d)} m`;
}

/** The five signals of one decision, with what this walk has switched on. */
const rowsOf = (decision) => signalRows(decision.ahead, {
  location: Boolean(session.location),
  route: Boolean(session.route),
  routeM: session.route?.tracker.lastDistance() ?? null,
  rain: (readings.now.live?.sky?.code ?? 0) >= 51,
  micOff: !decision.update.experts.sound?.available,
});

/** The five signals, the next ten minutes and, when it is open, the engine's own estimate. */
function drawAhead(decision) {
  drawSignals($("#signals"), rowsOf(decision), icon);
  $("#ahead-card").hidden = !forecastModel;
  if (forecastModel) {
    $("#ahead-now").textContent = decision.ahead ? timesWords(decision.ahead.scores[1]) : "Needs the microphone";
    $("#chart").innerHTML = aheadChart(session.controller.decisions, forecastModel.horizonsS, $("#chart").clientWidth);
  }
  if ($("#engine-more").open) $("#engine-chart").innerHTML = engineChart(session.controller.decisions, config, $("#engine-chart").clientWidth);
}
$("#engine-more").ontoggle = () => {
  if (session?.controller?.decisions.length) drawAhead(session.controller.decisions.at(-1));
};

$("#stop").onclick = () => finish();
$("#help-now").onclick = () => {
  actOnRequest(session.sos());
  view("next");
};

/** A decision from the person's own action: its help request goes only through sendHelp. */
function actOnRequest(decision) {
  render(decision);
  for (const action of decision.actions) if (action.kind !== "alert_contacts") act(action, decision);
  requestHelp(decision);
}

function act(action, decision) {
  if (action.kind === "send_check") {
    if (shown === "next") {
      $("#check-waiting").hidden = false; // never in place of the help the person asked for
      return;
    }
    $("#check-cause").innerHTML = causes(decision).map((sign) => `<li>${sign}</li>`).join("");
    view("check");
    $("#ok").focus();
  } else if (action.kind === "alert_contacts") {
    // The engine raised this one on its own: recorded only, never delivered.
    helpDelivery.background(backgroundAlert(decision)).catch(() => {});
  }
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
    if (result.outcome?.deliveredTo > 0) deliveredAlerts.add(result.outcome.alertId);
    helpStatus.answered(press, result);
  }, (error) => {
    if (delivery === helpDelivery) helpStatus.failed(press, error.message);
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
      ? "Sharing your live location with accepted contacts while this session runs."
      : "Your position has not reached your contacts yet. VIGILIA keeps trying while this session runs.";
}

const running = () => Boolean(session?.controller && !session.controller.ended);

/** Sharing the location is offered once a help request is with someone, while the session runs. */
const canShare = () =>
  helpStatus.reached && running() && Boolean(session.location) && !shareDeclined && !locationSharing.alertId && !locationSharing.pending && !locationSharing.unseen;

/** Draw what is known about the newest help request, and offer what can be done about it now. */
function drawHelp() {
  helpStrip.draw(helpStatus, { canShare: shown !== "next" && canShare() });
  $("#l3-card").hidden = !canShare();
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

// 3. Check-in
$("#ok").onclick = () => {
  companion.acknowledge();
  const decision = session.reply("ok");
  render(decision);
  view("active");
  run();
};
$("#help").onclick = () => {
  actOnRequest(session.reply("help"));
  view("next");
};

// 4. Why this check-in
function showWhy(back) {
  const d = session.lastCheck();
  if (!d) return;
  $("#why-tag").textContent = `L${d.level}`;
  $("#why-sub").textContent = `Decision details for the L${d.level} check-in at ${clockText(d.timeS)}.`;
  drawSignals($("#why-signals"), rowsOf(d), icon);
  const reply = session.events.find((e) => e.time_s >= d.timeS && e.kind.startsWith("reply"));
  $("#why-line").innerHTML = `<li><b>VIGILIA noticed</b><span>${causes(d)[0] ?? "Evidence rising"}</span></li>
    <li class="on"><b>VIGILIA asked</b><span>Check-in (L${d.level}) ${clockText(d.timeS)}</span></li>
    <li><b>You answered</b><span>${reply ? (reply.kind === "reply_ok" ? "I'm okay" : "I need help") : "Not yet"}</span></li>`;
  $("#why-back").onclick = () => view(back);
  view("why"); // first, so the chart below knows how much room it has
  $("#why-ahead").closest("section").hidden = !d.ahead;
  if (d.ahead) $("#why-ahead").innerHTML = aheadChart(session.controller.decisions.filter((e) => e.timeS <= d.timeS), forecastModel.horizonsS, $("#why-ahead").clientWidth);
}
$("#why-link").onclick = () => showWhy("check");
$("#ended-why").onclick = () => showWhy("ended");

// 5. Next step
// Share sends only for the newest explicit help request, after its outcome is known, and only if
// this session still runs and the person has not stopped or declined meanwhile (location-share.js).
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
    toast(`Your location was shared with ${result.shared} contact${result.shared === 1 ? "" : "s"}. It updates every minute while this session runs.`);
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
  const decision = session.confirm();
  render(decision);
  requestHelp(decision); // the dialler stays the person's own step below
  $("#call-ready").hidden = false;
  session.record("dialler_opened");
  location.href = "tel:112"; // the person confirmed: open the phone's dialler
};
$("#real-call").onclick = () => session.record("dialler_opened");
$("#resume").onclick = () => {
  const waiting = session.controller.state.checkSentAt !== null; // a check-in came meanwhile
  view(waiting ? "check" : "active");
  if (waiting) $("#ok").focus();
  run();
};

// 6. Ended
async function finish({ autoEnded = false } = {}) {
  stopTimer();
  if (!session || session.controller.ended) return;
  liveVoice.close();
  companion.end();
  session.end(); // a live session also releases the microphone, location and screen here
  $("#sharing-banner").hidden = true;
  locationSharing.end().catch(showLeftBehind); // clears the shared alert's location; nothing is sent after
  if (autoEnded) $("#ended-sub").textContent = "This session ended automatically after 3 hours.";
  offerRemember();
  $("#ended-log").innerHTML = timelineItems(session.events);
  for (const list of [$("[data-view='ended'] .grid-3"), $("#ended-log")]) {
    list.classList.add("settle");
    stagger(list.children);
  }
  const minutes = Math.max(1, Math.round(session.timeS / 60));
  const checks = session.events.filter((e) => e.kind === "check").length;
  $("#s-length").textContent = `${minutes} min`;
  $("#s-checks").textContent = `${checks} check-in${checks === 1 ? "" : "s"}`;
  const deliveredCount = deliveredAlerts.size;
  $("#s-delivered").textContent = `${deliveredCount} delivered alert${deliveredCount === 1 ? "" : "s"}`;
  $("#s-delivered-note").textContent = "Help you asked for, in your contacts' VIGILIA app.";
  $("#ended-why").hidden = !session.lastCheck();
  $("#decisions").innerHTML = `<thead><tr><th>Time</th><th>Level</th><th>Reason</th><th>Estimate</th></tr></thead><tbody>${session.controller.decisions
    .map((d) => `<tr><td class="num">${clockText(d.timeS)}</td><td><span class="tag${d.level >= 2 ? ` l${d.level}` : ""}">L${d.level}</span></td><td>${esc(WHY[d.reason] ?? d.reason)}</td><td class="num">${(100 * d.p).toFixed(2)}%</td></tr>`)
    .join("")}</tbody>`;
  view("ended");
  $("#save-retry").hidden = true;
  if (!session.save) {
    $("#saved").textContent = "Not saved: you chose to keep this session on this page only.";
    return;
  }
  await save({
    sessionId: session.id,
    decisions: session.controller.records(),
    events: session.events.map((e) => ({ time_s: Math.round(e.time_s * 1000) / 1000, kind: e.kind })),
    monitoringShare: listeningShare(),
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
    say("Saved to your account: times, levels and reasons only. See it under Activity.");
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
};

/** Share of updates in which the sound expert was listening. */
function listeningShare() {
  const decisions = session.controller.decisions;
  if (!decisions.length) return 0;
  return Math.round((1000 * decisions.filter((d) => d.update.experts.sound?.available).length) / decisions.length) / 1000;
}

/** After a live walk of 200 m or more, offer to remember it as a usual route (this browser only). */
function offerRemember() {
  const form = $("#remember");
  form.hidden = !(session.walkedM() >= 200);
  form.onsubmit = (event) => {
    event.preventDefault();
    try {
      const saved = corridorStore.save(form.name.value.trim() || t("My usual route"), session.path);
      $("#corridor").append(new Option(saved.name, saved.id));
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
  if (!session?.controller || session.controller.ended) return;
  if (document.hidden) {
    hiddenAt = Date.now();
    $("[data-view='active']").classList.add("is-paused");
    return;
  }
  $("[data-view='active']").classList.remove("is-paused");
  if (hiddenAt && Date.now() - hiddenAt >= 3000) {
    $("#hidden-banner").hidden = false;
  }
  hiddenAt = null;
  companion.draw();
  navigator.wakeLock?.request?.("screen").then((lock) => {
    if (session && !session.controller.ended) session.wakeLock = lock;
  }).catch(() => {});
});

// Leaving the page ends listening and sharing at once. Clearing the shared location is only
// attempted: the browser may close the page before the request leaves.
let left = false; // Back brings this page here a second time, before it is loaded afresh
addEventListener("pagehide", () => {
  if (!session) return;
  if (running() && !left) rememberLeft(); // the next page says that the session is over
  left = true;
  companion.end();
  locationSharing?.end().catch(() => {});
  if (!session.controller?.ended) session.stop();
});

globalThis.vigiliaSession = { get session() { return session; }, finish }; // diagnostics for the browser test
