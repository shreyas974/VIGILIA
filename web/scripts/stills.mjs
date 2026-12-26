/**
 * Photographs the first view of the street for img/street/: what the front page shows before the scene has started and
 * instead of it, and the picture beside the log-in forms. Taken from the real scene, so it always matches.
 * Run `npm run stills` after changing the models, the light or places.js. Needs Google Chrome and a graphics chip.
 */
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const web = fileURLToPath(new URL("..", import.meta.url)), out = join(web, "img", "street");
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".gz": "application/gzip", ".webp": "image/webp" };
const PAGE = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;overflow:hidden}.scene{position:fixed;inset:0}canvas{width:100%;height:100%;display:block}</style><div class="scene"></div><script type="module">
import { openStreet } from "/src/three/world.js";
import { CHAPTERS } from "/src/three/places.js";
import { TIMES } from "/src/ui/scene.js";
const host = document.querySelector(".scene"), tall = innerHeight > innerWidth;
await openStreet(host, { places: CHAPTERS, start: "arrive", when: TIMES.evening(new Date()), room: () => (tall ? { x: 0, y: 0, w: innerWidth, h: innerHeight * 0.55 } : { x: innerWidth * 0.45, y: 80, w: innerWidth * 0.53, h: innerHeight - 160 }), onReady: () => host.classList.add("is-live") });
</script>`;
const server = createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname)), file = join(web, path);
  if (path.endsWith("still")) return response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PAGE);
  try {
    if (!file.startsWith(web)) throw new Error("outside");
    const body = readFileSync(file);
    response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--force_high_performance_gpu"] });
mkdirSync(out, { recursive: true });
for (const [shape, width, height, scale] of [["wide", 1600, 1000, 1], ["tall", 430, 932, 1.75]]) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale });
  await context.addInitScript(() => localStorage.setItem("vigiliaGraphics", "ultra"));
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/still`);
  await page.waitForSelector(".scene.is-live", { timeout: 30000 });
  await page.waitForTimeout(3000); // the finest pictures have arrived
  const png = await page.screenshot({ scale: "device" });
  const webp = await page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas.toDataURL("image/webp", 0.72).split(",")[1];
  }, png.toString("base64"));
  const bytes = Buffer.from(webp, "base64");
  writeFileSync(join(out, `arrive-${shape}.webp`), bytes);
  console.log(`arrive-${shape}.webp ${Math.round(bytes.length / 1024)} KB`);
  await context.close();
}
await browser.close();
server.close();
