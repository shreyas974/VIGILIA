/**
 * Leaving the journey page ends the journey (session.js, "pagehide"). One tap on the logo, the avatar or a menu
 * link used to do that without a word (phone test, 31 Dec 2026). While a journey runs, a link that would leave
 * the page first asks, in a panel at the top that covers nothing: "I need help" and "Call 112" are never in its
 * way, and a telephone link (tel:) is never held. The browser's own back button and typed addresses get the
 * browser's "Leave site?" question instead.
 */

/** Whether following this link would unload the page at `here` (a URL). */
export function leavesPage(link, here) {
  if (!link?.href || link.target === "_blank" || link.hasAttribute?.("download")) return false;
  let to;
  try {
    to = new URL(link.href, here);
  } catch {
    return false;
  }
  if (to.protocol !== "http:" && to.protocol !== "https:") return false; // tel:, sms:, mailto: open another app
  const from = new URL(here);
  return !(to.origin === from.origin && to.pathname === from.pathname && to.search === from.search); // a #part stays
}

export const ASK = Object.freeze({
  title: "Leaving this page ends your journey.",
  body: "VIGILIA stops watching your sensors and will not ask how you are. I need help and Call 112 stay below.",
  stay: "Stay on the journey",
  leave: "Leave and end the journey",
});

/**
 * Hold links that would end the running journey. `running()` says whether one runs; `doc` and `win` are the page's
 * document and window. Returns { pass(), stop() }: `pass()` lets the next unload through without a question (the
 * dialler, or a leave the person already confirmed elsewhere).
 */
export function guardLeaving({ running, doc = document, win = window }) {
  let passed = false;
  let panel = null;

  function passOnce() {
    passed = true;
    setTimeout(() => (passed = false), 3000); // a dialler that did not open must not leave the guard off
  }

  function close() {
    panel?.remove();
    panel = null;
  }

  function ask(href) {
    close();
    panel = doc.createElement("div");
    panel.className = "leave-ask glass";
    panel.setAttribute("role", "alertdialog");
    panel.setAttribute("aria-labelledby", "leave-ask-title");
    const title = doc.createElement("p");
    title.id = "leave-ask-title";
    title.className = "leave-ask-title";
    title.textContent = ASK.title;
    const body = doc.createElement("p");
    body.className = "small";
    body.textContent = ASK.body;
    const stay = doc.createElement("button");
    stay.type = "button";
    stay.className = "btn primary";
    stay.textContent = ASK.stay;
    stay.addEventListener("click", close);
    const leave = doc.createElement("button");
    leave.type = "button";
    leave.className = "btn danger-soft";
    leave.textContent = ASK.leave;
    leave.addEventListener("click", () => {
      passed = true;
      close();
      win.location.assign(href);
    });
    const row = doc.createElement("div");
    row.className = "row-actions";
    row.append(stay, leave);
    panel.append(title, body, row);
    doc.body.append(panel);
    stay.focus();
  }

  const onClick = (event) => {
    if (!running() || event.defaultPrevented || event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target?.closest?.("a[href]");
    if (!link) return;
    if (link.protocol === "tel:" || link.dataset.leaves === "ok") {
      passOnce(); // the dialler, or a leave the assistant already asked about
      return;
    }
    if (!leavesPage(link, win.location.href)) return;
    event.preventDefault();
    event.stopPropagation();
    ask(link.href);
  };
  const onKey = (event) => {
    if (event.key === "Escape" && panel) close();
  };
  const onBeforeUnload = (event) => {
    if (!running() || passed) return;
    event.preventDefault();
    event.returnValue = ""; // older browsers need it set
  };

  doc.addEventListener("click", onClick, true);
  doc.addEventListener("keydown", onKey);
  win.addEventListener("beforeunload", onBeforeUnload);
  return {
    pass: passOnce,
    stop() {
      close();
      doc.removeEventListener("click", onClick, true);
      doc.removeEventListener("keydown", onKey);
      win.removeEventListener("beforeunload", onBeforeUnload);
    },
    asking: () => Boolean(panel),
  };
}
