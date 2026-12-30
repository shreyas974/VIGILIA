/** How an entry of the conversation looks: the sentences, a card with the real result, and buttons. */

import { icon } from "../ui/icons.js";

const make = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};
/** Names of places and people, and what somebody typed, are never translated. */
const named = (el, on) => {
  if (on) el.translate = false;
  return el;
};

/** Each sentence by itself, so that each finds its Kannada (../i18n.js). */
export const sentences = (text) => text.split(/(?<=[.!?”]|\w \S[^.!?:]*:)(?<!\b(?:St|Dr|Sri|Smt|Mr|Mrs|[A-Z])\.)\s+(?=[“A-Z])/).filter(Boolean);
export const spans = (text) => sentences(text).flatMap((sentence, i) => [...(i ? [" "] : []), make("span", { textContent: sentence })]);

/** The words in every state, always shown beside the ring. */
export const STATES = {
  off: "Ready when you are", ready: "Ready when you are", waiting: "Waiting for “Hey Vigilia”", following: "Go on, I'm listening",
  listening: "Listening", thinking: "Working it out", speaking: "Speaking", needs: "Needs your press",
};

function cardView({ icon: glyph, title, rows = [], links = [], named: own, namedRows }) {
  const list = make("dl", { className: "facts-list" }, ...rows.map(([name, value]) => make("div", {}, named(make("dt", { textContent: name }), namedRows), named(make("dd", { textContent: value }), namedRows && !/^(?:Accepted|Invited)$/.test(value)))));
  const head = make("p", { className: "va-card-title" });
  head.innerHTML = icon(glyph);
  head.append(named(make("b", { textContent: title }), own));
  return make("div", { className: "va-card" }, head, list, ...links.map((l) => make("a", { className: "small", href: l.href, target: "_blank", rel: "noopener noreferrer", textContent: l.label })));
}

/** @param press what a button does: (action) => void */
export function entryView({ who, text, card, actions = [] }, press) {
  const words = make("p", {}, ...(who === "me" ? [text.join(" ")] : spans(text.join(" "))));
  const item = make("li", { className: `va-${who}` }, named(words, who === "me"));
  if (card) item.append(cardView(card));
  if (actions.length) {
    item.append(make("div", { className: "row-actions" }, ...actions.map((action) => {
      const el = make(action.href ? "a" : "button", { className: `btn ${action.kind ?? ""}`, textContent: action.label });
      if (action.href) el.href = action.href;
      if (action.leave) el.dataset.leaves = "ok"; // already asked: the journey page does not ask again
      else Object.assign(el, { type: "button", onclick: () => press(action) });
      return named(el, action.named);
    })));
  }
  return item;
}
