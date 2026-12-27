// The front page's street in a real browser: it appears after the words, follows the chapters, keeps
// nothing on the graphics card it does not need, and the page works the same without it.
//
//   node web/e2e/scene.e2e.mjs --out scene.json [--base http://127.0.0.1:5050] [--shots folder] [--software 1]
//
// --software draws with the processor (for machines without a graphics card; slower).

import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { defaultChrome } from "./chrome.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((p, v, i, a) => (v.startsWith("--") ? [...p, [v.slice(2), a[i + 1]?.startsWith("--") ? true : (a[i + 1] ?? true)]] : p), []));
if (!args.out) {
  console.error("usage: --out result.json [--base url] [--shots folder] [--software 1]");
  process.exit(2);
}
const base = args.base ?? "http://127.0.0.1:5050", WAIT = args.software ? 60000 : 25000;
// `--strong 1`: the stronger graphics chip of a computer that has two.
const GPU = args.software ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--enable-gpu", "--ignore-gpu-blocklist", ...(args.strong ? ["--force_high_performance_gpu"] : []), ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])];
if (args.shots) mkdirSync(args.shots, { recursive: true });
const record = { at: new Date().toISOString(), software: Boolean(args.software), steps: [], problems: [] };
const step = (name, detail = {}) => {
  record.steps.push({ name, ...detail });
  console.error(`ok: ${name} ${JSON.stringify(detail)}`);
};
const check = (ok, what) => {
  if (!ok) throw new Error(what);
};
const browser = await chromium.launch({ executablePath: defaultChrome(), headless: true, args: GPU });
record.browser = browser.version();

async function open({ graphics = null, ...more } = {}, prepare = null) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block", ...more });
  if (graphics) await context.addInitScript((g) => localStorage.setItem("vigiliaGraphics", g), graphics);
  if (prepare) await context.addInitScript(prepare);
  const page = await context.newPage(), asked = [];
  page.on("request", (r) => /\/3d\/|vendor\/three/.test(r.url()) && asked.push(r.url()));
  page.on("pageerror", (e) => record.problems.push(`page: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && record.problems.push(`console: ${m.text()}`));
  await page.goto(base);
  return { context, page, asked };
}
const usable = async (page) => {
  check((await page.locator("h1").innerText()) === "Awareness for every journey.", "the headline");
  check(await page.locator("#hero-start").isVisible(), "the start button");
  check((await page.locator('a[href="tel:112"]').first().getAttribute("href")) === "tel:112", "112");
};

try {
  const { context, page, asked } = await open({ graphics: args.software ? "low" : "high" });
  await usable(page);
  await page.waitForSelector(".scene.is-live canvas", { timeout: WAIT });
  const timing = await page.evaluate(() => ({ firstPaintMs: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0), sceneLiveMs: Math.round(performance.now()), kb: Math.round(performance.getEntriesByType("resource").filter((r) => /\/3d\/|vendor\/three/.test(r.name)).reduce((a, r) => a + r.encodedBodySize, 0) / 1024) }));
  check(timing.firstPaintMs < timing.sceneLiveMs, "the words waited for the street");
  step("the words come first, then the street", { ...timing, files: asked.length });

  const places = await page.locator("[data-place]").evaluateAll((all) => all.map((e) => e.dataset.place));
  for (const place of places) {
    await page.locator(`[data-place="${place}"]`).scrollIntoViewIfNeeded();
    await page.evaluate((p) => document.querySelector(`[data-place="${p}"]`).scrollIntoView({ block: "center", behavior: "instant" }), place);
    await page.waitForTimeout(args.software ? 400 : 900);
    if (args.shots) await page.screenshot({ path: `${args.shots}/${place}.png` });
  }
  step("every chapter can be reached", { places: places.length });

  if (!args.software) {
    const frames = await page.evaluate(() => new Promise((resolve) => {
      const times = [];
      let last = performance.now();
      const frame = (now) => {
        times.push(now - last);
        last = now;
        if (times.length < 180) requestAnimationFrame(frame);
        else resolve(times.slice(20).sort((a, b) => a - b));
      };
      requestAnimationFrame(frame);
    }));
    step("time of a frame on this computer", { medianMs: +frames[frames.length >> 1].toFixed(1), p95Ms: +frames[Math.floor(frames.length * 0.95)].toFixed(1) });
  }
  await context.close();

  const off = await open({ graphics: "off" });
  await usable(off.page);
  await off.page.waitForTimeout(2500);
  check(!(await off.page.locator("canvas").count()) && !off.asked.length, `with 3D off it still loads ${off.asked.length} 3D files`);
  check(/arrive-wide/.test(await off.page.locator(".scene").evaluate((e) => getComputedStyle(e).backgroundImage + getComputedStyle(e, "::before").backgroundImage)), "no still picture");
  await off.context.close();
  step("switched off: a still picture and no 3D files");

  const none = await open({ graphics: "high" }, () => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
      return String(kind).startsWith("webgl") ? null : real.call(this, kind, ...rest);
    };
  });
  await usable(none.page);
  await none.page.waitForTimeout(2500);
  check(!(await none.page.locator(".scene.is-live").count()), "a scene without WebGL");
  await none.context.close();
  step("without WebGL the page stays a page");

  const still = await open({ graphics: "low", reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
  await usable(still.page);
  check((await still.page.evaluate(() => document.documentElement.scrollWidth)) <= 390, "it is wider than the phone");
  if (args.shots) await still.page.screenshot({ path: `${args.shots}/phone.png` });
  await still.context.close();
  step("on a phone with reduced motion it fits");
} catch (error) {
  record.error = String(error.message ?? error);
}
await browser.close();
writeFileSync(args.out, `${JSON.stringify(record, null, 1)}\n`);
if (record.error || record.problems.length) {
  console.error(record.error ?? "", [...new Set(record.problems)].join("\n"));
  process.exit(1);
}
