// A form pressed before its script has loaded (src/ui/forms.js and the guard in transitions.js).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import { onSubmit } from "../src/ui/forms.js";

function fakeForm(dataset = {}) {
  const listeners = [];
  const attributes = new Set(dataset.early === undefined ? [] : ["aria-busy"]);
  return {
    dataset,
    attributes,
    addEventListener: (type, fn) => type === "submit" && listeners.push(fn),
    removeAttribute: (name) => attributes.delete(name),
    requestSubmit() {
      const event = { target: this, prevented: false, preventDefault() { this.prevented = true; } };
      for (const fn of listeners) fn(event);
      return event;
    },
  };
}

test("the handler runs on submit, and the browser never sends the form itself", () => {
  const form = fakeForm();
  let handled = 0;
  onSubmit(form, () => handled++);
  assert.equal(handled, 0);
  assert.equal(form.requestSubmit().prevented, true);
  assert.equal(handled, 1);
});

test("a press from before the script had loaded is handled once, as soon as it has", () => {
  const form = fakeForm({ early: "" });
  let handled = 0;
  onSubmit(form, () => handled++);
  assert.equal(handled, 1);
  assert.equal(form.dataset.early, undefined);
  assert.equal(form.attributes.has("aria-busy"), false);
});

test("no form in any page can put what was typed in the address", () => {
  const pages = new URL("../", import.meta.url);
  let forms = 0;
  for (const name of readdirSync(pages).filter((n) => n.endsWith(".html"))) {
    for (const [tag] of readFileSync(new URL(name, pages), "utf8").matchAll(/<form\b[^>]*>/g)) {
      forms++;
      assert.match(tag, / method="post"/, `${name}: ${tag}`);
    }
  }
  assert.ok(forms >= 8);
});
