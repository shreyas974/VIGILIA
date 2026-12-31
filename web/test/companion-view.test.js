// How a reply of the companion is drawn (src/assistant/view.js): in Kannada when the question was written in Kannada,
// with names left as they are; a link stays a link and a button a button.
import { test } from "node:test";
import assert from "node:assert/strict";

class El {
  constructor(tag) {
    Object.assign(this, { tag, children: [], dataset: {}, textContent: "", className: "" });
  }
  append(...kids) { this.children.push(...kids); }
  set innerHTML(_) {}
  all() { return [this, ...this.children.flatMap((k) => (k instanceof El ? k.all() : []))]; }
  text() { return this.textContent + this.children.map((k) => (k instanceof El ? k.text() : k)).join(""); }
}
Object.defineProperty(globalThis, "document", { value: { createElement: (tag) => new El(tag), documentElement: { lang: "en", dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {} }, querySelector: () => null, querySelectorAll: () => [] }, configurable: true });
const { entryView } = await import("../src/assistant/view.js");

const REPLY = {
  who: "it",
  text: ["The nearest police station on the map is Ashok Nagar Police Station, 720 m away.", "In an emergency, call 112 first."],
  card: { icon: "pin", title: "Ashok Nagar Police Station", named: true, rows: [["Kind", "Police station"], ["Distance", "720 m"]], links: [{ label: "Open in maps", href: "https://www.openstreetmap.org/" }] },
  actions: [{ label: "Call 112", href: "tel:112", kind: "danger" }, { label: "I need help", press: "options", kind: "danger" }],
};

test("asked in Kannada: the reply, the card and the buttons are in Kannada; the place's name is not translated", () => {
  const item = entryView({ ...REPLY, lang: "kn" }, () => {});
  assert.equal(item.lang, "kn");
  const all = item.text();
  assert.match(all, /ನಕ್ಷೆಯಲ್ಲಿ ಹತ್ತಿರದ .*: Ashok Nagar Police Station, 720 m ದೂರದಲ್ಲಿದೆ\./);
  assert.match(all, /ತುರ್ತು ಸಂದರ್ಭದಲ್ಲಿ ಮೊದಲು 112 ಗೆ ಕರೆ ಮಾಡಿ\./);
  for (const kn of ["ಬಗೆ", "ಪೊಲೀಸ್ ಠಾಣೆ", "ದೂರ", "ನನಗೆ ಸಹಾಯ ಬೇಕು"]) assert.ok(all.includes(kn), kn);
  assert.ok(item.all().some((el) => el.tag === "b" && el.textContent === "Ashok Nagar Police Station" && el.translate === false));
  const english = entryView(REPLY, () => {}).text();
  assert.match(english, /^The nearest police station/);
  assert.doesNotMatch(english, /[\u0C80-\u0CFF]/, "asked in English: all English");
});

test("an entry of two sentences is found whole", () => {
  const item = entryView({ who: "it", lang: "kn", text: ["I can't tell where you are, so I can't say which is nearest.", "Location is blocked for this site. Allow it in your browser settings, or type your area instead."] }, () => {});
  assert.doesNotMatch(item.text(), /[A-Za-z]{3,}/, "no English left");
});

test("a link in a reply is only a link; a button presses", () => {
  const pressed = [];
  const item = entryView(REPLY, (action) => pressed.push(action.press));
  const call = item.all().find((el) => el.tag === "a" && el.href === "tel:112");
  assert.ok(call && call.onclick === undefined && call.type === undefined, "Call 112 opens the dialler and runs nothing else");
  item.all().find((el) => el.tag === "button").onclick();
  assert.deepEqual(pressed, ["options"]);
  const leave = entryView({ who: "it", text: ["x"], actions: [{ label: "Leave the journey page", href: "/app", leave: true }] }, () => {});
  assert.equal(leave.all().find((el) => el.tag === "a").dataset.leaves, "ok");
});
