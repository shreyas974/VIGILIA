// Overview: the way into a live session, a live street map around the person's own location, the trusted
// circle and the response levels.

import { readWhenReachable } from "../connection.js";
import { contacts } from "../firebase.js";
import { KINDS, PRECISE_M, USABLE_M, accuracyNote, covered, formatDistance, loadPlaces, nearest, watchLocation } from "../nearby.js";
import { openAreaPicker } from "../ui/area-picker.js";
import { L, follow, streetMap } from "../ui/map.js";
import { appShell, esc, icon, initials, onInbox, toast } from "../ui/shell.js";

const { user, me, meKnown, profileKnown } = await appShell("home", { profile: true });
// Only someone whose profile was really read without the agreement is new.
const needsSetup = (who) => !who.demoAcknowledged && location.replace("/setup");
if (meKnown) needsSetup(me);
else profileKnown.then((late) => needsSetup(late.me));

const $ = (s) => document.querySelector(s);

// Someone you look out for asked for help: say so first, above everything else.
// Keep the link out of the DOM when empty so there is never an unnamed anchor.
onInbox((items) => {
  let banner = $("#inbox-banner");
  if (!items.length) {
    banner?.remove();
    return;
  }
  if (!banner) {
    banner = document.createElement("a");
    banner.className = "inbox-banner";
    banner.id = "inbox-banner";
    banner.href = "/contacts";
    banner.setAttribute("role", "alert");
    $("#main")?.prepend(banner);
  }
  const names = [...new Set(items.map((a) => a.fromName))];
  banner.innerHTML = `${icon("lifebuoy")}<span><b>${esc(names.join(", "))}</b> asked for help. Open Contacts to see where they are; in an emergency, call 112.</span>${icon("arrow")}`;
});
readWhenReachable(() => contacts(user.uid), () => {
  $("#circle-count").textContent = "Your contacts could not be loaded right now. They will appear here when you are back online.";
  $("#circle").innerHTML = "";
}).then((list) => {
  const accepted = list.filter((c) => c.status === "accepted").length;
  $("#circle-count").textContent = list.length ? `${accepted} accepted · ${list.length - accepted} pending` : "No contacts yet";
  $("#circle").innerHTML = list.length
    ? list
        .slice(0, 3)
        .map((c, i) => `<li><span class="person"><span class="avatar${i % 2 ? " coral" : ""}">${esc(initials(c.name))}</span><span><b>${esc(c.name)}</b><span class="tiny muted">${c.status === "accepted" ? "Accepted" : "Invitation pending"}</span></span></span></li>`)
        .join("")
    : '<li><span class="small muted">Invite someone you trust so SOS can reach them.</span><a class="btn sm" href="/contacts">Invite</a></li>';
});

const companionHome = {
  en: { label: "Walk companion", title: "Let’s walk together", intro: "Set a check-in, find nearby help, or get ready for your walk. You choose what to share.", start: "Get ready to walk", emergency: "Call 112" },
  kn: { label: "ನಡಿಗೆಯ ಸಂಗಾತಿ", title: "ಒಟ್ಟಿಗೆ ನಡೆಯೋಣ", intro: "ವಿಚಾರಿಸಲು ಸಮಯ ಆರಿಸಿ, ಹತ್ತಿರದ ಸಹಾಯ ಹುಡುಕಿ ಅಥವಾ ನಡಿಗೆಗೆ ಸಿದ್ಧರಾಗಿ. ಏನು ಹಂಚಬೇಕು ಎಂಬುದು ನಿಮ್ಮ ಆಯ್ಕೆ.", start: "ನಡಿಗೆಗೆ ಸಿದ್ಧರಾಗಿ", emergency: "112 ಗೆ ಕರೆ ಮಾಡಿ" },
};
function labelCompanionHome() {
  const copy = companionHome[document.documentElement.lang === "kn" ? "kn" : "en"];
  for (const node of document.querySelectorAll("[data-walk-home]")) {
    node.setAttribute("translate", "no");
    node.textContent = copy[node.dataset.walkHome];
  }
}
labelCompanionHome();
addEventListener("vigilia:language", labelCompanionHome);

/**
 * Around you: OpenStreetMap streets around the person's live position, and nothing else. Before
 * they turn it on (or when the browser already allows it, at once) the map shows the city with no
 * position at all; it never shows a sample or simulated location. The walked trail is kept in this
 * page only and the position never leaves the device.
 *
 * Readings are not all equally good (a laptop guesses from Wi-Fi or the network, a phone has GPS),
 * so: the map frames the whole area a rough reading could be in, the trail uses only precise
 * readings and never draws through a jump, stale readings and sudden worse ones right after a
 * precise one are skipped, and nearest help is named only when the position is good enough.
 */
function aroundYou() {
  const CITY = [12.9716, 77.5946];
  const TRAIL_STEP_M = 5;
  const HELP_STEP_M = 25;
  const STALE_MS = 60_000;
  const MAX_SPEED_MS = 70; // faster than any road vehicle: a jump, not movement
  for (const el of $("#here-map").closest("section").querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon);
  const map = streetMap($("#here-map"), CITY, 12);
  const walker = L.marker(CITY, {
    icon: L.divIcon({ className: "map-me coral walker", html: '<span class="pulse"></span><span class="heading" hidden></span><span class="dot"></span>', iconSize: [22, 22], iconAnchor: [11, 11] }),
    keyboard: false,
    title: "You are here",
    zIndexOffset: 1000,
  });
  const accuracy = L.circle(CITY, { radius: 0, className: "map-accuracy", interactive: false });
  const trail = L.polyline([], { className: "map-walked", interactive: false });
  const segments = []; // pieces of the trail, split where the position jumped
  const help = L.layerGroup();
  let places = null;
  let stop = null;
  let shown = null; // the fix on the map now
  let framedAccuracy = Infinity; // accuracy of the fix the view was last framed for
  let trailEnd = null; // last precise fix in the trail
  let helpAt = null;
  let lastFixAt = 0;
  let autoFollow = true;
  let note = "";
  let manual = null; // a place the person set themself, used until a precise reading arrives
  loadPlaces().then((data) => (places = data)).catch(() => {});

  function nearestHelp(fix) {
    if (fix.accuracy > USABLE_M) {
      help.clearLayers();
      helpAt = null;
      return "Nearest help appears once your position is more precise.";
    }
    if (!places || !covered(places, fix.lat, fix.lon)) {
      help.clearLayers();
      return places ? "Nearby help covers the Bengaluru districts (Urban, Rural and South) only for now." : "";
    }
    if (helpAt && map.distance(helpAt, [fix.lat, fix.lon]) < HELP_STEP_M) return null;
    helpAt = [fix.lat, fix.lon];
    help.clearLayers();
    const found = ["police", "hospital"].map((kind) => nearest(places, fix.lat, fix.lon, [kind], 1)[0]).filter(Boolean);
    for (const p of found) {
      L.circleMarker([p.lat, p.lon], { radius: 7, color: "#fff", weight: 2.5, fillColor: p.k === "police" ? "#1f4fe0" : "#1f7a4a", fillOpacity: 1 })
        .bindTooltip(`${KINDS[p.k].label}: ${p.n ?? "unnamed"}`)
        .addTo(help);
    }
    return found.map((p) => `Nearest ${KINDS[p.k].label.toLowerCase()}: ${p.n ?? "unnamed"}, ${formatDistance(p.distance)}`).join(" · ");
  }

  /** Whether to use this reading at all. */
  function usable(fix) {
    if (Date.now() - fix.at > STALE_MS) return false; // an old cached position
    if (!shown) return true;
    const since = Math.max(1, (fix.at - shown.at) / 1000);
    // A much worse reading right after a precise one is usually the network guess cutting in.
    if (shown.accuracy <= PRECISE_M && fix.accuracy > 4 * shown.accuracy && since < 20) return false;
    return true;
  }

  function addToTrail(fix) {
    if (fix.accuracy > PRECISE_M) return; // only GPS-grade readings make the trail
    const here = [fix.lat, fix.lon];
    if (trailEnd) {
      const gap = map.distance(trailEnd.at, here);
      const seconds = Math.max(1, (fix.at - trailEnd.time) / 1000);
      if (gap < TRAIL_STEP_M) return;
      if (gap / seconds > MAX_SPEED_MS) segments.push([]); // a jump: start a new piece, no line across it
    }
    if (!segments.length) segments.push([]);
    segments.at(-1).push(here);
    if (segments.reduce((n, seg) => n + seg.length, 0) > 600) segments[0].shift();
    if (!segments[0].length) segments.shift();
    trail.setLatLngs(segments.map((seg) => [...seg]));
    trailEnd = { at: here, time: fix.at };
  }

  function onFix(fix) {
    if (!usable(fix)) return;
    if (manual) {
      lastFixAt = Date.now();
      if (fix.accuracy > PRECISE_M) return; // keep the place they set over a rough guess
      manual = null;
      framedAccuracy = Infinity;
      walker.getElement()?.classList.remove("set");
      toast("Your precise location was found, so VIGILIA uses it now.");
    }
    const here = [fix.lat, fix.lon];
    const first = !shown;
    shown = fix;
    if (first) {
      walker.addTo(map);
      accuracy.addTo(map);
      trail.addTo(map);
      help.addTo(map);
    }
    walker.setLatLng(here);
    accuracy.setLatLng(here).setRadius(fix.accuracy);
    const quality = accuracyNote(fix.accuracy);
    walker.getElement()?.classList.toggle("rough", quality.level !== "precise");
    $("#here-set").hidden = quality.level === "precise";
    $("#here-set").querySelector(".label").textContent = "Set where I am";
    // Frame the whole area a rough reading could be in; re-frame when a much better one arrives.
    if (autoFollow && (first || fix.accuracy < framedAccuracy / 2)) {
      if (fix.accuracy > PRECISE_M) map.fitBounds(accuracy.getBounds(), { padding: [24, 24], maxZoom: 17, animate: !first });
      else map.setView(here, 17, { animate: !first });
      framedAccuracy = fix.accuracy;
    } else if (autoFollow) follow(map, here);
    addToTrail(fix);
    const arrow = walker.getElement()?.querySelector(".heading");
    if (arrow) {
      const moving = fix.heading !== null && (fix.speed ?? 0) > 0.5 && fix.accuracy <= PRECISE_M;
      arrow.hidden = !moving;
      if (moving) arrow.style.transform = `rotate(${fix.heading.toFixed(0)}deg)`;
    }
    note = quality.note;
    const helpText = nearestHelp(fix);
    if (helpText !== null) $("#here-help").textContent = [note, helpText].filter(Boolean).join(" ");
    else if (note) $("#here-help").textContent = note;
    lastFixAt = Date.now();
  }

  const gateError = document.createElement("p");
  gateError.className = "error small map-gate-error";
  gateError.setAttribute("role", "alert");
  gateError.hidden = true;
  $("#here-type")?.before(gateError);

  function clearGateError() {
    gateError.hidden = true;
    gateError.textContent = "";
  }

  function start() {
    if (stop) return;
    clearGateError();
    $("#here-gate").hidden = true;
    $("#here-live").hidden = false;
    stop = watchLocation(onFix, (error) => {
      stop?.();
      stop = null;
      $("#here-live").hidden = true;
      $("#here-gate").hidden = false;
      gateError.textContent = error.message;
      gateError.hidden = false;
      $("#here-help").textContent = error.message;
      toast(error.message);
    });
  }

  /** A place the person chose (typed or tapped): their real location, said by them. */
  function setManual({ lat, lon, label }) {
    clearGateError();
    const here = [lat, lon];
    if (!shown) {
      walker.addTo(map);
      accuracy.addTo(map);
      trail.addTo(map);
      help.addTo(map);
    }
    manual = { lat, lon, label };
    shown = { lat, lon, accuracy: 0, at: Date.now(), manual: true };
    walker.setLatLng(here);
    accuracy.setLatLng(here).setRadius(0);
    const marker = walker.getElement();
    marker?.classList.remove("rough");
    marker?.classList.add("set");
    const arrow = marker?.querySelector(".heading");
    if (arrow) arrow.hidden = true;
    autoFollow = true;
    $("#here-recenter").hidden = true;
    map.setView(here, 16);
    helpAt = null;
    $("#here-help").textContent = `Set by you: ${label}. ${nearestHelp({ lat, lon, accuracy: 0 }) ?? ""}`;
    $("#here-gate").hidden = true;
    $("#here-live").hidden = false;
    $("#here-set").hidden = false;
    $("#here-set").querySelector(".label").textContent = "Change where I am";
  }
  const pickPlace = () => {
    clearGateError();
    openAreaPicker({ host: $("#here-map").parentElement, map, onPick: setManual });
  };
  $("#here-set").onclick = pickPlace;
  $("#here-type").onclick = () => {
    $("#here-gate").hidden = true;
    pickPlace();
  };

  $("#here-on").onclick = start;
  $("#here-recenter").onclick = () => {
    autoFollow = true;
    $("#here-recenter").hidden = true;
    if (shown) {
      framedAccuracy = Infinity; // frame it again
      onFix({ ...shown, at: Date.now() });
    }
  };
  map.on("dragstart", () => {
    if (!stop) return;
    autoFollow = false;
    $("#here-recenter").hidden = false;
  });
  setInterval(() => {
    if (!shown) return;
    if (shown.manual) {
      $("#here-text").textContent = `Set by you${stop ? " · watching for GPS" : ""}`;
      return;
    }
    if (!stop || !lastFixAt) return;
    const s = Math.round((Date.now() - lastFixAt) / 1000);
    const quality = accuracyNote(shown.accuracy);
    const label = quality.level === "precise" ? "Live" : "Approximate";
    $("#here-text").textContent = `${label} · ${quality.badge} · ${s < 2 ? "just now" : `${s} s ago`}`;
  }, 1000);
  addEventListener("pagehide", () => stop?.());
  // Already allowed for this site: follow at once; otherwise wait for the button.
  navigator.permissions?.query({ name: "geolocation" }).then((status) => {
    if (status.state === "granted") start();
  }).catch(() => {});
}

aroundYou();

// The lantern below the buttons loads once it is on screen, so it never holds up the page.
const lanternHost = $("#overview-3d");
if (lanternHost && "IntersectionObserver" in globalThis && !navigator.connection?.saveData) {
  const io = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting) return;
    io.disconnect();
    const trigger = $('[data-walk-home="start"]');
    import("../three/lantern.js").then(({ mountLantern }) => mountLantern(lanternHost, { trigger })).catch(() => {});
  });
  io.observe(lanternHost);
}
