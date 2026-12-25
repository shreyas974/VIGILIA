// transitions.js with simulated view transitions: every transition promise may reject (as Chrome's
// "Transition was aborted because of invalid state" does) without an unhandled rejection; reduced
// motion skips transitions; a new navigation skips the one still running.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("../src/ui/transitions.js", import.meta.url), "utf8");

function fakeTransition({ running = false } = {}) {
  const aborted = () => Promise.reject(new DOMException("Transition was aborted because of invalid state", "InvalidStateError"));
  const finished = running ? new Promise(() => {}) : aborted();
  return { ready: aborted(), finished, updateCallbackDone: aborted(), skipped: 0, skipTransition() { this.skipped += 1; } };
}

function load({ reduced = false, startViewTransition } = {}) {
  const listeners = {};
  const navListeners = [];
  const on = (type, fn) => (listeners[type] ??= []).push(fn);
  const bars = [];
  const createElement = () => { const el = { setAttribute() {}, querySelector: () => ({}) }; bars.push(el); return el; };
  const document = { documentElement: { classList: { add() {}, remove() {} }, dataset: {} }, querySelector: () => null, body: null, createElement, startViewTransition };
  const context = {
    addEventListener: on,
    document,
    localStorage: { getItem: () => null },
    matchMedia: (query) => ({ matches: query.includes("reduce") ? reduced : false }),
    requestAnimationFrame: () => {},
    setTimeout,
    location: { origin: "http://127.0.0.1:5050", reload() {} },
    navigation: { addEventListener: (type, fn) => type === "navigate" && navListeners.push(fn) },
    DOMException,
    Promise,
  };
  context.globalThis = context;
  vm.runInNewContext(SOURCE, context);
  const fire = (type, event = {}) => (listeners[type] ?? []).forEach((fn) => fn(event));
  return { fire, navigate: () => navListeners.forEach((fn) => fn({})), document, bars };
}

async function unhandledDuring(run) {
  const seen = [];
  const record = (reason) => seen.push(reason);
  process.on("unhandledRejection", record);
  try {
    await run();
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    process.off("unhandledRejection", record);
  }
  return seen;
}

test("aborted transitions on pageswap and pagereveal never become unhandled rejections", async () => {
  const seen = await unhandledDuring(() => {
    const page = load();
    for (let i = 0; i < 10; i += 1) {
      page.fire("pageswap", { viewTransition: fakeTransition(), activation: { navigationType: "push" } });
      page.fire("pagereveal", { viewTransition: fakeTransition() });
    }
  });
  assert.deepEqual(seen, []);
});

test("events without a view transition are ignored", () => {
  const page = load();
  assert.doesNotThrow(() => {
    page.fire("pageswap", { viewTransition: null });
    page.fire("pagereveal", {});
  });
});

test("a new navigation skips the transition still running", async () => {
  const page = load();
  const running = fakeTransition({ running: true }); // still animating
  page.fire("pagereveal", { viewTransition: running });
  page.navigate();
  assert.equal(running.skipped, 1);
  page.navigate();
  assert.equal(running.skipped, 1, "skipped once, then forgotten");
});

test("redirects (replace) skip the outgoing transition", () => {
  const page = load();
  const outgoing = fakeTransition();
  page.fire("pageswap", { viewTransition: outgoing, activation: { navigationType: "replace" } });
  assert.equal(outgoing.skipped, 1);
});

test("prefers-reduced-motion skips page transitions", () => {
  const page = load({ reduced: true });
  const outgoing = fakeTransition();
  const incoming = fakeTransition();
  page.fire("pageswap", { viewTransition: outgoing, activation: { navigationType: "push" } });
  page.fire("pagereveal", { viewTransition: incoming });
  assert.equal(outgoing.skipped, 1);
  assert.equal(incoming.skipped, 1);
});

test("same-document transitions: reduced motion runs the update without animating", async () => {
  let started = 0;
  let updated = 0;
  const page = load({ reduced: true, startViewTransition: () => { started += 1; return fakeTransition(); } });
  const seen = await unhandledDuring(async () => {
    const transition = page.document.startViewTransition(() => { updated += 1; });
    await transition.updateCallbackDone;
  });
  assert.equal(started, 0);
  assert.equal(updated, 1);
  assert.deepEqual(seen, []);
});

test("same-document transitions that abort stay quiet", async () => {
  const page = load({ startViewTransition: () => fakeTransition() });
  const seen = await unhandledDuring(() => page.document.startViewTransition(() => {}));
  assert.deepEqual(seen, []);
});

test("a transition the browser aborts before any script sees it is handled, other rejections are not", () => {
  const page = load();
  const rejection = (reason) => ({ reason, prevented: false, preventDefault() { this.prevented = true; } });
  const abandoned = rejection(new DOMException("Transition was aborted because of invalid state. Page already revealed (from an earlier page load)", "InvalidStateError"));
  const skipped = rejection(new DOMException("Transition was skipped", "AbortError"));
  const unrelated = rejection(new DOMException("The object is in an invalid state.", "InvalidStateError"));
  const ordinary = rejection(new Error("Firestore unavailable"));
  for (const event of [abandoned, skipped, unrelated, ordinary]) page.fire("unhandledrejection", event);
  assert.equal(abandoned.prevented, true);
  assert.equal(skipped.prevented, true);
  assert.equal(unrelated.prevented, false);
  assert.equal(ordinary.prevented, false);
  assert.equal(page.bars.length, 1); // real failures still get the error bar (once)
});

test("a form no script handles yet is held back and its press remembered; a handled one is left alone", () => {
  const page = load();
  const press = (handled) => {
    const form = { dataset: {}, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; } };
    const event = { target: form, defaultPrevented: handled, prevented: 0, preventDefault() { this.prevented += 1; } };
    page.fire("submit", event);
    return { form, prevented: event.prevented };
  };
  const early = press(false);
  assert.equal(early.prevented, 1);
  assert.equal(early.form.dataset.early, "");
  assert.equal(early.form.attributes["aria-busy"], "true");
  const handled = press(true);
  assert.equal(handled.prevented, 0);
  assert.deepEqual([handled.form.dataset, handled.form.attributes], [{}, {}]);
});

test("a page script that cannot be fetched gets the reload bar; a missing picture or someone else's script does not", () => {
  const bars = (target) => {
    const page = load();
    page.fire("error", { target });
    return page.bars.length;
  };
  assert.equal(bars({ tagName: "IMG", src: "http://127.0.0.1:5050/img/x.svg" }), 0);
  assert.equal(bars({ tagName: "SCRIPT", src: "chrome-extension://abc/x.js" }), 0);
  assert.equal(bars({ tagName: "SCRIPT", src: "http://127.0.0.1:5050/src/pages/auth.js" }), 1);
});
