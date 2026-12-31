/** How an entry of the conversation looks: the sentences, a card with the real result, and buttons. */

import { icon } from "../ui/icons.js";
import { kannada } from "../i18n.js";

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
export const spans = (text, to = (s) => s) => sentences(text).flatMap((sentence, i) => [...(i ? [" "] : []), make("span", { textContent: to(sentence) })]);

/** The words in every state, always shown beside the ring. */
export const STATES = {
  off: "Ready when you are", ready: "Ready when you are", waiting: "Waiting for “Hey Vigilia”", following: "Go on, I'm listening",
  listening: "Listening", thinking: "Working it out", speaking: "Speaking", needs: "Needs your press",
};

function cardView({ icon: glyph, title, rows = [], links = [], named: own, namedRows }, to) {
  const list = make("dl", { className: "facts-list" }, ...rows.map(([name, value]) => {
    const ownValue = namedRows && !/^(?:Accepted|Invited)$/.test(value);
    return make("div", {}, named(make("dt", { textContent: namedRows ? name : to(name) }), namedRows), named(make("dd", { textContent: ownValue ? value : to(value) }), ownValue));
  }));
  const head = make("p", { className: "va-card-title" });
  head.innerHTML = icon(glyph);
  head.append(named(make("b", { textContent: own ? title : to(title) }), own));
  return make("div", { className: "va-card" }, head, list, ...links.map((l) => make("a", { className: "small", href: l.href, target: "_blank", rel: "noopener noreferrer", textContent: to(l.label) })));
}

/**
 * @param press what a button does: (action) => void
 * `lang: "kn"`: the person wrote in Kannada, so the reply is shown in Kannada even while the page is in English.
 */
export function entryView({ who, text, card, actions = [], lang = null }, press) {
  const to = lang === "kn" && who === "it" ? kannada : (s) => s;
  // In Kannada each message is looked up whole first: some entries hold two sentences.
  const whole = to === kannada ? text.map((part) => (kannada(part) !== part ? kannada(part) : part)) : text;
  const words = make("p", {}, ...(who === "me" ? [text.join(" ")] : spans(whole.join(" "), to)));
  const item = make("li", { className: `va-${who}` }, named(words, who === "me"));
  if (to === kannada) item.lang = "kn";
  if (card) item.append(cardView(card, to));
  if (actions.length) {
    item.append(make("div", { className: "row-actions" }, ...actions.map((action) => {
      const el = make(action.href ? "a" : "button", { className: `btn ${action.kind ?? ""}`, textContent: action.named ? action.label : to(action.label) });
      if (action.href) {
        el.href = action.href;
        if (action.leave) el.dataset.leaves = "ok"; // already asked: the journey page does not ask again
      } else Object.assign(el, { type: "button", onclick: () => press(action) });
      return named(el, action.named);
    })));
  }
  return item;
}
