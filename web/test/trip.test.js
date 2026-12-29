// Your own trip on the city map: legs by the way you chose, rough or jumping readings left out, nothing guessed.

import { test } from "node:test";
import assert from "node:assert/strict";

import { addFix, distanceM, formatDuration, MODES, newTrip, summary, tripFeatures } from "../src/route/trip.js";

// Points along a street in Jayanagar, about 111 m apart (0.001 degree of latitude).
const at = (i, extra = {}) => ({ lat: 12.93 + i * 0.001, lon: 77.583, accuracy: 10, at: 1_000_000 + i * 60_000, ...extra });

test("distance on a sphere", () => {
  assert.ok(Math.abs(distanceM(at(0), at(1)) - 111.2) < 0.5);
});

test("a trip is split into legs by the way you chose, and the line stays joined", () => {
  const trip = newTrip();
  for (const [i, mode] of [[0, "walk"], [1, "walk"], [2, "bus"], [3, "bus"], [4, "metro"]]) assert.equal(addFix(trip, at(i), mode), "");
  assert.deepEqual(trip.legs.map((l) => l.mode), ["walk", "bus", "metro"]);
  assert.deepEqual(trip.legs[1].points[0], trip.legs[0].points.at(-1), "the bus leg starts where the walk ended");
  const { byMode, metres, seconds } = summary(trip);
  assert.ok(Math.abs(byMode.walk - 111.2) < 1 && Math.abs(byMode.bus - 222.4) < 1 && Math.abs(byMode.metro - 111.2) < 1);
  assert.ok(Math.abs(metres - 444.8) < 2);
  assert.equal(seconds, 240);
  const map = tripFeatures(trip, "metro");
  assert.deepEqual(map.features.map((f) => f.properties.mode), ["walk", "bus", "metro", "metro"]);
  assert.equal(map.features.at(-1).properties.now, 1);
});

test("rough readings, wobble and impossible jumps are not drawn", () => {
  const trip = newTrip();
  addFix(trip, at(0), "walk");
  assert.equal(addFix(trip, at(1, { accuracy: 200 }), "walk"), "rough");
  assert.equal(addFix(trip, { ...at(0), lat: 12.93001, at: at(0).at + 5000 }, "walk"), "still");
  assert.equal(addFix(trip, { ...at(50), at: at(0).at + 10_000 }, "walk"), "jump", "5.5 km in 10 s");
  assert.equal(trip.legs[0].points.length, 1);
  assert.equal(summary(trip).metres, 0);
});

test("only the four ways of travel exist, and none is guessed", () => {
  assert.deepEqual(Object.keys(MODES), ["walk", "bus", "metro", "car"]);
  assert.throws(() => addFix(newTrip(), at(0), "train"));
});

test("time reads in minutes and hours", () => {
  assert.equal(formatDuration(0), "0 min");
  assert.equal(formatDuration(725), "12 min");
  assert.equal(formatDuration(3900), "1 h 05 min");
});
