/**
 * The look of the city map (MapLibre style). Every layer comes from VIGILIA's own tiles
 * (`/models/citymap/tiles`, built by `vigilia.data.citymap` from OpenStreetMap): no tile, font or
 * picture is fetched from anywhere else, so no other server learns which part of the city is open.
 *
 * Three views of the same streets, none of which says that a place is safe or dangerous:
 *   streets   kinds of way, with footpaths and steps marked
 *   lighting  what mappers wrote about street lights: lit, not lit, or nothing known (most streets)
 *   sidewalk  what mappers wrote about pavements beside the road, or nothing known
 *
 * In 3D the buildings rise. `heights: "mapped"` raises only buildings whose height is mapped (the rest stay flat
 * outlines); `heights: "all"` also raises the others as low blocks of the builder's standard height, in a lighter
 * colour. Names are drawn in English from VIGILIA's own letter files (`/models/citymap/fonts`), when the build made
 * them: the map engine cannot join Kannada letters, so Kannada names stay in search and in the tap boxes.
 */

import { MODE_COLOURS } from "../route/trip.js";

export const VIEWS = Object.freeze(["streets", "lighting", "sidewalk"]);

const C = {
  land: "#f3ece0", water: "#bcd3dc", green: "#d9e3c8", motorway: "#cdbba7", main: "#ffffff", casing: "#cbbba4",
  street: "#fffaf1", service: "#efe6d7", footpath: "#2f5d4a", steps: "#8c3f1e", city: "#a8502b", corporation: "#8a5c12",
  ward: "#8a8175", building: "#d6c8b3", buildingUnmapped: "#ebe3d5", buildingEdge: "#b9a88f", text: "#3b3128", halo: "#fffaf1", lit: "#d79a2b", unlit: "#4a4038", unknown: "#cfc6b8", sidewalk: "#2f5d4a", noSidewalk: "#a8502b",
  hospital: "#a8502b", clinic: "#c27250", police: "#2a5f8f", pharmacy: "#2d6a47", bus: "#5b6f86", rail: "#244a3a", route: "#244a3a", me: "#99241c",
}; // fmt: skip

const STOPS = [[9, 0.6], [12, 0.9], [16, 4], [19, 14]];
const width = (base) => ["interpolate", ["exponential", 1.6], ["zoom"], ...STOPS.flatMap(([z, k]) => [z, base * k])];
/** Width by kind of way; MapLibre allows the zoom only at the top of an expression, so the kinds go inside each stop. */
const widthByClass = (bases, other) => ["interpolate", ["exponential", 1.6], ["zoom"], ...STOPS.flatMap(([z, k]) => [z, ["match", ["get", "class"], ...Object.entries(bases).flatMap(([c, b]) => [c, b * k]), other * k]])];

/** Line colour of a way in a view. */
export function roadColour(view) {
  if (view === "lighting") return ["match", ["get", "lit"], 1, C.lit, 2, C.unlit, C.unknown];
  if (view === "sidewalk") return ["match", ["get", "sidewalk"], 1, C.sidewalk, 2, C.noSidewalk, C.unknown];
  return ["match", ["get", "class"], "motorway", C.motorway, "main", C.main, "connecting", C.main, "service", C.service, "footpath", C.footpath, "steps", C.steps, C.street];
}

/** The style for MapLibre; `origin` is this site (tiles must be full addresses), `bounds` [west, south, east, north]. */
export function cityStyle(origin, bounds, view = "streets", { names = false, heights = "all", threeD = false, version = "" } = {}) {
  const v = version ? `?v=${encodeURIComponent(version)}` : ""; // a new build is never mixed with an old cached one
  const roads = { source: "city", "source-layer": "road", type: "line", layout: { "line-cap": "round", "line-join": "round" } };
  const label = (font, size) => ({ "text-font": [font], "text-size": size, "text-max-width": 8, "text-padding": 4 });
  const ink = { "text-color": C.text, "text-halo-color": C.halo, "text-halo-width": 1.4, "text-halo-blur": 0.4 };
  const nameLayers = !names ? [] : [
    { id: "road-name", source: "city", "source-layer": "road", type: "symbol", minzoom: 14, filter: ["has", "label"],
      layout: { ...label("inter-regular", ["interpolate", ["linear"], ["zoom"], 14, 10, 18, 13]), "symbol-placement": "line", "text-field": ["get", "label"], "text-rotation-alignment": "map", "text-pitch-alignment": "viewport" }, paint: ink },
    { id: "ward-name", source: "city", "source-layer": "ward_label", type: "symbol", minzoom: 12, maxzoom: 14.5,
      layout: { ...label("inter-regular", 11), "text-field": ["get", "label"] }, paint: { ...ink, "text-color": "#6b6157" } },
    { id: "area-name", source: "city", "source-layer": "label", type: "symbol",
      layout: { ...label("inter-semibold", ["match", ["get", "kind"], ["suburb", "town"], 13, 11.5]), "text-field": ["get", "label"], "text-letter-spacing": 0.02 }, paint: ink },
    { id: "transit-name", source: "city", "source-layer": "transit", type: "symbol", minzoom: 14, filter: ["all", ["has", "label"], ["any", ["!=", ["get", "kind"], "bus"], [">=", ["zoom"], 16]]],
      layout: { ...label("inter-semibold", 11), "text-field": ["get", "label"], "text-offset": [0, 1.1], "text-anchor": "top", "text-optional": true }, paint: ink },
    { id: "place-name", source: "city", "source-layer": "place", type: "symbol", minzoom: 16, filter: ["has", "label"],
      layout: { ...label("inter-regular", 11), "text-field": ["get", "label"], "text-offset": [0, 1.1], "text-anchor": "top", "text-optional": true }, paint: ink },
  ]; // fmt: skip
  const raise = (h) => ["interpolate", ["linear"], ["zoom"], 14, 0, 15.2, h];
  const buildingLayers = [
    { id: "building-flat", source: "city", "source-layer": "building", type: "fill", minzoom: 14,
      filter: buildingFilters(threeD, heights).flat,
      paint: { "fill-color": ["match", ["get", "mapped"], 1, C.building, C.buildingUnmapped], "fill-outline-color": C.buildingEdge } },
    { id: "building-3d", source: "city", "source-layer": "building", type: "fill-extrusion", minzoom: 14,
      filter: buildingFilters(threeD, heights).raised,
      paint: { "fill-extrusion-color": ["match", ["get", "mapped"], 1, C.building, C.buildingUnmapped], "fill-extrusion-height": raise(["get", "h"]), "fill-extrusion-base": raise(["get", "base"]), "fill-extrusion-opacity": 0.92, "fill-extrusion-vertical-gradient": true } },
  ]; // fmt: skip
  const modeColour = ["match", ["get", "mode"], ...Object.entries(MODE_COLOURS).flat(), C.me];
  return {
    version: 8,
    ...(names ? { glyphs: `${origin}/models/citymap/fonts/{fontstack}/{range}.pbf${v}` } : {}),
    light: { anchor: "map", position: [1.3, 200, 40], intensity: 0.35, color: "#ffffff" },
    sources: {
      city: { type: "vector", tiles: [`${origin}/models/citymap/tiles/{z}/{x}/{y}.pbf${v}`], minzoom: 9, maxzoom: 15, bounds, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' },
      route: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      me: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      trip: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      nearest: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    },
    layers: [
      { id: "land", type: "background", paint: { "background-color": C.land } },
      { id: "water", source: "city", "source-layer": "water", type: "fill", paint: { "fill-color": C.water } },
      { id: "green", source: "city", "source-layer": "green", type: "fill", paint: { "fill-color": C.green } },
      { ...roads, id: "road-casing", filter: ["!", ["in", ["get", "class"], ["literal", ["footpath", "steps"]]]], paint: { "line-color": C.casing, "line-width": widthByClass({ main: 2.6, motorway: 2.6, connecting: 2.1 }, 1.5) } },
      { ...roads, id: "road", filter: ["!", ["in", ["get", "class"], ["literal", ["footpath", "steps"]]]], paint: { "line-color": roadColour(view), "line-width": widthByClass({ main: 1.8, motorway: 1.8, connecting: 1.4 }, 0.8) } },
      { ...roads, id: "footpath", filter: ["in", ["get", "class"], ["literal", ["footpath", "steps"]]], paint: { "line-color": roadColour(view), "line-width": width(0.6), "line-dasharray": [2, 1.4] } },
      ...buildingLayers,
      { id: "crossing", source: "city", "source-layer": "crossing", type: "circle", minzoom: 15, paint: { "circle-color": C.footpath, "circle-radius": ["interpolate", ["linear"], ["zoom"], 15, 1.6, 18, 4], "circle-stroke-color": "#fff", "circle-stroke-width": 0.8 } },
      { id: "ward", source: "city", "source-layer": "ward", type: "line", minzoom: 12, paint: { "line-color": C.ward, "line-width": 1, "line-dasharray": [3, 2], "line-opacity": 0.8 } },
      { id: "corporation", source: "city", "source-layer": "boundary", type: "line", filter: ["==", ["get", "kind"], "corporation"], paint: { "line-color": C.corporation, "line-width": 2, "line-dasharray": [4, 2] } },
      { id: "district", source: "city", "source-layer": "boundary", type: "line", filter: ["==", ["get", "kind"], "district"], paint: { "line-color": C.ward, "line-width": 1.5, "line-dasharray": [1, 2] } },
      { id: "city-outline", source: "city", "source-layer": "boundary", type: "line", filter: ["==", ["get", "kind"], "city"], paint: { "line-color": C.city, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2.4, 16, 4], "line-opacity": 0.9 } },
      { id: "transit", source: "city", "source-layer": "transit", type: "circle", minzoom: 13, paint: { "circle-color": ["match", ["get", "kind"], "bus", C.bus, C.rail], "circle-radius": ["match", ["get", "kind"], "bus", 3, 5.5], "circle-stroke-color": "#fff", "circle-stroke-width": 1.2 } },
      { id: "place", source: "city", "source-layer": "place", type: "circle", minzoom: 12, paint: { "circle-color": ["match", ["get", "kind"], "hospital", C.hospital, "clinic", C.clinic, "police", C.police, C.pharmacy], "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 3, 16, 7], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } },
      ...nameLayers,
      { id: "trip-casing", source: "trip", type: "line", filter: ["==", ["geometry-type"], "LineString"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#fff", "line-width": 9 } },
      { id: "trip-ride", source: "trip", type: "line", filter: ["all", ["==", ["geometry-type"], "LineString"], ["!=", ["get", "mode"], "walk"]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": modeColour, "line-width": 5 } },
      { id: "trip-walk", source: "trip", type: "line", filter: ["all", ["==", ["geometry-type"], "LineString"], ["==", ["get", "mode"], "walk"]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": modeColour, "line-width": 5, "line-dasharray": [1, 1.6] } },
      { id: "trip-now", source: "trip", type: "circle", filter: ["has", "now"], paint: { "circle-color": modeColour, "circle-radius": 9, "circle-stroke-color": "#fff", "circle-stroke-width": 3, "circle-pitch-alignment": "viewport" } },
      { id: "route-casing", source: "route", type: "line", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#fff", "line-width": 9 } },
      { id: "route", source: "route", type: "line", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": C.route, "line-width": 5 } },
      { id: "route-ends", source: "route", type: "circle", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": C.route, "circle-radius": 7, "circle-stroke-color": "#fff", "circle-stroke-width": 2 } },
      { id: "nearest-centre", source: "nearest", type: "circle", filter: ["has", "centre"], paint: { "circle-color": "rgba(0,0,0,0)", "circle-radius": 9, "circle-stroke-color": C.me, "circle-stroke-width": 3, "circle-pitch-alignment": "viewport" } },
      { id: "nearest-pin", source: "nearest", type: "circle", filter: ["has", "n"], paint: { "circle-color": C.text, "circle-radius": 11, "circle-stroke-color": "#fff", "circle-stroke-width": 2.5, "circle-pitch-alignment": "viewport" } },
      ...(names ? [{ id: "nearest-number", source: "nearest", type: "symbol", filter: ["has", "n"], layout: { "text-field": ["get", "n"], "text-font": ["inter-semibold"], "text-size": 12, "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": "#fff" } }] : []),
      { id: "me-accuracy", source: "me", type: "circle", filter: ["has", "radiusPx"], paint: { "circle-color": C.me, "circle-opacity": 0.1, "circle-radius": ["get", "radiusPx"] } },
      { id: "me", source: "me", type: "circle", paint: { "circle-color": C.me, "circle-radius": 7, "circle-stroke-color": "#fff", "circle-stroke-width": 2.5 } },
    ],
  };
}

/** Legend rows for a view: [colour, words]. Unknown is always named, because it is most of the map. */
export function legend(view) {
  if (view === "lighting") return [[C.lit, "Mapped as lit"], [C.unlit, "Mapped as not lit"], [C.unknown, "Nothing mapped about lighting"]];
  if (view === "sidewalk") return [[C.sidewalk, "Mapped with a pavement"], [C.noSidewalk, "Mapped without a pavement"], [C.unknown, "Nothing mapped about pavements"]];
  return [[C.main, "Main road"], [C.street, "Street"], [C.footpath, "Footpath (dashed)"], [C.steps, "Steps"], [C.motorway, "Motorway, no walking"]];
}

/** Which buildings lie flat and which rise: flat map, 3D with every building, or 3D with mapped heights only. */
export function buildingFilters(threeD, heights) {
  const none = ["==", ["get", "h"], -1];
  if (!threeD) return { flat: ["has", "h"], raised: none };
  return heights === "mapped" ? { flat: ["==", ["get", "mapped"], 0], raised: ["==", ["get", "mapped"], 1] } : { flat: none, raised: ["has", "h"] };
}

/** Key rows for buildings in 3D, by the height switch. */
export function buildingKey(heights) {
  return heights === "mapped"
    ? [[C.building, "Building with a mapped height"], [C.buildingUnmapped, "Height not mapped: drawn flat"]]
    : [[C.building, "Building with a mapped height"], [C.buildingUnmapped, "Height not mapped: drawn as a low block"]];
}

/** Key rows for a trip: one colour per way of travel. */
export const TRIP_KEY = Object.freeze([[MODE_COLOURS.walk, "Walking (dotted)"], [MODE_COLOURS.bus, "Bus"], [MODE_COLOURS.metro, "Metro"], [MODE_COLOURS.car, "Car or auto"]]);

export const PLACE_KEY = Object.freeze([[C.hospital, "Hospital"], [C.clinic, "Clinic"], [C.police, "Police station"], [C.pharmacy, "Pharmacy"], [C.bus, "Bus stop"], [C.rail, "Metro or railway station"], [C.city, "City outline in OpenStreetMap"], [C.corporation, "City Corporation boundary"], [C.ward, "Ward boundary"]]);
