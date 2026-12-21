/**
 * Street maps for Nearby help and the session: Leaflet (vendored) with OpenStreetMap's standard
 * tiles. Only the map images come from OpenStreetMap's tile servers, which therefore see the area
 * being shown; positions and searches stay in the page. The tiles carry the attribution the
 * OpenStreetMap tile usage policy asks for, and are requested with the site's origin as referrer.
 */

import * as L from "/vendor/leaflet/leaflet.js";

export { L };

const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A street map in `container`, centred on [lat, lon]. */
export function streetMap(container, center, zoom = 15) {
  container.replaceChildren();
  const map = L.map(container, {
    center,
    zoom,
    zoomControl: false,
    attributionControl: true,
    scrollWheelZoom: false, // the page scrolls; zoom with the buttons, a pinch or a double tap
    zoomAnimation: !reduce(),
    fadeAnimation: !reduce(),
    markerZoomAnimation: !reduce(),
  });
  L.control.zoom({ position: "topright" }).addTo(map);
  map.attributionControl.setPrefix(false);
  L.tileLayer(TILES, {
    maxZoom: 19,
    minZoom: 10,
    referrerPolicy: "strict-origin-when-cross-origin",
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  new ResizeObserver(() => map.invalidateSize()).observe(container);
  return map;
}

/** A numbered pin (places), as an accessible marker. */
export function numberPin(n) {
  return L.divIcon({
    className: "map-pin",
    html: `<span aria-hidden="true">${n}</span>`,
    iconSize: [30, 38],
    iconAnchor: [15, 36],
    popupAnchor: [0, -32],
  });
}

/** The person: a dot with a live pulse. */
export function personIcon(tone = "coral") {
  return L.divIcon({ className: `map-me ${tone}`, html: '<span class="pulse"></span><span class="dot"></span>', iconSize: [22, 22], iconAnchor: [11, 11] });
}

/** A small dot for other places in view. */
export function smallIcon(kind) {
  return L.divIcon({ className: `map-dot ${kind}`, html: "", iconSize: [10, 10], iconAnchor: [5, 5] });
}

/** Move the map to a point, smoothly unless motion is reduced. */
export function follow(map, latlng, zoom) {
  if (reduce()) map.setView(latlng, zoom ?? map.getZoom(), { animate: false });
  else map.panTo(latlng, { animate: true, duration: 0.6, easeLinearity: 0.3 });
}
