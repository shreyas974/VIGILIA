// A live session: the microphone and GPS in real time (../session/live.js) through VIGILIA's real
// engine. Answer its check-ins, see why it asked, take the next step yourself, and finish with a
// summary saved to your account if you chose so. Help you ask for yourself reaches your accepted
// contacts in their VIGILIA app; alerts from the evidence alone are only recorded.

import { configFromJson } from "../types.js";
import { UPDATE_S } from "../session/controller.js";
import { LIVE_MAX_S, LiveSession } from "../session/live.js";
import { microphoneErrorMessage } from "../session/sensors.js";
import { corridorStore } from "../session/route.js";
import { HelpDelivery, backgroundAlert, explicitAlert } from "../session/help-request.js";
import { mountLiveVoice } from "../session/live-voice.js";
import { mountWalkCompanion } from "../session/walk-companion.js";
import { LocationSharing } from "../session/location-share.js";
import { formatDistance as distanceText, loadPlaces, nearest } from "../nearby.js";
import { call, contacts as loadContacts } from "../firebase.js";
import { appShell, esc, icon, toast } from "../ui/shell.js";
import { bandChart, evidenceChart } from "../ui/charts.js";
import { play, stagger } from "../ui/motion.js";
import { L, follow, personIcon, streetMap } from "../ui/map.js";
import { setAssistantContext } from "../ui/assistant.js";

const { user } = await appShell("sessions");
setAssistantContext("The session page, before a session starts: the person starts a live session (their microphone, and GPS on a usual route they saved).");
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
let locationSharing = null; // this session's location sharing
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
  check: ["Check-in recorded", "The sound model's evidence triggered a check.", "chat", "lime"],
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
let session = null;
let timer = null;
let tab = "sound";
let startedAt = null; // wall-clock start, for the timeline times
let helpDelivery = null; // this session's help requests and record-only alerts
let hiddenAt = null;
let heardOnce = false;

function view(name) {
  let shown = null;
  for (const v of document.querySelectorAll("[data-view]")) {
    v.hidden = v.dataset.view !== name;
    if (!v.hidden) shown = v;
  }
  liveVoice.close();
  voicePanel.hidden = name !== "active" && name !== "check";
  if (!voicePanel.hidden) {
    $(name === "check" ? "#live-voice-check" : "#live-voice-home").append(voicePanel);
    liveVoice.refresh();
  }
  scrollTo({ top: 0, behavior: "instant" });
  if (name === "check") play(shown.querySelector(".prompt"), "arrive"); // state: a check-in arrived
  else play(shown, "enter");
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

// 1. Start
async function prepare() {
  if (!config) {
    const response = await fetch("/models/engine_v1.json", { credentials: "same-origin" }).catch(() => null);
    if (!response?.ok) throw new Error("Could not load the session model. Check your connection and try again.");
    config = configFromJson((await response.json()).config);
  }
  if (routeModel === null) {
    routeModel = await fetch("/models/route_web.json", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : false)).catch(() => false);
  }
}

$("#start").onclick = async () => {
  const button = $("#start");
  button.disabled = true;
  $("#choose-error").hidden = true;
  try {
    if (!$("#live-consent").checked) throw new Error("Please tick the box to confirm you understand how live sessions work.");
    await prepare();
    let accepted = [];
    let contactCount = null;
    try {
      accepted = (await loadContacts(user.uid)).filter((c) => c.status === "accepted").map((c) => ({ id: c.id, accepted: true }));
      contactCount = accepted.length;
    } catch {
      toast("Contacts could not be loaded; the session runs without them.");
    }
    const corridor = corridorStore.list().find((c) => c.id === $("#corridor").value) ?? null;
    button.lastChild.textContent = "Starting… allow the microphone";
    session = new LiveSession({ config, routeModel: routeModel || null, corridor, contacts: accepted, onFix: () => {} });
    try {
      await session.start();
    } catch (error) {
      session.stop();
      session = null;
      throw new Error(microphoneErrorMessage(error));
    }
    for (const note of session.notes) toast(note);
    deliveredAlerts = new Set();
    helpTicket = null;
    $("#sharing-banner").hidden = true;
    session.id = `s${Date.now().toString(36)}`;
    const sessionId = session.id;
    helpDelivery = new HelpDelivery((alert) => call("recordAlert", { ...alert, sessionId, live: true }));
    locationSharing = new LocationSharing({
      share: (payload) => call("shareLocation", payload),
      stop: (payload) => call("stopSharingLocation", payload),
    });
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
    companion.start(contactCount);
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
  $("#chart svg")?.classList.add("paused");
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
  lastLevel = level;
  $("#level-name").textContent = LEVEL_NAMES[level];
  $("#level-why").textContent = WHY[decision.reason] ?? "";
  $(".level-now").classList.toggle("alert", level >= 2);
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
  drawChart();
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

function drawChart() {
  const decisions = session.controller.decisions;
  if (tab === "movement") {
    $("#chart").innerHTML = '<p class="muted pad-s">Movement is unavailable (there is no fall model yet). It adds no evidence, and its absence widens the uncertainty band.</p>';
    $("#chart-note").textContent = "No movement evidence";
    return;
  }
  if (tab === "route" && !session.route) {
    $("#chart").innerHTML = '<p class="muted pad-s">No usual route was chosen, so route evidence is off. Remember a walk at the end of a session to use it next time.</p>';
    return;
  }
  $("#chart-note").textContent = tab === "sound" ? "Live microphone: sound model v1 (tested)" : "Route model on your walk";
  const lengthS = Math.max(300, Math.ceil(session.timeS / 300) * 300);
  $("#chart").innerHTML = evidenceChart(decisions, tab, config, lengthS);
  $("#chart svg")?.classList.toggle("paused", !timer);
}

for (const button of document.querySelectorAll("[data-tab]")) {
  button.onclick = () => {
    tab = button.dataset.tab;
    for (const b of document.querySelectorAll("[data-tab]")) b.setAttribute("aria-selected", String(b === button));
    if (session) drawChart();
  };
}

$("#stop").onclick = () => finish();
$("#l3-card").hidden = true; // shown only by offerLocationShare, for an explicit help request
$("#help-now").onclick = () => {
  $("#l3-card").hidden = true;
  actOnRequest(session.sos());
  view("next");
};

/** A decision from the person's own action: its help request goes only through requestHelp. */
function actOnRequest(decision) {
  render(decision);
  for (const action of decision.actions) if (action.kind !== "alert_contacts") act(action, decision);
  offerLocationShare(decision);
  helpTicket = requestHelp(decision);
}

/** Opt-in location for an explicit help request to accepted contacts, unless already sharing. */
function offerLocationShare(decision) {
  const alert = explicitAlert(decision, session.contacts);
  if (alert?.recipients.length && !locationSharing?.alertId && !locationSharing?.ended) $("#l3-card").hidden = false;
}

async function act(action, decision) {
  if (action.kind === "send_check") {
    view("check");
    $("#ok").focus();
  } else if (action.kind === "alert_contacts") {
    await recordAlert(decision);
  }
}

const NO_CONTACTS = "No accepted contact yet, so no alert was recorded. Invite someone from Contacts.";
const contactsText = (count) => `${count} contact${count === 1 ? "" : "s"}`;

/** An alert the engine raised on its own (background tick): recorded only, never delivered. */
async function recordAlert(decision) {
  const alert = backgroundAlert(decision);
  if (!alert) return;
  if (!alert.recipients.length) {
    $("#alert-text").textContent = NO_CONTACTS;
    return;
  }
  try {
    const outcome = await helpDelivery.background(alert);
    if (outcome && !helpDelivery.delivered && !helpDelivery.inFlight && !helpDelivery.queued) {
      $("#alert-text").textContent = `Contact alert recorded for ${contactsText(outcome.recipients)}. Only help you ask for yourself is sent to them.`;
    }
  } catch (error) {
    if (!helpDelivery.inFlight && !helpDelivery.queued) $("#alert-text").textContent = `The alert could not be recorded: ${error.message}`;
  }
}

/**
 * Help the person asked for (help reply, SOS, confirmed emergency), even after a record-only alert.
 * Resolves to HelpDelivery's { status, outcome }, or nothing when none was sent.
 */
async function requestHelp(decision) {
  const alert = explicitAlert(decision, session.contacts);
  if (!alert) return;
  const delivery = helpDelivery;
  try {
    const result = await delivery.explicit(alert);
    if (delivery !== helpDelivery) return result; // a later session's page by now
    const { status, outcome } = result;
    if (status === "no-contacts") {
      $("#alert-text").textContent = NO_CONTACTS;
      return result;
    }
    if (outcome.deliveredTo > 0) deliveredAlerts.add(outcome.alertId);
    $("#alert-text").textContent = {
      all: `Help request sent to ${contactsText(outcome.deliveredTo)} in their VIGILIA app. They see it when VIGILIA is open; it is not an SMS or a call, so call 112 if you are in danger.`,
      partial: `Help request sent to ${outcome.deliveredTo} of ${contactsText(outcome.recipients)} in their VIGILIA app; the others could not be reached. Sent is not seen, so call 112 if you are in danger.`,
      none: "Your help request was recorded but reached no contact's VIGILIA app. Call 112 if you are in danger.",
    }[status];
    return result;
  } catch (error) {
    if (delivery === helpDelivery) $("#alert-text").textContent = `The alert could not be recorded: ${error.message}`;
  }
}

// 3. Check-in
$("#ok").onclick = () => {
  companion.acknowledge();
  const decision = session.reply("ok");
  render(decision);
  view("active");
  run();
};
$("#help").onclick = () => {
  $("#l3-card").hidden = true;
  actOnRequest(session.reply("help"));
  view("next");
};

// 4. Why this check-in
function showWhy(back) {
  const d = session.lastCheck();
  if (!d) return;
  const contribution = Object.fromEntries(d.contributions);
  const reading = d.update.experts;
  const card = (ic, title, text) => `<div class="expert-card">${icon(ic)}<div><b>${title}</b><span class="small muted">${text}</span></div></div>`;
  $("#why-tag").textContent = `L${d.level}`;
  $("#why-sub").textContent = `Decision details for the L${d.level} check-in at ${clockText(d.timeS)}.`;
  $("#why-experts").innerHTML = [
    reading.sound.available
      ? card("mic", "Sound", reading.sound.llr > 0 ? `Brief event (evidence ${reading.sound.llr.toFixed(1)}).` : "Ordinary background.")
      : card("mic", "Sound", "Off: zero contribution."),
    reading.route.available
      ? card("route", "Route", contribution.route > 0.5 ? "Moving away from the route." : "No persistent departure.")
      : card("route", "Route", "Off: zero contribution."),
    card("walk", "Movement", "Unavailable: zero contribution."),
  ].join("");
  const event = session.soundEvents.find((e) => d.timeS >= e.startS && d.timeS <= e.endS + UPDATE_S);
  const reply = session.events.find((e) => e.time_s >= d.timeS && e.kind.startsWith("reply"));
  $("#why-line").innerHTML = `<li><b>T0</b>${event ? `${esc(event.label)} ${clockText(event.startS)}` : "Evidence rising"}</li>
    <li class="on"><b>T1</b>Check-in (L${d.level}) ${clockText(d.timeS)}</li>
    <li><b>T2</b>${reply ? (reply.kind === "reply_ok" ? "You: I'm okay" : "You: help options") : "Context review"}</li>`;
  $("#why-band").innerHTML = bandChart(session.controller.decisions, d.timeS);
  $("#why-back").onclick = () => view(back);
  view("why");
}
$("#why-link").onclick = () => showWhy("check");
$("#ended-why").onclick = () => showWhy("ended");

// 5. Next step
// Share sends only for the newest explicit help request, after its outcome is known, and only if
// this session still runs and the person has not stopped or declined meanwhile (location-share.js).
$("#share-yes").onclick = async () => {
  session.record("location_approved");
  $("#l3-card").hidden = true;
  const sharing = locationSharing;
  let answer;
  try {
    answer = await sharing.approve(helpTicket, session.lastFix);
  } catch (error) {
    answer = { status: "error", error };
  }
  if (sharing !== locationSharing || sharing.ended) return;
  $("#sharing-banner").hidden = !sharing.alertId;
  const { status, result, error } = answer;
  if (status === "nobody") {
    toast("No help request reached anyone (no accepted contact), so there is nobody to share with. Call 112 if you are in danger.");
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
  } catch (error) {
    toast(error.message);
  }
}
$("#stop-sharing").onclick = () => stopSharing();

$("#share-no").onclick = () => {
  session.record("location_declined");
  $("#l3-card").hidden = true;
  $("#sharing-banner").hidden = true;
  locationSharing.decline().catch(() => {});
};
$("#dial-cancel").onclick = () => toast("Cancelled. Nothing was dialled.");
$("#dial-confirm").onclick = () => {
  const decision = session.confirm();
  render(decision);
  helpTicket = requestHelp(decision); // the dialler stays the person's own step below
  $("#call-ready").hidden = false;
  session.record("dialler_opened");
  location.href = "tel:112"; // the person confirmed: open the phone's dialler
};
$("#real-call").onclick = () => session.record("dialler_opened");
$("#resume").onclick = () => {
  view("active");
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
  locationSharing.end().catch(() => {}); // clears the shared alert's location; nothing is sent after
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
  if (!session.save) {
    $("#saved").textContent = "Not saved: you chose to keep this session on this page only.";
    return;
  }
  $("#saved").textContent = "Saving to your account…";
  try {
    await call("saveSession", {
      sessionId: session.id,
      decisions: session.controller.records(),
      events: session.events.map((e) => ({ time_s: Math.round(e.time_s * 1000) / 1000, kind: e.kind })),
      monitoringShare: listeningShare(),
      demo: false,
      startedAt: startedAt.toISOString(),
    });
    $("#saved").textContent = "Saved to your account: times, levels and reasons only. See it under Activity.";
  } catch (error) {
    $("#saved").textContent = `Not saved: ${error.message}`;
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
      const saved = corridorStore.save(form.name.value.trim() || "My usual route", session.path);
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
addEventListener("pagehide", () => {
  if (!session) return;
  companion.end();
  locationSharing?.end().catch(() => {});
  if (!session.controller?.ended) session.stop();
});

globalThis.vigiliaSession = { get session() { return session; }, finish }; // diagnostics for the browser test
