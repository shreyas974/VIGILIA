/** The live map of a journey: the route line, the way walked, the person, and the nearest help. */

import { KINDS, formatDistance, loadPlaces, nearest } from "../nearby.js";
import { L, follow, personIcon, streetMap } from "../ui/map.js";

const CITY = [12.9716, 77.5946];

export function journeyMap(container, recenter) {
  let map, line, walked, me, circle, help, goal, places = null, placed = false, moved = false, helpKey = "", last = null;
  loadPlaces().then((data) => (places = data)).catch(() => {});

  function create() {
    map = streetMap(container, CITY, 12);
    line = L.polyline([], { className: "map-route", interactive: false }).addTo(map);
    walked = L.polyline([], { className: "map-walked", interactive: false }).addTo(map);
    circle = L.circle(CITY, { radius: 0, className: "map-accuracy", interactive: false }).addTo(map);
    help = L.layerGroup().addTo(map);
    goal = L.circleMarker(CITY, { radius: 8, className: "map-end", interactive: false });
    me = L.marker(CITY, { icon: personIcon("coral"), keyboard: false, title: "You are here", zIndexOffset: 1000 }).addTo(map);
    map.on("dragstart", () => {
      moved = true;
      recenter.hidden = false;
    });
    recenter.onclick = () => {
      moved = false;
      recenter.hidden = true;
      if (last) map.setView(last, 16, { animate: false });
    };
  }

  function nearestHelp([lat, lon]) {
    if (!places) return "";
    const found = ["police", "hospital"].map((kind) => nearest(places, lat, lon, [kind], 1)[0]).filter(Boolean);
    const key = found.map((p) => `${p.lat},${p.lon}`).join("|");
    if (key !== helpKey) {
      helpKey = key;
      help.clearLayers();
      for (const p of found) {
        L.circleMarker([p.lat, p.lon], { radius: 7, className: `map-help ${p.k}` }).bindTooltip(`${KINDS[p.k].label}: ${p.n ?? "unnamed"}`).addTo(help);
      }
    }
    return found.map((p) => `Nearest ${KINDS[p.k].label.toLowerCase()}: ${formatDistance(p.distance)}`).join(" · ");
  }

  return {
    /** A new journey: its route (if any), and nothing else until the first position. */
    start(corridor) {
      if (!map) create();
      [placed, moved, helpKey, last] = [false, false, "", null];
      recenter.hidden = true;
      help.clearLayers();
      line.setLatLngs(corridor?.points ?? []);
      walked.setLatLngs([]);
      circle.setRadius(0);
      me.setOpacity(0);
      if (corridor) goal.setLatLng(corridor.points.at(-1)).addTo(map);
      else goal.remove();
      requestAnimationFrame(() => {
        map.invalidateSize();
        if (corridor?.points.length > 1) map.fitBounds(L.latLngBounds(corridor.points), { padding: [24, 24], animate: false });
      });
    },
    /** Show one place (a hint) next to the person. */
    point({ lat, lon }) {
      moved = true;
      recenter.hidden = false;
      L.circleMarker([lat, lon], { radius: 9, className: "map-help hint" }).addTo(help);
      map.fitBounds(L.latLngBounds([[lat, lon], last ?? [lat, lon]]), { padding: [40, 40], maxZoom: 17, animate: false });
    },
    /** A position: move the person, draw the way so far, and say what help is nearest. */
    show(fix, path) {
      const here = (last = [fix.lat, fix.lon]);
      me.setOpacity(1);
      me.setLatLng(here);
      circle.setLatLng(here).setRadius(fix.accuracy);
      walked.setLatLngs(path);
      if (!placed) {
        placed = true;
        map.setView(here, 16, { animate: false });
      } else if (!moved && !map.getBounds().pad(-0.2).contains(here)) follow(map, here);
      return nearestHelp(here);
    },
  };
}
