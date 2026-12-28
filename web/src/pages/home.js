// Overview: the companion and its lantern, whether everything for a journey is ready, your contacts and recent journeys.

import { readWhenReachable } from "../connection.js";
import { recentSessions } from "../firebase.js";
import { readings } from "../environment/readings.js";
import { weatherWords } from "../environment/weather.js";
import { sunAt } from "../environment/sun.js";
import { mountAssistant } from "../assistant/panel.js";
import { corridorStore } from "../session/route.js";
import { appShell, assistantIsHere, companionOf, esc, icon, initials, onInbox } from "../ui/shell.js";
import { wants3d } from "../ui/graphics.js";
import { L, personIcon, streetMap } from "../ui/map.js";
import { locate } from "../nearby.js";

const { user, me, meKnown, name, profileKnown } = await appShell("home", { profile: true });
// Only someone whose profile was really read without the agreement is new.
const needsSetup = (who) => !who.demoAcknowledged && location.replace("/setup");
if (meKnown) needsSetup(me);
else profileKnown.then((late) => needsSetup(late.me));

const $ = (s) => document.querySelector(s);
for (const el of document.querySelectorAll("main [data-icon]")) el.innerHTML = icon(el.dataset.icon);
const first = name.includes("@") ? "" : name.trim().split(/\s+/)[0];
if (first) $("#hello").innerHTML = `<span>Let’s walk together,</span> <span translate="no">${esc(first)}</span>`;

// Someone you look out for asked for help: above everything else.
onInbox((items) => {
  let banner = $("#inbox-banner");
  if (!items.length) {
    banner?.remove();
    return;
  }
  if (!banner) {
    banner = Object.assign(document.createElement("a"), { className: "inbox-banner", id: "inbox-banner", href: "/contacts" });
    banner.setAttribute("role", "alert");
    $("#main").prepend(banner);
  }
  const names = [...new Set(items.map((a) => a.fromName))];
  banner.innerHTML = `${icon("lifebuoy")}<span><b>${esc(names.join(", "))}</b> asked for help. Open Contacts to see where they are; in an emergency, call 112.</span>${icon("arrow")}`;
});

// The map shows the city, and the person only when the browser already allows it.
const map = streetMap($("#home-map"), [12.9716, 77.5946], 13);
const permission = (what) => navigator.permissions?.query({ name: what }).then((p) => p.state, () => null) ?? Promise.resolve(null);

// What a journey needs
const STATE = {
  granted: ["ok", "Allowed"], denied: ["pending", "Blocked in this browser"], prompt: ["neutral", "Asked when you start"], null: ["neutral", "This browser does not say"],
};
const ready = new Map();
function readiness(id, ic, label, [kind, text], href = null) {
  ready.set(id, `<li>${icon(ic)}<b>${label}</b><span class="status ${kind}">${text}</span>${href ? `<a class="small" href="${href[0]}">${href[1]}</a>` : ""}</li>`);
  $("#ready").innerHTML = ["location", "microphone", "motion", "contacts", "assistant"].map((k) => ready.get(k) ?? "").join("");
}
permission("geolocation").then(async (state) => {
  readiness("location", "pin", "Location", STATE[state]);
  if (state !== "granted") return;
  const at = await locate().catch(() => null);
  if (!at) return;
  L.marker([at.lat, at.lon], { icon: personIcon("blue"), keyboard: false, title: "You are here" }).addTo(map);
  map.setView([at.lat, at.lon], 15, { animate: false });
  readiness("location", "pin", "Location", ["ok", `Available, ±${Math.round(at.accuracy)} m`]);
});
permission("microphone").then((state) => readiness("microphone", "mic", "Microphone", STATE[state]));
readiness("motion", "walk", "Motion sensor", "DeviceMotionEvent" in globalThis
  ? navigator.maxTouchPoints > 0 ? ["neutral", "Checked when you start"] : ["neutral", "Usually missing on a computer"]
  : ["pending", "Sensor unavailable"]);
// The assistant in the page itself: the pet in the corner and the menu lead to it.
const ask = $("#assistant");
ask.addEventListener("va-status", ({ detail: s }) => readiness("assistant", "chat", "Voice assistant", s.ready ? ["ok", "Ready on this computer"] : s.voice ? ["pending", "Without the language model"] : ["neutral", s.problem === "hosted" ? "Typed requests only" : "Not running"]));
companionOf().then((companion) => {
  const panel = mountAssistant(ask, companion);
  assistantIsHere(panel);
  panel.check();
}).catch(() => readiness("assistant", "chat", "Voice assistant", ["pending", "Not running"]));

function draw({ live, allowed, contacts }) {
  const sky = live?.sky, dark = sunAt(Date.now()).altitude < -0.833;
  $("#now-line").textContent = [`${dark ? "Dark" : "Daylight"} in Bengaluru`, sky ? `${Math.round(sky.temperature)} °C, ${weatherWords(sky.code).toLowerCase()}` : allowed && live === null ? "weather unavailable" : ""].filter(Boolean).join(" · ");
  if (contacts === undefined) return;
  const accepted = contacts?.filter((c) => c.accepted).length ?? 0;
  $("#circle-count").textContent = !contacts ? "Your contacts could not be loaded right now." : contacts.length ? `${accepted} accepted · ${contacts.length - accepted} pending` : "Nobody yet. Invite someone you trust, so that a help request reaches somebody.";
  $("#circle").innerHTML = (contacts ?? []).slice(0, 4).map((c) => `<li><span class="avatar">${esc(initials(c.name))}</span><b translate="no">${esc(c.name)}</b><span class="small muted">${c.accepted ? "Accepted" : "Invitation pending"}</span></li>`).join("");
  readiness("contacts", "contacts", "Trusted contacts", !contacts ? ["pending", "Not known"] : accepted ? ["ok", `${accepted} can get a request`] : ["pending", "Nobody can get a request"], accepted || !contacts ? null : ["/contacts", "Invite"]);
}
readings.on(draw);
draw(readings.now);

const saved = corridorStore.list();
if (saved.length) $("#saved-routes").innerHTML = `<h3 class="side-title">Saved routes</h3><ul class="saved">${saved.slice(0, 3).map((c) => `<li><a href="/session?route=${encodeURIComponent(c.id)}">${icon("route")}<span translate="no">${esc(c.name)}</span></a></li>`).join("")}</ul>`;

const HIGHEST = ["No check-in", "VIGILIA asked you", "A request was recorded", "Location shared", "Emergency confirmed"];
readWhenReachable(() => recentSessions(user.uid, 4), () => {
  $("#recent").innerHTML = '<li class="muted small">Your journeys could not be loaded right now.</li>';
}).then((list) => {
  const rows = list.filter((s) => !s.demo && (s.startedAt ?? s.savedAt));
  $("#recent").innerHTML = rows.length
    ? rows.map((s) => {
        const at = (s.startedAt ?? s.savedAt).toDate();
        return `<li><b>${at.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}</b><span class="num">${at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span><span class="num">${Math.max(1, Math.round((s.seconds ?? 0) / 60))} min</span><span class="muted">${HIGHEST[Math.min(4, s.highestLevel ?? 0)]}</span></li>`;
      }).join("")
    : '<li class="muted small">No journeys saved yet.</li>';
});

// The lantern is drawn in 3D once it is on screen, so it never holds up the page.
const lantern = $("#overview-3d");
wants3d().then((yes) => {
  if (!yes) return;
  const seen = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    seen.disconnect();
    import("../three/lantern.js").then(({ mountLantern }) => mountLantern(lantern, { trigger: $("#walk-start") })).catch(() => {}); // the drawn one stays
  });
  seen.observe(lantern);
});
