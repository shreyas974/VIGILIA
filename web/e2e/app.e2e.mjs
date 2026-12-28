// The whole app in a real browser on the Firebase emulators (demo-vigilia), in parts that do not depend on
// each other. Everyone in it is an invented account; nothing leaves this computer except map pictures,
// which are answered here too. Console errors and Content-Security-Policy violations fail the run.
//
//   node web/e2e/app.e2e.mjs --out result.json [--base http://127.0.0.1:5050] [--only help,pages] [--browser edge]
//
// Parts: account, journey, decision, research, help, pages, pet, tour, voice, spoken, companion, handsfree (voice needs the local service, see voice/README.md).
//
// The positions and the microphone are test inputs of the browser. They check that the software does what
// it should; they say nothing about how well VIGILIA notices danger.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { practiceAccount } from "./account.mjs";
import { defaultChrome } from "./chrome.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((p, v, i, a) => (v.startsWith("--") ? [...p, [v.slice(2), a[i + 1]?.startsWith("--") ? true : (a[i + 1] ?? true)]] : p), []));
if (!args.out) {
  console.error("usage: --out result.json [--base url] [--only account,journey,decision,research,help,pages,voice,pet] [--browser edge]");
  process.exit(2);
}
const base = args.base ?? "http://127.0.0.1:5050";
const AUTH = "http://127.0.0.1:9099/emulator/v1/projects/demo-vigilia";
const DOCS = "http://127.0.0.1:8080/v1/projects/demo-vigilia/databases/(default)/documents";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const HOME = { latitude: 12.9716, longitude: 77.5946, accuracy: 9 };
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

const record = { at: new Date().toISOString(), base, parts: {} };
const executablePath = args.browser === "edge" ? EDGE : defaultChrome();
if (args.browser === "edge" && !existsSync(EDGE)) throw new Error("Edge is not where Windows puts it");
const browser = await chromium.launch({ executablePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", ...(args.voicefile ? [`--use-file-for-fake-audio-capture=${args.voicefile}`] : [])] });
record.browser = `${args.browser === "edge" ? "Edge" : "Chrome"} ${browser.version()}`;

const check = (ok, what) => {
  if (!ok) throw new Error(what);
};
/** Faults that a cut connection causes, in the steps that cut it. */
const NO_SIGNAL = /ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|Could not reach Cloud Firestore|Failed to fetch|transport errored|cleardot\.gif/;

/** A window of its own for one person. */
/** Sends the assistant to a voice service of this version on another port; its page must skip the security header. */
async function onPort(who, port) {
  if (port === "5160") return;
  await who.context.route(/assistant\/client\.js/, async (route) => {
    const reply = await route.fetch();
    await route.fulfill({ response: reply, body: (await reply.text()).replace(":5160", `:${port}`) });
  });
}

async function person(part, { width = 1280, height = 900, ...more } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, permissions: ["geolocation", "microphone"], geolocation: HOME, serviceWorkers: "block", ...more });
  await context.route(/tile\.openstreetmap\.org/, (route) => route.fulfill({ body: PIXEL, contentType: "image/png" }));
  await context.route(/open-meteo\.com/, (route) => route.abort());
  const page = await context.newPage();
  const who = { context, page, cut: false };
  const fault = (text) => {
    // The emulator closes its long request when a page is left; Firebase then loads a test picture.
    if (/open-meteo|cleardot\.gif|Listen\/channel|transport errored/.test(text) || (who.cut && NO_SIGNAL.test(text))) return;
    // The browser notes that the optional voice service is off; the page has to say so in words (part "pages").
    if (/ERR_CONNECTION_REFUSED http:\/\/127\.0\.0\.1:5160\/health/.test(text)) return;
    // The service serves two pages at a time on purpose; here several people have a page open at once.
    if (/127\.0\.0\.1:\d+\/ws\/voice' failed: .*response code: 403/.test(text)) return;
    if (/Failed to load resource: (net::ERR_FAILED|the server responded with a status of 400)/.test(text)) return;
    part.problems.push(text);
  };
  page.on("pageerror", (error) => fault(`page: ${error.message}`));
  page.on("console", (message) => message.type() === "error" && fault(`console: ${message.text()} ${message.location().url ?? ""}`));
  who.go = async (path) => {
    await page.goto(base + path);
    await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });
  };
  who.shown = (selector, timeout = 20000) => page.locator(selector).first().waitFor({ state: "visible", timeout });
  who.text = (selector) => page.locator(selector).first().innerText();
  who.says = (selector, pattern, timeout = 20000) => page.waitForFunction(([s, p, f]) => new RegExp(p, f).test(document.querySelector(s)?.innerText ?? ""), [selector, pattern.source, pattern.flags], { timeout }).catch(async (error) => {
    throw new Error(`${selector} never said ${pattern}: ${(await who.text(selector).catch(() => "not there")).slice(-300)} (${error.message.slice(0, 60)})`);
  });
  return who;
}

async function logIn(who, { email, password }) {
  const { page } = who;
  await page.goto(`${base}/login`);
  await page.fill("input[type=email]", email);
  await page.fill("input[type=password]", password);
  await page.press("input[type=password]", "Enter");
  await page.waitForURL(/\/(app|setup)$/, { timeout: 20000 });
}

/** `owner` invites `friend` as a trusted contact, and the friend accepts. */
async function invite(owner, friend) {
  await owner.go("/contacts");
  await owner.page.fill("#invite [name=name]", "Friend");
  await owner.page.click("#invite button[type=submit]");
  await owner.shown("#link");
  const link = await owner.page.locator("#link").evaluate((e) => e.value ?? e.textContent);
  await friend.page.goto(base + new URL(link).pathname + new URL(link).search + new URL(link).hash);
  await friend.shown("#accept");
  await friend.page.click("#accept");
  await friend.says("main", /trusted contact/i);
  await friend.page.waitForTimeout(1000);
  await owner.go("/contacts");
  await owner.says("#list", /Accepted/);
}

/** The requests a person received, read past the rules as the emulator's owner. */
async function inbox(uid) {
  const reply = await fetch(`${DOCS}/users/${uid}/inbox`, { headers: { Authorization: "Bearer owner" } });
  return ((await reply.json()).documents ?? []).map((d) => ({ id: d.name.split("/").at(-1), fields: d.fields }));
}

const parts = {
  /** Landing page, the wall in front of the app, sign-up, verification, first steps, Kannada, signing out. */
  async account(part) {
    const who = await person(part), { page } = who;
    await page.goto(base);
    check(/^A light on\s+the way home$/.test(await who.text("h1")), "the headline");
    check(await page.locator('a[href="tel:112"]').count(), "no way to call 112 on the front page");
    await page.click("#hero-start");
    await page.waitForURL(/\/login/);
    part.ok("the front page leads to the log-in when nobody is signed in");

    const email = `e2e.${Date.now()}@example.test`;
    await page.goto(`${base}/signup`);
    await page.fill("[name=name]", "Test Walker");
    await page.fill("[name=email]", email);
    await page.fill("[name=password]", "emulator-only-1234");
    await page.fill("[name=confirm]", "emulator-only-1234");
    await page.check("[name=understand]");
    await page.click("button[type=submit]");
    await page.waitForURL(/\/verify/);
    const { oobCodes } = await (await fetch(`${AUTH}/oobCodes`)).json();
    const link = oobCodes.filter((c) => c.email === email && c.requestType === "VERIFY_EMAIL").at(-1)?.oobLink;
    check(link, "no verification email");
    await fetch(link);
    await page.waitForURL(/\/setup/, { timeout: 30000 });
    part.ok("sign-up, the verification email and the way to the first steps");

    await page.waitForFunction(() => document.body.dataset.ready === "1");
    await page.check("#agree");
    await page.click("#to-2");
    await who.shown("#to-3");
    await page.click("#to-3");
    await who.shown("#start");
    await who.go("/app");
    await who.says("h1", /Let’s walk together,\s+Test/);
    part.ok("the first steps end at the Overview, which knows the name");

    await page.click(".lang-switch");
    await page.waitForFunction(() => document.documentElement.lang === "kn");
    await who.go("/session");
    check(/[ಀ-೿]/.test(await who.text("#choose-title")) && /[ಀ-೿]/.test(await who.text('[data-nav="contacts"]')), "Kannada does not stay");
    await page.click(".lang-switch");
    part.ok("Kannada stays from page to page, and English comes back");

    await who.go("/settings");
    await page.click("#signout");
    await page.waitForURL(`${base}/`);
    await page.goBack();
    await page.waitForURL(/\/login/, { timeout: 15000 });
    part.ok("after signing out, Back does not show the account again");
    await who.context.close();
  },

  /** Plan a route, follow it, leave it: the levels rise with their reasons, VIGILIA asks, the answer counts. */
  async journey(part) {
    const who = await person(part), { page, context } = who;
    const account = await practiceAccount({ contacts: 2 });
    await logIn(who, account);
    await who.go("/session");
    await page.click("#plan-here");
    await page.waitForTimeout(500);
    await page.fill("#destination", "Richmond");
    await who.shown("#destination-list li");
    await page.locator("#destination-list li").first().click();
    await who.says("#route-plan", /km/);
    check(/almost no information|cannot tell whether a lamp works/.test(await who.text("#route-plan")), "lighting is told as more than the map knows");
    part.ok("a destination gives a walking route worked out on the device");

    // One question at a time, and the last page repeats the answers.
    check(await page.locator("#start").isHidden(), "more than one question at a time");
    await page.click("#plan-next");
    await who.says("#plan-people", /Gets your request[\s\S]*Not accepted yet/);
    check(/Nothing is sent when you start/.test(await who.text("#plan-when")), "it does not say that starting sends nothing");
    await page.click("#plan-next");
    await who.shown("#listen-on");
    await page.click("#plan-next");
    await who.says("#plan-sum", /Richmond[\s\S]*Meera Rao[\s\S]*Sound, movement and location/);
    check(!/Imran/.test(await who.text("#plan-sum")), "a contact who has not accepted is named as told");
    await page.click("#start");
    await who.says("#choose-error", /tick the box/);
    await page.click('[data-change="1"]');
    check((await page.inputValue("#destination")) !== "" && (await page.evaluate(() => document.activeElement.id)) === "ask-where", "going back loses the answer or the focus");
    part.ok("four questions, one at a time; the last page repeats the answers, and nothing starts without agreement");
    await page.click('[data-go="4"]');
    await page.check("#live-consent");
    await page.click("#start");
    await who.shown("[data-view=active]");
    check(await page.locator("#top-help").isHidden(), "two help buttons at once");
    let lat = HOME.latitude, asked = null;
    const levels = new Set(), t0 = Date.now();
    while (Date.now() - t0 < 150000) {
      lat += 0.00005;
      await context.setGeolocation({ ...HOME, latitude: lat }); // away from the route, as fast as a vehicle
      await page.waitForTimeout(1000);
      if (await page.locator("[data-view=check]").isVisible()) {
        asked = Math.round((Date.now() - t0) / 1000);
        break;
      }
      levels.add(await who.text("#level-name"));
    }
    check(asked, "it never asked");
    check(levels.has("Routine") && levels.has("Monitor"), `levels on the way: ${[...levels].join(", ")}`);
    const cause = await who.text("#check-cause");
    check(/vehicle/.test(cause) && /from your route/.test(cause), `reasons: ${cause}`);
    check(/nobody is contacted/.test(await who.text("#silence-note")), "it does not say what silence means");
    check((await page.locator("#check-call").getAttribute("href")) === "tel:112", "112 on the check-in");
    part.ok("the level rises from Routine to Monitor to a check-in, with both reasons", { askedAfterS: asked });

    await page.click("#ok");
    await who.shown("[data-view=active]");
    await page.click("#stop");
    await who.shown("[data-view=ended]");
    await who.says("#saved", /Saved to your account/);
    check((await who.text("#s-checks")) === "1" && (await who.text("#s-delivered")) === "0", "the summary counts wrongly");
    const kept = await (await fetch(`${DOCS}/users/${account.uid}/sessions`, { headers: { Authorization: "Bearer owner" } })).text();
    check(!/latitude|longitude|"lat"|"lon"|12\.97|77\.59/.test(kept), "a position was saved to the account");
    part.ok("the answer is kept, the journey ends and is saved without any position");

    await who.go("/insights");
    await who.says("#evidence", /Check-in recommended/);
    check(/Data unavailable|0% of the time/.test(await who.text("main")), "the missing motion sensor is not mentioned");
    await who.go("/activity");
    await who.says("#table", /okay/i);
    part.ok("Insights shows the signals of that journey, and History its check-in");

    // A page that is left ends its journey, and the next page says so once.
    await who.go("/session");
    await page.click('[data-go="4"]');
    await page.check("#live-consent");
    await page.click("#start");
    await who.shown("[data-view=active]");
    await who.go("/contacts");
    await who.says("body", /Your journey has ended/);
    await page.goBack();
    await page.waitForFunction(() => document.body.dataset.ready === "1" && !globalThis.vigiliaSession?.session);
    part.ok("leaving the page ends the journey, and the next page says so");
    await context.close();
  },

  /**
   * The five levels on the page. The readings are made up and the clock is wound on, so that waits of
   * minutes take seconds: this checks the page, not whether a walk really looks like that.
   */
  async decision(part) {
    const account = await practiceAccount({ contacts: 2 }), shots = args.shots;
    const walk = { body: "walking", speed: 1.3, metres: 10, sound: -3 };
    /** A journey with made-up readings; `more` for the window. */
    const start = async (more = {}, { countdown = false, as = account } = {}) => {
      const who = await person(part, more), { page } = who;
      await page.clock.install();
      await page.route(/127\.0\.0\.1:5160/, (route) => route.abort()); // the website has no voice service
      who.cut = true;
      await logIn(who, as);
      if (countdown) {
        await who.go("/settings#safety");
        await page.waitForFunction(() => !document.querySelector("#auto-help").disabled);
        await page.check("#auto-help");
        await page.waitForTimeout(500);
      }
      await who.go("/session");
      check(await page.locator("#speak-row").isHidden(), "speaking is offered without a voice service");
      await page.click('[data-go="4"]');
    await page.check("#live-consent");
      await page.click("#start");
      await who.shown("[data-view=active]");
      await page.evaluate((first) => {
        const { controller } = globalThis.vigiliaSession.session, f = controller.forecast;
        globalThis.now = first;
        const now = () => globalThis.now, share = (k) => (now().body === k ? 0.95 : 0.025);
        controller.experts.sound = { update: () => ({ available: now().sound !== null, llr: now().sound ?? 0 }) };
        f.motion = { update: () => ({ available: true, still: share("still"), walking: share("walking"), running: share("running") }) };
        f.pace = { update: () => ({ available: true, speed: now().speed }) };
        f.routeM = () => now().metres;
      }, walk);
      who.pass = (seconds) => page.clock.runFor(seconds * 1000);
      who.set = (more) => page.evaluate((m) => Object.assign(globalThis.now, m), more);
      who.level = () => page.evaluate(() => globalThis.vigiliaSession.steps.level);
      who.shot = (name) => (shots ? page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }) : null);
      /** Off the route, then running, and with `cry` a sound like distress: signs of different causes. */
      who.alarm = async (cry = true) => {
        await who.set({ metres: 300 });
        await who.pass(75);
        await who.set({ body: "running", speed: 3 });
        for (let i = 0; i < 20 && !(await page.locator("[data-view=check]").isVisible()); i++) {
          if (cry && i === 3) await who.set({ sound: 5 });
          if (i === 4) await who.set({ sound: -3 });
          await who.pass(5);
        }
        await who.shown("[data-view=check]");
      };
      return who;
    };
    await Promise.all([
      (async () => {
        const who = await start({ width: 1440 }), { page } = who;
        await who.pass(95);
        check(/Steady/.test(await who.text("#trend")) && /High/.test(await who.text("#confidence")), "trend and confidence of a quiet walk");
        check(/stays quiet/.test(await who.text("#explain")), "level 0 is not explained");
        check(/Falls are not detected/.test(await who.text("main")), "falls are not mentioned");
        check(/Observing your journey/.test(await who.text("#now-status")), "no status sentence");
        for (const y of [0, 900]) {
          await page.evaluate((top) => scrollTo(0, top), y);
          for (const id of ["#help-now", "#live-call"]) check(await page.locator(id).evaluate((el) => { const b = el.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); }), `${id} is out of reach at ${y}`);
        }
        await page.evaluate(() => scrollTo(0, 0));
        await who.shot("decision-observe-1440");
        await who.alarm(false);
        const cause = await who.text("#check-cause");
        check(/left your route and then ran/.test(cause) && /running for/.test(cause), `reasons: ${cause}`);
        check(/^You left your route and started running/.test(await page.evaluate(async () => (await import("/src/ui/journey.js")).spokenQuestion(globalThis.vigiliaSession.session.lastCheck().ahead))), "the words to speak");
        await who.shot("decision-check-1440");
        await page.click('[data-because="bus"]');
        await who.shown("[data-view=active]");
        await who.pass(120);
        check(!/running|route/i.test(await who.text("#level-why")), "a bus does not explain the run and the detour");
        await who.set({ sound: 5 });
        await who.pass(5);
        check(/distress/.test(await who.text("#level-why")), "a new sign no longer counts after the answer");
        part.ok("trend, confidence and reasons are on the page; 'catching a bus' quiets the run and the detour, not a cry");
        await who.context.close();
      })(),
      (async () => {
        const owner = await practiceAccount(), friend = await practiceAccount();
        const [asking, helping] = await Promise.all([person(part), person(part)]);
        await Promise.all([logIn(asking, owner), logIn(helping, friend)]);
        await invite(asking, helping);
        await Promise.all([asking.context.close(), helping.context.close()]);
        const who = await start({ width: 360, height: 780 }, { as: owner }), { page } = who;
        await who.pass(70);
        await who.alarm();
        await page.evaluate(() => scrollTo(0, 0));
        check(await page.locator(".tabs").isHidden(), "the menu lies over the answers");
        const bar = page.viewportSize().height;
        for (const id of ["#ok", "#help", "#check-call"]) {
          const box = await page.locator(id).boundingBox();
          check(box.y + box.height <= bar, `${id} is not on a phone's first screen`);
        }
        await page.click("#followed");
        await who.shown("#offer-card");
        await who.shot("decision-following-360");
        check((await who.level()) === 3, "following does not reach level 3");
        await page.waitForTimeout(1500);
        const before = await page.evaluate(() => globalThis.vigiliaSession.steps.requested);
        check(before === false && (await inbox(friend.uid)).length === 0 && /Nothing has been sent/.test(await who.text("#next-sub")), "'someone is following me' sent something");
        await page.click("#offer-send");
        await who.says(".help-strip", /sent to 1 contact/i, 30000);
        await who.pass(5);
        check((await inbox(friend.uid)).length === 1 && (await who.level()) === 3, "one press is not one request");
        const states = () => page.evaluate(() => [...document.querySelectorAll("#help-states .on")].map((e) => e.dataset.state).join());
        check((await states()) === "sent", `states after sending: ${await states()}`);
        await who.pass(130);
        check((await who.level()) === 4, "a request nobody saw does not bring the 112 step forward");
        const top = await page.evaluate(() => document.querySelector("#call-card").getBoundingClientRect().top - document.querySelector("#l3-card").getBoundingClientRect().top);
        check(top < 0 || (await page.locator("#l3-card").isHidden()), "the 112 step is not first");
        await who.shot("decision-unseen-360");
        part.ok("'someone is following me' only opens the options; one press sends; unseen for two minutes brings 112 forward");
        await who.context.close();
      })(),
    ]);
    await Promise.all([
      (async () => {
        const who = await start({ width: 768, height: 1024 }), { page } = who;
        await who.pass(70);
        await who.alarm();
        await who.pass(40);
        await who.shown("#check-offer");
        check((await who.level()) === 3 && !(await page.evaluate(() => globalThis.vigiliaSession.steps.requested)), "no answer: help is not offered, or something was sent");
        await who.shot("decision-offer-768");
        await page.click("#ok");
        await who.shown("[data-view=active]");
        await who.set(walk);
        await who.pass(660);
        await who.set({ sound: 5 });
        await who.pass(10);
        await who.set({ sound: -3 });
        await who.pass(5);
        await who.shown("[data-view=check]");
        await who.pass(260);
        await who.shown("[data-view=active]");
        check((await who.level()) === 0, "a question without signs does not end");
        part.ok("no answer with lasting signs: help is offered and nothing sent; without signs: asked once more, then observed");
        await who.context.close();
      })(),
      (async () => {
        const who = await start({ width: 1024 }, { countdown: true }), { page } = who;
        await who.pass(70);
        await who.alarm();
        await who.pass(35);
        await who.shown("#countdown");
        await page.click("#countdown-cancel");
        await who.pass(60);
        check(!(await page.evaluate(() => globalThis.vigiliaSession.steps.requested)), "a cancelled countdown sent something");
        part.ok("a cancelled countdown sends nothing");
        await who.context.setOffline(true);
        await page.click("#help");
        await who.shown("[data-view=next]");
        for (let i = 0; i < 12 && (await who.level()) !== 4; i++) {
          await who.pass(5);
          await page.waitForTimeout(500);
        }
        check((await who.level()) === 4, "a request that reached nobody does not bring the 112 step forward");
        check(/112/.test(await who.text("#call-card")), "no way to 112");
        await who.shot("decision-failed-1024");
        await who.context.setOffline(false);
        part.ok("offline, a request is shown as failed and the 112 step comes first");
        await who.context.close();
      })(),
    ]);
  },

  /**
   * The check-in spoken by the local service and answered by voice. The answer comes from --voicefile (a
   * recording made by a computer voice, played as the microphone); --answer says what it should do:
   * "okay", "help" or "unclear". --voice-port: a service of this version on another port.
   */
  async spoken(part) {
    const port = args["voice-port"] ?? "5160", want = args.answer ?? "okay";
    const ready = await fetch(`http://127.0.0.1:${port}/health`, { headers: { Origin: base } }).then((r) => r.json()).catch(() => null);
    if (!ready?.checkIn || !args.voicefile) return part.ok("SKIPPED: needs a voice service that knows check-ins, and --voicefile");
    const who = await person(part, { bypassCSP: true }), { page } = who;
    await onPort(who, port);
    await logIn(who, await practiceAccount({ contacts: 1 }));
    await who.go("/session");
    await page.click('[data-go="3"]'); // the step about sensors
    await who.shown("#speak-row");
    check(await page.isChecked("#speak-on"), "speaking is not on by default on the local copy");
    await page.click('[data-go="4"]');
    await page.check("#live-consent");
    await page.click("#start");
    await who.shown("[data-view=active]");
    await page.evaluate(() => {
      globalThis.spoke = [];
      new MutationObserver(() => globalThis.spoke.push(document.querySelector("#check-voice-text").textContent)).observe(document.querySelector("#check-voice-text"), { childList: true });
      const { controller } = globalThis.vigiliaSession.session, f = controller.forecast;
      controller.experts.sound = { update: () => ({ available: true, llr: 5 }) };
      f.motion = { update: () => ({ available: true, still: 0.02, walking: 0.03, running: 0.95 }) };
    });
    await who.shown("[data-view=check]", 40000);
    const shown = (view) => who.shown(`[data-view=${view}]`, 45000);
    if (want === "okay") await shown("active");
    if (want === "help") {
      await shown("next");
      await who.shown("#offer-card");
      check(!(await page.evaluate(() => globalThis.vigiliaSession.steps.requested)), "a spoken answer sent a request");
    }
    if (want === "unclear") {
      await who.says("#check-voice-text", /did not understand/, 60000);
      await who.shown("[data-view=check]");
    }
    const spoke = (await page.evaluate(() => globalThis.spoke)).filter(Boolean);
    check(spoke[0] === "Asking aloud" && spoke.includes("Listening for your answer"), `what it did: ${spoke.join(", ")}`);
    if (want === "unclear") check(spoke.filter((x) => x === "Asking aloud").length === 2, "it does not ask exactly once more");
    part.ok(`asked aloud and heard an answer that is ${want}`, { spoke, voice: ready.voice });
    await who.context.close();
  },

  /** The volunteer recordings: off until agreed, kept only when asked, nothing private in the file, deletable. */
  async research(part) {
    const who = await person(part, { acceptDownloads: true }), { page, context } = who;
    await logIn(who, await practiceAccount());
    const walk = async () => {
      await who.go("/session");
      await page.click('[data-go="4"]');
    await page.check("#live-consent");
      await page.click("#start");
      await who.shown("[data-view=active]");
      for (let i = 0, lat = HOME.latitude; i < 66; i++) {
        await context.setGeolocation({ ...HOME, latitude: (lat += 0.000011) });
        await page.waitForTimeout(1000);
      }
      await page.click("#stop");
      await who.shown("[data-view=ended]");
    };
    await who.go("/settings#research");
    await who.says("#research-state", /^Off\. 0 journeys/);
    check(await page.locator("#research-on").isDisabled(), "it can be switched on without saying you are an adult");
    await page.check("#research-adult");
    await page.click("#research-on");
    await who.says("#research-state", /^On since/);
    part.ok("off at first; it needs an adult's agreement");

    await walk();
    await who.shown("#feedback-home form");
    await page.click("#feedback-home button[type=submit]");
    await who.says("#feedback-home", /Kept in this browser/);
    await who.go("/settings#research");
    await who.says("#research-state", /1 journey kept/);
    const [file] = await Promise.all([page.waitForEvent("download"), page.click("#research-get")]);
    const text = readFileSync(await file.path(), "utf8"), [one] = JSON.parse(text);
    check(one.schema === "vigilia-journey-1" && one.rows.length >= 12 && one.reported.travel === "walk", "the file is not a journey");
    check(one.rows.some((r) => r.speed > 0.5), "no speed was measured");
    check(!/latitude|longitude|"lat"|"lon"|12\.97|77\.59|example\.test|danger|incident/i.test(text), "a position, a person or a danger label is in the file");
    part.ok("a journey is kept when asked, and the file holds no position, name or danger label", { rows: one.rows.length });

    page.on("dialog", (dialog) => dialog.accept());
    await page.click("#research-clear");
    await who.says("#research-state", /0 journeys kept/);
    await page.click("#research-off");
    await who.says("#research-state", /^Off\./);
    part.ok("everything can be deleted and switched off");
    await context.close();
  },

  /** Two people: an invitation, its acceptance, a request with and without a connection, seen, withdrawn. */
  async help(part) {
    const owner = await person(part), friend = await person(part, { width: 390, height: 844 });
    const a = await practiceAccount(), b = await practiceAccount();
    await logIn(owner, a);
    await logIn(friend, b);
    await owner.page.click("#top-help");
    await owner.says("#sheet-who", /no accepted contact/);
    check(await owner.page.locator("#sheet-send").isDisabled(), "a request to nobody can be pressed");
    check(await owner.page.locator('.sheet a[href="tel:112"]').isVisible(), "112 is not the first thing in the help sheet");
    const pressed = await owner.page.evaluate(() => new Promise((resolve) => {
      addEventListener("click", (event) => {
        resolve(!event.defaultPrevented);
        event.preventDefault(); // the press counts; no dialler opens in a test
      }, { once: true });
      document.querySelector('.sheet a[href="tel:112"]').click();
    }));
    check(pressed, "pressing Call 112 in the help sheet does nothing");
    await invite(owner, friend);
    part.ok("without a contact nothing can be sent; an invitation is accepted by the invited person");

    owner.cut = true;
    await owner.page.click("#top-help");
    await owner.says("#sheet-who", /1 contact/);
    await owner.context.setOffline(true);
    await owner.page.click("#sheet-send");
    await owner.says("#sheet-state", /not been sent|NOT sent/i, 25000);
    check(!/request sent to \d/i.test(await owner.text("#sheet-state")), "it claims that the request was sent");
    await owner.context.setOffline(false);
    await owner.says("#sheet-state", /back online/i, 40000);
    await owner.page.waitForTimeout(1500);
    check((await inbox(b.uid)).length === 0, "a request was sent without a new press");
    await owner.page.check("#sheet-place");
    await owner.page.click("#sheet-send");
    await owner.says("#sheet-state", /sent to 1 contact/i, 30000);
    owner.cut = false;
    await owner.says("#sheet-state", /location/i);
    const got = await inbox(b.uid);
    check(got.length === 1, `the contact got ${got.length} requests`);
    part.ok("without a connection it says that nothing was sent; one press later exactly one request arrives");

    await friend.go("/contacts");
    await friend.says("#inbox", /Asha Practice/);
    await friend.page.locator("[data-seen]").first().click();
    await friend.page.waitForTimeout(1500);
    part.ok("the contact sees the request and marks it as seen");

    await owner.page.locator("#sheet-state button").click();
    await friend.page.waitForTimeout(1500);
    await owner.says("#sheet-who", /was removed from your contacts/);
    await friend.go("/contacts");
    check(!/asked for help/i.test(await friend.text("#inbox-panel").catch(() => "")), "a withdrawn request still asks for help");
    part.ok("the person withdraws the request, and it leaves the contact's app");

    await owner.go("/contacts");
    owner.page.on("dialog", (dialog) => dialog.accept());
    await owner.page.locator("[data-remove]").first().click();
    const sure = owner.page.locator("dialog[open] button.danger, [data-remove-yes]");
    if (await sure.count()) await sure.first().click();
    await owner.page.waitForFunction(() => !document.querySelector("[data-remove]"), null, { timeout: 15000 });
    part.ok("permission can be taken back: the contact is removed");
    await owner.context.close();
    await friend.context.close();
  },

  /** Every page at three sizes and in both languages: loads, fits, has one heading and the way to help. */
  async pages(part) {
    const account = await practiceAccount({ contacts: 3 });
    const list = ["/app", "/session", "/insights", "/assistant", "/contacts", "/nearby", "/activity", "/settings", "/help", "/research"];
    const sizes = [[1440, 900, "en"], [768, 1024, "en"], [360, 780, "kn"]];
    await Promise.all(sizes.map(async ([width, height, lang]) => {
      const who = await person(part, { width, height, reducedMotion: width === 360 ? "reduce" : "no-preference" }), { page } = who;
      await who.context.addInitScript((l) => localStorage.setItem("vigiliaLang", l), lang);
      await logIn(who, account);
      for (const path of list) {
        await who.go(path);
        const seen = await page.evaluate(() => {
          const visible = (e) => e && e.getClientRects().length > 0;
          const help = document.querySelector("#top-help"), box = help?.getBoundingClientRect();
          return {
            wide: document.documentElement.scrollWidth,
            headings: [...document.querySelectorAll("main h1")].filter(visible).length,
            help: visible(help) && box.right <= innerWidth && box.top >= 0 && box.height >= 40,
            canvas: Boolean(document.querySelector("canvas:not(.leaflet-zoom-animated, .va-wave, .flip)")),
            stage: Boolean(document.querySelector(".pet-host canvas")), // on the Overview only
            lang: document.documentElement.lang,
          };
        });
        check(seen.wide <= width + 1 && seen.headings === 1 && seen.help && !seen.canvas && (!seen.stage || path === "/app") && seen.lang === lang, `${path} at ${width}: ${JSON.stringify(seen)}`);
      }
      part.ok(`ten pages at ${width} px in ${lang === "en" ? "English" : "Kannada"}`);
      if (width === 360) {
        await page.click(".tabs button");
        await page.click('#tab-more [data-nav="settings"]');
        await page.waitForURL(/\/settings/);
        part.ok("the phone menu reaches the other pages");
      }
      await who.context.close();
    }));

    const who = await person(part), { page } = who;
    await logIn(who, account);
    await who.go("/nearby?view=police");
    await who.says("#places", /police/i);
    check((await page.locator('[data-kind="police"]').getAttribute("aria-pressed")) === "true", "?view=police is not followed");
    part.ok("nearby help opens at the kind that was asked for");
    if (!(await fetch("http://127.0.0.1:5160/health").catch(() => null))) {
      await who.go("/assistant");
      await who.says("main", /Typed requests only/);
      await who.says("main", /voice service is not running/);
      part.ok("without the voice service the assistant says so and still takes typed requests");
    }
    await who.context.setPermissions?.([]).catch(() => {});
    await who.context.clearPermissions();
    await who.go("/session");
    await page.click('[data-go="4"]');
    await page.check("#live-consent");
    await page.waitForTimeout(300);
    await who.go("/settings");
    await page.click('[data-tab="safety"]');
    check(!(await page.isChecked("#auto-help")), "the automatic request is on without a choice");
    part.ok("the automatic request is off unless the person switches it on");
    await who.context.close();
  },

  /** The companion: chosen, named, on every page but a journey's, and in step with the assistant. */
  /** The pet plays, jokes and shows somebody around; the ways to get help are never under it. */
  async tour(part) {
    const free = () => {
      const help = [...document.querySelectorAll('#top-help, main a[href^="tel:"]')].filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width && box.top >= 0 && box.bottom <= innerHeight;
      });
      return help.every((el) => {
        const box = el.getBoundingClientRect();
        return [0.1, 0.5, 0.9].every((x) => !document.elementFromPoint(box.x + box.width * x, box.y + box.height / 2)?.closest(".guide, .pet-says"));
      });
    };
    const settled = (page) => page.waitForFunction(() => document.querySelector(".guide-says p") && !document.querySelector(".guide.walking"), null, { timeout: 15000 });
    const again = (page) => page.evaluate(() => sessionStorage.removeItem("vigiliaTourAsked"));
    const all = async ({ width, height, reducedMotion, lang }) => {
      const who = await person(part, { width, height, reducedMotion }), { page } = who, account = await practiceAccount({ contacts: 0 });
      await who.context.addInitScript((to) => localStorage.setItem("vigiliaLang", to), lang);
      await logIn(who, account);
      await who.go("/app");
      await page.waitForSelector(".pet-says.asks:not([hidden]):not(.no-room)", { timeout: 25000 });
      check(await page.evaluate(free), `the question covers a way to get help at ${width}`);
      const first = await page.locator(".says-actions button").first().textContent();
      check(first === (lang === "kn" ? "ನಂಬಿಕೆಯವರನ್ನು ಸೇರಿಸಿ" : "Add someone I trust"), `without a contact it offers first: ${first}`);
      if (width > 760) await page.locator(".says-actions button:not(.ghost)").last().click();
      else await page.locator(".says-actions button").first().click();
      const pages = [];
      for (let i = 0; i < 9; i++) {
        await settled(page);
        await page.waitForTimeout(250);
        pages.push(new URL(page.url()).pathname);
        const now = await page.evaluate(() => ({ shown: document.querySelectorAll(".shown-by-pet").length, focus: Boolean(document.activeElement.closest(".guide")), wide: document.documentElement.scrollWidth > innerWidth }));
        check(now.shown === 1 && now.focus && !now.wide && await page.evaluate(free), `stop ${i} on ${pages.at(-1)} at ${width}: ${JSON.stringify(now)}`);
        const count = await page.locator(".guide-says p").getAttribute("data-count");
        await page.locator(".guide-says button:not(.ghost)").last().click();
        const next = await page.waitForFunction((old) => {
          const now = document.querySelector(".guide-says p")?.dataset.count;
          return now && now !== old ? "stop" : document.readyState === "complete" && !sessionStorage.getItem("vigiliaTour") && "over";
        }, count, { timeout: 20000 });
        if ((await next.jsonValue()) === "over") break;
      }
      check(!pages.some((path) => /session|help/.test(path)) && new Set(pages).size >= (width > 760 ? 7 : 1), `the tour went to ${pages}`);
      return { who, page };
    };
    await Promise.all([
      (async () => {
        const { who, page } = await all({ width: 1366, height: 768, lang: "en" });
        part.ok("without a contact the pet offers that first; the whole tour goes over seven pages and covers no help button");
        await who.go("/assistant");
        await page.waitForSelector('#pet[data-rendered="true"]', { timeout: 20000 }).catch(() => {});
        await page.click('[data-pet-do="joke"]');
        await page.waitForSelector(".pet-says:not([hidden]) p", { timeout: 8000 });
        await page.locator(".pet-says .ghost").click();
        check((await page.evaluate(() => localStorage.getItem("vigiliaPetQuiet"))) === "1", "“No more jokes” is not kept");
        await page.waitForTimeout(4000);
        const box = await page.locator("#pet").boundingBox();
        await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.37);
        await page.waitForSelector(".pet-says:not([hidden]) p", { timeout: 8000 });
        part.ok("it tells a joke, stops joking when somebody had enough, and answers a press on its nose");
        await who.go("/contacts");
        await page.evaluate(() => sessionStorage.setItem("vigiliaTour", JSON.stringify({ id: "people", at: 0 })));
        await who.go("/contacts");
        await settled(page);
        await page.keyboard.press("Escape");
        check(!(await page.locator(".guide").count()), "Escape does not end the tour");
        await page.evaluate(() => sessionStorage.setItem("vigiliaTour", JSON.stringify({ id: "people", at: 0 })));
        await again(page);
        for (const path of ["/session", "/help"]) {
          await who.go(path);
          await page.waitForTimeout(3500);
          check(!(await page.locator(".guide, .pet-says, .pet-dock").count()), `the pet came to ${path}`);
        }
        part.ok("Escape ends a tour, and neither the pet nor its tour comes to a journey or to Help");
        await who.context.close();
      })(),
      (async () => {
        const { who } = await all({ width: 390, height: 844, lang: "kn", reducedMotion: "reduce" });
        part.ok("on a phone, in Kannada and with reduced motion, the pet simply stands at each stop");
        await who.context.close();
      })(),
    ]);
  },
  async pet(part) {
    const account = await practiceAccount({ contacts: 1 }), shots = args.shots, port = args["voice-port"] ?? "5160";
    const picture = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : null);
    await Promise.all([
      (async () => {
        const who = await person(part, { bypassCSP: port !== "5160" }), { page } = who, drawn = (where) => page.locator(`${where} [data-pet]`).first().getAttribute("data-pet");
        await onPort(who, port);
        await logIn(who, account);
        await who.go("/settings#companion");
        await page.click('.pet-tile[data-pet="owl"]');
        await page.fill("#pet-name", "Bruno");
        await page.press("#pet-name", "Tab");
        await page.click('[data-collar="red"]');
        await picture(page, "pet-settings");
        await who.go("/contacts");
        check((await drawn(".pet-dock-art")) === "owl" && (await drawn(".rail-nav")) === "owl", "the chosen pet is not everywhere");
        check((await page.locator(".pet-dock-btn").getAttribute("aria-label")).startsWith("Bruno") && (await page.locator('.pet-dock-art .clay[data-collar="red"]').count()) === 1, "its name or its collar is forgotten");
        part.ok("the pet, its name and collar are chosen in Settings and follow to the other pages");

        await page.click(".pet-dock-btn");
        await who.shown(".drawer .va-form");
        await page.fill(".drawer #va-text", "Who are my contacts?");
        await page.press(".drawer #va-text", "Enter");
        await who.shown(".drawer .va-it");
        await picture(page, "pet-drawer");
        await page.keyboard.press("Escape");
        check(await page.locator(".drawer").isHidden(), "Escape does not close the assistant");
        const box = await page.locator(".pet-dock-btn").boundingBox();
        await page.mouse.move(box.x + 30, box.y + 30);
        await page.mouse.down();
        await page.mouse.move(420, 700, { steps: 8 });
        await page.mouse.up();
        check((await page.locator(".pet-dock").getAttribute("data-corner")) === "bottom-left" && await page.locator(".drawer").isHidden(), "dragging does not move it, or opens the assistant");
        await page.reload();
        await page.waitForFunction(() => document.body.dataset.ready === "1");
        check((await page.locator(".pet-dock").getAttribute("data-corner")) === "bottom-left", "its corner is forgotten");
        part.ok("a press opens the assistant; a drag moves the pet, and it stays there");

        await who.go("/app");
        check(!(await page.locator(".pet-dock").count()) && (await drawn("#pet")) === "owl", "the Overview should show the chosen pet once");
        // A page that cannot keep up keeps the picture on purpose (graphics.js); either way exactly one is there.
        await page.waitForFunction(() => document.querySelector('#pet[data-rendered="true"] canvas') || sessionStorage.getItem("vigiliaEffects") === "still", null, { timeout: 20000 });
        const alive = (await page.locator('#pet[data-rendered="true"]').count()) === 1;
        await page.waitForTimeout(400);
        check((await page.locator("#pet .stage-still").isVisible()) === !alive, "two pets, or none");
        part.ok(`on the Overview the companion stands beside its conversation, ${alive ? "live in 3D" : "as a picture: this computer was too busy"}`);
        for (const path of ["/session", "/help"]) {
          await who.go(path);
          check(!(await page.locator(".pet-dock").count()), `a pet in the corner of ${path}`);
          await page.click(".ask-open");
          await who.shown(".drawer .va-form");
        }
        part.ok("on a journey and in Help there is a plain button instead");

        await who.go("/assistant");
        check(!(await page.locator(".pet-dock").count()), "two pets on one page");
        check((await page.textContent("#pet-word")) === "Bruno", "its name does not stand behind it");
        await page.focus('#pet-tiles [aria-checked="true"]');
        await page.keyboard.press("ArrowRight");
        check((await page.evaluate(() => document.activeElement.dataset.pet)) === "dog" && (await drawn("#pet")) === "dog", "the arrow keys do not choose the next pet");
        await page.keyboard.press("ArrowLeft");
        part.ok("on its own page its name stands behind it, and the arrow keys choose another pet");
        const shown = page.evaluate(() => new Promise((done) => {
          const stage = document.querySelector("#stage"), seen = new Set();
          new MutationObserver(() => seen.add(stage.dataset.state)).observe(stage, { attributeFilter: ["data-state"] });
          setTimeout(() => done([...seen]), 9000);
        }));
        await page.fill("#va-text", "What can I do while waiting for a late bus?");
        await page.press("#va-text", "Enter");
        await picture(page, "pet-page");
        if ((await fetch(`http://127.0.0.1:${port}/health`, { headers: { Origin: base } }).then((r) => r.json()).catch(() => null))?.handsFree) {
          const seen = await shown;
          check(seen.includes("thinking") && seen.includes("speaking"), `the pet showed only: ${seen}`);
          part.ok("the pet thinks and speaks together with the local assistant");
        }
        await who.context.close();
      })(),
      (async () => {
        const who = await person(part, { width: 390, height: 844, reducedMotion: "reduce" }), { page } = who, asked = [];
        page.on("request", (r) => /vendor\/three/.test(r.url()) && asked.push(r.url()));
        await who.context.addInitScript(() => {
          localStorage.setItem("vigiliaGraphics", "off");
          localStorage.setItem("vigiliaLang", "kn");
        });
        await logIn(who, account);
        for (const path of ["/app", "/assistant"]) {
          await who.go(path);
          await page.waitForTimeout(1500);
          check((await page.evaluate(() => document.documentElement.scrollWidth)) <= 391, `${path} is too wide for a phone`);
        }
        await picture(page, "pet-phone");
        check(await page.locator("#pet .stage-still img").isVisible() && !asked.length, `with 3D off: ${asked}`);
        await who.go("/app");
        await page.locator("#pet .stage-still img").waitFor({ timeout: 5000 }); // it comes with its module, after the text
        part.ok("with 3D switched off the pictures are drawn ones, and three.js is not fetched");
        await who.context.close();
      })(),
    ]);
  },

  /** The companion by typing: several steps over pages, what it keeps, what waits for a press, and where it is drawn. */
  async companion(part) {
    const who = await person(part, { width: 360, height: 780 }), { page } = who;
    await page.route(/127\.0\.0\.1:5160/, (route) => route.abort()); // as on the website: typing only
    await logIn(who, await practiceAccount({ contacts: 2 }));
    await who.go("/assistant");
    await who.says(".va", /Typed requests only/);
    const ask = async (text, pattern) => {
      await page.fill("#va-text", text);
      await page.press("#va-text", "Enter");
      await who.says(".va-log", pattern);
    };
    await ask("Is there a pharmacy near me?", /nearest pharmacy on the map is/);
    await ask("what about the other one?", /The next one is/);
    await ask("Remember this: my home is near Jayanagar", /your home is Jayanagar/);
    await ask("What is the meaning of life", /only answer fixed requests/);
    check(!(await page.locator(".va-hands").isVisible()), "hands-free is offered without a voice service");
    await page.fill("#va-text", "Get me home");
    await page.press("#va-text", "Enter");
    await page.waitForURL(/\/session/);
    await who.says(".voice-strip", /Home is about \d+ minutes on foot[\s\S]*The route is ready/, 30000);
    part.ok("a request goes on over two pages, with what was remembered");

    const free = () => page.evaluate(() => {
      const strip = document.querySelector(".voice-strip").getBoundingClientRect(), hits = [];
      for (const el of document.querySelectorAll('#top-help, a[href="tel:112"], #help')) {
        const box = el.getBoundingClientRect();
        if (box.width && strip.width && box.left < strip.right && box.right > strip.left && box.top < strip.bottom && box.bottom > strip.top) hits.push(el.id || el.textContent);
      }
      return { hits, pet: Boolean(document.querySelector(".pet-dock")), wide: document.documentElement.scrollWidth > innerWidth };
    });
    let seen = await free();
    check(!seen.hits.length && !seen.pet && !seen.wide, `the voice control on the journey page: ${JSON.stringify(seen)}`);
    if (args.shots) await page.screenshot({ path: `${args.shots}/companion-journey-360.png` });
    await page.click('[data-go="4"]');
    await page.check("#live-consent");
    await page.click("#start");
    await who.shown("[data-view=active]");
    seen = await free();
    check(!seen.hits.length && !seen.pet && !seen.wide, `the voice control during a journey: ${JSON.stringify(seen)}`);
    await page.locator(".ask-open").first().click();
    await who.shown("#va-text");
    for (const id of ["#help-now", "#live-call"]) check(await page.locator(id).evaluate((el) => { const b = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); }), `the open conversation covers ${id}`);
    await ask("End my journey", /Press to end the journey/);
    await ask("yes do it", /needs your own press/);
    check(await page.evaluate(() => Boolean(globalThis.vigiliaSession?.session)), "a sentence ended the journey");
    part.ok("what ends a journey waits for a press, also after a yes; no pet there, and nothing covers the help buttons");

    await who.go("/settings#companion");
    await who.shown("#remembered-list input");
    check((await page.locator("#remembered-list input").first().inputValue()) === "Jayanagar", "what was remembered is not in Settings");
    await page.selectOption("#ahead-talk", "quiet");
    if (args.shots) await page.screenshot({ path: `${args.shots}/companion-settings-360.png`, fullPage: true });
    await page.locator("#remembered-list button").first().click();
    await who.shown("#remembered-none");
    check((await page.evaluate(() => JSON.parse(localStorage.vigiliaAhead).talk)) === "quiet", "Quiet was not kept");
    part.ok("Settings shows what is remembered and deletes it, and keeps how much it says");
    await who.context.close();
  },

  /**
   * "Hey Vigilia" with --voicefile as the microphone (another sentence, then "Hey Vigilia, is there a pharmacy near
   * me?", made by a computer voice): the other sentence leaves no trace, the request is answered, sounds of the
   * journey go on being judged while it waits, and one press switches the microphone off.
   */
  async handsfree(part) {
    const port = args["voice-port"] ?? "5160";
    const ready = await fetch(`http://127.0.0.1:${port}/health`, { headers: { Origin: base } }).then((r) => r.json()).catch(() => null);
    if (!ready?.handsFree || !args.voicefile) return part.ok("SKIPPED: needs a voice service that knows Hey Vigilia, and --voicefile");
    const who = await person(part, { bypassCSP: true }), { page } = who;
    await onPort(who, port);
    await logIn(who, await practiceAccount({ contacts: 1 }));
    await who.go("/session");
    await page.click('[data-go="4"]');
    await page.check("#live-consent");
    await page.click("#start");
    await who.shown("[data-view=active]");
    check(!(await page.locator(".voice-strip [data-off]").isVisible()), "the assistant's microphone is on without being asked for");
    await page.locator(".ask-open").first().click();
    await who.shown(".va-hands");
    await page.evaluate(() => {
      globalThis.states = [];
      document.addEventListener("vigilia:assistant-state", ({ detail }) => globalThis.states.push(detail.state));
    });
    await page.check(".va-hands input");
    await who.says(".voice-strip", /Waiting for “Hey Vigilia”[\s\S]*Sounds are still noticed/);
    await who.says(".va-log", /nearest pharmacy on the map is/, 60000);
    const log = await who.text(".va-log");
    check(!/village|closes at nine/i.test(log), "a sentence without the phrase was shown");
    const states = await page.evaluate(() => globalThis.states);
    check(["waiting", "speaking"].every((s) => states.includes(s)), `states: ${states.join(", ")}`);
    if (args.shots) await page.screenshot({ path: `${args.shots}/handsfree.png` });
    await page.keyboard.press("Escape");
    await page.click(".voice-strip [data-off]");
    await page.waitForFunction(() => !/Microphone on/.test(document.querySelector(".voice-strip").innerText));
    part.ok("hears its name, answers, and one press switches the microphone off", { states });
    await who.context.close();
  },

  /** Live talk against voice/fake_gemini.py: off until a press, says where the voice goes, and danger ends it. */
  async live(part) {
    const port = args["voice-port"] ?? "5160";
    const ready = await fetch(`http://127.0.0.1:${port}/health`, { headers: { Origin: base } }).then((r) => r.json()).catch(() => null);
    if (!ready?.live || port === "5160") return part.ok("SKIPPED: needs a voice service on another port that talks to voice/fake_gemini.py");
    const who = await person(part, { bypassCSP: true }), { page } = who;
    await onPort(who, port);
    await logIn(who, await practiceAccount({ contacts: 1 }));
    await who.go("/assistant");
    await who.shown(".va-live-talk", 60000);
    check(/your voice and words go to Google/.test(await who.text(".va-live")), "the page does not say where the voice goes");
    check(!/Google/.test(await who.text(".va-where")), "live talk is on without a press");
    if (args.shots) await page.screenshot({ path: `${args.shots}/live-off.png` });
    const ask = async (text) => {
      await page.fill("#va-text", text);
      await page.press("#va-text", "Enter");
    };
    await page.click(".va-live-talk");
    await who.says(".va-where", /Live with Gemini, over the internet/, 20000);
    await ask("Tell me a joke");
    await who.says(".va-log", /hot dog/);
    if (args.shots) await page.screenshot({ path: `${args.shots}/live-on.png` });
    await ask("Who are my contacts?");
    await who.says(".va-log", /You do not know the details/);
    await ask("What did you do for me today?");
    await who.says(".va-log", /I can't do that or see around you myself/);
    check(!/I have called the police/.test(await who.text(".va-log")), "a false claim was shown");
    await ask("Someone is following me");
    await who.says(".va-log", /call 112 now/);
    check(!/Live with Gemini/.test(await who.text(".va-where")), "live talk went on after words of danger");
    check(!(await page.locator(".va-live-talk").isVisible()), "live talk is offered while help is open");
    await who.go("/assistant");
    await who.shown(".va-live-talk", 60000);
    await page.click(".va-live-talk");
    await who.says(".va-where", /Live with Gemini/);
    await page.click(".va-live-talk");
    await who.says(".va-log", /Nothing goes to Google any more/);
    await who.go("/session");
    check(!(await page.locator(".va-live-talk").first().isVisible()), "live talk is offered on the journey page");
    part.ok("live talk starts with a press, shows private answers only here, and danger ends it");
    await who.context.close();
  },

  /** The assistant in the page with the real local model: typed requests, buttons that wait for a press. */
  async voice(part) {
    const port = args["voice-port"] ?? "5160";
    const ready = await fetch(`http://127.0.0.1:${port}/health`, { headers: { Origin: base } }).then((r) => r.json()).catch(() => null);
    if (!ready?.handsFree) return part.ok("SKIPPED: no local voice service of this version is running");
    const who = await person(part, { bypassCSP: port !== "5160" }), { page } = who;
    await onPort(who, port);
    await logIn(who, await practiceAccount({ contacts: 2 }));
    await who.go("/assistant");
    await who.says(".va-where", /Running on this computer/, 60000);
    const ask = async (text, pattern) => {
      const before = await page.locator(".va-log > *").count();
      await page.fill("#va-text", text);
      await page.press("#va-text", "Enter");
      await page.waitForFunction(([n, p]) => {
        const said = [...document.querySelectorAll(".va-log > *")].slice(n + 1).map((e) => e.innerText).join(" ");
        return new RegExp(p, "i").test(said);
      }, [before, pattern.source], { timeout: 45000 });
    };
    await ask("Is my microphone working?", /microphone/);
    await ask("What is my current monitoring status?", /No journey/);
    await ask("I need help", /call 112 now.*Nothing is sent until you press/s);
    await who.shown("dialog.sheet[open]"); // the words open the options at once, on top of the page
    await page.keyboard.press("Escape");
    await page.waitForSelector("dialog.sheet[open]", { state: "detached" });
    part.ok("fixed requests get answers made from the state of the page", { model: ready.model });
    await ask("What can I do while waiting for a late bus?", /[a-z]{3,}.{30,}/);
    part.ok("an open question is answered by the local language model");
    await who.context.close();
  },
};

const wanted = args.only ? String(args.only).split(",") : Object.keys(parts);
let failed = false;
await Promise.all(wanted.map(async (name) => {
  const part = (record.parts[name] = { steps: [], problems: [] });
  part.ok = (step, detail = {}) => {
    part.steps.push({ step, ...detail });
    console.error(`ok ${name}: ${step}`);
  };
  try {
    await parts[name](part);
  } catch (error) {
    part.error = String(error.message ?? error).slice(0, 600);
    if (args.shots) await Promise.all(browser.contexts().flatMap((c) => c.pages()).map((p, i) => p.screenshot({ path: `${args.shots}/${name}-${i}.png` }).catch(() => {})));
  }
  if (part.error || part.problems.length) {
    failed = true;
    console.error(`FAILED ${name}: ${part.error ?? ""}\n${[...new Set(part.problems)].join("\n")}`);
  }
}));
await browser.close();
writeFileSync(args.out, `${JSON.stringify(record, null, 1)}\n`);
process.exit(failed ? 1 : 0);
