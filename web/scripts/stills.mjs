/**
 * Photographs the street for the still pictures in img/street/ and writes ui/stills.css: what a page shows before the scene has
 * started, and instead of it when 3D is off or the device cannot draw it. The pictures come from the real
 * scene, so they always match it. Run `npm run stills` after changing the models, the light or places.js.
 *
 * Needs Google Chrome and a graphics chip. The page is served from here with nothing sent anywhere.
 */
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const web = fileURLToPath(new URL("..", import.meta.url));
const out = join(web, "img", "street");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".gz": "application/gzip", ".woff2": "font/woff2", ".webp": "image/webp", ".png": "image/png", ".webmanifest": "application/manifest+json" };
/** What the cards leave free on a usual window of the same shape (freeRoom() in three/follow.js, room() in ui/place.js). */
const FREE = {
  full: "innerWidth > innerHeight ? { x: 784, y: 100, w: 780, h: 780 } : { x: 0, y: 80, w: 430, h: 380 }",
  left: "innerWidth > innerHeight ? { x: 40, y: 100, w: 940, h: 780 } : { x: 0, y: 80, w: 430, h: 230 }",
  band: "innerWidth > innerHeight ? { x: 814, y: 84, w: 570, h: 240 } : { x: 16, y: 76, w: 398, h: 150 }",
};
/** Every view is opened by itself: nobody signed in, no readings, nothing on the way lit for a reason. */
const inside = (view, kind) => `<!doctype html><html lang="en" data-theme="light"><meta charset="utf-8"><link rel="stylesheet" href="/src/ui/street.css"><body class="on-street"><div class="scene"></div><script type="module">
import { openCommand } from "/src/three/command.js";
import { openGate } from "/src/three/gate.js";
import { TIMES } from "/src/ui/scene.js";
const host = document.querySelector(".scene"), room = () => (${FREE[kind]});
const all = { when: TIMES[sessionStorage.getItem("vigiliaSkyTime")](new Date()), pet: { kind: "dog", collar: "#306b59" }, onReady: () => host.classList.add("is-live") };
if (${view === "door"}) await openGate(host, { ...all, place: "login", room });
else {
  const scene = await openCommand(host, { ...all, page: "${view === "private" ? "companion" : view}", band: ${kind === "band"}, state: { contacts: null }, ${view === "private" ? "" : "room"} });
  if (${view === "private"}) {
    scene.world.pet.privacy(true);
    scene.look("face");
    scene.world.jump();
  }
}
</script></body></html>`;
const server = createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname));
  const [, kind, view] = path.match(/view-(full|left|band)-([a-z]+)$/) ?? [];
  if (view) return response.writeHead(200, { "content-type": TYPES[".html"] }).end(inside(view, kind));
  const file = join(web, path === sep ? "index.html" : extname(path) ? path : `${path}.html`);
  try {
    if (!file.startsWith(web)) throw new Error("outside");
    const body = readFileSync(file);
    response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const base = `http://127.0.0.1:${server.address().port}`;

/** Two shapes: beside the text on a wide window, under it on a phone. A band is the top of a page only. */
const FULL = { wide: { width: 1600, height: 1000, scale: 1 }, tall: { width: 430, height: 932, scale: 1.75 } };
const BAND = { wide: { width: 1440, height: 344, scale: 1.25 }, tall: { width: 430, height: 300, scale: 1.75 } };
/** The stops of the overview (the home page uses them too), the door of the log-in pages, the companion's own page, and the bands. */
const VIEWS = {};
for (const view of ["now", "notice", "levels", "nearby", "talk", "research", "walk", "contacts", "activity", "settings", "home", "companion"]) VIEWS[view] = [`/view-full-${view}`, FULL];
VIEWS.door = ["/view-left-door", FULL];
for (const view of ["contacts", "activity", "nearby", "settings", "walk", "research", "talk"]) VIEWS[`band-${view}`] = [`/view-band-${view}`, BAND];
/** One more for "Your sound and location stay yours" on the setup page: the companion shuts its eyes. */
VIEWS.private = ["/view-full-private", { wide: { width: 660, height: 440, scale: 1.5 } }, ["gold"]];
const SKIES = { day: "noon", gold: "evening", night: "night" };
const only = process.argv[2]; // one view, to save time while working on it
const jobs = Object.entries(VIEWS).filter(([view]) => !only || view === only)
  .flatMap(([view, [address, shapes, skies = Object.keys(SKIES)]]) => Object.entries(shapes).flatMap(([shape, size]) => skies.map((sky) => ({ view, address, shape, sky, ...size }))));
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--force_high_performance_gpu"] });
mkdirSync(out, { recursive: true });
let total = 0, count = 0;
await Promise.all([1, 2, 3].map(async () => {
  for (let job; (job = jobs.shift());) {
    const { view, address, shape, sky, width, height, scale } = job;
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, bypassCSP: true });
    await context.route((url) => url.origin !== base, (route) => route.abort());
    await context.addInitScript((time) => {
      localStorage.setItem("vigiliaGraphics", "ultra");
      sessionStorage.setItem("vigiliaSkyTime", time);
    }, SKIES[sky]);
    const page = await context.newPage();
    await page.goto(base + address);
    await page.waitForSelector(".scene.is-live", { timeout: 30000 });
    await page.addStyleTag({ content: "body > :not(.scene) { display: none !important; } html { scrollbar-width: none; }" });
    await page.waitForTimeout(3200); // the greeting is over and the finest pictures have arrived
    const png = await page.screenshot({ scale: "device" });
    const webp = await page.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
      canvas.getContext("2d").drawImage(image, 0, 0);
      return canvas.toDataURL("image/webp", 0.72).split(",")[1];
    }, png.toString("base64"));
    const bytes = Buffer.from(webp, "base64"), name = view === "private" ? "private.webp" : `${view}-${sky}-${shape}.webp`;
    writeFileSync(join(out, name), bytes);
    total += bytes.length;
    count += 1;
    console.log(`${name} ${Math.round(bytes.length / 1024)} KB`);
    await context.close();
  }
}));
await browser.close();
server.close();
console.log(`${count} pictures, ${Math.round(total / 1024)} KB; a visitor loads one for each page`);

/** Which picture each page shows, by its shape and the hour (data-sky is set before the first paint). */
const names = Object.keys(VIEWS).filter((view) => view !== "private");
const rules = (shape, dent) => names.flatMap((view) => {
  const where = view.startsWith("band-") ? `.scene.band[data-still="${view.slice(5)}"]` : `.scene:not(.band)[data-still="${view}"]`;
  return [["", "day"], [':root[data-sky="gold"] ', "gold"], [':root[data-sky="night"] ', "night"]].map(([sky, name]) => `${dent}${sky}${where} { background-image: url("/img/street/${view}-${name}-${shape}.webp"); }`);
}).join("\n");
writeFileSync(join(web, "src", "ui", "stills.css"), `/* Written by scripts/stills.mjs: the still picture of every place, for the moment before the 3D scene and for devices without it. */\n${rules("wide", "")}\n@media (max-aspect-ratio: 95/100) {\n${rules("tall", "  ")}\n}\n`);
