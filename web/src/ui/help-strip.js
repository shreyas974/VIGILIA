/**
 * The state of the help the person asked for, under the top bar whichever view is showing (session
 * page). The words come from ../session/help-status.js; this only draws them.
 */

import { showIn, statusStack } from "./connection-banner.js";
import { icon } from "./icons.js";

const make = (tag, props = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
};
const labelled = (glyph, label) => {
  const holder = document.createElement("template");
  holder.innerHTML = icon(glyph);
  return [holder.content, make("span", { textContent: label })];
};

export function mountHelpStrip({ onCall, onRetry, onShare, onHide }) {
  const stack = statusStack();
  const strip = make("section", { className: "help-strip", tabIndex: -1, hidden: true });
  strip.setAttribute("aria-label", "Your help request");
  const message = make("div");
  const share = make("button", { type: "button", onclick: onShare }, ...labelled("pin", "Share my location"));
  const actions = make("div", { className: "row-actions" });
  strip.append(message, actions);
  stack.prepend(strip);
  let drawn = "";

  function draw(status, { canShare = false, seen = null } = {}) {
    const { text, phase } = status;
    stack.dataset.help = phase;
    share.hidden = !canShare;
    const seenText = seen > 0 ? `Seen by ${seen} contact${seen === 1 ? "" : "s"}.` : null;
    const now = text ? JSON.stringify([status.presses, text, seenText]) : "";
    if (now === drawn) return; // said already: a screen reader must not hear it twice
    drawn = now;
    const hadFocus = strip.contains(document.activeElement);
    if (text) {
      strip.dataset.tone = text.urgent ? "urgent" : phase === "sending" ? "busy" : "done";
      // A fresh element each time, because that is what screen readers announce.
      const fresh = make("div", { className: "help-strip-message" }, make("b", { id: "alert-text", textContent: text.title }));
      fresh.setAttribute("role", text.urgent ? "alert" : "status");
      for (const line of [text.reason, text.detail, seenText, text.earlier]) if (line) fresh.append(make("p", { textContent: line }));
      message.replaceChildren(fresh);
      actions.replaceChildren(
        ...(text.call ? [make("a", { className: "btn danger", href: "tel:112", onclick: () => void onCall() }, ...labelled("phone", "Call 112"))] : []),
        ...(text.retry ? [make("button", { type: "button", className: "primary", textContent: text.retry, onclick: onRetry })] : []),
        share,
        ...(text.canHide ? [make("button", { type: "button", className: "ghost", textContent: "Hide", onclick: onHide })] : []),
      );
    }
    showIn(stack, strip, Boolean(text));
    if (hadFocus && text) strip.focus({ preventScroll: true });
  }

  return { draw, focus: () => strip.focus({ preventScroll: true }) };
}
