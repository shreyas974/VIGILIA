/**
 * The session page (/app) and the contacts page (/app/contacts): start a session, run the engine
 * every 5 seconds, carry out its actions honestly (delivery is off), and end with a summary.
 */

import { configFromJson } from "../types.js";
import { SessionController, UPDATE_S } from "./controller.js";
import { PlacePrior } from "./place.js";
import { RouteTracker, corridorStore } from "./route.js";
import { LocationSensor, MotionSensor, SoundSensor } from "./sensors.js";

const $ = (selector) => document.querySelector(selector);
const LEVELS = [
  "Keep monitoring",
  "Discreet check",
  "Your contacts are alerted",
  "Asking to share your location",
  "Emergency: you confirmed",
];
const REASONS = {
  EXPECTED_COST: "evidence",
  MANUAL_SOS: "you pressed SOS",
  HUMAN_CONFIRMED: "you confirmed an emergency",
  HELP_REPLY: "you asked for help",
  OK_REPLY: "you said you are OK",
  SILENCE_CAP: "no sensor evidence, so no alert",
  PERSISTENCE_GATE: "evidence not persistent enough to alert",
  CHECK_PENDING: "waiting for your reply",
  CHECK_COOLDOWN: "recently checked",
};
const SELF_EXPLAINED = new Set(["MANUAL_SOS", "HUMAN_CONFIRMED", "HELP_REPLY"]);
const EXPERT_NAMES = { sound: "Sound", movement: "Motion", route: "Route" };

/** Team connection kept in this tab only (sessionStorage). */
const team = {
  get() {
    try {
      return JSON.parse(sessionStorage.getItem("vigilia-team") ?? "null");
    } catch {
      return null;
    }
  },
  set(value) {
    try {
      sessionStorage.setItem("vigilia-team", JSON.stringify(value));
    } catch {
      /* storage blocked: the connection lasts for this page only */
    }
  },
};

async function call(path, { method = "GET", body, key } = {}) {
  const response = await fetch(path, {
    method,
    headers: { "content-type": "application/json", ...(key ? { "x-api-key": key } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "omit",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`the server answered ${response.status}`);
  return response.json();
}

function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function percent(p) {
  if (p < 0.001) return "below 0.1%";
  return `${(100 * p).toFixed(p < 0.1 ? 1 : 0)}%`;
}

function log(timeS, text) {
  const item = document.createElement("li");
  const time = document.createElement("time");
  time.textContent = clock(timeS);
  item.append(time, text);
  $("#log").prepend(item);
}

function renderRoutes() {
  const list = $("#route-list");
  const select = $("#corridor");
  const corridors = corridorStore.list();
  list.replaceChildren();
  select.replaceChildren(new Option("None", ""));
  if (!corridors.length) {
    const empty = document.createElement("li");
    empty.className = "muted";
    empty.textContent = "None yet.";
    list.append(empty);
  }
  for (const c of corridors) {
    select.append(new Option(c.name, c.id));
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `${c.name} · ${c.points.length} points · ${new Date(c.createdAt).toLocaleDateString()}`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Forget";
    remove.setAttribute("aria-label", `Forget the route ${c.name}`);
    remove.onclick = () => {
      try {
        corridorStore.remove(c.id);
      } catch {
        alert("This browser blocked its storage, so the route could not be removed.");
      }
      renderRoutes();
    };
    item.append(label, remove);
    list.append(item);
  }
}

async function loadJson(path) {
  const response = await fetch(path, { credentials: "same-origin", signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${path} is not available (${response.status})`);
  return response.json();
}

class SessionPage {
  async start(form) {
    const want = {
      sound: form.sound.checked,
      location: form.location.checked,
      motion: form.motion.checked,
    };
    const connection = form.key.value && form.user.value ? { key: form.key.value, user: form.user.value } : null;
    if (connection) team.set(connection);
    this.connection = connection;
    this.upload = Boolean(connection && form.upload.checked);
    const engine = await loadJson("/api/v1/simulator/config");
    this.config = configFromJson(engine.config ?? engine);
    this.started = performance.now();
    const now = () => (performance.now() - this.started) / 1000;
    this.now = now;
    this.notes = [];
    this.contacts = [];
    if (connection) {
      try {
        const found = await call(`/v1/contacts?user_code=${encodeURIComponent(connection.user)}`, { key: connection.key });
        this.contacts = found.contacts.map((c) => ({ id: c.contact_id, accepted: c.accepted }));
      } catch (error) {
        this.notes.push(`Contacts could not be loaded: ${error.message}.`);
      }
    }

    const experts = {};
    this.sensors = [];
    if (want.sound) {
      const sound = new SoundSensor(now);
      try {
        await sound.start();
        experts.sound = sound;
        this.sensors.push(sound);
      } catch (error) {
        sound.stop();
        this.notes.push(`Sound is off: ${error.message}.`);
      }
    }
    this.place = { relativeRisk: 1, used: false, cell: null };
    if (want.location) {
      const corridor = corridorStore.list().find((c) => c.id === form.corridor.value) ?? null;
      const routeModel = await loadJson("/models/route_web.json").catch((error) => {
        this.notes.push(`Route model unavailable: ${error.message}.`);
        return null;
      });
      this.route = routeModel ? new RouteTracker(routeModel, corridor) : null;
      const prior = await Promise.all([
        loadJson("/api/v1/cities/san-francisco/forecast"),
        loadJson("/api/v1/cities/san-francisco/geometry"),
      ])
        .then(([forecast, geometry]) => new PlacePrior(forecast, geometry))
        .catch(() => null);
      this.prior = prior;
      const location = new LocationSensor(now, (fix) => {
        this.route?.addFix(fix.timeS, fix.lat, fix.lon);
        if (prior) this.place = prior.lookup(fix.lat, fix.lon);
      });
      try {
        await location.start();
        this.sensors.push(location);
        if (this.route) experts.route = this.route;
        if (!corridor) this.notes.push("No remembered route chosen: the route expert stays off this session.");
        if (prior && !prior.current()) this.notes.push("The city forecast is out of date, so the place term is neutral.");
      } catch (error) {
        location.stop();
        this.route = null;
        this.notes.push(`Location is off: ${error.message}.`);
      }
    }
    if (want.motion) {
      const motion = new MotionSensor(now);
      try {
        await motion.start();
        experts.movement = motion;
        this.sensors.push(motion);
      } catch (error) {
        this.notes.push(`Motion is off: ${error.message}.`);
      }
    }
    this.experts = experts;
    this.controller = new SessionController({
      config: this.config,
      experts,
      place: () => this.place.relativeRisk,
      contacts: () => this.contacts,
      onDecision: (d) => this.show(d),
    });
    this.alerted = false;
    $("#setup").hidden = true;
    $("#summary").hidden = true;
    $("#live").hidden = false;
    $("#log").replaceChildren();
    for (const note of this.notes) log(0, note);
    const on = Object.keys(experts).length;
    if (!on) log(0, "No sensor is on: only SOS and checks work in this session.");
    if (on < this.config.experts.length - 1) {
      log(0, "With fewer than two sensors on, VIGILIA is less certain, so it asks you a quick check about every 10 minutes.");
    }
    log(0, "Session started.");
    $("#live-title").focus?.();
    this.timer = setInterval(() => this.tick(), UPDATE_S * 1000);
    this.onVisibility = () => {
      if (document.hidden) log(this.now(), "Page hidden: the browser may pause monitoring.");
    };
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  tick() {
    if (!this.controller || this.controller.ended) return;
    const t = this.now();
    const late = t - this.controller.lastTimeS > 2 * UPDATE_S;
    this.controller.update(t);
    if (late) log(t, "Updates were paused by the browser; that time counts as monitoring lost.");
  }

  show(decision) {
    const t = decision.timeS;
    const level = $("#level");
    level.dataset.level = String(decision.level);
    level.querySelector(".tag").textContent = `L${decision.level}`;
    const why = SELF_EXPLAINED.has(decision.reason) ? "" : ` (${REASONS[decision.reason] ?? decision.reason})`;
    level.querySelector(".label").textContent = `${LEVELS[decision.level]}${why}`;
    $("#belief").textContent = percent(decision.p);
    $("#interval").textContent = `range ${percent(decision.pLow)} to ${percent(decision.pHigh)}`;
    $("#elapsed").textContent = clock(t);
    $("#share").textContent = `${Math.round(100 * this.controller.monitoringShare())}%`;
    this.renderExperts(decision);
    const ending = decision.update.sessionEnd !== null;
    for (const a of decision.actions) {
      // The update that ends a session asks nothing more of the person.
      if (!ending || a.kind === "notify_session_lost") this.act(a, decision);
    }
  }

  renderExperts(decision) {
    const list = $("#experts");
    list.replaceChildren();
    for (const name of this.config.experts) {
      const reading = decision.update.experts[name];
      const item = document.createElement("li");
      item.dataset.on = String(reading.available);
      const title = document.createElement("b");
      title.textContent = EXPERT_NAMES[name] ?? name;
      const detail = document.createElement("span");
      if (!reading.available) detail.textContent = this.experts[name] ? "no data right now" : "off";
      else if (name === "sound") {
        const ms = this.experts.sound.computeMs.slice(-10);
        const mean = ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : 0;
        detail.textContent = `evidence ${reading.llr.toFixed(1)} · ${mean.toFixed(0)} ms per frame`;
      } else if (name === "route") {
        const d = this.route.lastDistance();
        detail.textContent = d === null || !Number.isFinite(d) ? "waiting for position" : `${Math.round(d)} m from your route`;
      } else detail.textContent = "on, no evidence (no fall model)";
      item.append(title, detail);
      list.append(item);
    }
    const place = document.createElement("li");
    place.dataset.on = String(this.place.used);
    const title = document.createElement("b");
    title.textContent = "Place";
    const detail = document.createElement("span");
    detail.textContent = this.place.used
      ? `this hour ${this.place.relativeRisk.toFixed(2)}x the city average`
      : this.place.cell
        ? "forecast out of date: neutral"
        : "outside the forecast area: neutral";
    place.append(title, detail);
    list.append(place);
  }

  act(action, decision) {
    const t = decision.timeS;
    if (action.kind === "send_check") {
      $("#check").hidden = false;
      $("#ok").focus();
      navigator.vibrate?.(200);
      log(t, "Asked you a discreet check.");
    } else if (action.kind === "alert_contacts") {
      this.alertContacts(action, decision);
    } else if (action.kind === "request_location_approval") {
      $("#location-ask").hidden = false;
      log(t, "Asked whether to share your location with your contacts.");
    } else if (action.kind === "open_emergency_dialler") {
      $("#escalation").hidden = false;
      $("#dial").focus();
      log(t, "Showed the 112 dialler button. Calling stays your choice.");
    } else if (action.kind === "notify_monitoring_loss") {
      // Sensors left off at the start are reported by the engine too; the page said so already.
      if (this.experts[action.detail]) {
        log(t, `${EXPERT_NAMES[action.detail] ?? action.detail} stopped sending data: monitoring is reduced.`);
      }
    } else if (action.kind === "notify_session_lost") {
      log(t, "The session ended unexpectedly.");
    }
  }

  async alertContacts(action, decision) {
    const t = decision.timeS;
    if (!action.recipients.length) {
      log(t, "Would alert your contacts, but none has accepted an invitation.");
      return;
    }
    if (!this.connection) {
      log(t, "Would alert your contacts, but this session is not connected to the team server.");
      return;
    }
    try {
      const outcome = await call("/v1/alerts", {
        method: "POST",
        key: this.connection.key,
        body: {
          user_code: this.connection.user,
          level: Math.max(decision.level, 2),
          reason: decision.reason.slice(0, 40),
          contact_ids: action.recipients.slice(0, 20),
        },
      });
      log(t, `Alert for ${outcome.recipients.length} contact(s) recorded on the server: ${outcome.note}.`);
    } catch (error) {
      log(t, `The alert could not be recorded: ${error.message}. Use the 112 button if you need help now.`);
    }
  }

  reply(answer) {
    $("#check").hidden = true;
    log(this.now(), answer === "ok" ? "You answered: OK." : "You asked for help.");
    this.controller.reply(this.now(), answer);
  }

  sos() {
    log(this.now(), "You pressed SOS.");
    this.controller.sos(this.now());
  }

  confirm() {
    log(this.now(), "You confirmed an emergency.");
    this.controller.confirm(this.now());
  }

  async end(how = "user") {
    if (!this.controller || this.controller.ended) return;
    clearInterval(this.timer);
    document.removeEventListener("visibilitychange", this.onVisibility);
    const t = this.now();
    this.controller.end(t, how);
    for (const sensor of this.sensors) sensor.stop();
    const decisions = this.controller.decisions;
    const during = decisions.length > 1 ? decisions.slice(0, -1) : decisions; // not the ending update
    const maxLevel = Math.max(...during.map((d) => d.level));
    const sound = this.experts.sound?.computeMs ?? [];
    const sorted = [...sound].sort((a, b) => a - b);
    const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))] : null;
    const facts = [
      ["Length", clock(t)],
      ["Monitoring active", `${Math.round(100 * this.controller.monitoringShare())}%`],
      ["Updates", String(decisions.length)],
      ["Highest level", `L${maxLevel}`],
      ...(p95 === null ? [] : [["Sound, 95th percentile per frame", `${p95.toFixed(0)} ms`]]),
    ];
    const list = $("#facts");
    list.replaceChildren();
    for (const [term, value] of facts) {
      const dt = document.createElement("dt");
      dt.textContent = term;
      const dd = document.createElement("dd");
      dd.textContent = value;
      list.append(dt, dd);
    }
    $("#live").hidden = true;
    $("#summary").hidden = false;
    $("#check").hidden = true;
    $("#escalation").hidden = true;
    $("#location-ask").hidden = true;
    $("#summary-title").focus?.();
    const status = $("#upload-status");
    if (this.upload) {
      status.textContent = "Sending decision records…";
      try {
        const records = this.controller.records();
        let stored = 0;
        for (let i = 0; i < records.length; i += 500) {
          const result = await call("/v1/decisions", {
            method: "POST",
            key: this.connection.key,
            body: { user_code: this.connection.user, session_id: `s${Math.floor(Date.now() / 1000)}`, decisions: records.slice(i, i + 500) },
          });
          stored += result.stored;
        }
        status.textContent = `${stored} decision records sent to the research log (no audio or positions).`;
      } catch (error) {
        status.textContent = `Decision records were not sent: ${error.message}.`;
      }
    } else status.textContent = "Decision records stayed on this device and are gone when you leave the page.";
    const points = this.route?.points ?? [];
    $("#remember").hidden = points.length < 2;
    this.lastPoints = points;
  }
}

function initSession() {
  const page = new SessionPage();
  globalThis.vigiliaSession = page; // read-only diagnostics for the end-to-end test; stays in the page
  renderRoutes();
  const saved = team.get();
  const form = $("#setup-form");
  if (saved) {
    form.key.value = saved.key;
    form.user.value = saved.user;
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $("#start");
    const error = $("#setup-error");
    error.hidden = true;
    button.disabled = true;
    button.textContent = "Starting…";
    try {
      await page.start(form);
    } catch (e) {
      error.textContent = `The session could not start: ${e.message}`;
      error.hidden = false;
    } finally {
      button.disabled = false;
      button.textContent = "Start session";
    }
  });
  $("#ok").onclick = () => page.reply("ok");
  $("#help").onclick = () => page.reply("help");
  $("#sos").onclick = () => page.sos();
  $("#confirm").onclick = () => page.confirm();
  $("#dial").addEventListener("click", () => log(page.now(), "You opened the dialler."));
  $("#end").onclick = () => page.end("user");
  $("#share-yes").onclick = () => {
    $("#location-ask").hidden = true;
    log(page.now(), "You approved sharing your location. Sharing is not built yet: nothing was sent.");
  };
  $("#share-no").onclick = () => {
    $("#location-ask").hidden = true;
    log(page.now(), "You did not approve sharing your location.");
  };
  $("#again").onclick = () => {
    $("#summary").hidden = true;
    $("#setup").hidden = false;
    renderRoutes();
  };
  $("#remember").addEventListener("submit", (event) => {
    event.preventDefault();
    const name = event.target.name.value.trim();
    try {
      corridorStore.save(name, page.lastPoints);
      $("#remember-status").textContent = `Remembered "${name}" in this browser.`;
      $("#remember").hidden = true;
    } catch (error) {
      $("#remember-status").textContent = `Not remembered: ${error.message}.`;
    }
    renderRoutes();
  });
  addEventListener("pagehide", () => {
    if (page.controller && !page.controller.ended) page.end("unexpected");
  });
}

function initContacts() {
  const main = $("main");
  main.innerHTML = `
    <h1>Trusted contacts</h1>
    <p>A contact receives alerts only after accepting an invitation (property P9). Delivery is not built yet: alerts are recorded on the team server, not sent.</p>
    <form id="connect">
      <label>Team key <input name="key" type="password" autocomplete="off" required></label>
      <label>Your user code <input name="user" pattern="[A-Za-z0-9_-]{4,64}" required autocomplete="off" spellcheck="false"></label>
      <button type="submit">Show my contacts</button>
    </form>
    <p id="contacts-error" class="error" role="alert" hidden></p>
    <section id="mine" hidden>
      <h2>Your contacts</h2>
      <ul class="contacts" id="contact-list"></ul>
      <button type="button" id="invite" class="primary">Invite a contact</button>
      <p id="invitation" role="status"></p>
    </section>
    <section class="section">
      <h2>Accept an invitation</h2>
      <p>If someone invited you, paste the code they gave you.</p>
      <form id="accept">
        <label>Team key <input name="key" type="password" autocomplete="off" required></label>
        <label>Invitation code <input name="token" required minlength="10" maxlength="200" autocomplete="off" spellcheck="false"></label>
        <button type="submit">Accept</button>
      </form>
      <p id="accepted" role="status"></p>
    </section>`;
  const saved = team.get();
  const connect = $("#connect");
  if (saved) {
    connect.key.value = saved.key;
    connect.user.value = saved.user;
    $("#accept").key.value = saved.key;
  }
  const error = (message) => {
    const box = $("#contacts-error");
    box.textContent = message;
    box.hidden = !message;
  };
  async function refresh() {
    const { key, user } = team.get() ?? {};
    const found = await call(`/v1/contacts?user_code=${encodeURIComponent(user)}`, { key });
    const list = $("#contact-list");
    list.replaceChildren();
    if (!found.contacts.length) {
      const empty = document.createElement("li");
      empty.className = "muted";
      empty.textContent = "No contacts yet.";
      list.append(empty);
    }
    for (const c of found.contacts) {
      const item = document.createElement("li");
      item.textContent = `${c.contact_id} · ${c.accepted ? "accepted" : "invited, not accepted yet"}`;
      list.append(item);
    }
    $("#mine").hidden = false;
  }
  connect.addEventListener("submit", async (event) => {
    event.preventDefault();
    team.set({ key: connect.key.value, user: connect.user.value });
    try {
      error("");
      await refresh();
    } catch (e) {
      error(`Contacts could not be loaded: ${e.message}.`);
    }
  });
  $("#invite").onclick = async () => {
    const { key, user } = team.get() ?? {};
    try {
      const made = await call("/v1/contacts/invite", { method: "POST", key, body: { user_code: user } });
      const box = $("#invitation");
      box.replaceChildren("Give this one-time code to your contact privately: ");
      const code = document.createElement("code");
      code.className = "token";
      code.textContent = made.token;
      box.append(code);
      await refresh();
    } catch (e) {
      error(`The invitation failed: ${e.message}.`);
    }
  };
  $("#accept").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.target;
    try {
      const done = await call("/v1/contacts/accept", { method: "POST", key: form.key.value, body: { token: form.token.value.trim() } });
      $("#accepted").textContent = `Accepted. You are contact ${done.contact_id}.`;
    } catch (e) {
      $("#accepted").textContent = `Not accepted: ${e.message}.`;
    }
  });
}

if (location.pathname.startsWith("/app/contacts")) {
  document.querySelector('nav a[aria-current]')?.removeAttribute("aria-current");
  document.querySelector('nav a[href="/app/contacts"]')?.setAttribute("aria-current", "page");
  initContacts();
} else initSession();
