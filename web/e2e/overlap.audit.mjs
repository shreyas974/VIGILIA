// Layout audit in headless Chrome on the emulators (demo-vigilia): every page at five widths, in
// English and Kannada, listing elements that overlap each other, text cut off by its box, and
// pages that scroll sideways. Signs up an emulator-only account to reach the signed-in pages.
//
//   firebase --project demo-vigilia emulators:exec --only auth,firestore,hosting \
//     "node web/e2e/overlap.audit.mjs --out overlaps.json"

import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultChrome } from "./chrome.mjs";
import { emulatorPorts } from "../src/firebase-config.js";

const args = Object.fromEntries(process.argv.slice(2).reduce((p, v, i, a) => (v.startsWith("--") ? [...p, [v.slice(2), a[i + 1]]] : p), []));
const base = args.base ?? "http://127.0.0.1:5050";
const AUTH = `http://127.0.0.1:${emulatorPorts(new URL(base).port).auth}/emulator/v1/projects/demo-vigilia`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WIDTHS = args.widths ? args.widths.split(",").map(Number) : [360, 768, 1024, 1280, 1440];
const LANGS = args.langs ? args.langs.split(",") : ["en", "kn"];
const PUBLIC = ["/", "/login", "/signup", "/reset", "/404"];
const ONLY = args.pages ? args.pages.split(",") : null;
const SIGNED_IN = ["/app", "/session", "/insights", "/assistant", "/contacts", "/activity", "/nearby", "/settings", "/research", "/help", "/setup", "/invite"];

const profile = mkdtempSync(join(tmpdir(), "vigilia-overlap-"));
const chrome = spawn(args.chrome ?? defaultChrome(),["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const wsUrl = await new Promise((resolve, reject) => {
  let text = "";
  const timer = setTimeout(() => reject(new Error("Chrome did not start")), 20000);
  chrome.stderr.on("data", (c) => {
    text += c;
    const m = text.match(/DevTools listening on (ws:\/\/\S+)/);
    if (m) {
      clearTimeout(timer);
      resolve(m[1]);
    }
  });
});
const socket = new WebSocket(wsUrl);
await new Promise((r) => (socket.onopen = r));
let nextId = 1;
const waiting = new Map();
socket.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  const w = waiting.get(m.id);
  if (!w) return;
  waiting.delete(m.id);
  m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result);
};
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    setTimeout(() => waiting.has(id) && (waiting.delete(id), reject(new Error(`${method} timed out`))), 30000);
  });
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const page = (m, p) => send(m, p, sessionId);
const evaluate = async (expression) => {
  const { result, exceptionDetails } = await page("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
};
const go = async (path) => {
  await page("Page.navigate", { url: `${base}${path}` });
  for (let i = 0; i < 100; i++) {
    await sleep(150);
    if (await evaluate(`document.readyState === "complete"`).catch(() => false)) break;
  }
  await sleep(1800); // scripts, the staggered entrance and translation settle
};

// Runs in the page: what overlaps, what is cut off, what spills sideways.
const AUDIT = `(() => {
  const vw = innerWidth;
  const name = (el) => {
    const id = el.id ? "#" + el.id : "";
    const cls = typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\\s+/).slice(0, 2).join(".") : "";
    const text = (el.innerText || el.getAttribute("aria-label") || el.alt || "").trim().replace(/\\s+/g, " ").slice(0, 28);
    return el.tagName.toLowerCase() + id + cls + (text ? ' "' + text + '"' : "");
  };
  const visible = (el) => {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    for (let p = el; p; p = p.parentElement) {
      if (p.hidden || p.getAttribute("aria-hidden") === "true" && p !== el && !p.matches("button, a")) return false;
      const ps = getComputedStyle(p);
      if (ps.display === "none" || ps.visibility === "hidden" || Number(ps.opacity) < 0.05) return false;
    }
    return true;
  };
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim());
  const candidates = [...document.querySelectorAll("body *")].filter((el) => {
    if (el.closest("svg, .leaflet-container, canvas, .map-gate, .bg, .backdrop, [data-decor], .table-wrap")) return false;
    if (el.closest("details:not([open])") && el.tagName !== "SUMMARY" && !el.closest("summary")) return false;
    if (!visible(el)) return false;
    return ownText(el) || el.matches("button, a, input, select, textarea, img, label, summary") || el.matches(".chip, .tag, .badge, .avatar");
  });
  // Only what can be seen of an element: a list that scrolls in its own box lies over nothing below it.
  const rect = (el) => {
    const { left: l, top: t, right: r, bottom: b } = el.getBoundingClientRect();
    const seen = { l, t, r, b };
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(p), box = p.getBoundingClientRect();
      if (overflowX !== "visible") { seen.l = Math.max(seen.l, box.left); seen.r = Math.min(seen.r, box.right); }
      if (overflowY !== "visible") { seen.t = Math.max(seen.t, box.top); seen.b = Math.min(seen.b, box.bottom); }
    }
    return { l: seen.l + scrollX, t: seen.t + scrollY, r: seen.r + scrollX, b: seen.b + scrollY };
  };
  const rects = candidates.map(rect);
  const pairs = [];
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      // Sentences that follow each other in one paragraph: their boxes meet where a line wraps, their words do not.
      if (candidates[i].parentElement === candidates[j].parentElement && [candidates[i], candidates[j]].every((el) => getComputedStyle(el).display === "inline")) continue;
      const a = candidates[i], b = candidates[j];
      if (a.contains(b) || b.contains(a)) continue;
      if (a.matches(".pet-dock-collapse") && b.closest(".pet-dock-btn")) continue; // sits on the pet's corner on purpose
      const x = Math.min(rects[i].r, rects[j].r) - Math.max(rects[i].l, rects[j].l);
      const y = Math.min(rects[i].b, rects[j].b) - Math.max(rects[i].t, rects[j].t);
      if (x < 3 || y < 3) continue;
      const fa = getComputedStyle(a).position, fb = getComputedStyle(b).position;
      const sticky = (el) => { for (let p = el; p; p = p.parentElement) if (/fixed|sticky/.test(getComputedStyle(p).position)) return true; return false; };
      if (sticky(a) !== sticky(b)) continue; // a sticky bar over scrolled content is not a layout fault
      pairs.push({ a: name(a), b: name(b), w: Math.round(x), h: Math.round(y) });
    }
  }
  const clipped = candidates.filter((el) => {
    const s = getComputedStyle(el);
    return ownText(el) && el.scrollWidth > el.clientWidth + 2 && /hidden|clip/.test(s.overflowX) && s.textOverflow !== "ellipsis";
  }).map(name);
  const outside = candidates.filter((el) => { const r = rect(el); return r.r > r.l && (r.r > vw + 2 || r.l < -2); }).map(name);
  // Signed-in pages use the whole window: what reaches furthest right ends where the top bar does.
  const page = document.querySelector("body.app > main.content"), bar = document.querySelector("body.app > .top");
  const far = page ? Math.max(0, ...[...page.querySelectorAll("*")].filter((el) => el.offsetParent).map((el) => el.getBoundingClientRect().right)) : 0;
  const near = page ? Math.min(vw, ...[...page.querySelectorAll("*")].filter((el) => el.offsetParent && el.getBoundingClientRect().width).map((el) => el.getBoundingClientRect().left)) : 0;
  const empty = page && bar ? Math.round(bar.getBoundingClientRect().right - far - Math.max(0, near - bar.getBoundingClientRect().left)) : 0; // a narrow page may stand in the middle
  return { pairs, clipped, outside, scrollW: document.documentElement.scrollWidth, vw, empty };
})()`;

const findings = new Map(); // signature -> { where: Set, example }
const note = (kind, text, where, extra = "") => {
  const key = `${kind}|${text}`;
  const f = findings.get(key) ?? { kind, text, extra, where: new Set() };
  f.where.add(where);
  findings.set(key, f);
};
async function audit(path, lang, width) {
  await page("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
  await page("Page.reload");
  await sleep(2200);
  await sleep(600);
  // Scroll through once so sections that reveal on scroll are drawn, then back to the top.
  await evaluate(`(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)); } scrollTo(0, 0); await new Promise((r) => setTimeout(r, 900)); })()`);
  const r = await evaluate(AUDIT);
  const where = `${path} ${lang} ${width}`;
  const at = await evaluate("location.pathname");
  if (at !== path.replace("/404", "/404") && !(path === "/404" && at === "/404") && at !== path.split("#")[0]) note("redirected", `${path} became ${at}`, where);
  for (const p of r.pairs) note("overlap", [p.a, p.b].sort().join("  <>  "), where, `${p.w}x${p.h}px`);
  for (const c of r.clipped) note("cut-off text", c, where);
  for (const o of r.outside) note("outside the screen", o, where);
  if (r.empty > 60) note("empty on the right", `${r.empty}px`, where);
  if (r.scrollW > r.vw + 1) note("sideways scroll", `page is ${r.scrollW}px wide`, where);
  if (args.shots) {
    // Full-page picture for looking at the layout by eye (logos, icons, alignment).
    const height = Math.min(6000, await evaluate("Math.ceil(document.documentElement.scrollHeight)"));
    const shot = await page("Page.captureScreenshot", { format: "jpeg", quality: 70, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
    const name = `${path.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home"}_${lang}_${width}.jpg`;
    writeFileSync(join(args.shots, name), Buffer.from(shot.data, "base64"));
  }
}

async function auditAll(paths) {
  for (const lang of LANGS) {
    await go("/");
    await evaluate(`localStorage.setItem("vigiliaLang", "${lang}"); true`);
    for (const path of paths.filter((p) => !ONLY || ONLY.includes(p))) {
      await go(path.replace("#live", ""));
      for (const width of WIDTHS) await audit(path, lang, width);
      console.error(`done ${path} ${lang}`);
    }
  }
}

try {
  await auditAll(PUBLIC); // before there is an account: a signed-in person is sent on from /login
  // An emulator-only account for the signed-in pages
  const email = `audit.${Date.now()}@example.test`;
  await go("/signup");
  await evaluate(`(() => { const f = document.querySelector("#form"); f.name.value = "Audit Walker"; f.email.value = "${email}"; f.password.value = "emulator-only-1234"; f.confirm.value = "emulator-only-1234"; f.understand.checked = true; f.requestSubmit(); return true; })()`);
  for (let i = 0; i < 60 && (await evaluate("location.pathname")) !== "/verify"; i++) await sleep(250);
  const codes = await fetch(`${AUTH}/oobCodes`).then((r) => r.json());
  await fetch(codes.oobCodes.filter((c) => c.email === email && c.requestType === "VERIFY_EMAIL").at(-1).oobLink);
  for (let i = 0; i < 80 && (await evaluate("location.pathname")) !== "/setup"; i++) await sleep(250);
  await sleep(800);
  await evaluate(`document.querySelector("#agree").click(); document.querySelector("#to-2").click(); true`);
  await sleep(400);
  await evaluate(`document.querySelector("#to-3").click(); true`);
  await sleep(1500);

  await auditAll(SIGNED_IN);
} finally {
  const out = [...findings.values()].map((f) => ({ kind: f.kind, what: f.text, size: f.extra, count: f.where.size, where: [...f.where].slice(0, 6) }));
  out.sort((a, b) => b.count - a.count);
  if (args.out) writeFileSync(args.out, JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out, null, 1));
  chrome.kill();
  socket.close();
  process.exit(0);
}
