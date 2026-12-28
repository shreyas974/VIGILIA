/**
 * Before a journey: where the person is going, how they travel, and the walking route there. The
 * places, the stops and the route all come from files of our own, so nothing typed here leaves the
 * device; only map images are fetched.
 */

import { areaLabel, loadAreas, searchAreas } from "../area-search.js";
import { formatDistance, locate } from "../nearby.js";
import { loadMap, plan, lightingText, oneOfEach } from "../route/planner.js";
import { esc, icon } from "../ui/shell.js";
import { L, personIcon, streetMap } from "../ui/map.js";
import { corridorStore } from "./route.js";

const CITY = [12.9716, 77.5946];
const WALK_M_PER_MIN = 80; // 4.8 km/h
const STOP_KINDS = { bus: "Bus stop", metro: "Metro station", train: "Railway station" };
const REASONS = {
  far: "No walking route: one end is more than 400 m from a mapped path, or outside the city map.",
  long: "That is more than 25 km away, too far for a walking route.",
  none: "No connected walking route was found on the map.",
};

let stops = null;
const loadStops = () => (stops ??= fetch("/models/bengaluru_transport.json", { credentials: "same-origin" })
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error("no stops"))))
  .then((json) => ({ areas: json.stops }))
  .catch(() => { stops = null; return { areas: [] }; }));

/** The planning part of the page; `read()` gives { mode, corridor, destination } when starting. */
export function mountPlan(root) {
  const $ = (s) => root.querySelector(s);
  const input = $("#destination"), list = $("#destination-list"), said = $("#route-plan"), saved = $("#corridor");
  let mode = "walk", results = [], active = -1, destination = null, here = null, route = null, turn = 0, hinted = null;
  const map = streetMap($("#plan-map"), CITY, 12);
  const line = L.polyline([], { className: "map-route", interactive: false }).addTo(map);
  const me = L.marker(CITY, { icon: personIcon("blue"), keyboard: false, title: "You are here" });
  const goal = L.marker(CITY, { icon: L.divIcon({ className: "map-goal", html: icon("pin"), iconSize: [36, 36], iconAnchor: [18, 34] }), keyboard: false, title: "Destination" });
  const offerSaved = () => ($("#corridor-field").hidden = saved.options.length < 2);
  for (const c of corridorStore.list()) saved.append(new Option(c.name, c.id));
  offerSaved();

  function tell(text) {
    said.textContent = text;
    said.hidden = !text;
  }

  function frame() {
    const points = route?.points ?? [here, destination && [destination.lat, destination.lon]].filter(Boolean);
    if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 17, animate: false });
    else if (points.length) map.setView(points[0], 15, { animate: false });
  }

  async function work() {
    const own = ++turn;
    route = null;
    line.setLatLngs([]);
    if (destination) goal.setLatLng([destination.lat, destination.lon]).addTo(map);
    else goal.remove();
    if (saved.value) {
      const corridor = corridorStore.list().find((c) => c.id === saved.value);
      line.setLatLngs(corridor.points);
      map.fitBounds(L.latLngBounds(corridor.points), { padding: [40, 40], animate: false });
      tell("");
      return;
    }
    frame();
    if (!destination) return tell("");
    if (mode === "ride") return tell("By bus, metro or cab VIGILIA does not follow a line: it cannot know the vehicle's route.");
    if (!here) {
      tell("Finding where you are…");
      if (!(await findMe()) || own !== turn) return;
    }
    tell("Working out the route on this device…");
    try {
      const streets = await loadMap();
      if (own !== turn) return;
      const found = plan(streets, here, [destination.lat, destination.lon]);
      if (found.reason) return tell(REASONS[found.reason]);
      route = found;
      line.setLatLngs(found.points);
      frame();
      const walkMin = Math.max(1, Math.round(found.lengthM / WALK_M_PER_MIN));
      tell(`${formatDistance(found.lengthM)}, about ${walkMin} min on foot. ${lightingText(found)} This is the short way, not a promise that it is safe.`);
    } catch (error) {
      if (own === turn) tell(error.message);
    }
  }

  async function findMe() {
    try {
      const at = await locate();
      here = [at.lat, at.lon];
      me.setLatLng(here).addTo(map);
      return true;
    } catch (error) {
      tell(`${error.message} Without it VIGILIA cannot plan a route.`);
      return false;
    }
  }
  $("#plan-here").onclick = async () => {
    if (await findMe()) work();
  };

  // Destination search
  function draw() {
    const open = Boolean(input.value.trim()) && !destination;
    list.hidden = !open;
    input.setAttribute("aria-expanded", String(open));
    list.innerHTML = results.length
      ? results.map((r, i) => `<li role="option" id="dest-${i}" data-i="${i}" aria-selected="${i === active}"><b>${esc(r.n)}</b><span class="tiny muted">${esc(STOP_KINDS[r.k] ?? areaLabel(r))}</span></li>`).join("")
      : '<li class="muted small" role="presentation">No place by that name. Try another spelling, or tap the map.</li>';
    if (active >= 0) input.setAttribute("aria-activedescendant", `dest-${active}`);
    else input.removeAttribute("aria-activedescendant");
  }
  function choose(place) {
    destination = place;
    input.value = place.n;
    saved.value = "";
    draw();
    return work();
  }
  let typed = 0;
  input.oninput = async () => {
    const own = ++typed;
    if (destination) {
      destination = null;
      work();
    }
    const found = await Promise.all([loadAreas(), loadStops()]).catch(() => null);
    if (own !== typed) return;
    if (!found) return tell("The list of places could not be loaded. Check your connection.");
    results = [...searchAreas(found[0], input.value, 5), ...oneOfEach(searchAreas(found[1], input.value, 20)).slice(0, 5)];
    active = results.length ? 0 : -1;
    draw();
  };
  input.onkeydown = (event) => {
    if (event.key === "Escape") list.hidden = true;
    if (!results.length || list.hidden) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      active = (active + (event.key === "ArrowDown" ? 1 : results.length - 1)) % results.length;
      draw();
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(results[active]);
    }
  };
  input.onblur = () => (list.hidden = true);
  list.onpointerdown = (event) => {
    const item = event.target.closest("[data-i]");
    if (!item) return;
    event.preventDefault();
    choose(results[Number(item.dataset.i)]);
  };
  map.on("click", ({ latlng }) => choose({ n: `${latlng.lat.toFixed(4)}, ${latlng.lng.toFixed(4)}`, lat: latlng.lat, lon: latlng.lng, k: "point" }));
  saved.onchange = () => {
    if (saved.value) {
      destination = null;
      input.value = "";
    }
    work();
  };
  function setMode(next) {
    mode = next;
    for (const b of root.querySelectorAll("[data-mode]")) b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
    return work();
  }
  $("#mode").onclick = (event) => {
    const button = event.target.closest("[data-mode]");
    if (button) setMode(button.dataset.mode);
  };

  // Opened from a saved route on the Overview.
  const asked = new URLSearchParams(location.search).get("route");
  if (corridorStore.list().some((c) => c.id === asked)) {
    saved.value = asked;
    work();
  }

  // Already allowed: start the map where the person is.
  navigator.permissions?.query({ name: "geolocation" }).then(async (status) => {
    if (status.state === "granted" && (await findMe())) frame();
  }).catch(() => {});

  return {
    read() {
      const usual = corridorStore.list().find((c) => c.id === saved.value) ?? null;
      const planned = route && destination ? { id: "planned", name: destination.n, points: route.points, planned: true } : null;
      return { mode, corridor: usual ?? planned, destination };
    },
    setMode,
    /** Plan the way to a place for somebody who asked for it: { minutes, lengthM }, { ride: true } or { error }. */
    async planTo(place) {
      await choose(place);
      if (destination !== place) return { error: "Another place was chosen meanwhile." };
      if (mode === "ride") return { ride: true };
      return route ? { minutes: Math.max(1, Math.round(route.lengthM / WALK_M_PER_MIN)), lengthM: route.lengthM } : { error: said.textContent || "No route was found." };
    },
    /** The way that is planned now, for questions about it. */
    route: () => (route && destination ? { name: destination.n, points: route.points, lengthM: route.lengthM } : null),
    /** Mark a place that was asked about, beside the way. */
    point(place) {
      hinted?.remove();
      hinted = L.circleMarker([place.lat, place.lon], { radius: 9, className: "map-help hint" }).addTo(map);
      map.fitBounds(L.latLngBounds([[place.lat, place.lon], ...(route?.points ?? (here ? [here] : []))]), { padding: [40, 40], maxZoom: 16, animate: false });
      return true;
    },
    added(corridor) {
      saved.append(new Option(corridor.name, corridor.id));
      offerSaved();
    },
    shown() {
      map.invalidateSize();
      frame();
    },
  };
}
