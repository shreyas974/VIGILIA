// Leaving a running journey asks first (src/session/leave-guard.js). Phone test, 31 Dec 2026: one tap on a link
// ended a journey without a word.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ASK, guardLeaving, leavesPage } from "../src/session/leave-guard.js";
import { KN } from "../src/i18n-kn.js";

const HERE = "http://127.0.0.1:5050/session";
const link = (href, more = {}) => {
  const url = new URL(href, HERE);
  return { href: url.href, protocol: url.protocol, target: "", dataset: {}, hasAttribute: () => false, closest() { return this; }, ...more };
};

class Element {
  constructor(tag) {
    Object.assign(this, { tag, children: [], listeners: {}, attrs: {}, textContent: "", removed: false });
  }
  setAttribute(k, v) { this.attrs[k] = v; }
  append(...kids) { this.children.push(...kids); }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  remove() { this.removed = true; }
  focus() { this.focused = true; }
  find(text) {
    if (this.textContent === text) return this;
    for (const kid of this.children) {
      const found = kid.find?.(text);
      if (found) return found;
    }
    return null;
  }
}

function page(running = true) {
  const listeners = {}, windowListeners = {}, body = new Element("body");
  const doc = {
    body,
    createElement: (tag) => new Element(tag),
    addEventListener: (type, fn) => (listeners[type] = fn),
    removeEventListener: (type) => delete listeners[type],
  };
  const went = [];
  const win = {
    location: { href: HERE, assign: (href) => went.push(href) },
    addEventListener: (type, fn) => (windowListeners[type] = fn),
    removeEventListener: (type) => delete windowListeners[type],
  };
  const state = { running };
  const guard = guardLeaving({ running: () => state.running, doc, win });
  const click = (target) => {
    const event = { target, button: 0, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} };
    listeners.click(event);
    return event;
  };
  const unload = () => {
    const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    windowListeners.beforeunload(event);
    return event.defaultPrevented;
  };
  return { guard, click, unload, went, body, state, listeners, panel: () => body.children.find((c) => !c.removed) ?? null };
}

test("which links leave the journey page", () => {
  assert.equal(leavesPage(link("/app"), HERE), true, "the logo");
  assert.equal(leavesPage(link("/settings"), HERE), true, "the avatar");
  assert.equal(leavesPage(link("https://www.openstreetmap.org/copyright"), HERE), true, "another site in this tab");
  assert.equal(leavesPage(link("#route-map"), HERE), false, "a part of this page");
  assert.equal(leavesPage(link("/session#map"), HERE), false);
  assert.equal(leavesPage(link("tel:112"), HERE), false, "the dialler is another app");
  assert.equal(leavesPage(link("/app", { target: "_blank" }), HERE), false, "a new tab keeps this one");
  assert.equal(leavesPage(link("/x.json", { hasAttribute: (k) => k === "download" }), HERE), false);
});

test("during a journey a leaving link asks; Stay keeps the journey, Leave goes", () => {
  const p = page();
  const event = p.click(link("/settings"));
  assert.equal(event.defaultPrevented, true, "the tap did not leave");
  const panel = p.panel();
  assert.ok(panel, "the question is shown");
  assert.equal(panel.attrs.role, "alertdialog");
  assert.ok(panel.find(ASK.title) && panel.find(ASK.body));
  assert.equal(panel.find(ASK.stay).focused, true, "staying is the easy answer");
  panel.find(ASK.stay).listeners.click();
  assert.equal(p.panel(), null);
  assert.deepEqual(p.went, []);
  p.click(link("/app"));
  p.panel().find(ASK.leave).listeners.click();
  assert.deepEqual(p.went, ["http://127.0.0.1:5050/app"]);
  assert.equal(p.unload(), false, "after Leave the browser does not ask again");
});

test("no journey, the dialler, a part of the page or an asked-for leave: nothing is held", () => {
  const idle = page(false);
  assert.equal(idle.click(link("/app")).defaultPrevented, false);
  assert.equal(idle.unload(), false);
  const p = page();
  assert.equal(p.click(link("tel:112")).defaultPrevented, false, "Call 112 is never held");
  assert.equal(p.unload(), false, "and the browser does not ask when the dialler opens");
  assert.equal(p.click(link("#route-map")).defaultPrevented, false);
  const asked = page();
  assert.equal(asked.click(link("/contacts", { dataset: { leaves: "ok" } })).defaultPrevented, false, "the assistant already asked");
  assert.equal(asked.panel(), null);
});

test("back button or a typed address during a journey: the browser asks", () => {
  const p = page();
  assert.equal(p.unload(), true);
  p.state.running = false;
  assert.equal(p.unload(), false, "after the journey nothing asks");
  p.guard.stop();
  assert.equal(p.listeners.click, undefined);
});

test("the question never covers the help buttons, and it is in Kannada too", () => {
  const css = readFileSync(new URL("../src/ui/journey.css", import.meta.url), "utf8");
  const z = (selector) => Number(new RegExp(`${selector.replace(".", "\\.")} \\{[^}]*z-index: (\\d+)`).exec(css)?.[1]);
  assert.ok(z(".leave-ask") < z(".now-actions"), "under the I need help / Call 112 bar");
  assert.match(css, /\.leave-ask \{[^}]*top:/, "at the top of the screen");
  for (const text of Object.values(ASK)) assert.ok(KN[text], `Kannada for "${text}"`);
});
