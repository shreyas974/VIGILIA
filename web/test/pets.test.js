// The companion's pets: five of them, each with a picture for every pose and every collar colour, made from the same clay
// figures as the live one.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { COLLARS, NAME_MAX, PETS, PET_NAMES, PICTURES, cleanName, companion, currentPet, petPicture, pictureOf } from "../src/ui/pets.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(web, path), "utf8");

test("five pets, each named in English and Kannada", () => {
  assert.deepEqual([...PETS], ["dog", "cat", "rabbit", "parrot", "owl"]);
  for (const pet of PETS) {
    assert.ok(PET_NAMES.en[pet]);
    assert.match(PET_NAMES.kn[pet], /[ಀ-೿]/);
  }
});

test("every pet has a small picture for every pose, and the live figure knows the same pets and poses", () => {
  for (const pet of PETS) {
    for (const pose of PICTURES) {
      assert.ok(existsSync(join(web, pictureOf(pet, pose))), `${pet} ${pose}`);
      assert.ok(statSync(join(web, pictureOf(pet, pose))).size < 40 * 1024, `${pet} ${pose} is too heavy`);
    }
  }
  const figure = read("src/three/companion.js"), poses = figure.match(/POSES = Object\.freeze\(\[([^\]]*)\]/)[1].match(/\w+/g);
  assert.deepEqual([...poses, "face"], [...PICTURES]);
  for (const pet of PETS) assert.match(figure, new RegExp(`\\* ${pet}\\(kit\\)`), `${pet} has no figure`);
});

test("the collar colours lie over the pictures: a sheet for each pet, a place for each pose and colour", () => {
  const css = read("src/ui/companion.css"), live = read("src/three/companion.js");
  for (const pet of PETS) {
    assert.ok(existsSync(join(web, `img/companions/${pet}-collars.webp`)), pet);
    assert.ok(css.includes(`/img/companions/${pet}-collars.webp`), pet);
  }
  for (const pose of PICTURES) assert.ok(css.includes(`.clay[data-pose="${pose}"] i`), pose);
  for (const [name, colour] of Object.entries(COLLARS)) {
    if (name !== "green") assert.ok(css.includes(`.clay[data-collar="${name}"] i`), name);
    assert.ok(live.includes(`${name}: "${colour}"`), `${name} is another colour on the live figure`);
  }
});

test("an unknown pet, pose or collar falls back to the dog as it is", () => {
  assert.match(petPicture("dragon"), /data-pet="dog"/);
  assert.match(petPicture("owl", { pose: "dancing", collar: "nonsense" }), /data-pet="owl" data-pose="idle" data-collar="green"/);
  assert.match(petPicture("owl", { collar: "red" }), /data-collar="red"/);
  assert.equal(currentPet(), "dog"); // no storage here: the default
  assert.deepEqual(companion(), { pet: "dog", name: "", collar: "green" });
});

test("pet names are cleaned before they are kept or shown", () => {
  assert.equal(cleanName("  Mittu   <b>  "), "Mittu b");
  assert.equal(cleanName('Bruno"><script>'), "Brunoscript");
  assert.equal(cleanName("ಮಿಟ್ಟು"), "ಮಿಟ್ಟು"); // Kannada names stay whole
  assert.equal(cleanName("x".repeat(60)).length, NAME_MAX);
  assert.equal(cleanName(undefined), "");
});
