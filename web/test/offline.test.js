// The page shown without internet (offline.html) and the service worker that keeps it (sw.js).

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const SITE = "https://vigilia.example";
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

/** sw.js in a pretend browser: `network(path)` answers its fetches, or throws when there is none. */
function worker(network, stores = {}) {
  const listeners = {};
  const calls = { claimed: 0, preload: 0, skipped: 0 };
  const open = async (name) => {
    const store = (stores[name] ??= new Map());
    return { put: async (path, response) => void store.set(path, response), match: async (path) => store.get(path)?.clone() };
  };
  const self = {
    location: new URL(`${SITE}/sw.js`),
    addEventListener: (type, fn) => (listeners[type] = fn),
    skipWaiting: () => (calls.skipped += 1),
    clients: { claim: async () => void (calls.claimed += 1) },
    registration: { navigationPreload: { enable: async () => void (calls.preload += 1) } },
  };
  vm.runInNewContext(read("sw.js"), {
    self, URL, Response, Headers,
    caches: { open, keys: async () => Object.keys(stores), delete: async (name) => delete stores[name] },
    fetch: async (request) => network(typeof request === "string" ? request : new URL(request.url).pathname),
  });
  const wait = async (type) => { let work; listeners[type]({ waitUntil: (promise) => (work = promise) }); await work; };
  const ask = async (path, { mode = "navigate", method = "GET", preload } = {}) => {
    let answer;
    listeners.fetch({ request: { url: new URL(path, SITE).href, mode, method }, preloadResponse: Promise.resolve(preload), respondWith: (promise) => (answer = promise) });
    return answer === undefined ? "left to the browser" : (await answer).text();
  };
  return { wait, ask, stores, calls };
}

const online = async (path) => new Response(`from the network: ${path}`);
const none = async () => { throw new TypeError("Failed to fetch"); };

test("without internet every page answers with the offline page; with internet nothing changes", async () => {
  let network = online;
  const sw = worker((path) => network(path));
  await sw.wait("install");
  await sw.wait("activate");
  assert.equal(await sw.ask("/contacts"), "from the network: /contacts");
  assert.equal(await sw.ask("/session", { preload: new Response("fetched early") }), "fetched early");
  network = none;
  assert.equal(await sw.ask("/contacts"), "from the network: /offline");
  assert.equal(await sw.ask("/src/ui/offline.css", { mode: "no-cors" }), "from the network: /src/ui/offline.css");
  assert.deepEqual(sw.calls, { claimed: 1, preload: 1, skipped: 1 });
});

test("the worker touches nothing but pages: not data, scripts, other sites or anything being sent", async () => {
  const sw = worker(online);
  for (const [path, options] of [
    ["/src/backend.js", { mode: "cors" }], ["/models/route_web.json", { mode: "cors" }],
    ["https://firestore.googleapis.com/v1/projects/x", { mode: "cors" }], ["https://elsewhere.example/", {}],
    ["/login", { method: "POST" }],
  ]) assert.equal(await sw.ask(path, options), "left to the browser", path);
});

test("an old offline page is replaced, other storage is left alone, and a failed fetch keeps the old one", async () => {
  const stores = { "vigilia-offline-old": new Map(), "something-else": new Map() };
  const sw = worker(online, stores);
  await sw.wait("install");
  await sw.wait("activate");
  assert.ok(!("vigilia-offline-old" in stores));
  assert.ok("something-else" in stores);
  await assert.rejects(worker(async () => new Response("", { status: 404 })).wait("install"));
});

test("the offline page works alone: both languages, a real call button, only files the worker keeps", () => {
  const page = read("offline.html");
  assert.match(page, /<a class="call" href="tel:112">/);
  assert.match(page, /<a class="again" href="">/);
  assert.match(page, /lang="kn"/);
  assert.doesNotMatch(page, /<script|style=|<style/);
  const kept = JSON.parse(read("sw.js").match(/const FILES = \[PAGE, (.*)\];/)[1].replace(/^/, "[").replace(/$/, "]"));
  for (const [, file] of page.matchAll(/(?:href|src)="(\/[^"]+)"/g)) assert.ok(kept.includes(file), `${file} is kept by sw.js`);
  assert.doesNotMatch(read("src/ui/offline.css"), /url\(|@import/);
});

test("the worker's version matches the files it keeps (run `npm run build` after changing one)", () => {
  const digest = createHash("sha256");
  for (const name of ["offline.html", "src/ui/offline.css", "img/favicon.svg"]) digest.update(read(name).replaceAll("\r\n", "\n"));
  assert.equal(read("sw.js").match(/const VERSION = "([^"]*)"/)[1], digest.digest("hex").slice(0, 12));
});

test("the worker is registered on the real sites, once the page has loaded, and never on the practice one", async () => {
  const register = (hostname) => {
    const asked = [];
    const later = {};
    const element = { classList: { add() {}, remove() {} }, dataset: {}, setAttribute() {} };
    vm.runInNewContext(read("src/ui/transitions.js"), {
      addEventListener: (type, fn) => (later[type] ??= []).push(fn),
      document: { documentElement: element, querySelector: () => null, addEventListener() {} },
      localStorage: { getItem: () => null }, matchMedia: () => ({ matches: false }), requestAnimationFrame() {}, setTimeout,
      location: { hostname, href: `https://${hostname}/` },
      navigator: { serviceWorker: { register: async (path) => { asked.push(path); throw new Error("blocked"); } } },
    });
    assert.deepEqual(asked, [], "not before the page has loaded");
    for (const fn of later.load ?? []) fn();
    return asked;
  };
  assert.deepEqual(register("vigilia-skit.vercel.app"), ["/sw.js"]);
  assert.deepEqual(register("127.0.0.1"), []);
  await settle(); // a refused registration is not an unhandled error
});
