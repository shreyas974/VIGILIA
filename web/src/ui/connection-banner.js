/**
 * "No connection to VIGILIA", on every signed-in page. It sits in a sticky place under the top bar,
 * which a live session also uses for the state of a help request (help-strip.js).
 */

import { BannerClock, connection } from "../connection.js";
import { reconnect } from "../firebase.js";

/** The sticky place under the top bar. It takes no room while everything in it is hidden. */
export function statusStack() {
  let stack = document.querySelector(".status-stack");
  if (!stack) {
    stack = document.createElement("div");
    stack.className = "status-stack";
    stack.hidden = true;
    document.querySelector("main")?.prepend(stack);
  }
  return stack;
}

export function showIn(stack, element, visible) {
  element.hidden = !visible;
  stack.hidden = ![...stack.children].some((child) => !child.hidden);
}

const TEXT = {
  offline: ["No connection to VIGILIA.", "This page may be out of date, and help requests cannot be sent or received. Calling 112 does not need the internet."],
  connecting: ["Still connecting to VIGILIA\u2026", ""],
  back: ["Back online.", ""],
};

export function mountConnectionBanner() {
  const stack = statusStack();
  const banner = document.createElement("div");
  banner.className = "session-banner connection-banner";
  banner.dataset.connection = "";
  banner.setAttribute("role", "status");
  banner.innerHTML = '<p><b></b> <span></span></p><button type="button" class="sm">Try again</button>';
  banner.hidden = true;
  stack.append(banner);
  const button = banner.querySelector("button");
  const clock = new BannerClock((what) => {
    if (what) {
      const [title, detail] = TEXT[what];
      banner.querySelector("b").textContent = title;
      banner.querySelector("span").textContent = detail;
      banner.dataset.connection = what;
      banner.classList.toggle("info", what !== "offline");
      button.hidden = what !== "offline";
    }
    showIn(stack, banner, Boolean(what));
  });
  button.onclick = async () => {
    button.disabled = true;
    await reconnect().catch(() => {});
    setTimeout(() => (button.disabled = false), 2000);
  };
  const follow = (state) => {
    clock.change(state);
    dispatchEvent(new CustomEvent("vigilia:connection", { detail: { state } }));
  };
  connection.subscribe(follow);
  if (connection.state !== "online") follow(connection.state);
}
