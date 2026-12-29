// Map and nearby help: all of Bengaluru from VIGILIA's own vector tiles (MapLibre, vendored), with the nearest
// hospitals, police stations, pharmacies, metro stations and bus stops around a sample point (MG Road), an area you
// set, or your own position followed as you move. Search, the nearest list, walks and the position are worked out in
// the page: no address, route or position leaves the device. The position is shown only after a
// press, is never stored, and stops when pressed again or when the page closes. "Record my trip" draws your own way
// through the city, coloured by how you said you travel (walk, bus, metro, car or auto); it lives only in this page.

import { appShell, esc, icon, toast } from "../ui/shell.js";
import { buildingFilters, buildingKey, cityStyle, legend, PLACE_KEY, roadColour, TRIP_KEY, VIEWS } from "../ui/citymap-style.js";
import { addFix, formatDuration, MODES, newTrip, summary, tripFeatures } from "../route/trip.js";
import { areaLabel, loadAreas, searchAreas } from "../area-search.js";
import { KINDS, accuracyNote, covered, formatDistance, loadPlaces, mapsLinkAttrs, nearest, telLink, watchLocation } from "../nearby.js";
import { lightingText, loadMap, plan } from "../route/planner.js";
import { t } from "../i18n.js";

await appShell("nearby");
const $ = (s) => document.querySelector(s);
for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon);
const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const maplibregl = globalThis.maplibregl;

const state = { view: "streets", walking: false, ends: [], fix: null, stop: null, threeD: false, heights: "all", mode: "walk", trip: newTrip(), tripStop: null, follow: true, kind: "hospital" };

// The nearest places are counted from here: a sample point until you set an area or follow your position.
const SAMPLE = { lat: 12.9756, lon: 77.6066, label: "around MG Road (a sample point)" };
const MOVED_M = 15; // a new position this far away refreshes the list
const KIND_BUTTONS = ["hospital", "police", "pharmacy", "metro", "bus_stop"];
const asked = new URLSearchParams(location.search).get("view");
if (KIND_BUTTONS.includes(asked)) state.kind = asked;
for (const b of document.querySelectorAll("[data-kind]")) b.setAttribute("aria-pressed", String(b.dataset.kind === state.kind));
let here = SAMPLE;
let places = null;
let shown = [];
const status = (id, text) => ($(`#status-${id}`).textContent = t(text));

function drawKey() {
  // Colours are set through the style object: the security header forbids style attributes in markup.
  const row = ([colour, words]) => `<li><span class="swatch" data-colour="${esc(colour)}"></span>${esc(t(words))}</li>`;
  $("#legend").innerHTML = legend(state.view).map(row).join("");
  $("#places-key").innerHTML = PLACE_KEY.map(row).join("");
  $("#building-key").innerHTML = buildingKey(state.heights).map(row).join("");
  $("#trip-key").innerHTML = TRIP_KEY.map(row).join("");
  for (const el of document.querySelectorAll(".citymap-legend .swatch")) el.style.background = el.dataset.colour;
}

let manifest;
try {
  const answer = await fetch("/models/citymap/manifest.json", { credentials: "same-origin", cache: "no-cache" });
  if (!answer.ok) throw new Error(String(answer.status));
  manifest = await answer.json();
} catch {
  status("map", "Not built on this copy of VIGILIA");
  $("#citymap").innerHTML = `<p class="citymap-missing">${esc(t("The city map has not been built on this copy. See docs/CITY_MAP.md."))}</p>`;
  drawKey();
  throw new Error("no city map");
}
if (!maplibregl) throw new Error("MapLibre did not load");
maplibregl.setWorkerUrl("/vendor/maplibre/maplibre-gl-csp-worker.js");

const [west, south, east, north] = manifest.city.bounds;
const bounds = [west, south, east, north];
const pad = 0.08;
const names = Object.keys(manifest.fonts?.stacks ?? {}).length > 0; // the build made letter files
const map = new maplibregl.Map({
  container: "citymap",
  style: cityStyle(location.origin, bounds, state.view, { names, threeD: state.threeD, heights: state.heights, version: manifest.built_at }),
  bounds: [[west, south], [east, north]],
  fitBoundsOptions: { padding: 16 },
  maxBounds: [[west - pad, south - pad], [east + pad, north + pad]],
  minZoom: 9,
  maxZoom: 19,
  maxPitch: 70,
  attributionControl: { compact: true },
  fadeDuration: reduce() ? 0 : 300,
});
map.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }), "top-right");
map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");

const osmDate = (manifest.source.osm_data_until ?? "").slice(0, 10);
const wards = manifest.wards?.wards ?? 0;
status("map", `OpenStreetMap data until ${osmDate}`);
$("#about").innerHTML = [
  `${t("Streets, paths, places and the city outline")}: ${esc(manifest.source.attribution)}, ${esc(manifest.source.licence)}. ${esc(manifest.source.file)}, ${esc(osmDate)}.`,
  `${t("City outline")}: ${esc(manifest.city.name)} (${esc(manifest.city.osm)}), ${manifest.city.area_km2} km². ${esc(t("This is the outline mapped in OpenStreetMap, not the Greater Bengaluru Authority's notified delimitation."))}`,
  wards ? `${t("Wards in OpenStreetMap")}: ${wards}.` : esc(t("Ward and corporation boundaries are not on this map yet: their official files must be downloaded by hand.")),
  esc(t("A hospital, police station or lamp on the map is a mapped feature. It may be closed, moved or broken.")),
  esc(t("Nothing mapped about lighting or pavements means unknown, not missing.")),
].map((line) => `<p>${line}</p>`).join("");
drawKey();

map.on("error", (event) => {
  if (String(event?.error?.message ?? "").includes("tiles")) status("map", "Some map pieces could not be loaded");
});

// Views
for (const button of document.querySelectorAll("[data-view]")) {
  button.onclick = () => {
    state.view = VIEWS.includes(button.dataset.view) ? button.dataset.view : "streets";
    for (const b of document.querySelectorAll("[data-view]")) b.setAttribute("aria-pressed", String(b === button));
    for (const id of ["road", "footpath"]) map.setPaintProperty(id, "line-color", roadColour(state.view));
    drawKey();
  };
}
$("#whole").onclick = () => map.fitBounds([[west, south], [east, north]], { padding: 16, animate: !reduce(), pitch: 0, bearing: 0 });

// 3D: the map tilts and the buildings rise. Most buildings have no mapped height: the switch decides whether they
// rise as low blocks (lighter) or stay flat.
const built = manifest.buildings;
if (built?.count) {
  const share = Math.round((100 * built.height_mapped) / built.count);
  $("#building-note").textContent = `${t("Buildings on the map")}: ${built.count.toLocaleString("en-IN")}. ${t("With a mapped height")}: ${share}%.`;
}
function drawBuildings() {
  const { flat, raised } = buildingFilters(state.threeD, state.heights);
  map.setFilter("building-flat", flat);
  map.setFilter("building-3d", raised);
  drawKey();
}
$("#tilt").onclick = () => {
  state.threeD = !state.threeD;
  $("#tilt").setAttribute("aria-pressed", String(state.threeD));
  $("#heights-panel").hidden = !state.threeD;
  drawBuildings();
  const move = state.threeD ? { pitch: 60, bearing: -17, zoom: Math.max(map.getZoom(), 15.4) } : { pitch: 0, bearing: 0 };
  map[reduce() ? "jumpTo" : "easeTo"]({ ...move, duration: 900 });
};
for (const button of document.querySelectorAll("[data-heights]")) {
  button.onclick = () => {
    state.heights = button.dataset.heights === "mapped" ? "mapped" : "all";
    for (const b of document.querySelectorAll("[data-heights]")) b.setAttribute("aria-pressed", String(b === button));
    drawBuildings();
  };
}

// Names of places, from the map's own data. The text is set as text, never as markup.
const KIND_WORDS = { hospital: "Hospital", clinic: "Clinic", police: "Police station", pharmacy: "Pharmacy", bus: "Bus stop", rail: "Railway station", metro: "Metro station" };
for (const layer of ["place", "transit"]) {
  map.on("click", layer, (event) => {
    if (state.walking) return;
    const feature = event.features?.[0];
    if (!feature) return;
    const box = document.createElement("div");
    const name = document.createElement("b");
    name.textContent = feature.properties.name || t("No name on the map");
    const kind = document.createElement("div");
    kind.className = "small muted";
    kind.textContent = `${t(KIND_WORDS[feature.properties.kind] ?? "Place")} · ${t("mapped, not checked")}`;
    box.append(name, kind);
    new maplibregl.Popup({ closeButton: true, maxWidth: "240px" }).setLngLat(event.lngLat).setDOMContent(box).addTo(map);
  });
  map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
  map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
}

// Search: areas from the app's own list and the outlines of this map. Nothing typed leaves the page.
const outlines = await fetch(`/models/citymap/boundaries.geojson?v=${encodeURIComponent(manifest.built_at ?? "")}`, { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : { features: [] })).catch(() => ({ features: [] }));
const outlineAreas = outlines.features.filter((f) => f.properties.kind !== "city").map((f) => {
  const [w, s, e, n] = bbox(f.geometry);
  return { n: f.properties.name, kn: f.properties.name_kn, t: f.properties.kind, lat: (s + n) / 2, lon: (w + e) / 2, box: [w, s, e, n], label: wardLabel(f.properties), shape: f.geometry };
});
function wardLabel({ kind, name, ref, corporation }) {
  return kind === "ward" ? `${name} · ${t("Ward")} ${ref} · ${corporation}` : name;
}
function bbox(geometry) {
  let w = 180, s = 90, e = -180, n = -90;
  const walk = (c) => (typeof c[0] === "number" ? ((w = Math.min(w, c[0])), (e = Math.max(e, c[0])), (s = Math.min(s, c[1])), (n = Math.max(n, c[1]))) : c.forEach(walk));
  walk(geometry.coordinates);
  return [w, s, e, n];
}
const inCity = (a) => a.lon >= west - 0.02 && a.lon <= east + 0.02 && a.lat >= south - 0.02 && a.lat <= north + 0.02;
let areas = { areas: outlineAreas };
loadAreas().then((data) => (areas = { areas: [...outlineAreas, ...data.areas.filter(inCity)] })).catch(() => {});
$("#find").oninput = () => {
  const found = searchAreas(areas, $("#find").value, 6);
  $("#results").innerHTML = found.map((a, i) => `<li><button type="button" class="link-like" data-i="${i}">${esc(a.label ?? areaLabel(a))}</button></li>`).join("");
  for (const b of $("#results").querySelectorAll("button")) {
    b.onclick = () => {
      const a = found[Number(b.dataset.i)];
      $("#results").innerHTML = "";
      if (places && covered(places, a.lat, a.lon)) {
        if (state.stop) stopFollowing();
        here = { lat: a.lat, lon: a.lon, accuracy: 0, label: `around ${a.n ?? a.label} (set by you)` };
        drawNearest(true);
        return;
      }
      if (a.box) map.fitBounds([[a.box[0], a.box[1]], [a.box[2], a.box[3]]], { padding: 24, animate: !reduce() });
      else map[reduce() ? "jumpTo" : "flyTo"]({ center: [a.lon, a.lat], zoom: 15 });
    };
  }
};

// Which ward and corporation a tap falls in, from the mapped outlines (worked out in the page).
function inside([x, y], ring) {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) yes = !yes;
  }
  return yes;
}
const contains = (geometry, point) => (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates).some((poly) => inside(point, poly[0]) && !poly.slice(1).some((hole) => inside(point, hole)));
map.on("click", (event) => {
  if (state.walking || map.queryRenderedFeatures(event.point, { layers: ["place", "transit", "nearest-pin"] }).length) return;
  const point = [event.lngLat.lng, event.lngLat.lat];
  const ward = outlineAreas.find((a) => a.t === "ward" && contains(a.shape, point));
  const box = document.createElement("div");
  const line = document.createElement("b");
  line.textContent = ward ? ward.label : outlineAreas.some((a) => a.t === "corporation" && contains(a.shape, point)) ? t("No ward mapped here") : t("Outside the city outline");
  const note = document.createElement("div");
  note.className = "small muted";
  note.textContent = t("Boundary as mapped in OpenStreetMap");
  box.append(line, note);
  new maplibregl.Popup({ closeButton: true, maxWidth: "280px" }).setLngLat(event.lngLat).setDOMContent(box).addTo(map);
});

// Position, only after a press. Never stored, never sent.
const metresPerPixel = (lat) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** map.getZoom();
function drawMe() {
  const f = state.fix;
  const features = f ? [{ type: "Feature", geometry: { type: "Point", coordinates: [f.lon, f.lat] }, properties: { radiusPx: Math.min(400, f.accuracy / metresPerPixel(f.lat)) } }] : [];
  map.getSource("me")?.setData({ type: "FeatureCollection", features });
}
map.on("zoom", drawMe);
function setLive(on) {
  $("#locate").querySelector(".label").textContent = t(on ? "Stop following me" : "Follow my location live");
  $("#locate").setAttribute("aria-pressed", String(on));
}
function stopFollowing() {
  state.stop?.();
  state.stop = null;
  state.fix = null;
  drawMe();
  setLive(false);
  status("me", "Off");
}
function showLocateError(message) {
  const box = $("#locate-error");
  box.innerHTML = `<p>${esc(message)}</p><button type="button" class="sm" data-fallback-pick>${esc(t("Or set where I am (type an area)"))}</button>`;
  box.querySelector("[data-fallback-pick]").onclick = () => {
    box.hidden = true;
    pickArea();
  };
  box.hidden = false;
}
$("#locate").onclick = () => {
  if (state.stop) {
    stopFollowing();
    here = SAMPLE;
    drawNearest(true);
    return;
  }
  $("#locate-error").hidden = true;
  setLive(true);
  status("me", "Finding you…");
  let first = true;
  state.stop = watchLocation(
    (fix) => {
      if (Date.now() - fix.at > 60_000) return; // an old cached position
      state.fix = fix;
      drawMe();
      status("me", `On this device only · ${accuracyNote(fix.accuracy).badge}`);
      if (places && covered(places, fix.lat, fix.lon)) {
        const moved = here === SAMPLE || here.accuracy === 0 ? Infinity : distanceTo(here, fix);
        if (moved >= MOVED_M) {
          const quality = accuracyNote(fix.accuracy);
          here = { ...fix, label: `around you (${quality.badge})`, note: quality.note };
          drawNearest(first);
        }
      } else if (first && places) toast("You seem to be outside the Bengaluru districts (Urban, Rural and South), the only area with places so far. Showing MG Road instead.");
      if (first && !shown.length) map[reduce() ? "jumpTo" : "flyTo"]({ center: [fix.lon, fix.lat], zoom: Math.max(map.getZoom(), 15) });
      first = false;
    },
    (error) => {
      stopFollowing();
      $("#status-me").textContent = error.message;
      showLocateError(error.message);
    },
  );
};
function pickArea() {
  $("#find").focus();
  $("#find").scrollIntoView({ block: "center", behavior: reduce() ? "auto" : "smooth" });
}
$("#pick").onclick = pickArea;

// The nearest places of one kind, from the app's list of Bengaluru places, numbered on the map and in the list.
const distanceTo = (a, b) => {
  const rad = Math.PI / 180, h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
};
const unnamed = (p) => `Unnamed ${KINDS[p.k].label.toLowerCase()}`;
function placeHtml(p) {
  const tel = telLink(p);
  return `<b>${p.n ? esc(p.n) : esc(t(unnamed(p)))}</b><br><span class="muted">${esc(t(`${formatDistance(p.distance)} away`))}</span><br><a ${mapsLinkAttrs(p)}>${esc(t("Open in maps"))}</a>${tel ? ` · <a href="${tel}">${esc(t("Call"))}</a>` : ""}`;
}
function drawNearest(fit = false) {
  if (!places) return;
  shown = nearest(places, here.lat, here.lon, [state.kind], 6);
  const point = (p, properties) => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lon, p.lat] }, properties });
  map.getSource("nearest")?.setData({ type: "FeatureCollection", features: [point(here, { centre: 1 }), ...shown.map((p, i) => point(p, { n: String(i + 1), i }))] });
  $("#places").innerHTML = shown
    .map((p, i) => {
      const tel = telLink(p);
      const name = p.n ? esc(p.n) : unnamed(p);
      return `<li><span><b>${i + 1}. ${name}</b>${p.kn ? `<span class="meta kn" lang="kn">${esc(p.kn)}</span>` : ""}${p.oh ? `<span class="meta">Hours: ${esc(p.oh)}</span>` : ""}
        <span class="row-actions"><button type="button" class="link" data-show="${i}">Show on map</button><a ${mapsLinkAttrs(p)}>Open in maps</a>${tel ? `<a href="${tel}">Call ${esc(p.ph.replace(/["'“”]/g, "").trim())}</a>` : ""}</span></span><span class="dist">${formatDistance(p.distance)}</span></li>`;
    })
    .join("");
  for (const button of document.querySelectorAll("[data-show]")) {
    button.onclick = () => {
      const p = shown[Number(button.dataset.show)];
      map[reduce() ? "jumpTo" : "flyTo"]({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 16) });
      openPlace(p);
      $("#citymap").scrollIntoView({ behavior: reduce() ? "auto" : "smooth", block: "center" });
    };
  }
  $("#where").textContent = `Showing the nearest ${KINDS[state.kind].plural.toLowerCase()} ${here.label}.${here.note ? ` ${here.note}` : ""}`;
  if (fit && shown.length) {
    const lons = [here.lon, ...shown.map((p) => p.lon)], lats = [here.lat, ...shown.map((p) => p.lat)];
    map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 48, maxZoom: 16, animate: !reduce() });
  }
}
let openPopup = null;
function openPlace(p) {
  openPopup?.remove();
  openPopup = new maplibregl.Popup({ closeButton: true, maxWidth: "260px" }).setLngLat([p.lon, p.lat]).setHTML(placeHtml(p)).addTo(map);
}
map.on("click", "nearest-pin", (event) => {
  const i = Number(event.features?.[0]?.properties?.i);
  if (shown[i]) openPlace(shown[i]);
});
map.on("mouseenter", "nearest-pin", () => (map.getCanvas().style.cursor = "pointer"));
map.on("mouseleave", "nearest-pin", () => (map.getCanvas().style.cursor = ""));
for (const button of document.querySelectorAll("[data-kind]")) {
  button.onclick = () => {
    state.kind = KIND_BUTTONS.includes(button.dataset.kind) ? button.dataset.kind : "hospital";
    for (const b of document.querySelectorAll("[data-kind]")) b.setAttribute("aria-pressed", String(b === button));
    drawNearest(true);
  };
}
loadPlaces()
  .then((data) => {
    places = data;
    if (map.loaded()) drawNearest(true);
    else map.once("load", () => drawNearest(true));
  })
  .catch((error) => ($("#places").innerHTML = `<li class="muted">${esc(error.message)}</li>`));
addEventListener("pagehide", () => {
  state.stop?.();
  state.tripStop?.();
});

// Your own trip. Each reading is added to the leg of the way you pressed; nothing is stored or sent.
function drawTrip() {
  map.getSource("trip")?.setData(tripFeatures(state.trip, state.mode));
  const { byMode, metres, seconds, speed } = summary(state.trip);
  const rows = [[t("Distance"), formatDistance(metres)], [t("Time"), formatDuration(seconds)]];
  if (speed != null && state.tripStop) rows.push([t("Speed now"), `${Math.round(speed * 3.6)} km/h`]);
  for (const [mode, m] of Object.entries(byMode)) if (m >= 10) rows.push([t(MODES[mode]), formatDistance(m)]);
  $("#trip-facts").innerHTML = metres > 0 || seconds > 0 ? rows.map(([k, v]) => `<li><span>${esc(k)}</span><b>${esc(v)}</b></li>`).join("") : "";
}
function stopTrip(words) {
  state.tripStop?.();
  state.tripStop = null;
  $("#trip").setAttribute("aria-pressed", "false");
  status("trip", words);
  drawTrip();
}
$("#trip").onclick = () => {
  if (state.tripStop) return stopTrip("Ended");
  $("#trip-panel").hidden = false;
  $("#trip").setAttribute("aria-pressed", "true");
  status("trip", "Waiting for your position…");
  let first = true;
  state.tripStop = watchLocation(
    (fix) => {
      const why = addFix(state.trip, fix, state.mode);
      status("trip", why === "rough" ? "Recording · position too rough to draw" : `Recording · ${accuracyNote(fix.accuracy).badge}`);
      drawTrip();
      if (why || !state.follow) return;
      const camera = { center: [fix.lon, fix.lat], ...(first ? { zoom: Math.max(map.getZoom(), 16) } : {}), ...(state.threeD && fix.heading != null && (fix.speed ?? 0) > 1 ? { bearing: fix.heading } : {}) };
      map[reduce() ? "jumpTo" : "easeTo"]({ ...camera, duration: 800 });
      first = false;
    },
    (error) => {
      stopTrip("Off");
      $("#trip-text").textContent = error.message;
    },
  );
};
for (const button of document.querySelectorAll("[data-mode]")) {
  button.onclick = () => {
    state.mode = MODES[button.dataset.mode] ? button.dataset.mode : "walk";
    for (const b of document.querySelectorAll("[data-mode]")) b.setAttribute("aria-pressed", String(b === button));
    $("#trip-text").textContent = `${t("Travelling by")}: ${t(MODES[state.mode])}`;
    drawTrip();
  };
}
$("#follow").onclick = () => {
  state.follow = !state.follow;
  $("#follow").setAttribute("aria-pressed", String(state.follow));
};
$("#trip-end").onclick = () => stopTrip(state.trip.last ? "Ended" : "Off");
$("#trip-clear").onclick = () => {
  stopTrip("Off");
  state.trip = newTrip();
  drawTrip();
  $("#trip-panel").hidden = true;
  $("#trip-text").textContent = t("Press how you are travelling. Change it when you get on or off.");
};

// A walk between two taps, planned on this device with the app's walking map.
function hint(text) {
  $("#hint").hidden = !text;
  $("#hint").textContent = text ? t(text) : "";
}
function drawWalk(points = []) {
  const features = state.ends.map(([lat, lon]) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: {} }));
  if (points.length > 1) features.unshift({ type: "Feature", geometry: { type: "LineString", coordinates: points.map(([lat, lon]) => [lon, lat]) }, properties: {} });
  map.getSource("route")?.setData({ type: "FeatureCollection", features });
}
function clearWalk() {
  state.ends = [];
  drawWalk();
  $("#walk-facts").innerHTML = "";
  $("#walk-text").textContent = t("Tap the map where you start, then where you want to go.");
}
$("#walk").onclick = () => {
  state.walking = !state.walking;
  $("#walk").setAttribute("aria-pressed", String(state.walking));
  $("#walk-panel").hidden = !state.walking;
  hint(state.walking ? "Tap where you start" : "");
  if (!state.walking) clearWalk();
};
$("#walk-clear").onclick = () => {
  clearWalk();
  hint("Tap where you start");
};
map.on("click", async (event) => {
  if (!state.walking) return;
  if (state.ends.length === 2) clearWalk();
  state.ends.push([event.lngLat.lat, event.lngLat.lng]);
  drawWalk();
  if (state.ends.length === 1) return hint("Now tap where you want to go");
  hint("");
  $("#walk-text").textContent = t("Working out a walk on this device…");
  let found;
  try {
    found = plan(await loadMap(), state.ends[0], state.ends[1]);
  } catch {
    $("#walk-text").textContent = t("The walking map is not on this copy of VIGILIA.");
    return;
  }
  if (found.reason) {
    const why = { far: "One of the points is too far from any mapped street or path.", long: "Walks longer than 25 km are not planned.", none: "The map has no connected way between these points." };
    $("#walk-text").textContent = t(why[found.reason]);
    return;
  }
  drawWalk(found.points);
  const share = (m) => `${Math.round((100 * m) / found.lengthM)}%`;
  const footpath = found.kinds["footpath"] ?? 0;
  $("#walk-text").textContent = t("A walk on mapped streets and paths:");
  $("#walk-facts").innerHTML = [
    [t("Length"), formatDistance(found.lengthM)],
    [t("On footpaths"), share(footpath)],
    [t("On main roads"), share(found.kinds["main road"] ?? 0)],
    [t("Lighting"), lightingText(found)],
  ].map(([k, v]) => `<li><span>${esc(k)}</span><b>${esc(t(v))}</b></li>`).join("");
});
