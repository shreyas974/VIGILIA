/**
 * Photographs the harbour for the still pictures in img/harbour/: what a page shows before the scene has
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
const out = join(web, "img", "harbour");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".gz": "application/gzip", ".woff2": "font/woff2", ".webp": "image/webp", ".png": "image/png", ".webmanifest": "application/manifest+json" };
/** What the overview leaves free on a usual window of the same shape, as in room() of ui/command.js. */
const FREE = "innerWidth > innerHeight ? { x: 784, y: 144, w: 732, h: 560 } : { x: 64, y: 118, w: 314, h: 320 }";
/** The signed-in pages need somebody signed in, so their views are opened here by themselves: no readings, no signal lit. */
const inside = (page) => `<!doctype html><html lang="en" data-theme="light"><meta charset="utf-8"><link rel="stylesheet" href="/src/ui/harbour.css"><body class="on-harbour"><div class="scene"></div><script type="module">
import { openCommand } from "/src/three/command.js";
import { TIMES } from "/src/ui/scene.js";
const host = document.querySelector(".scene");
const scene = await openCommand(host, { page: "${page === "private" ? "companion" : page}", when: TIMES[sessionStorage.getItem("vigiliaSkyTime")](new Date()), state: { live: null, sign: null, care: null, contacts: null, online: true, alerts: 0 }, keeper: { kind: "otter", collar: "#306b59" }, ${page === "command" ? `room: () => (${FREE}), ` : ""}touched() {}, track() {}, onReady: () => host.classList.add("is-live") });
if (${page === "private"}) {
  scene.world.keeper.privacy(true);
  scene.look("face");
  scene.world.jump();
}
</script></body></html>`;
const server = createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname));
  const [, view] = path.match(/view-([a-z]+)$/) ?? [];
  if (view) return response.writeHead(200, { "content-type": TYPES[".html"] }).end(inside(view));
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
/** Where the pictures are taken: the landing page, the log-in pages and every place of three/places.js. */
const VIEWS = { arrive: ["/", FULL], door: ["/login", FULL], command: ["/view-command", FULL], companion: ["/view-companion", FULL] };
for (const page of ["contacts", "activity", "nearby", "settings", "session", "research", "help"]) VIEWS[page] = [`/view-${page}`, BAND];
/** One more for "Your sound and location stay yours" on the setup page: the keeper covers its eyes. */
VIEWS.private = ["/view-private", { wide: { width: 660, height: 440, scale: 1.5 } }, ["gold"]];
const SKIES = { day: "noon", gold: "evening", night: "night" };
const only = process.argv[2]; // one view, to save time while working on it
const jobs = Object.entries(VIEWS).filter(([view]) => !only || view === only)
  .flatMap(([view, [address, shapes, skies = Object.keys(SKIES)]]) => Object.entries(shapes).flatMap(([shape, size]) => skies.map((sky) => ({ view, address, shape, sky, ...size }))));
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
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
    await page.waitForTimeout(address.startsWith("/view-") && view !== "command" ? 2000 : 3600); // the greeting is over and the lamps have settled
    const png = await page.screenshot();
    const webp = await page.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
      canvas.getContext("2d").drawImage(image, 0, 0);
      return canvas.toDataURL("image/webp", 0.8).split(",")[1];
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
