// Draws every clay companion in every pose from the same 3D figure as the live one (src/three/companion.js) and
// keeps the pictures as small transparent WebP files in img/companions/. Run it after changing a figure:
//
//   node web/scripts/render-companions.mjs [--only dog]      (needs the practice copy: npm start)
//
// The three clay things on the front page's cards and the still pictures of its street are made here as well (--only scene).
// The pages show these first, everywhere, and most pages show nothing else: they look like clay without any 3D.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { defaultChrome } from "../e2e/chrome.mjs";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "img", "companions");
const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1].split(",") : null;
const base = "http://127.0.0.1:5050";
/** name -> how it is drawn. The hero has both looks because its light is part of the page; the front page always shows the dog. */
const SETS = [
  { name: (pet, pose) => `${pet}-${pose}`, view: "portrait", width: 520, height: 520, quality: 0.86, poses: null },
  { name: (pet) => `${pet}-face`, view: "bust", width: 176, height: 176, quality: 0.86, poses: ["idle"], shadow: false },
  { name: (pet) => `${pet}-hero`, view: "hero", width: 1320, height: 880, quality: 0.84, poses: ["idle"], pets: ["dog"] },
  { name: (pet) => `${pet}-hero-dark`, view: "hero", width: 1320, height: 880, quality: 0.84, poses: ["idle"], dark: true, pets: ["dog"] },
];

mkdirSync(join(out, "books"), { recursive: true });
const browser = await chromium.launch({ executablePath: defaultChrome(), headless: true, args: ["--use-angle=default", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage();
page.on("pageerror", (error) => console.error(error.message));
await page.goto(`${base}/offline`);
const { pets, poses } = await page.evaluate(async () => {
  const { COMPANIONS, POSES } = await import("/src/three/companion.js");
  return { pets: COMPANIONS, poses: POSES };
});
let total = 0;
for (const pet of pets.filter((name) => !only || only.includes(name))) {
  for (const set of SETS.filter(({ pets }) => !pets || pets.includes(pet))) {
    const wanted = set.poses ?? poses, { width, height, view, dark = false, shadow = true, quality } = set;
    const pictures = await page.evaluate(async ({ pet, wanted, width, height, view, dark, shadow, quality }) => {
      const { createStudio } = await import("/src/three/companion.js"), canvas = document.createElement("canvas");
      // Drawn at twice the size and made smaller: smooth edges.
      const studio = await createStudio(canvas, { pet, view, dark, shadow, ratio: 2 });
      studio.size(width, height);
      const small = Object.assign(document.createElement("canvas"), { width, height }), ink = small.getContext("2d"), list = [];
      ink.imageSmoothingQuality = "high";
      for (const pose of wanted) {
        studio.draw({ pose, still: true, level: pose === "speaking" ? 0.6 : 0 });
        ink.clearRect(0, 0, width, height);
        ink.drawImage(canvas, 0, 0, width, height);
        list.push(small.toDataURL("image/webp", quality));
      }
      studio.destroy();
      studio.renderer.forceContextLoss();
      return list;
    }, { pet, wanted, width, height, view, dark, shadow, quality });
    pictures.forEach((data, i) => {
      const bytes = Buffer.from(data.split(",")[1], "base64");
      total += bytes.length;
      writeFileSync(join(out, `${set.name(pet, wanted[i])}.webp`), bytes);
    });
  }
  keep(`${pet}-collars`, await collars(pet, poses));
  for (const name of await page.evaluate(async () => Object.keys((await import("/src/ui/flipbook.js")).BOOKS))) {
    const { figure, collars } = await book(pet, name);
    keep(`books/${pet}-${name}`, figure);
    keep(`books/${pet}-${name}-collars`, collars);
  }
}
function keep(name, data) {
  const bytes = Buffer.from(data.split(",")[1], "base64");
  total += bytes.length;
  writeFileSync(join(out, `${name}.webp`), bytes);
}
/** One scene as a sheet of small pictures, and the three other collar colours on a second one (src/ui/flipbook.js plays them). */
function book(pet, name) {
  return page.evaluate(async ({ pet, name }) => {
    const { createStudio } = await import("/src/three/companion.js"), { ACTS } = await import("/src/three/acts.js");
    const { BOOKS, CELL, COLUMNS, ROOM, framesOf } = await import("/src/ui/flipbook.js"), many = framesOf(name), lines = Math.ceil(many / COLUMNS), dt = 1 / BOOKS[name].fps;
    if (Math.abs(ACTS[name][0] - BOOKS[name].seconds) > 0.01) throw new Error(`${name} has another length in flipbook.js`);
    const sheet = (times) => Object.assign(document.createElement("canvas"), { width: CELL * COLUMNS, height: CELL * lines * times }).getContext("2d");
    const figure = sheet(1), collars = sheet(3), small = Object.assign(document.createElement("canvas"), { width: CELL, height: CELL }), pen = small.getContext("2d", { willReadFrequently: true });
    pen.imageSmoothingQuality = "high";
    const canvas = document.createElement("canvas"), studio = await createStudio(canvas, { pet, view: "portrait", shadow: false, ratio: 2, room: ROOM });
    studio.size(CELL, CELL);
    const film = () => {
      const list = [];
      for (let i = -4; i < many; i++) { // a few steps before, so that the ears hang still
        for (let j = 0; j < 4; j++) studio.draw({ t: 1 + (i + j / 4) * dt * 0.2, dt: dt / 4, act: i < 0 ? null : { name, k: Math.min(0.999, (i + j / 4) / many) } });
        if (i < 0) continue;
        pen.clearRect(0, 0, CELL, CELL);
        pen.drawImage(canvas, 0, 0, CELL, CELL);
        list.push(pen.getImageData(0, 0, CELL, CELL));
      }
      return list;
    };
    const green = film();
    green.forEach((picture, i) => figure.putImageData(picture, (i % COLUMNS) * CELL, Math.floor(i / COLUMNS) * CELL));
    for (const [row, collar] of ["blue", "red", "gold"].entries()) {
      await studio.setPet(pet, collar);
      film().forEach((now, i) => {
        const a = green[i].data, b = now.data;
        for (let p = 0; p < b.length; p += 4) b[p + 3] *= Math.max(0, Math.min(1, (Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2])) - 5) / 14));
        collars.putImageData(now, (i % COLUMNS) * CELL, (row * lines + Math.floor(i / COLUMNS)) * CELL);
      });
    }
    studio.destroy();
    studio.renderer.forceContextLoss();
    return { figure: figure.canvas.toDataURL("image/webp", 0.74), collars: collars.canvas.toDataURL("image/webp", 0.7) };
  }, { pet, name });
}
/**
 * The pictures have the green collar. One sheet per pet holds the other colours alone, to lie over them: a column for
 * each pose and one for the face, a row for each colour (ui/pets.js and ui/companion.css know the order).
 */
function collars(pet, poses) {
  return page.evaluate(async ({ pet, poses }) => {
    const { createStudio } = await import("/src/three/companion.js"), CELL = 300;
    const sheet = Object.assign(document.createElement("canvas"), { width: CELL * (poses.length + 1), height: CELL * 3 }), ink = sheet.getContext("2d");
    const small = Object.assign(document.createElement("canvas"), { width: CELL, height: CELL }), pen = small.getContext("2d", { willReadFrequently: true });
    pen.imageSmoothingQuality = "high";
    const shoot = async (view, wanted, column) => {
      const canvas = document.createElement("canvas"), studio = await createStudio(canvas, { pet, view, shadow: false, ratio: 2 }), look = (pose) => {
        studio.draw({ pose, still: true, level: pose === "speaking" ? 0.6 : 0 });
        pen.clearRect(0, 0, CELL, CELL);
        pen.drawImage(canvas, 0, 0, CELL, CELL);
        return pen.getImageData(0, 0, CELL, CELL);
      };
      studio.size(CELL, CELL);
      const green = wanted.map(look);
      for (const [row, collar] of ["blue", "red", "gold"].entries()) {
        await studio.setPet(pet, collar);
        wanted.forEach((pose, i) => {
          const now = look(pose), a = green[i].data, b = now.data;
          for (let p = 0; p < b.length; p += 4) {
            const differs = Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2]));
            b[p + 3] *= Math.max(0, Math.min(1, (differs - 5) / 14));
          }
          ink.putImageData(now, (column + i) * CELL, row * CELL);
        });
      }
      studio.destroy();
      studio.renderer.forceContextLoss();
    };
    await shoot("portrait", poses, 0);
    await shoot("bust", ["idle"], poses.length);
    return sheet.toDataURL("image/webp", 0.8);
  }, { pet, poses });
}
if (!only || only.includes("scene")) {
  for (const thing of ["sound", "movement", "route"]) {
    keep(`thing-${thing}`, await page.evaluate(async (name) => (await import("/scripts/clay-objects.js")).drawThing(name, 360), thing));
  }
  // The street as it stands before a press, with nothing behind it.
  for (const dark of [false, true]) {
    const quiet = await browser.newPage({ viewport: { width: 1200, height: 675 }, deviceScaleFactor: 1.5, reducedMotion: "reduce" });
    await quiet.goto(`${base}/offline`);
    await quiet.evaluate(async (dark) => {
      const css = new CSSStyleSheet();
      css.replaceSync("html, body { background: none !important; margin: 0 } #street { position: fixed; inset: 0 } #street canvas { width: 100%; height: 100% }");
      document.adoptedStyleSheets = [css];
      document.body.replaceChildren(Object.assign(document.createElement("div"), { id: "street" }));
      const { createStreet } = await import("/src/three/street-scene.js");
      await createStreet(document.querySelector("#street"), { dark });
    }, dark);
    await quiet.waitForSelector('#street[data-rendered="true"]');
    const png = (await quiet.screenshot({ omitBackground: true })).toString("base64");
    keep(dark ? "street-dark" : "street", await quiet.evaluate(async (png) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const small = Object.assign(document.createElement("canvas"), { width: 1200, height: 675 }), ink = small.getContext("2d");
      ink.imageSmoothingQuality = "high";
      ink.drawImage(img, 0, 0, 1200, 675);
      return small.toDataURL("image/webp", 0.8);
    }, png));
    await quiet.close();
  }
}
await browser.close();
console.log(`${pets.length} companion(s), ${Math.round(total / 1024)} KB in all`);
