// The front page's clay companion and small 3D street in a real browser: they appear after the words, only the one
// that is looked at moves, the street follows the three buttons,
// and the page works the same without it. The glass V of the log-in page as well.
//
//   node web/e2e/scene.e2e.mjs --out scene.json [--base http://127.0.0.1:5050] [--shots folder] [--software 1]
//
// --software: a computer without a graphics chip. The drawn picture must stay, and three.js is not fetched.

import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { defaultChrome } from "./chrome.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((p, v, i, a) => (v.startsWith("--") ? [...p, [v.slice(2), a[i + 1]?.startsWith("--") ? true : (a[i + 1] ?? true)]] : p), []));
if (!args.out) {
  console.error("usage: --out result.json [--base url] [--shots folder] [--software 1]");
  process.exit(2);
}
const base = args.base ?? "http://127.0.0.1:5050", WAIT = 25000;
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
  page.on("request", (r) => /vendor\/three/.test(r.url()) && asked.push(r.url()));
  page.on("pageerror", (e) => record.problems.push(`page: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && record.problems.push(`console: ${m.text()}`));
  await page.goto(base);
  return { context, page, asked };
}
const usable = async (page) => {
  check(/^A light on\s+the way home$/.test(await page.locator("h1").innerText()), "the headline");
  check(await page.locator("#hero-start").isVisible(), "the start button");
  const call = page.locator('.hero-copy a[href="tel:112"]'), box = await call.boundingBox();
  check(await call.isVisible() && box.y + box.height <= page.viewportSize().height, "112 is not on the first screen");
  check(await page.locator(".street-still").count() && await page.locator(".hero-still").count(), "the still pictures");
};

const frameTimes = async (page) => {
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
  return { medianMs: +frames[frames.length >> 1].toFixed(1), p95Ms: +frames[Math.floor(frames.length * 0.95)].toFixed(1) };
};

async function withoutChip() {
  const { page, asked } = await open();
  await usable(page);
  await page.waitForTimeout(3000);
  check(!asked.length && !(await page.locator(".street-stage canvas, #hero-pet canvas").count()), "3D is drawn by the processor");
  step("without a graphics chip the drawn street stays");
}

async function withChip() {
  const { context, page, asked } = await open();
  await usable(page);
  await page.waitForSelector('#hero-pet[data-rendered="true"] canvas', { timeout: WAIT });
  const timing = await page.evaluate(() => ({ firstPaintMs: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0), companionLiveMs: Math.round(performance.now()), kb: Math.round(performance.getEntriesByType("resource").filter((r) => /vendor\/three/.test(r.name)).reduce((a, r) => a + r.encodedBodySize, 0) / 1024) }));
  check(timing.firstPaintMs < timing.companionLiveMs, "the words waited for the companion");
  step("the words come first, then the companion", { ...timing, files: asked.length });
  const heroFrames = await frameTimes(page);
  step("time of a frame with the companion", heroFrames);
  await page.locator(".street-stage").scrollIntoViewIfNeeded();
  await page.locator(".walk-steps").scrollIntoViewIfNeeded();
  await page.waitForSelector('.street-stage[data-rendered="true"] canvas', { timeout: WAIT });
  step("the street comes when it is reached");

  const said = new Set();
  for (const name of ["check", "arrive", "depart"]) {
    await page.click(`[data-street-step="${name}"]`);
    said.add(await page.locator("#street-status").innerText());
    check((await page.locator('[data-street-step][aria-pressed="true"]').getAttribute("data-street-step")) === name, `${name} is not shown as chosen`);
    await page.waitForTimeout(500);
    if (args.shots) await page.screenshot({ path: `${args.shots}/${name}.png` });
  }
  check(said.size === 3, "the three stages say the same");
  step("the three stages of the practice walk");

  step("time of a frame with the street", await frameTimes(page));
  await page.goto(`${base}/login`);
  const files = asked.length;
  await page.click("[name=password]");
  await page.waitForSelector('.peek .clay[data-pose="resting"]', { timeout: WAIT });
  await page.click("[name=email]");
  await page.waitForSelector('.peek .clay[data-pose="idle"]', { timeout: WAIT });
  await page.waitForTimeout(1000);
  check(asked.length === files && !(await page.locator("canvas:not(.flip)").count()), "the log-in page loads 3D");
  step("the pet looks over the log-in form as a picture, and shuts its eyes for the password");
  await context.close();

  const off = await open({ graphics: "off" });
  await usable(off.page);
  await off.page.waitForTimeout(2500);
  check(!(await off.page.locator(".street-stage canvas").count()) && !off.asked.length, `with 3D off it still loads ${off.asked.length} 3D files`);
  check(await off.page.locator(".street-still").isVisible(), "no still picture");
  await off.context.close();
  step("switched off: a still picture and no 3D files");

  const none = await open({}, () => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
      return String(kind).startsWith("webgl") ? null : real.call(this, kind, ...rest);
    };
  });
  await usable(none.page);
  await none.page.waitForTimeout(2500);
  check(await none.page.locator(".street-still").isVisible(), "no still picture without WebGL");
  await none.page.goto(`${base}/login`);
  await none.page.waitForTimeout(1500);
  check(await none.page.locator(".peek .clay").isVisible() && await none.page.locator("[name=email]").isVisible(), "the log-in page needs WebGL");
  await none.context.close();
  step("without WebGL the page stays a page");

  const still = await open({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
  await usable(still.page);
  check((await still.page.evaluate(() => document.documentElement.scrollWidth)) <= 390, "it is wider than the phone");
  check(!still.asked.length, "three.js is fetched for a street that stands still");
  if (args.shots) await still.page.screenshot({ path: `${args.shots}/phone.png` });
  await still.context.close();
  step("on a phone with reduced motion it fits");

  const slow = await open({}, () => sessionStorage.setItem("vigiliaEffects", "still"));
  await usable(slow.page);
  await slow.page.waitForTimeout(2500);
  check(!(await slow.page.locator("#hero-pet canvas").count()), "3D is still drawn");
  check((await slow.page.locator(".nav").evaluate((e) => getComputedStyle(e).backdropFilter)) === "none", "the glass is still blurred");
  await slow.context.close();
  step("on a computer that cannot keep up nothing moves and nothing is blurred");
}

try {
  await (args.software ? withoutChip() : withChip());
} catch (error) {
  record.error = String(error.message ?? error);
}
await browser.close();
writeFileSync(args.out, `${JSON.stringify(record, null, 1)}\n`);
if (record.error || record.problems.length) {
  console.error(record.error ?? "", [...new Set(record.problems)].join("\n"));
  process.exit(1);
}
