// The companion's pets: six of them, each with the parts the conversation page animates, and
// drawings that can sit side by side on one page (the picker) without sharing gradient ids.

import { test } from "node:test";
import assert from "node:assert/strict";

import { COLLARS, NAME_MAX, PETS, PET_NAMES, calledName, cleanName, companion, companionLook, currentPet, petSvg } from "../src/ui/pets.js";
import { PETS as MODELS } from "../src/three/pet-assets.js";

test("six pets, each named in English and Kannada, and the one everybody starts with has a 3D model", () => {
  assert.deepEqual([...PETS], ["dog", "cat", "rabbit", "otter", "parrot", "owl"]);
  for (const pet of PETS) {
    assert.ok(PET_NAMES.en[pet]);
    assert.match(PET_NAMES.kn[pet], /[ಀ-೿]/);
  }
  assert.ok(MODELS[PETS[0]]?.model.url);
});

test("every pet has the parts the conversation page animates", () => {
  for (const pet of PETS) {
    const svg = petSvg(pet, { scene: true });
    assert.match(svg, new RegExp(`data-pet="${pet}"`));
    for (const part of ["pet-head", "pet-ear-left", "pet-ear-right", "pet-jaw", "pet-tail", "pet-eye"]) {
      assert.ok(svg.includes(part), `${pet} lacks ${part}`);
    }
    assert.ok(!svg.includes("MUZZLE"), `${pet} has an unfilled colour`);
  }
});

test("drawings on one page never share gradient ids, and an unknown pet falls back to the dog", () => {
  const ids = PETS.flatMap((pet) => [...petSvg(pet).matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
  assert.equal(new Set(ids).size, ids.length);
  assert.match(petSvg("dragon"), /data-pet="dog"/);
  assert.equal(currentPet(), "dog"); // no storage here: the default
});

test("pet names are cleaned before they are kept or shown", () => {
  assert.equal(cleanName("  Mittu   <b>  "), "Mittu b");
  assert.equal(cleanName('Bruno"><script>'), "Brunoscript");
  assert.equal(cleanName("ಮಿಟ್ಟು"), "ಮಿಟ್ಟು"); // Kannada names stay whole
  assert.equal(cleanName("x".repeat(60)).length, NAME_MAX);
  assert.equal(cleanName(undefined), "");
});

test("the dog answers to Deepu until it gets another name; the other pets have none of their own", () => {
  assert.equal(calledName({ pet: "dog", name: "" }, "en"), "Deepu");
  assert.equal(calledName({ pet: "dog", name: "" }, "kn"), "ದೀಪು");
  assert.equal(calledName({ pet: "dog", name: "Mittu" }, "kn"), "Mittu");
  assert.equal(calledName({ pet: "owl", name: "" }, "en"), "");
});

test("somebody who chose a pet before the dog came keeps it", () => {
  const kept = globalThis.localStorage;
  const store = (values) => Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key) => values[key] ?? null } });
  try {
    store({ vigiliaCompanion: '{"pet":"cat","name":"Mimi","collar":"red"}' });
    assert.deepEqual(companion(), { pet: "cat", name: "Mimi", collar: "red" });
    store({ vigiliaPet: "parrot" }); // from before names and collars
    assert.equal(companion().pet, "parrot");
    store({ vigiliaCompanion: "{damaged" });
    assert.equal(companion().pet, "dog");
  } finally {
    if (kept === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, "localStorage", { configurable: true, value: kept });
  }
});

test("the collar colour is drawn, and the defaults are the dog, unnamed, green", () => {
  assert.match(petSvg("owl", { collar: "red" }), new RegExp(COLLARS.red[0]));
  assert.match(petSvg("owl", { collar: "nonsense" }), new RegExp(COLLARS.green[0]));
  assert.deepEqual(companion(), { pet: "dog", name: "", collar: "green" });
  assert.deepEqual(companionLook({ pet: "cat", collar: "blue" }), { kind: "cat", collar: COLLARS.blue[0] });
});
