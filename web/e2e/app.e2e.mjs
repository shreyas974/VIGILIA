// The whole app in headless Chrome on the Firebase emulators (demo-vigilia): the landing page and the
// log-in wall in front of sessions, then sign up, verify the email (through the Auth emulator's
// test endpoint), get ready, check the Kannada switch, run a live session on Chrome's fake microphone
// and a set position, save it, then check Activity and Nearby help, that many pages in a row all
// connect, and what people see after leaving a walk and after signing out. Console errors and
// Content-Security-Policy violations fail the run.
//
//   node web/e2e/app.e2e.mjs --base http://127.0.0.1:5050 --out result.json [--chrome google-chrome]
//
// Driven through the Chrome DevTools Protocol with Node's built-in WebSocket (no packages).

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultChrome } from "./chrome.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, value, i, all) => {
    if (value.startsWith("--")) pairs.push([value.slice(2), all[i + 1]?.startsWith("--") || all[i + 1] === undefined ? true : all[i + 1]]);
    return pairs;
  }, []),
);
const base = args.base ?? "http://127.0.0.1:5050";
const chrome = args.chrome ?? defaultChrome();
const AUTH = "http://127.0.0.1:9099/emulator/v1/projects/demo-vigilia";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
if (!args.out) {
  console.error("usage: --out result.json [--base url]");
  process.exit(2);
}

async function launch() {
  const profile = mkdtempSync(join(tmpdir(), "vigilia-app-e2e-"));
  const child = spawn(chrome, ["--headless=new", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--window-size=1280,1000", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const url = await new Promise((resolve, reject) => {
    let text = "";
    const timer = setTimeout(() => reject(new Error("Chrome did not start")), 20000);
    child.stderr.on("data", (chunk) => {
      text += chunk;
      const found = text.match(/DevTools listening on (ws:\/\/\S+)/);
      if (found) {
        clearTimeout(timer);
        resolve(found[1]);
      }
    });
    child.on("exit", (code) => reject(new Error(`Chrome exited (${code})`)));
  });
  return { child, url, profile };
}

class Cdp {
  constructor(url) {
    this.socket = new WebSocket(url);
    this.next = 1;
    this.waiting = new Map();
    this.listeners = [];
    this.socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.method) for (const listener of this.listeners) listener(message);
      const pending = this.waiting.get(message.id);
      if (!pending) return;
      this.waiting.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    };
    this.open = new Promise((resolve, reject) => {
      this.socket.onopen = resolve;
      this.socket.onerror = () => reject(new Error("could not connect to Chrome"));
    });
  }

  send(method, params = {}, sessionId, timeoutMs = 20000) {
    const id = this.next++;
    this.socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error(`${method} got no answer`));
      }, timeoutMs);
      this.waiting.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
    });
  }
}

let browser = null;
const record = { steps: [], problems: [] };
const step = (name, detail = {}) => {
  record.steps.push({ name, ...detail });
  console.error(`ok: ${name}`);
};

async function main() {
  const { child, url, profile } = await launch();
  browser = child;
  const cdp = new Cdp(url);
  await cdp.open;
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params) => cdp.send(method, params, sessionId);
  const noSignal = /ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|Could not reach Cloud Firestore backend|google\.com\/images\/cleardot\.gif/;
  let signalCut = false; // one step cuts it on purpose; at any other time these are faults
  cdp.listeners.push((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") record.problems.push(`exception: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
    if (signalCut && noSignal.test(JSON.stringify(m.params))) return;
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") record.problems.push(`console: ${m.params.args.map((a) => a.value ?? a.description).join(" ")}`);
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error" && !/favicon\.ico/.test(m.params.entry.url ?? "")) record.problems.push(`log: ${m.params.entry.text} ${m.params.entry.url ?? ""}`);
  });
  await page("Page.enable");
  await page("Runtime.enable");
  await page("Log.enable");
  if (args.voice || args["voice-startup"]) await page("Page.addScriptToEvaluateOnNewDocument", {source:`(() => {
    class TestRecognition {
      get processLocally() { return this.local === true; }
      set processLocally(value) { this.local=value; }
      static async available(options) { return options.processLocally ? "available" : "unavailable"; }
      start() { if(!this.processLocally) throw new Error("voice tried cloud recognition"); window.testRecognizer=this; window.recStarts=(window.recStarts??0)+1; }
      abort() { if(window.testRecognizer===this) window.testRecognizer=null; }
    }
    window.SpeechRecognition=TestRecognition;
    const OriginalAudio=window.Audio;
    window.Audio=function(...args) { const clip=new OriginalAudio(...args); window.testSpokenClip=clip;return clip; };
    if(window.speechSynthesis) window.speechSynthesis.getVoices=()=>[];
  })()`});

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await page("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const go = async (path, waitFor) => {
    await page("Page.navigate", { url: `${base}${path}` });
    for (let i = 0; i < 180; i++) {
      await sleep(150);
      const ready = await evaluate(`document.readyState !== "loading" && ${waitFor ?? "true"}`).catch(() => false);
      if (ready) return;
    }
    throw new Error(`${path} did not become ready (${waitFor})`);
  };
  const until = async (condition, seconds, what) => {
    for (let i = 0; i < seconds * 4; i++) {
      if (await evaluate(condition).catch(() => false)) return;
      await sleep(250);
    }
    throw new Error(`timed out waiting for ${what}`);
  };

  // Landing
  await go("/", `document.querySelectorAll("#research-table tr").length === 9`);
  step("landing shows the research table");

  // this Chrome draws with the processor, where "auto" keeps the still picture: ask for the lowest level once
  if (await evaluate(`!!document.querySelector(".scene canvas")`)) throw new Error("the 3D scene started on a computer without a graphics card");
  await evaluate(`localStorage.setItem("vigiliaGraphics", "low"); true`);
  await go("/", `document.querySelectorAll("#research-table tr").length === 9`);
  await until(`!!document.querySelector(".scene.is-live canvas")`, 60, "the real WebGL harbour to render");
  await evaluate(`document.querySelector('[data-street-step="check"]').click(); true`);
  if (!await evaluate(`document.querySelector('[data-street-step="check"]').getAttribute("aria-pressed") === "true" && /How are you doing/.test(document.querySelector("#street-status").textContent)`)) throw new Error("the practice walk did not show the check-in");
  if (args.screenshot) {
    await page("Emulation.setDeviceMetricsOverride", { width: 1280, height: 950, deviceScaleFactor: 1, mobile: false });
    const capture = await page("Page.captureScreenshot", {format: "png", captureBeyondViewport: false});
    writeFileSync(args.screenshot, Buffer.from(capture.data, "base64"));
    await page("Emulation.clearDeviceMetricsOverride", {});
  }
  await evaluate(`localStorage.removeItem("vigiliaGraphics"); true`);
  step("the WebGL harbour rendered and its check-in step responded");

  await page("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await go("/", `!!document.querySelector("#guide-title")`);
  const still = await evaluate(`(async () => {
    const scene = document.querySelector(".scene"), name = (getComputedStyle(scene, "::before").backgroundImage + getComputedStyle(scene).backgroundImage).match(/arrive-[a-z]+-tall[.]webp/)?.[0];
    const call = document.querySelector("#hero-actions .street-emergency"), box = call.getBoundingClientRect();
    return { wide: document.documentElement.scrollWidth, canvas: !!scene.querySelector("canvas"), picture: name && (await createImageBitmap(await (await fetch("/img/harbour/" + name)).blob())).width, call: call.getAttribute("href"), seen: box.top > 0 && box.bottom < innerHeight };
  })()`);
  if (still.wide > 361 || still.canvas || !still.picture || still.call !== "tel:112" || !still.seen) throw new Error(`the still picture on a phone failed: ${JSON.stringify(still)}`);
  await evaluate(`document.querySelector(".lang-switch").click(); document.querySelector('[data-street-step="arrive"]').click(); true`);
  if (!await evaluate(`document.documentElement.lang === "kn" && /[ಀ-೿]/.test(document.querySelector("#street-status").textContent) && /ಮಾತಾಡಿ/.test(document.querySelector("#try-guide").textContent) && document.documentElement.scrollWidth <= 361`)) throw new Error("Kannada mobile walk practice failed");
  await evaluate(`document.querySelector(".lang-switch").click(); true`);
  await page("Emulation.clearDeviceMetricsOverride", {});
  await page("Emulation.setEmulatedMedia", { features: [] });
  await go("/", `document.querySelectorAll("#research-table tr").length === 9`);
  step("the still picture, the emergency link and the Kannada controls work on a 360 px reduced-motion screen");

  if (args["voice-startup"]) {
    await cdp.send("Browser.grantPermissions", { origin:base, permissions:["audioCapture"] });
    await go("/?entry=first", `location.search==="?entry=first" && !!document.querySelector("[data-auto]")`);
    if (await evaluate(`!!window.recStarts || document.querySelector("[data-auto]").getAttribute("aria-pressed") !== "false"`)) throw new Error("first visit tried listening");
    async function toggleAuto() {
      await until(`!!document.querySelector("[data-auto]") && !document.querySelector("[data-talk]").disabled`,7,"on-device voice to be ready");
      const position=await evaluate(`(() => { const el=document.querySelector("[data-auto]"); el.scrollIntoView({block:"center",behavior:"instant"});const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
      for(const type of ["mousePressed","mouseReleased"]) await page("Input.dispatchMouseEvent",{type,...position,button:"left",clickCount:1});

    }
    await toggleAuto();
    await until(`window.recStarts===1 && document.querySelector("[data-auto]").getAttribute("aria-pressed")==="true"`,7,"explicit opt-in to auto voice");
    await go("/?entry=return", `location.search==="?entry=return" && !!document.querySelector("[data-auto]")`);
    await until(`window.recStarts===1 && document.querySelector("[data-talk]").getAttribute("aria-pressed")==="true"`,10,"one opt-in startup turn");
    await evaluate(`window.testRecognizer.onresult({results:[[{transcript:"walk"}]]}); true`);
    await until(`!window.testRecognizer && window.recStarts===1`,5,"the startup turn to finish");
    await toggleAuto();
    await until(`document.querySelector("[data-auto]").getAttribute("aria-pressed")==="false"`,5,"revoking automatic voice");
    await go("/?entry=off", `location.search==="?entry=off" && !!document.querySelector("[data-auto]")`);
    if (await evaluate(`!!window.recStarts || document.querySelector("[data-auto]").getAttribute("aria-pressed") !== "false"`)) throw new Error("mic started after turning automatic voice off");
    step("voice is first; startup listens once after opt-in and stays silent after opt-out");
  }

  // Signed out: the landing page offers an account, and a session needs one
  const startHref = await evaluate(`document.querySelector("#hero-start").getAttribute("href")`);
  if (startHref !== "/signup") throw new Error(`the hero button goes to ${startHref}, not sign-up`);
  if (await evaluate(`/demo/i.test(document.body.innerText)`)) throw new Error("the landing page still mentions a demo");
  await go("/session", `location.pathname === "/login"`);
  step("the landing page offers an account, and a signed-out visitor is sent to log in from /session");

  // Sign up
  const email = process.env.VIGILIA_PREVIEW_EMAIL ?? `e2e.${Date.now()}@example.test`;
  if (!/^[-.a-z0-9]+@example\.test$/.test(email)) throw new Error("Use a synthetic example.test account for the emulator.");
  await go("/signup", `!!document.querySelector("#form")`);
  await evaluate(`(() => { const f = document.querySelector("#form"); f.name.value = "Test Walker"; f.email.value = "${email}"; f.password.value = "emulator-only-1234"; f.confirm.value = "emulator-only-1234"; f.understand.checked = true; f.requestSubmit(); return true; })()`);
  await until(`location.pathname === "/verify"`, 15, "the verify page");
  step("sign-up leads to check your inbox");

  // Verify through the emulator's test endpoint, as clicking the emailed link would
  const codes = await fetch(`${AUTH}/oobCodes`).then((r) => r.json());
  const link = codes.oobCodes.filter((c) => c.email === email && c.requestType === "VERIFY_EMAIL").at(-1)?.oobLink;
  if (!link) throw new Error("no verification email was sent");
  await fetch(link);
  await until(`location.pathname === "/setup"`, 20, "the setup page after verifying");
  step("verifying the email leads to setup");

  // Setup
  await until(`document.body.dataset.ready === "1"`, 15, "setup to load");
  await sleep(300);
  await evaluate(`document.querySelector("#agree").click(); document.querySelector("#to-2").click(); true`);
  await until(`!document.querySelector('[data-panel="2"]').hidden`, 10, "the permissions step");
  await evaluate(`document.querySelector("#to-3").click(); true`);
  step("setup: privacy agreed, permissions explained");

  // Kannada: the switch translates the page, including text the scripts add, and switches back
  await go("/session", `document.body.dataset.ready === "1"`);
  await evaluate(`document.querySelector(".lang-switch").click(); true`);
  await go("/session", `document.body.dataset.ready === "1" && document.documentElement.lang === "kn"`);
  const kn = await evaluate(`({ nav: document.querySelector('[data-nav="sessions"] span')?.textContent, title: document.querySelector("#choose-title").textContent, tab: document.title })`);
  if (kn.nav !== "ಸೆಷನ್‌ಗಳು" || kn.title !== "ಲೈವ್ ಸೆಷನ್ ಆರಂಭಿಸಿ" || !kn.tab.startsWith("ಸೆಷನ್")) throw new Error(`Kannada did not apply: ${JSON.stringify(kn)}`);
  await evaluate(`document.querySelector(".lang-switch").click(); true`);
  if ((await evaluate(`document.querySelector("#choose-title").textContent`)) !== "Start a live session") throw new Error("switching back to English failed");
  step("the Kannada interface translates the page and its scripts' text, and switches back", kn);

  const speak = async (selector, phrase) => {
    try {
      await until(`!document.querySelector(${JSON.stringify(selector)})?.disabled && !!document.querySelector(${JSON.stringify(selector)})`,10,"Talk to be ready");
    } catch (e) {
      console.error(await evaluate(`({path:location.pathname,status:document.querySelector('[data-status-text]')?.textContent, browser:SpeechRecognition?.name, assistant:document.querySelector(".assistant")?.hidden, lang:document.documentElement.lang, live:document.querySelector("#live-voice")?.innerText})`));
      throw e;
    }
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
    await until(`!!window.testRecognizer && window.testRecognizer.processLocally`,5,"the on-device recognizer");
    const healthy = await evaluate(`(() => { const s=window.vigiliaSession?.session; return !s || !!(s.sound.voicePaused && !s.sound.media.getAudioTracks()[0].enabled); })()`);
    if (!healthy) throw new Error("walk audio and voice were active at the same time");
    await evaluate(`window.testRecognizer.onresult({ results:[[{transcript:${JSON.stringify(phrase)}}]] }); true`);
  };
  const openGuide = async () => {
    await until(`!!document.querySelector(".assistant-launch")`,10,"the voice guide");
    await evaluate(`if(document.querySelector(".assistant").hidden) document.querySelector(".assistant-launch").click(); true`);
  };
  if (args.voice) {
    await go("/app", `location.pathname === "/app" && document.body.dataset.ready === "1"`);
    if(args["voice-startup"]) await until(`!!document.querySelector(".walk-home .assistant-inline:not([hidden])")`,12,"the companion to be open by default after sign-in");
    await openGuide();
    await evaluate(`document.querySelector(".assistant [data-speak]").click(); true`);
    await until(`window.testSpokenClip?.currentSrc.includes("/audio/guide/guide.intro.mp3") && window.testSpokenClip.currentTime>0`,10,"the bundled audio to play");
    step("English read-aloud plays locally without a system voice");
    await speak(".assistant [data-talk]","show hospitals");
    await until(`location.pathname === "/nearby" && document.querySelectorAll("#places li").length === 6`,20,"voice to open hospitals");
    await openGuide();
    await speak(".assistant [data-talk]","show police stations");
    await until(`document.querySelector('[data-kind=police]').getAttribute("aria-pressed") === "true"`,10,"the spoken police filter");
    await openGuide();
    await speak(".assistant [data-talk]","switch to dark mode");
    await until(`document.documentElement.dataset.theme === "dark"`,8,"the spoken dark mode");
    await speak(".assistant [data-talk]","switch to light mode");
    await speak(".assistant [data-talk]","check on me in five minutes");
    await until(`document.querySelector('[data-minutes="5"]')?.getAttribute("aria-pressed") === "true"`,7,"the spoken timer plan");
    await speak(".assistant [data-talk]","open it");
    await until(`location.pathname === "/session" && document.querySelector("#walk-companion-options select")?.value === "5"`,20,"spoken confirmation to open the plan");
    step("local voice opens Nearby Help, switches filters and theme, and opens a prefilled walk");
  }

  // A live session: the frozen sound expert on Chrome's fake microphone, and a GPS position
  await cdp.send("Browser.grantPermissions", { origin: base, permissions: ["geolocation", "audioCapture"] });
  await page("Emulation.setGeolocationOverride", { latitude: 13.0657, longitude: 77.4425, accuracy: 15 });
  await go("/session?checkin=5", `!!document.querySelector("#walk-companion-options select")`);
  if (await evaluate(`!!vigiliaSession.session || document.querySelector("#live-consent").checked || document.querySelector("#walk-companion-options select").value !== "5"`)) throw new Error("plan did not prefill, or prefill started a walk");
  step("the companion prefills a walk plan without granting permissions or starting it");
  await evaluate(`document.querySelector("#live-consent").click(); document.querySelector("#start").click(); true`);
  await until(`!document.querySelector('[data-view="active"]').hidden || !document.querySelector('[data-view="check"]').hidden`, 40, "the live session to start");
  await until(`globalThis.vigiliaSession.session.controller.decisions.filter((d) => d.update.experts.sound?.available).length >= 2`, 60, "the sound expert to listen");
  const live = await evaluate(`({ decisions: vigiliaSession.session.controller.decisions.length, position: !!vigiliaSession.session.lastFix, progress: document.querySelector("#route-progress").textContent })`);
  if (!live.position) throw new Error("the live session has no position");
  await until(`document.querySelector("#walk-companion-live").dataset.phase === "waiting"`, 12, "the timed companion to start");
  await evaluate(`(() => { window._clock = Date.now; Date.now = () => window._clock() + 301000; return true; })()`);
  await until(`document.querySelector("#walk-companion-live").dataset.phase === "due"`, 12, "the timed check-in");
  if (args.voice) {
    await speak("#live-voice [data-live-talk]","i'm okay");
    await evaluate(`Date.now=window._clock; true`);
    console.error("voice response:", await evaluate(`({voice:document.querySelector("#live-voice [role=status]")?.textContent,timer:document.querySelector(".walk-status")?.textContent,phase:document.querySelector("#walk-companion-live")?.dataset.phase,view:document.querySelector("main [data-view]:not([hidden])")?.dataset.view,hidden:document.hidden})`));
    await until(`!vigiliaSession.session.sound.voicePaused && vigiliaSession.session.sound.media.getAudioTracks()[0].enabled`,8,"sound sensing to resume");
  } else await evaluate(`document.querySelector("[data-companion-ok]").click(); Date.now = window._clock; true`);
  await until(`document.querySelector("#walk-companion-live").dataset.phase === "waiting" && document.querySelector(".walk-status").textContent.startsWith("Check in again")`, 12, "the companion to rearm");
  const safety = await evaluate(`({ help: vigiliaSession.session.events.filter((e) => ["reply_help","alert","sos","location_approved","dialler_opened"].includes(e.kind)).length, call: document.querySelector("#walk-companion-live a").getAttribute("href") })`);
  if (safety.help || safety.call !== "tel:112") throw new Error("the timed reminder acted without the user's choice");
  if (args.voice) {
    await speak("#live-voice [data-live-talk]","i need help");
    await until(`!document.querySelector("[data-live-help]").hidden`,5,"the local help choices");
    if (await evaluate(`vigiliaSession.session.events.some(e=>["reply_help","sos","dialler_opened","location_approved"].includes(e.kind))`)) throw new Error("voice help triggered an external action");
    await speak("#live-voice [data-live-talk]","confirm end walk");
    if (await evaluate(`vigiliaSession.session.controller.ended`)) throw new Error("an unprompted confirmation ended the walk");
    await speak("#live-voice [data-live-talk]","end my walk");
    await speak("#live-voice [data-live-talk]","confirm end walk");
    step("live voice acknowledges check-ins, shows help without sending, and confirms ending");
  } else await evaluate(`document.querySelector("[data-companion-arrive]").click(); true`);
  step("timed check-in appeared and repeated; arrival ended the walk, without a help request");
  await until(`/Saved to your account/.test(document.querySelector("#saved").textContent)`, 20, "the live session to be saved");
  step("a live session listens through the microphone, follows the position and saves", live);

  // Help without a signal: never "sent" before it is, nothing sent by itself, one request once pressed.
  const documents = "http://127.0.0.1:8080/v1/projects/demo-vigilia/databases/(default)/documents";
  const asOwner = { Authorization: "Bearer owner", "Content-Type": "application/json" };
  const uid = await evaluate(`import("/src/firebase.js").then((m) => m.auth.currentUser.uid)`);
  const friend = `friend-of-${uid}`;
  const when = { timestampValue: new Date().toISOString() };
  for (const [path, fields] of [
    [`users/${uid}/contacts/c00`, { name: { stringValue: "Friend" }, status: { stringValue: "accepted" }, contactUid: { stringValue: friend }, invitedAt: when, acceptedAt: when }],
    [`users/${friend}/guarding/${uid}`, { ownerName: { stringValue: "E2E" }, contactId: { stringValue: "c00" }, since: when }],
  ]) {
    const seeded = await fetch(`${documents}/${path}`, { method: "PATCH", headers: asOwner, body: JSON.stringify({ fields }) });
    if (!seeded.ok) throw new Error(`could not add the test contact: ${seeded.status}`);
  }
  const received = async () => ((await (await fetch(`${documents}/users/${friend}/inbox`, { headers: asOwner })).json()).documents ?? []).length;
  const strip = `(() => { const s = document.querySelector(".help-strip"); const seen = s && s.getClientRects().length > 0; return { text: seen ? s.innerText.replace(/\\s+/g, " ") : "", call: seen && !!s.querySelector('a[href="tel:112"]'), buttons: seen ? [...s.querySelectorAll("button:not([hidden])")].map((b) => b.textContent.trim()) : [] }; })()`;
  const says = (pattern, seconds, what) => until(`${pattern}.test(${strip}.text)`, seconds, what);
  const signal = (on) => page("Network.emulateNetworkConditions", { offline: !on, latency: 0, downloadThroughput: on ? -1 : 0, uploadThroughput: on ? -1 : 0 });
  const press = (label) => evaluate(`[...document.querySelectorAll(".help-strip button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click(); true`);
  await page("Network.enable");
  await go("/session", `document.body.dataset.ready === "1"`);
  await evaluate(`document.querySelector("#live-consent").click(); document.querySelector("#start").click(); true`);
  await until(`!document.querySelector('[data-view="active"]').hidden`, 40, "a second live session to start");
  signalCut = true;
  await signal(false);
  await evaluate(`document.querySelector("#help-now").click(); true`);
  await says(/has not been sent yet|was NOT sent/, 1, "the page to say at once that nothing was sent");
  if (!(await evaluate(strip)).call) throw new Error("no 112 link beside the unsent help request");
  const claim = await evaluate(`[...document.querySelectorAll("main *")].find((e) => !e.children.length && e.getClientRects().length && /alert recorded|sent to \\d/i.test(e.textContent))?.textContent ?? ""`);
  if (claim) throw new Error(`it claims that help was sent: ${claim}`);
  await says(/was NOT sent/, 20, "the failed help request");
  await evaluate(`document.querySelector("#resume").click(); true`);
  if (!(await evaluate(strip)).buttons.includes("Try again")) throw new Error("the unsent help request is not shown on the session's own view");
  await signal(true);
  await says(/You are back online\. Your help request was NOT sent/, 30, "the offer to send it");
  await sleep(1500);
  if (await received()) throw new Error("a help request was sent without a press");
  await press("Send it now");
  await says(/Help request sent to 1 contact in their VIGILIA app/, 15, "the help request to be sent");
  if ((await received()) !== 1) throw new Error("the contact did not get exactly one help request");
  await press("Share my location");
  if (await evaluate(`document.querySelector("#l3-card").getClientRects().length === 0`)) throw new Error("the location offer did not open");
  await evaluate(`vigiliaSession.finish(); true`);
  await until(`/Saved to your account/.test(document.querySelector("#saved").textContent)`, 20, "the second session to be saved");
  signalCut = false;
  step("without a signal a help request is never called sent, is not sent by itself, and reaches the contact once pressed");

  // Activity
  await go("/activity", `document.querySelectorAll("#table tbody tr").length > 0 && !document.querySelector('#table [aria-busy="true"]')`);
  const rows = await evaluate(`[...document.querySelectorAll("#table tbody tr")].map((r) => r.innerText.replace(/\\s+/g, " "))`);
  if (rows.some((r) => /could not/i.test(r))) throw new Error(`activity failed to load: ${rows.join(" | ")}`);
  if (!rows.some((r) => /Help requested .*Sent to your contacts/.test(r))) throw new Error(`activity does not say that help was sent: ${rows.join(" | ")}`);
  step("activity lists the help request and that it was sent", { rows: rows.length });

  // Nearby help (real OpenStreetMap places around the sample point)
  await go("/nearby", `document.querySelectorAll("#places li").length === 6`);
  const first = await evaluate(`document.querySelector("#places li").innerText.split("\\n")[0]`);
  step("nearby help lists six hospitals", { nearest: first });

  if (args.dashboards) {
    const dashboards = {
      "/app": ["home", ".walk-home"],
      "/session": ["sessions", ".walk-setup-grid"],
      "/contacts": ["contacts", ".contact-board"],
      "/activity": ["activity", ".workspace-records"],
      "/nearby": ["nearby", ".nearby-toolbar"],
      "/settings": ["settings", ".preferences-layout"],
      "/help": ["help", ".help-layout"],
      "/research": ["research", "#results"],
    };
    for (const [path, [id, unique]] of Object.entries(dashboards)) {
      await page("Emulation.clearDeviceMetricsOverride", {});
      await go(path, `document.body.dataset.ready === "1" && document.body.dataset.workspace === "${id}"`);
      for (const [width, locale] of [[1280,"en"],[390,"en"],[360,"kn"]]) {
        // Resize a loaded route, then toggle the same app's language. Keep desktop device
        // identity so changing a CSS breakpoint does not reinitialize auth/network state.
        await page("Emulation.setDeviceMetricsOverride", { width, height: 930, deviceScaleFactor: 1, mobile: false });
        if (await evaluate(`document.documentElement.lang`) !== locale) {
          await evaluate(`document.querySelector(".lang-switch").click(); true`);
        }
        const info = await evaluate(`(() => {
          const visible = (e)=>!!e && e.getClientRects().length>0;
          const headings=[...document.querySelectorAll('main h1')].filter(visible);
          const active = document.querySelector('.workspace-rail [aria-current="page"]');
          const emergency = document.querySelector('.workspace-emergency');
          return { heading:headings[0]?.textContent, active:active?.dataset.nav, wide:document.documentElement.scrollWidth,
            call:visible(emergency)&&emergency.getAttribute("href")==="tel:112", unique:visible(document.querySelector(${JSON.stringify(unique)})),
            lang:document.documentElement.lang };
        })()`);
        if (!info.heading || info.active !== id || info.wide > width + 1 || !info.call || !info.unique || info.lang !== locale) throw new Error(`dashboard layout ${path} at ${width}/${locale}: ${JSON.stringify(info)}`);
      }
      console.error(`ok: ${path} checked at 1280, 390 and 360 px`);
    }
    const companionMenus = await evaluate(`[...document.querySelectorAll(".workspace-rail .companion-nav, .workspace-menu .companion-nav")].map(a=>({href:a.getAttribute("href"),name:a.textContent.trim()}))`);
    if (companionMenus.length!==2 || companionMenus.some(a=>a.href!=="/companion" || !a.name)) throw new Error("AI Companion was not available in both feature menus");
    step("the AI Companion appears in the desktop sidebar and mobile menu");
    step("all eight dashboards render at desktop and phone widths in English and Kannada");
    // An invalid synthetic invitation uses the shared design without accepting or declining anything.
    await go("/invite?code=invalid-dashboard-preview", `document.body.dataset.ready === "1" && document.body.dataset.workspace === "invite"`);
    await until(`document.querySelector("#choices").hidden && document.querySelector("#title").textContent !== "Checking your invitation…"`, 7, "the invitation to be checked");
    await go("/research", `document.body.dataset.ready === "1" && document.body.dataset.workspace === "research"`);
    // Phone navigation: the primary tabs plus the menu provide access to every page.
    await evaluate(`document.querySelector(".workspace-menu summary").click(); true`);
    await until(`document.querySelector(".workspace-menu").open && document.querySelector(".workspace-menu [data-nav=settings]").getClientRects().length > 0`, 5, "the phone menu");
    await evaluate(`document.querySelector(".workspace-menu [data-nav=settings]").click(); true`);
    await until(`location.pathname === "/settings" && document.body.dataset.ready === "1"`, 12, "phone navigation to settings");
    await evaluate(`document.querySelector('[data-tab="privacy"]').click(); true`);
    await until(`!document.querySelector('[data-panel="privacy"]').hidden`, 5, "the privacy tab");
    await evaluate(`document.querySelector(".lang-switch").click(); true`);
    await page("Emulation.setDeviceMetricsOverride", { width: 1280, height: 930, deviceScaleFactor: 1, mobile: false });
    await go("/app", `document.body.dataset.ready === "1" && !!document.querySelector(".walk-home [data-open-guide]")`);
    if (typeof args.dashboards === "string") {
      const capture=await page("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});
      writeFileSync(args.dashboards,Buffer.from(capture.data,"base64"));
    }
    await until(`!document.querySelector(".rail-guide button").disabled`, 7, "the shared guide");
    await evaluate(`document.querySelector(".rail-guide button").click(); true`);
    await until(`!document.querySelector(".assistant").hidden`, 5, "the guide drawer");
    await evaluate(`document.querySelector(".assistant [data-close]").click(); true`);
    await until(`document.querySelector(".assistant").hidden`, 5, "the guide to close");
    step("the phone menu, Settings tab, and desktop guide work");
  }

  // Pages that were left stay in the browser's memory: they must not hold on to the few connections
  // it allows, or a page a little later waits for one and reports that there is no connection.
  for (const path of ["/app", "/contacts", "/activity", "/nearby", "/settings", "/help", "/research", "/companion", "/contacts", "/app"]) {
    await go(path, `document.body.dataset.ready === "1"`);
    await until(`import("/src/connection.js").then((m) => m.connection.state === "online")`, 4, `${path} to hear from the backend`);
  }
  step("ten pages in a row each connect to the backend at once");

  // Back must not show a page as it was left: a walk that only seems to listen, or a signed-out person's page.
  const signOutReady = `!!document.querySelector("#signout")?.onclick`;
  const back = () => evaluate(`history.back(); true`).catch(() => {});
  await go("/session", `document.body.dataset.ready === "1"`);
  await evaluate(`document.querySelector("#live-consent").click(); document.querySelector("#start").click(); true`);
  await until(`!document.querySelector('[data-view="active"]').hidden || !document.querySelector('[data-view="check"]').hidden`, 40, "a third live session to start");
  await go("/settings", signOutReady);
  await until(`document.querySelector(".status-stack").innerText.includes("Your live session has ended")`, 5, "the next page to say that the walk is over");
  await back();
  await until(`location.pathname === "/session" && document.body.dataset.ready === "1" && !vigiliaSession.session && !document.querySelector('[data-view="choose"]').hidden`, 10, "Back to show that the walk is over");
  if (await evaluate(`document.body.innerText.includes("Your live session has ended")`)) throw new Error("the end of the walk was told twice");
  await go("/settings", signOutReady);
  await evaluate(`document.querySelector("#signout").click(); true`);
  await until(`location.pathname === "/"`, 10, "signing out");
  await back();
  await until(`location.pathname === "/login"`, 10, "Back after signing out to ask for the login");
  step("a walk ends when its page is left, and the next page says so; Back never brings back an old page");

  const version = await cdp.send("Browser.getVersion");
  record.browser = version.product;
  writeFileSync(args.out, JSON.stringify(record, null, 1) + "\n");
  await new Promise((resolve) => {
    child.once("exit", resolve);
    child.kill();
  });
  await sleep(500);
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch {
    /* Chrome's helpers may still hold the profile; it is in the system temp folder */
  }
  if (record.problems.length) {
    console.error(record.problems.join("\n"));
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  writeFileSync(args.out, JSON.stringify({ ...record, error: String(error) }, null, 1) + "\n");
  browser?.kill("SIGKILL");
  process.exit(1);
});
