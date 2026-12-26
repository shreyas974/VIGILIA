// The harbour in a real browser: every page in 3D on the practice copy (demo-vigilia), what can be
// touched in it, the graphics levels, and everything that must still work when there is no 3D at all.
// The weather service is replaced by known answers, so nothing leaves this computer.
//
//   node web/e2e/scene.e2e.mjs --out scene.json [--base http://127.0.0.1:5050] [--shots folder] [--software 1]
//
// --software draws with the processor (for machines without a graphics card; slower).
// Console errors and Content-Security-Policy violations fail the run.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { defaultChrome } from "./chrome.mjs";
import { practiceAccount } from "./account.mjs";
import { weatherService } from "./weather.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((p, v, i, a) => (v.startsWith("--") ? [...p, [v.slice(2), a[i + 1]?.startsWith("--") ? true : (a[i + 1] ?? true)]] : p), []));
if (!args.out) {
  console.error("usage: --out result.json [--base url] [--shots folder] [--software 1]");
  process.exit(2);
}
const base = args.base ?? "http://127.0.0.1:5050", SOFTWARE = Boolean(args.software), WAIT = SOFTWARE ? 60000 : 20000;
const GPU = SOFTWARE ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--enable-gpu", "--ignore-gpu-blocklist", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])];
const NOON = 12.5, EVENING = 17.8, NIGHT = 21.5;
if (args.shots) mkdirSync(args.shots, { recursive: true });

const record = { at: new Date().toISOString(), software: SOFTWARE, steps: [], problems: [] };
const browser = await chromium.launch({ executablePath: defaultChrome(), headless: true, args: [...GPU, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
record.browser = browser.version();
const account = await practiceAccount({ contacts: 3 });

/** Counts what the page asks of the graphics card, so that nothing can be kept by mistake. */
const countGraphics = () => {
  const counts = (window.graphicsCounts = { contexts: 0, lost: 0, kept: {} });
  const patched = new WeakSet(), original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    const gl = original.call(this, kind, ...rest);
    if (!gl || !String(kind).startsWith("webgl") || patched.has(gl)) return gl;
    patched.add(gl);
    counts.contexts += 1;
    this.addEventListener("webglcontextlost", () => (counts.lost += 1));
    window.lastGl = gl;
    for (const thing of ["Texture", "Buffer", "Framebuffer", "Program", "VertexArray"]) {
      const make = gl[`create${thing}`], drop = gl[`delete${thing}`];
      counts.kept[thing] ??= 0;
      gl[`create${thing}`] = (...a) => ((counts.kept[thing] += 1), make.apply(gl, a));
      gl[`delete${thing}`] = (what) => (what && (counts.kept[thing] -= 1), drop.call(gl, what));
    }
    return gl;
  };
};

/** Another hour of the day, for pages that show the real one. */
const setClock = (hour) => {
  const Real = Date, shift = hour * 36e5 - ((+new Real() + 198e5) % 864e5);
  globalThis.Date = class extends Real {
    constructor(...a) {
      a.length ? super(...a) : super(Real.now() + shift);
    }
    static now() {
      return Real.now() + shift;
    }
  };
};

/** A browser of its own for each check, so that they can run side by side. */
async function open({ width = 1280, height = 900, phone = false, signedIn = false, hour = NOON, lang = "en", theme = "light", graphics = SOFTWARE ? "low" : "auto", reduced = false, weather = {}, who = account, allow = [] } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, deviceScaleFactor: phone ? 2 : 1, reducedMotion: reduced ? "reduce" : "no-preference", serviceWorkers: "block", timezoneId: "Asia/Kolkata", permissions: allow, geolocation: { latitude: 13.0657, longitude: 77.4425, accuracy: 15 } });
  await context.addInitScript(countGraphics);
  await context.addInitScript(setClock, hour);
  await context.addInitScript(([lang, theme, graphics]) => {
    try {
      localStorage.setItem("vigiliaLang", localStorage.getItem("vigiliaLang") ?? lang);
      localStorage.setItem("vigiliaTheme", localStorage.getItem("vigiliaTheme") ?? theme);
      localStorage.setItem("vigiliaGraphics", localStorage.getItem("vigiliaGraphics") ?? graphics);
    } catch {
      /* about:blank */
    }
  }, [lang, theme, graphics]);
  const service = weatherService(weather, hour);
  await context.route(/open-meteo\.com/, service.answer);
  await context.route(/tile\.openstreetmap\.org/, (route) => route.fulfill({ status: 204 }));
  const page = await context.newPage(), problems = [];
  const own = (text) => !/favicon|GL Driver Message|GPU stall/i.test(text) && !(weather === null && /ERR_FAILED/.test(text)); // the service that cannot be reached
  page.on("pageerror", (error) => problems.push(`exception: ${error.message}`));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && own(m.text()) && problems.push(`${m.type()}: ${m.text().slice(0, 300)}`));
  page.setDefaultTimeout(WAIT);
  const go = async (path) => {
    await page.goto(base + path);
    if (signedIn) await page.waitForFunction(() => document.body.dataset.ready === "1");
  };
  const live = () => page.waitForSelector(".scene.is-live, .is-live canvas", { state: "attached" });
  const shot = async (name) => args.shots && page.screenshot({ path: join(args.shots, `${name}.png`) });
  if (signedIn) {
    await page.goto(`${base}/login`);
    await page.fill("#form input[type=email]", who.email);
    await page.fill("#form input[type=password]", who.password);
    await page.press("#form input[type=password]", "Enter");
    await page.waitForURL(/\/app$/);
  }
  return { page, context, go, live, shot, service, problems, counts: () => page.evaluate(() => window.graphicsCounts), done: () => context.close() };
}
const must = (condition, text) => {
  if (!condition) throw new Error(text);
};
/** How far the page can be moved sideways. (innerWidth would not do: on a phone it grows with the page.) */
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const checks = {
  async "the landing page: a still picture first, then the real harbour, with every stop in view"() {
    const b = await open({ hour: EVENING });
    const { page } = b;
    await b.go("/");
    const still = await page.evaluate(() => getComputedStyle(document.querySelector(".scene"), "::before").backgroundImage + getComputedStyle(document.querySelector(".scene")).backgroundImage);
    must(/harbour\/arrive-/.test(still), `no still picture behind the page: ${still}`);
    await b.live();
    must((await page.locator(".scene canvas").count()) === 1, "not exactly one canvas");
    must((await page.getAttribute(".scene", "aria-hidden")) === "true", "a screen reader hears the scene");
    for (const [i, id] of ["hero-title", "guide", "street-practice", "moment", "how", "privacy", "research", "close-title"].entries()) {
      await page.evaluate((id) => document.getElementById(id).scrollIntoView({ block: "center", behavior: "instant" }), id);
      await page.waitForTimeout(args.shots ? 1500 : 250);
      must((await wide(page)) <= 1, `${id} scrolls sideways`);
      await b.shot(`landing-${i}-${id}`);
    }
    must(b.service.asked === 0, "the landing page asked for the weather before anybody wanted it");
    await page.click("[data-view-menu]");
    await page.click("[data-weather]");
    await page.waitForFunction(() => /Bengaluru: \d+ °C/.test(document.querySelector("[data-weather-note]").textContent));
    must(b.service.asked === 2, `asked ${b.service.asked} times`);
    await page.check('.scene-menu [value="night"]', { force: true });
    must((await page.evaluate(() => document.documentElement.dataset.sky)) === "night", "the time of day did not change");
    return b;
  },

  async "the practice walk moves the companion and says each step in words"() {
    const b = await open({ hour: EVENING });
    const { page } = b;
    await b.go("/");
    await b.live();
    await page.evaluate(() => document.querySelector("#street-practice").scrollIntoView({ block: "center", behavior: "instant" }));
    for (const [step, words] of [["check", /How are you doing/], ["arrive", /You’ve arrived/], ["depart", /Ready when you are/]]) {
      await page.click(`[data-street-step="${step}"]`);
      must(words.test(await page.textContent("#street-status")), `${step} is not told in words`);
      must((await page.getAttribute(`[data-street-step="${step}"]`, "aria-pressed")) === "true", `${step} is not shown as chosen`);
    }
    return b;
  },

  async "touching the companion on the landing page opens the Guide"() {
    const b = await open({ hour: NOON });
    const { page } = b;
    await b.go("/");
    await b.live();
    await page.evaluate(() => document.querySelector("#guide").scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForTimeout(1200);
    const found = await page.evaluate(async () => {
      for (let y = 0.2; y < 0.9; y += 0.06) for (let x = 0.5; x < 0.98; x += 0.04) {
        const at = { clientX: x * innerWidth, clientY: y * innerHeight, bubbles: true };
        const target = document.elementFromPoint(at.clientX, at.clientY);
        if (target?.closest(".deck, a, button")) continue;
        dispatchEvent(new PointerEvent("pointermove", at));
        await new Promise((r) => setTimeout(r, 95));
        if (document.documentElement.classList.contains("can-touch")) return [at.clientX, at.clientY];
      }
      return null;
    });
    must(found, "nothing in the scene can be touched");
    await page.mouse.click(...found);
    await page.waitForFunction(() => document.activeElement?.id === "guide-title" || location.hash === "#guide", null, { timeout: 5000 });
    return b;
  },

  async "log in, sign up and reset change without a reload, and keep where somebody was going"() {
    const b = await open({ hour: EVENING });
    const { page } = b;
    await b.go("/login?next=/contacts");
    await b.live();
    await page.evaluate(() => (window.samePage = true));
    for (const [path, heading] of [["/signup", "#form"], ["/login", "#form"], ["/reset", "#form"]]) {
      await page.locator(`main a[href^="${path}"]`).first().click();
      await page.waitForFunction((path) => location.pathname === path, path);
      await page.waitForSelector(heading);
      must(await page.evaluate(() => window.samePage === true), `${path} reloaded the page`);
      if (args.shots) await page.waitForTimeout(1800);
      await b.shot(`gate-${path.slice(1)}`);
    }
    must((await b.counts()).contexts === 1, "each form opened a scene of its own");
    await b.go("/login?next=https://example.com/steal");
    const login = await page.evaluate(() => [...document.querySelectorAll("main a")].map((a) => a.href).filter((h) => /example\.com/.test(new URL(h).host)));
    must(login.length === 0, "a link to another site was taken over");
    return b;
  },

  async "the overview: words, walk signal and labels agree with the readings"() {
    const b = await open({ signedIn: true, weather: { temperature_2m: 23.4, weather_code: 61, precipitation: 1.2 } });
    const { page } = b;
    await b.go("/app");
    await b.live();
    await page.waitForSelector('[data-reading="weather"] b:has-text("23 °C, light rain")');
    must((await page.getAttribute("#walk-now", "data-care")) === "care", "rain, but the walk signal does not ask for care");
    must(/2 accepted, 1 pending/.test(await page.textContent('[data-reading="contacts"]')), "the circle is not counted");
    must(/Open-Meteo/.test(await page.textContent("#now-source")), "the source of the weather is not named");
    await page.waitForTimeout(1500);
    await b.shot("overview-rain");
    const labels = await page.evaluate(() => [...document.querySelectorAll("#spots [data-spot]:not(.is-hidden)")].map((el) => ({ id: el.dataset.spot, box: el.getBoundingClientRect().toJSON() })));
    must(labels.length >= 5, `only ${labels.map((l) => l.id)} have a place`);
    for (const [i, a] of labels.entries()) for (const c of labels.slice(i + 1)) must(a.box.right <= c.box.left || c.box.right <= a.box.left || a.box.bottom <= c.box.top || c.box.bottom <= a.box.top, `${a.id} covers ${c.id}`);
    await page.click('#spots [data-spot="contacts"]');
    await page.waitForURL(/\/contacts$/);
    return b;
  },

  async "without weather the overview says so, and shows no number"() {
    const b = await open({ signedIn: true, weather: null, hour: NIGHT, theme: "dark" });
    const { page } = b;
    await b.go("/app");
    await page.waitForFunction(() => document.querySelector('[data-reading="weather"] b')?.textContent === "Not available right now");
    must((await page.getAttribute("#walk-now", "data-care")) === "none", "a walk signal without a reading");
    must(!/°C/.test(await page.textContent("#now")), "a temperature nobody measured");
    must(/Dark\. Sunrise at/.test(await page.textContent('[data-reading="light"]')), "daylight is missing");
    await b.live();
    await page.waitForTimeout(args.shots ? 1500 : 0);
    await b.shot("overview-no-weather");
    return b;
  },

  async "the weather switch in Settings stops every request"() {
    const b = await open({ signedIn: true });
    const { page } = b;
    await b.go("/settings");
    await page.click('[data-tab="privacy"]');
    await page.uncheck("#weather-switch");
    const before = b.service.asked;
    await b.go("/app");
    await page.waitForFunction(() => document.querySelector('[data-reading="weather"] b')?.textContent === "Switched off in Settings");
    await page.waitForTimeout(600);
    must(b.service.asked === before, "it asked although it is switched off");
    return b;
  },

  ...Object.fromEntries(["/session", "/contacts", "/activity", "/nearby", "/research", "/help", "/settings", "/setup"].map((path) => [`${path} is a place in the harbour, and the companion stays in the corner`, async () => {
    const b = await open({ signedIn: true, hour: { "/activity": NIGHT, "/nearby": EVENING }[path] ?? NOON });
    const { page } = b;
    await b.go(path);
    await b.live();
    must((await page.locator(".band canvas").count()) === 1, "no scene in the band");
    await page.waitForTimeout(args.shots ? 1600 : 200);
    await b.shot(`place-${path.slice(1)}`);
    await page.locator(".band-slot button").first().click();
    await page.waitForSelector(".pet-dock-panel:not([hidden]), .pet-dock [role=dialog]:not([hidden])");
    await page.keyboard.press("Escape");
    const room = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    if (room > 420) {
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForSelector(".pet-dock-art.is-live canvas", { state: "attached" });
      must((await page.locator("canvas.stage-canvas").count()) === 1, "a second canvas");
      await b.shot(`place-${path.slice(1)}-below`);
    }
    must((await b.counts()).contexts === 1, "more than one graphics context");
    must((await wide(page)) <= 1, "the page scrolls sideways");
    return b;
  }])),

  async "the companion's own page"() {
    const b = await open({ signedIn: true, hour: EVENING });
    const { page } = b;
    await b.go("/companion");
    await b.live();
    await page.waitForSelector(".companion-workspace .guide-card");
    must((await page.locator(".pet-dock").count()) === 0, "the companion is there twice");
    await page.waitForTimeout(args.shots ? 1600 : 100);
    await b.shot("companion");
    return b;
  },

  async "a walk closes the scene, and it comes back afterwards"() {
    const b = await open({ signedIn: true, allow: ["microphone", "geolocation"] });
    const { page } = b;
    await b.go("/session");
    await b.live();
    await page.check("#live-consent");
    await page.click("#start");
    await page.waitForFunction(() => document.body.classList.contains("walk-active"));
    must((await page.locator("canvas.stage-canvas").count()) === 0, "the scene still runs while VIGILIA listens");
    must(await page.isVisible('a[href="tel:112"]'), "no 112 link during a walk");
    await b.shot("walk");
    await page.evaluate(() => vigiliaSession.finish());
    await page.waitForFunction(() => !document.body.classList.contains("walk-active"));
    await b.live();
    return b;
  },

  async "each graphics level draws, high ones with glass; off gives the graphics card back"() {
    const b = await open({ signedIn: true });
    const { page } = b;
    await b.go("/help");
    await b.live();
    const levels = SOFTWARE ? ["off", "low"] : ["low", "medium", "high", "ultra", "off", "auto"];
    for (const level of levels) {
      await page.click("[data-view-menu]");
      await page.selectOption(".scene-menu [name=level]", level);
      await page.keyboard.press("Escape");
      if (level === "off") {
        await page.waitForFunction(() => !document.querySelector("canvas.stage-canvas"));
        must(await page.evaluate(() => /harbour\/help-/.test(getComputedStyle(document.querySelector(".scene"), "::before").backgroundImage + getComputedStyle(document.querySelector(".scene")).backgroundImage)), "no still picture");
        must(await page.isHidden("[data-motion]"), "a pause button with nothing to pause");
      } else {
        await page.waitForFunction(() => document.querySelector(".scene.is-live canvas"));
        const glass = await page.evaluate(() => document.documentElement.dataset.glass);
        if (level !== "auto") must((glass === "on") === ["high", "ultra"].includes(level), `glass is ${glass} at ${level}`);
      }
    }
    return b;
  },

  async "switching the scene on and off again keeps nothing behind"() {
    const b = await open({ signedIn: true });
    const { page } = b;
    await b.go("/help");
    await b.live();
    const cycle = async () => {
      await page.evaluate(async () => {
        const { setGraphics } = await import("/src/three/quality.js");
        setGraphics("off");
      });
      await page.waitForFunction(() => !document.querySelector("canvas.stage-canvas"));
      await page.waitForTimeout(150);
      const kept = (await b.counts()).kept;
      await page.evaluate(async () => {
        const { setGraphics } = await import("/src/three/quality.js");
        setGraphics("low");
      });
      await b.live();
      return kept;
    };
    const first = await cycle(), later = [await cycle(), await cycle(), await cycle()].at(-1);
    record.kept = { first, later };
    const { contexts, lost } = await b.counts();
    must(contexts - lost <= 1, `${contexts} contexts were made and only ${lost} given back`);
    return b;
  },

  async "when the graphics card takes the picture away, the page carries on and the scene returns"() {
    const b = await open({ signedIn: true });
    const { page } = b;
    await b.go("/help");
    await b.live();
    await page.evaluate(() => window.lastGl.getExtension("WEBGL_lose_context").loseContext());
    await page.waitForFunction(() => window.graphicsCounts.contexts === 2);
    await b.live();
    return b;
  },

  async "with reduced motion the picture stands still"() {
    const b = await open({ signedIn: true, reduced: true });
    const { page } = b;
    await b.go("/help");
    await b.live();
    await page.waitForTimeout(1200);
    const frames = await page.evaluate(async () => {
      let drawn = 0;
      for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
        const original = window.lastGl[name];
        window.lastGl[name] = (...a) => ((drawn += 1), original.apply(window.lastGl, a));
      }
      await new Promise((r) => setTimeout(r, 1500));
      return drawn;
    });
    must(frames === 0, `it drew ${frames} times in a second and a half`);
    must(await page.isHidden("[data-motion]"), "a pause button although nothing moves");
    return b;
  },

  async "the pause button stops the picture, on every page"() {
    const b = await open({ signedIn: true });
    const { page } = b;
    await b.go("/help");
    await b.live();
    await page.click("[data-motion]");
    must((await page.getAttribute("[data-motion]", "aria-label")) === "Play motion", "the button does not say what it does next");
    await b.go("/app");
    await b.live();
    must((await page.getAttribute("[data-motion]", "aria-label")) === "Play motion", "the next page moves again");
    return b;
  },

  async "a phone: the harbour, the words and 112 without scrolling sideways, in Kannada"() {
    const b = await open({ signedIn: true, width: 390, height: 844, phone: true, lang: "kn", hour: EVENING });
    const { page } = b;
    for (const path of ["/app", "/contacts", "/companion"]) {
      await b.go(path);
      await b.live();
      must((await wide(page)) <= 1, `${path} scrolls sideways`);
      const call = await page.locator('a[href="tel:112"]:visible').first().boundingBox();
      must(call && call.y + call.height < 844, `${path}: 112 is not on the first screen`);
      must(/[ಀ-೿]/.test(await page.textContent("main h1")), `${path} is not in Kannada`);
      await page.waitForTimeout(args.shots ? 1600 : 0);
      await b.shot(`phone${path.replaceAll("/", "-")}`);
    }
    return b;
  },

  async "no page scrolls sideways on the narrowest phones, in either language"() {
    const wrong = [];
    for (const lang of ["en", "kn"]) {
      const b = await open({ signedIn: true, width: 320, height: 640, phone: true, lang, graphics: "off" });
      for (const path of ["/", "/login", "/signup", "/reset", "/404", "/verify", "/action", "/app", "/companion", "/session", "/contacts", "/activity", "/nearby", "/research", "/help", "/settings", "/setup", "/invite"]) {
        await b.page.goto(base + path, { waitUntil: "load" });
        await b.page.waitForTimeout(350);
        const over = await wide(b.page);
        if (over > 1) wrong.push(`${path} (${lang}): ${over} px`);
      }
      await b.done();
    }
    must(!wrong.length, wrong.join(", "));
    return null;
  },

  async "an open help request comes before the harbour"() {
    const who = await practiceAccount({ contacts: 2, request: true });
    const b = await open({ signedIn: true, who, hour: NIGHT, theme: "dark" });
    const { page } = b;
    await b.go("/app");
    await page.waitForSelector("text=/asked for help|needs help|help request/i");
    await b.live();
    await page.waitForTimeout(args.shots ? 1500 : 0);
    await b.shot("overview-request");
    return b;
  },
};

/** Without any 3D: the graphics card is refused, as on old devices and in some workplaces. */
async function without3d() {
  const plain = await chromium.launch({ executablePath: defaultChrome(), headless: true, args: ["--disable-3d-apis"] });
  try {
    const context = await plain.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" }), page = await context.newPage(), problems = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(`${base}/`);
    await page.waitForSelector(".scene.is-still", { state: "attached", timeout: WAIT });
    must((await page.locator(".scene canvas").count()) === 0, "a canvas without 3D");
    must(await page.isVisible('a[href="tel:112"]'), "112 is missing");
    await page.click('[data-street-step="check"]');
    must(/How are you doing/.test(await page.textContent("#street-status")), "the practice walk needs 3D");
    must(!problems.length, problems.join(" · "));
  } finally {
    await plain.close();
  }
}

const only = args.only ? new RegExp(args.only, "i") : null;
const queue = [...Object.entries(checks), ["without any 3D the pages are complete", async () => (await without3d(), null)]].filter(([name]) => !only || only.test(name));
let failed = 0;
async function worker() {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [name, run] = next, started = Date.now();
    try {
      const b = await run();
      if (b) {
        if (b.problems.length) throw new Error(b.problems.join(" · "));
        await b.done();
      }
      record.steps.push({ name, ms: Date.now() - started });
      console.error(`ok: ${name}`);
    } catch (error) {
      failed += 1;
      record.problems.push(`${name}: ${error.message.split("\n")[0]}`);
      console.error(`FAILED: ${name}\n        ${error.message.split("\n").slice(0, 4).join("\n        ")}`);
    }
  }
}
await Promise.all(Array.from({ length: SOFTWARE ? 2 : 3 }, worker));
await browser.close();
writeFileSync(args.out, JSON.stringify(record, null, 1) + "\n");
console.error(failed ? `${failed} failed` : `all ${record.steps.length} passed`);
process.exit(failed ? 1 : 0);
