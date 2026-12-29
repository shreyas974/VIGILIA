// The city map: all of Bengaluru from VIGILIA's own vector tiles (MapLibre, vendored). Search, walks and the position
// are worked out in the page: no address, route or position leaves the device. The position is shown only after a
// press, is never stored, and stops when pressed again or when the page closes.

import { appShell, esc } from "../ui/shell.js";
import { cityStyle, legend, PLACE_KEY, roadColour, VIEWS } from "../ui/citymap-style.js";
import { areaLabel, loadAreas, searchAreas } from "../area-search.js";
import { accuracyNote, formatDistance, watchLocation } from "../nearby.js";
import { lightingText, loadMap, plan } from "../route/planner.js";
import { t } from "../i18n.js";

await appShell("citymap");
const $ = (s) => document.querySelector(s);
const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const maplibregl = globalThis.maplibregl;

const state = { view: "streets", walking: false, ends: [], fix: null, stop: null };
const status = (id, text) => ($(`#status-${id}`).textContent = t(text));

function drawKey() {
  // Colours are set through the style object: the security header forbids style attributes in markup.
  const row = ([colour, words]) => `<li><span class="swatch" data-colour="${esc(colour)}"></span>${esc(t(words))}</li>`;
  $("#legend").innerHTML = legend(state.view).map(row).join("");
  $("#places-key").innerHTML = PLACE_KEY.map(row).join("");
  for (const el of document.querySelectorAll(".citymap-legend .swatch")) el.style.background = el.dataset.colour;
}

let manifest;
try {
  const answer = await fetch("/models/citymap/manifest.json", { credentials: "same-origin" });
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
const map = new maplibregl.Map({
  container: "citymap",
  style: cityStyle(location.origin, bounds, state.view),
  bounds: [[west, south], [east, north]],
  fitBoundsOptions: { padding: 16 },
  maxBounds: [[west - pad, south - pad], [east + pad, north + pad]],
  minZoom: 9,
  maxZoom: 19,
  dragRotate: false,
  pitchWithRotate: false,
  touchPitch: false,
  attributionControl: { compact: true },
  fadeDuration: reduce() ? 0 : 300,
});
map.touchZoomRotate.disableRotation();
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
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
$("#whole").onclick = () => map.fitBounds([[west, south], [east, north]], { padding: 16, animate: !reduce() });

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
const outlines = await fetch("/models/citymap/boundaries.geojson", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : { features: [] })).catch(() => ({ features: [] }));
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
      if (a.box) map.fitBounds([[a.box[0], a.box[1]], [a.box[2], a.box[3]]], { padding: 24, animate: !reduce() });
      else map[reduce() ? "jumpTo" : "flyTo"]({ center: [a.lon, a.lat], zoom: 15 });
      $("#results").innerHTML = "";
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
  if (state.walking || map.queryRenderedFeatures(event.point, { layers: ["place", "transit"] }).length) return;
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
$("#locate").onclick = () => {
  if (state.stop) {
    state.stop();
    state.stop = null;
    state.fix = null;
    drawMe();
    $("#locate").setAttribute("aria-pressed", "false");
    status("me", "Off");
    return;
  }
  $("#locate").setAttribute("aria-pressed", "true");
  status("me", "Finding you…");
  let first = true;
  state.stop = watchLocation(
    (fix) => {
      state.fix = fix;
      drawMe();
      const note = accuracyNote(fix.accuracy);
      status("me", `On this device only · ${note.badge}`);
      if (first) map[reduce() ? "jumpTo" : "flyTo"]({ center: [fix.lon, fix.lat], zoom: Math.max(map.getZoom(), 15) });
      first = false;
    },
    (error) => {
      state.stop?.();
      state.stop = null;
      $("#locate").setAttribute("aria-pressed", "false");
      $("#status-me").textContent = error.message;
    },
  );
};
addEventListener("pagehide", () => state.stop?.());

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
