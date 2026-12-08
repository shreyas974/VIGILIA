// End-to-end run of the session page in a real browser (software plan W6): headless Chrome with a
// fake microphone playing a WAV file, an emulated position moving along a remembered route, and
// the page driven through the Chrome DevTools Protocol (Node's built-in WebSocket; no packages).
//
//   node web/e2e/session.e2e.mjs --base http://127.0.0.1:8010 --wav clip.wav --seconds 75 \
//     --out result.json [--chrome google-chrome] [--sos]
//
// It records what the page showed every second and what it measured: frames scored, compute per
// frame, monitoring share, the levels and actions. It exits non-zero if the page failed to run.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, value, i, all) => {
    if (value.startsWith("--")) pairs.push([value.slice(2), all[i + 1]?.startsWith("--") || all[i + 1] === undefined ? true : all[i + 1]]);
    return pairs;
  }, []),
);
const base = args.base ?? "http://127.0.0.1:8010";
const seconds = Number(args.seconds ?? 75);
const chrome = args.chrome ?? process.env.CHROME ?? "google-chrome";
if (!args.wav || !args.out) {
  console.error("usage: --wav file.wav --out result.json [--base url] [--seconds n] [--sos]");
  process.exit(2);
}

// A straight 600 m route heading north from a point in Bengaluru; the walker follows it at about
// 1.4 m/s (the place forecast covers San Francisco only, so the place term stays neutral).
const START = [12.9716, 77.5946];
const METRE_LAT = 1 / 111195;
const corridor = { id: "e2e", name: "E2E route", createdAt: new Date().toISOString(), points: [] };
for (let m = 0; m <= 600; m += 20) corridor.points.push([START[0] + m * METRE_LAT, START[1]]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function launch() {
  const profile = mkdtempSync(join(tmpdir(), "vigilia-e2e-"));
  const child = spawn(chrome, [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-audio-capture=${args.wav}%noloop`,
    "--autoplay-policy=no-user-gesture-required",
    "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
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
    this.socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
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

  send(method, params = {}, sessionId, timeoutMs = 15000) {
    const id = this.next++;
    this.socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error(`${method} got no answer in ${timeoutMs} ms`));
      }, timeoutMs);
      this.waiting.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
    });
  }
}

let browser = null;

async function main() {
  const { child, url, profile } = await launch();
  browser = child;
  const cdp = new Cdp(url);
  await cdp.open;
  const origin = new URL(base).origin;
  await cdp.send("Browser.grantPermissions", { origin, permissions: ["audioCapture", "geolocation", "sensors"] });
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params) => cdp.send(method, params, sessionId);
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await page("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const position = (metres) => page("Emulation.setGeolocationOverride", { latitude: START[0] + metres * METRE_LAT, longitude: START[1], accuracy: 10 });
  await page("Runtime.enable");
  await position(0);

  await page("Page.navigate", { url: `${base}/app` });
  for (let i = 0; i < 50 && (await evaluate("document.readyState").catch(() => "")) !== "complete"; i++) await sleep(100);
  await evaluate(`localStorage.setItem("vigilia-corridors", ${JSON.stringify(JSON.stringify([corridor]))}); location.reload(); true`);
  await sleep(1500);
  for (let i = 0; i < 50 && (await evaluate("document.readyState").catch(() => "")) !== "complete"; i++) await sleep(100);
  await evaluate(`(() => {
    const f = document.querySelector("#setup-form");
    f.sound.checked = true; f.location.checked = true; f.motion.checked = false;
    f.corridor.value = "e2e";
    f.requestSubmit();
    return true;
  })()`);

  const samples = [];
  const started = Date.now();
  let sosSent = false;
  while ((Date.now() - started) / 1000 < seconds) {
    const t = (Date.now() - started) / 1000;
    await position(Math.min(1.4 * t, 600));
    const state = await evaluate(`(() => ({
      live: !document.querySelector("#live").hidden,
      setupError: document.querySelector("#setup-error").hidden ? null : document.querySelector("#setup-error").textContent,
      level: document.querySelector("#level")?.dataset.level ?? null,
      label: document.querySelector("#level .label")?.textContent,
      experts: [...document.querySelectorAll("#experts li")].map((li) => li.innerText.replace(/\\n/g, ": ")),
      checkShown: !document.querySelector("#check").hidden,
    }))()`);
    samples.push({ t: Math.round(t * 10) / 10, ...state });
    if (state.setupError) break;
    if (state.checkShown) await evaluate(`document.querySelector("#ok").click(); true`);
    if (args.sos && !sosSent && t > seconds - 15) {
      await evaluate(`document.querySelector("#sos").click(); true`);
      sosSent = true;
    }
    await sleep(1000);
  }
  console.error(`session loop done after ${samples.length} samples; collecting`);
  const measured = await evaluate(`(() => {
    const page = globalThis.vigiliaSession;
    const log = [...document.querySelectorAll("#log li")].map((li) => li.innerText).reverse();
    const sound = page.experts?.sound;
    return {
      log,
      sampleRate: sound?.context?.sampleRate ?? null,
      frames: sound?.frames ?? [],
      computeMs: sound?.computeMs ?? [],
      monitoringShare: page.controller?.monitoringShare() ?? null,
      stepMs: page.controller?.stepMs ?? [],
      decisions: (page.controller?.decisions ?? []).map((d) => ({
        timeS: Math.round(d.timeS * 100) / 100,
        level: d.level,
        reason: d.reason,
        actions: d.actions.map((a) => a.kind),
        experts: Object.fromEntries(Object.entries(d.update.experts).map(([k, v]) => [k, v.available ? Math.round(v.llr * 1000) / 1000 : null])),
      })),
      threshold: sound?.threshold ?? null,
    };
  })()`);
  await evaluate(`document.querySelector("#end").click(); true`);
  await sleep(1500);
  const summary = await evaluate(`(() => {
    const facts = {};
    const items = [...document.querySelectorAll("#facts dt")];
    for (const dt of items) facts[dt.textContent] = dt.nextElementSibling.textContent;
    return { shown: !document.querySelector("#summary").hidden, facts };
  })()`);
  const version = await cdp.send("Browser.getVersion");
  const result = { browser: version.product, userAgent: version.userAgent, base, wav: args.wav, seconds, samples, ...measured, summary };
  writeFileSync(args.out, JSON.stringify(result, null, 1) + "\n");
  await new Promise((resolve) => {
    child.once("exit", resolve);
    child.kill();
  });
  await sleep(1000); // Chrome's helper processes leave the profile after the browser exits
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch (error) {
    console.error(`could not remove the temporary profile ${profile}: ${error.message}`);
  }
  const ok = samples.some((s) => s.live) && summary.shown;
  if (!ok) {
    console.error("the session did not run", JSON.stringify(samples.at(-1)));
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  browser?.kill("SIGKILL");
  process.exit(1);
});
