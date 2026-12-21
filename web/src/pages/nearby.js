import { selectPageTool } from "../guide/voice-actions.js";
// Nearby help: the closest hospitals, police stations and pharmacies from OpenStreetMap on a live
// street map, around a sample point (MG Road) or, if you choose, your own position, followed as you
// move. Places are searched on this device; only the map images come from OpenStreetMap.

import { KINDS, accuracyNote, covered, formatDistance, loadPlaces, mapsLinkAttrs, nearest, separatePoints, telLink, watchLocation, within } from "../nearby.js";
import { appShell, esc, icon, toast } from "../ui/shell.js";
import { openAreaPicker } from "../ui/area-picker.js";
import { L, follow, numberPin, personIcon, smallIcon, streetMap } from "../ui/map.js";
import { setAssistantContext } from "../ui/assistant.js";

await appShell("nearby");
const $ = (s) => document.querySelector(s);
for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon);

const SAMPLE = { lat: 12.9756, lon: 77.6066, label: "around MG Road (a sample point)" };
const MOVED_M = 15; // a new fix this far away refreshes the list
let here = SAMPLE;
let kind = "hospital";
let data = null;
let stopWatching = null;
let lastFixAt = 0;
let autoFollow = true;

const map = streetMap($("#map"), [SAMPLE.lat, SAMPLE.lon], 15);
const me = L.marker([SAMPLE.lat, SAMPLE.lon], { icon: personIcon("coral"), keyboard: false, zIndexOffset: 1000, title: "Centre of the search" }).addTo(map);
const accuracy = L.circle([SAMPLE.lat, SAMPLE.lon], { radius: 0, className: "map-accuracy", interactive: false }).addTo(map);
const pins = L.layerGroup().addTo(map);
const dots = L.layerGroup().addTo(map);
let shown = [];
let pinMarkers = [];
let activeIndex = -1;

const locateError = document.createElement("div");
locateError.className = "session-banner";
locateError.id = "locate-error";
locateError.setAttribute("role", "alert");
locateError.hidden = true;
$(".nearby-toolbar")?.after(locateError);

function showLocateError(message) {
  locateError.innerHTML = `<p>${esc(message)}</p><button type="button" class="sm" data-fallback-pick>Or set where I am (type an area)</button>`;
  locateError.querySelector("[data-fallback-pick]").onclick = () => {
    locateError.hidden = true;
    openPicker();
  };
  locateError.hidden = false;
}

function clearLocateError() {
  locateError.hidden = true;
  locateError.textContent = "";
}

function popup(p) {
  const tel = telLink(p);
  const name = p.n ? esc(p.n) : `Unnamed ${KINDS[p.k].label.toLowerCase()}`;
  return `<b>${name}</b><br><span class="muted">${formatDistance(p.distance)} away</span><br><a ${mapsLinkAttrs(p)}>Open in maps</a>${tel ? ` · <a href="${tel}">Call</a>` : ""}`;
}

function layoutPins() {
  if (!shown.length || pinMarkers.length !== shown.length) return;
  const points = shown.map((p) => {
    const pt = map.latLngToLayerPoint([p.lat, p.lon]);
    return { x: pt.x, y: pt.y };
  });
  const separated = separatePoints(points, 34);
  pinMarkers.forEach((marker, i) => {
    marker.setLatLng(map.layerPointToLatLng(L.point(separated[i].x, separated[i].y)));
  });
}

function highlightItem(index) {
  activeIndex = index;
  const items = $("#places")?.children ?? [];
  for (let j = 0; j < items.length; j++) {
    const on = j === index;
    items[j].classList.toggle("active", on);
    if (on) items[j].setAttribute("aria-current", "true");
    else items[j].removeAttribute("aria-current");
  }
}

function drawDots() {
  if (!data) return;
  dots.clearLayers();
  const b = map.getBounds();
  const ids = new Set(shown.map((p) => `${p.lat},${p.lon}`));
  for (const p of within(data, [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()], [kind])) {
    if (ids.has(`${p.lat},${p.lon}`)) continue;
    L.marker([p.lat, p.lon], { icon: smallIcon(kind), keyboard: false, title: p.n ?? KINDS[kind].label })
      .bindPopup(popup({ ...p, distance: map.distance([here.lat, here.lon], [p.lat, p.lon]) }))
      .addTo(dots);
  }
}

/** Recompute the nearest places and redraw the list and pins. `fit` frames them on the map. */
function render(fit = false) {
  if (!data) return;
  shown = nearest(data, here.lat, here.lon, [kind], 6);
  activeIndex = -1;
  pins.clearLayers();
  pinMarkers = shown.map((p, i) => {
    const marker = L.marker([p.lat, p.lon], { icon: numberPin(i + 1), title: `${i + 1}. ${p.n ?? KINDS[kind].label}` })
      .bindPopup(popup(p))
      .on("popupopen", () => highlightItem(i))
      .addTo(pins);
    return marker;
  });
  $("#places").innerHTML = shown
    .map((p, i) => {
      const tel = telLink(p);
      const name = p.n ? esc(p.n) : `Unnamed ${KINDS[p.k].label.toLowerCase()}`;
      return `<li><span><b>${i + 1}. ${name}</b>${p.kn ? `<span class="meta kn" lang="kn">${esc(p.kn)}</span>` : ""}${p.oh ? `<span class="meta">Hours: ${esc(p.oh)}</span>` : ""}
        <span class="row-actions"><button type="button" class="link" data-show="${i}">Show on map</button><a ${mapsLinkAttrs(p)}>Open in maps</a>${tel ? `<a href="${tel}">Call ${esc(p.ph.replace(/["'“”]/g, "").trim())}</a>` : ""}</span></span><span class="dist">${formatDistance(p.distance)}</span></li>`;
    })
    .join("");
  for (const button of document.querySelectorAll("[data-show]")) {
    button.onclick = () => {
      const index = Number(button.dataset.show);
      const p = shown[index];
      const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      highlightItem(index);
      autoFollow = false;
      map.flyTo([p.lat, p.lon], Math.max(map.getZoom(), 16), { duration: reduced ? 0 : 0.6 });
      pinMarkers[index]?.openPopup();
      $("#map").scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
    };
  }
  $("#where").textContent = `Showing the nearest ${KINDS[kind].plural.toLowerCase()} ${here.label}.${here.note ? ` ${here.note}` : ""}`;
  // The assistant never learns the person's position: with their own location on, it hears only
  // that a list is on screen, not which places are nearest.
  setAssistantContext(here === SAMPLE
    ? `Nearby help, showing ${KINDS[kind].plural.toLowerCase()} around MG Road (a sample point, not the person's position): ${shown.slice(0, 3).map((p, i) => `${i + 1}. ${p.n ?? "unnamed"} (${formatDistance(p.distance)}${p.ph ? ", has a phone number" : ""})`).join("; ")}.`
    : `Nearby help, following the person's own location (kept on the phone; you do not know where they are). A numbered list of the nearest ${KINDS[kind].plural.toLowerCase()} with distance, Call and Open in maps buttons is on screen.`,
    { numbers: shown.map((p) => p.ph) }); // stays on the device: the answer check keeps these numbers
  if (fit && shown.length) map.fitBounds(L.latLngBounds([[here.lat, here.lon], ...shown.map((p) => [p.lat, p.lon])]), { padding: [36, 36], maxZoom: 16 });
  layoutPins();
  drawDots();
}

map.on("moveend", drawDots);
map.on("zoomend", layoutPins);
map.on("dragstart", () => {
  if (stopWatching) {
    autoFollow = false;
    $("#recenter").hidden = false;
  }
});

for (const button of document.querySelectorAll("[data-kind]")) {
  button.onclick = () => {
    kind = button.dataset.kind;
    for (const b of document.querySelectorAll("[data-kind]")) b.setAttribute("aria-pressed", String(b === button));
    render(true);
  };
}

function setLive(on) {
  $("#locate").querySelector(".label").textContent = on ? "Stop following me" : "Follow my location live";
  $("#locate").setAttribute("aria-pressed", String(on));
  $("#live").hidden = !on;
  $("#recenter").hidden = true;
}

function stopLive() {
  stopWatching?.();
  stopWatching = null;
  here = SAMPLE;
  me.setLatLng([SAMPLE.lat, SAMPLE.lon]);
  accuracy.setRadius(0);
  setLive(false);
  render(true);
}

function onFix(fix) {
  if (Date.now() - fix.at > 60_000) return; // an old cached position
  clearLocateError();
  if (!covered(data, fix.lat, fix.lon)) {
    toast("You seem to be outside the Bengaluru districts (Urban, Rural and South), the only area with places so far. Showing MG Road instead.");
    stopLive();
    return;
  }
  const first = here === SAMPLE;
  const moved = map.distance([here.lat, here.lon], [fix.lat, fix.lon]);
  const quality = accuracyNote(fix.accuracy);
  here = { ...fix, label: `around you (${quality.badge})`, note: quality.note };
  lastFixAt = Date.now();
  me.setLatLng([fix.lat, fix.lon]);
  accuracy.setLatLng([fix.lat, fix.lon]).setRadius(fix.accuracy);
  if (first || moved >= MOVED_M) render(first);
  else for (const [i, p] of shown.entries()) {
    p.distance = map.distance([fix.lat, fix.lon], [p.lat, p.lon]);
    const dist = $("#places").children[i]?.querySelector(".dist");
    if (dist) dist.textContent = formatDistance(p.distance);
  }
  if (autoFollow && !first) follow(map, [fix.lat, fix.lon]);
}

$("#locate").onclick = () => {
  if (stopWatching) {
    stopLive();
    return;
  }
  if (!data) return;
  clearLocateError();
  autoFollow = true;
  setLive(true);
  $("#live-text").textContent = "Finding you…";
  stopWatching = watchLocation(onFix, (error) => {
    stopLive();
    showLocateError(error.message);
    toast(error.message);
  });
};

// A place the person sets themself (typed or tapped), for devices that cannot locate themselves.
function openPicker() {
  if (!data) return;
  clearLocateError();
  openAreaPicker({
    host: $("#map").parentElement,
    map,
    onPick({ lat, lon, label }) {
      if (!covered(data, lat, lon)) {
        toast("That is outside the Bengaluru districts, the only area with places so far.");
        return;
      }
      if (stopWatching) {
        stopWatching();
        stopWatching = null;
        setLive(false);
      }
      here = { lat, lon, accuracy: 0, label: `around ${label} (set by you)` };
      me.setLatLng([lat, lon]);
      accuracy.setRadius(0);
      render(true);
    },
  });
}
$("#pick").onclick = openPicker;

$("#recenter").onclick = () => {
  autoFollow = true;
  $("#recenter").hidden = true;
  follow(map, [here.lat, here.lon], Math.max(map.getZoom(), 15));
};

// "Updated 3 s ago" while following.
setInterval(() => {
  if (!stopWatching || !lastFixAt) return;
  const s = Math.round((Date.now() - lastFixAt) / 1000);
  $("#live-text").textContent = s < 2 ? "Live · updated just now" : `Live · updated ${s} s ago`;
}, 1000);
addEventListener("pagehide", () => stopWatching?.());

try {
  data = await loadPlaces();
  render(true);
} catch (error) {
  $("#places").innerHTML = `<li class="muted">${esc(error.message)}</li>`;
}

// Select only the harmless view named by a local voice command.
selectPageTool(document, new URLSearchParams(location.search).get("view"), 'nearby');
