/**
 * The frame of every signed-in page: the menu on the left (at the bottom on phones), the page's name,
 * "I need help", language, look and account, and the assistant in a drawer. `appShell(page)` draws it and
 * returns the signed-in user; signed-out visitors go to the log-in page.
 */

import { auth, call, contacts, firstUser, profile, watchInbox } from "../firebase.js";
import { SharedAlerts } from "../session/shared-alerts.js";
import { takeLeft } from "../session/left-walk.js";
import { readWhenReachable } from "../connection.js";
import { mountConnectionBanner, showIn, statusStack } from "./connection-banner.js";
import { chosenHere, mountLanguageSwitch, setLanguage, t } from "../i18n.js";
import { readings } from "../environment/readings.js";
import { situation } from "../assistant/state.js";
import { icon, logoHtml } from "./icons.js";
import { mountQuickHelp } from "./quick-help.js";
import { mountThemeSwitch } from "./theme.js";

export { LOGO, esc, icon, logoHtml } from "./icons.js";

/** The menu: [page, address, name, icon]. */
const NAV = [
  ["home", "/app", "Home", "home"],
  ["journey", "/session", "Journey", "route"],
  ["insights", "/insights", "Insights", "insights"],
  ["assistant", "/assistant", "Assistant", "mic"],
  ["contacts", "/contacts", "Contacts", "contacts"],
  ["nearby", "/nearby", "Nearby help", "nearby"],
  ["activity", "/activity", "History", "history"],
  ["settings", "/settings", "Settings", "settings"],
];
const LESSER = [["research", "/research", "Test results", "flask"], ["help", "/help", "Questions", "help"]];
const TABS = ["home", "journey", "assistant", "contacts"];

export { toast } from "./toast.js";
import { toast as say } from "./toast.js";

const BADGE = '<span class="nav-badge" hidden aria-label="help requests waiting"></span>';
const inbox = { items: null, listeners: [] };
/** Help requests waiting for this person (from people they look out for), as they change. */
export function onInbox(listener) {
  inbox.listeners.push(listener);
  if (inbox.items) listener(inbox.items);
}

/** Badge on Contacts on every page; a toast and (if allowed) a notification for each new request. */
function followInbox(uid, page) {
  let known = null;
  watchInbox(uid, (items) => {
    for (const badge of document.querySelectorAll('[data-nav="contacts"] .nav-badge')) {
      badge.hidden = !items.length;
      badge.textContent = String(items.length);
    }
    const fresh = known ? items.filter((a) => !known.has(a.id)) : [];
    known = new Set(items.map((a) => a.id));
    inbox.items = items;
    readings.set({ alerts: items.length });
    for (const listener of inbox.listeners) listener(items);
    for (const a of fresh) {
      if (page !== "contacts") say(`${a.fromName} asked for help. Open Contacts.`);
      if (globalThis.Notification?.permission === "granted" && (document.hidden || page !== "contacts")) {
        try {
          new Notification(t(`${a.fromName} asked for help`), { body: t("Open VIGILIA's Contacts page. In an emergency, call 112."), tag: a.id, requireInteraction: true });
        } catch {
          /* some browsers allow notifications only from a service worker */
        }
      }
    }
  }, () => {});
}

export function initials(name) {
  const first = String(name || "").split(/\s+/).map((part) => part.match(/[\p{L}\p{N}]/u)?.[0]).filter(Boolean); // "(test)" gives t
  return ((first[0] ?? "") + (first.length > 1 ? first.at(-1) : "")).toUpperCase() || "V";
}

const PROFILE_WAIT_MS = 5000;

const links = (list, page) => list
  .map(([id, href, label, glyph]) => `<a href="${href}" data-nav="${id}"${id === page ? ' aria-current="page"' : ""}>${icon(glyph)}<span>${label}</span>${id === "contacts" ? BADGE : ""}</a>`)
  .join("");

/** Draw the frame. Returns the parts the rest needs. */
function frame(page) {
  const skip = document.createElement("a");
  Object.assign(skip, { className: "skip-link", href: "#main", textContent: "Skip to main content" });
  const rail = document.createElement("aside");
  rail.className = "rail";
  rail.innerHTML = `<a class="brand" href="/app" aria-label="VIGILIA home">${logoHtml()}</a>
    <nav class="rail-nav" aria-label="Main">${links(NAV, page)}</nav>
    <nav class="rail-nav rail-lesser" aria-label="More">${links(LESSER, page)}</nav>
    <p class="rail-note tiny">A student research prototype, not an emergency service.</p>`;
  const top = document.createElement("header");
  top.className = "top";
  top.innerHTML = `<a class="brand top-brand" href="/app" aria-label="VIGILIA home">${logoHtml()}</a>
    <p class="top-state small" id="top-state" role="status"></p>
    <div class="top-right">
      <span class="lang-slot"></span><span class="theme-slot"></span>
      <a class="avatar-link" href="/settings" aria-label="Settings"><span class="avatar" id="shell-avatar"></span></a>
      <button type="button" class="danger top-help" id="top-help">${icon("lifebuoy")}<span>I need help</span></button>
    </div>`;
  const tabs = document.createElement("nav");
  tabs.className = "tabs";
  tabs.setAttribute("aria-label", "Main");
  const rest = [...NAV.filter(([id]) => !TABS.includes(id)), ...LESSER];
  tabs.innerHTML = `${links(NAV.filter(([id]) => TABS.includes(id)), page)}
    <button type="button" aria-expanded="false" aria-controls="tab-more"${rest.some(([id]) => id === page) ? ' aria-current="page"' : ""}>${icon("more")}<span>More</span></button>
    <div class="tab-more" id="tab-more" hidden>${links(rest, page)}</div>`;
  const more = tabs.querySelector("button"), menu = tabs.querySelector(".tab-more");
  const toggle = (open) => {
    menu.hidden = !open;
    more.setAttribute("aria-expanded", String(open));
  };
  more.onclick = () => toggle(menu.hidden);
  document.addEventListener("click", ({ target }) => tabs.contains(target) || toggle(false));
  tabs.addEventListener("keydown", ({ key }) => {
    if (key !== "Escape" || menu.hidden) return;
    toggle(false);
    more.focus();
  });
  document.body.classList.add("app");
  document.body.dataset.page = page;
  document.body.prepend(skip, rail, top);
  document.body.append(tabs);
  mountThemeSwitch(top);
  mountLanguageSwitch(top);
  addEventListener("vigilia:walk-state", ({ detail }) => {
    top.querySelector("#top-help").hidden = detail.active; // the journey has its own, always on screen
  });
  return top;
}

/** Where somebody may need help quickly, the drawer holds nothing but the assistant itself. */
const NO_DOG = new Set(["journey", "help"]);

/** The assistant in a drawer, on every page but its own. It opens nothing (no microphone) by itself. */
function mountDrawer(page, press) {
  if (page === "assistant") return;
  const open = document.createElement("button");
  open.type = "button";
  open.className = "ask-open";
  open.setAttribute("aria-expanded", "false");
  open.setAttribute("aria-label", "Ask VIGILIA");
  open.innerHTML = `${icon("mic")}<span>Ask VIGILIA</span>`;
  const drawer = document.createElement("aside");
  drawer.className = "drawer";
  drawer.hidden = true;
  drawer.setAttribute("aria-label", "Assistant");
  drawer.innerHTML = `<header class="sheet-head"><h2>Assistant</h2><button type="button" class="icon-button ghost" aria-label="Close">${icon("x")}</button></header><div></div>`;
  document.querySelector(".top-right").prepend(open);
  document.body.append(drawer);
  let panel = null;
  const show = async (on) => {
    drawer.hidden = !on;
    open.setAttribute("aria-expanded", String(on));
    if (!on) {
      panel?.close();
      open.focus();
      return;
    }
    if (!panel) {
      const { mountAssistant } = await import("../assistant/panel.js");
      panel = mountAssistant(drawer.lastElementChild, { read: assistantReads, press, dog: !NO_DOG.has(page) });
    }
    await panel.check();
    panel.focus();
  };
  open.onclick = () => show(drawer.hidden).catch(() => say("The assistant could not be loaded. Check your connection."));
  drawer.querySelector("button").onclick = () => show(false);
  drawer.addEventListener("keydown", ({ key }) => key === "Escape" && show(false));
}

/** What the assistant is told from the account: how many contacts, never who. */
export function assistantReads() {
  const { contacts, online } = readings.now;
  const accepted = contacts?.filter((c) => c.accepted).length ?? 0;
  return { online, contacts: contacts ? { accepted, pending: contacts.length - accepted } : null };
}
/** What its buttons do on a page that offers nothing of its own. */
export const assistantPresses = { help: () => document.querySelector("#top-help").click(), start: () => location.assign("/session") };

/**
 * Draws the frame at once, then resolves with { user, me, name, meKnown, profileKnown } once signed in.
 * Only pages that need the profile (`profile: true`) wait for it.
 *
 * `meKnown` is false when the profile could not be read (no connection): `me` is then empty, which
 * must not be taken for a new person. `profileKnown` resolves with { me, name } once it is read.
 */
export async function appShell(page, { profile: needProfile = false } = {}) {
  // Back shows a page just as it was left: a walk that ended on leaving would still seem to listen,
  // and someone who signed out would still seem signed in. Load it afresh instead.
  addEventListener("pageshow", ({ persisted }) => persisted && location.reload());
  const top = frame(page);
  mountConnectionBanner(); // before anything waits: the wait itself may be the connection
  if (takeLeft()) tellWalkOver(page);
  const user = await firstUser;
  if (!user) {
    location.replace(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    return new Promise(() => {});
  }
  const help = mountQuickHelp(user.uid);
  top.querySelector("#top-help").onclick = () => (situation().journey() ? situation().press.help() : help.open());
  mountDrawer(page, assistantPresses);

  const avatar = (name) => {
    top.querySelector("#shell-avatar").textContent = initials(name);
    top.querySelector(".avatar-link").setAttribute("aria-label", `Settings for ${name}`);
  };
  avatar(user.displayName || user.email || "");
  let goOn;
  const waited = new Promise((resolve) => (goOn = () => resolve({ me: {}, name: user.displayName || user.email || "", meKnown: false })));
  const profileKnown = readWhenReachable(() => profile(user.uid), goOn).then((found) => {
    const me = found ?? {};
    const name = me.displayName || user.displayName || user.email || "";
    avatar(name);
    if (me.language === "kn" && !chosenHere()) setLanguage("kn"); // the profile's language, on a new device
    return { me, name, meKnown: true };
  });
  if (needProfile) setTimeout(goOn, PROFILE_WAIT_MS);
  else goOn();
  const { me, name, meKnown } = await Promise.race([needProfile ? profileKnown : waited, waited]);
  followInbox(user.uid, page);
  readings.start();
  readWhenReachable(() => contacts(user.uid), () => readings.set({ contacts: null })).then((list) => readings.set({ contacts: list }));
  // A position that a closed page could not take back from the contacts' inbox (see that module).
  readWhenReachable(() => new SharedAlerts().clearLeftovers(user.uid, (alert) => call("stopSharingLocation", alert)));
  queueMicrotask(() => {
    document.body.dataset.ready = "1"; // the page's own script has its user and runs next
  });
  return { user: user ?? auth.currentUser, me, name, meKnown, profileKnown };
}

const WALK_OVER = "Your journey has ended: it runs only while its page is open. VIGILIA is not listening now.";
/** After a live session's page was left: stays until the person has read it. */
function tellWalkOver(page) {
  const stack = statusStack();
  const notice = document.createElement("div");
  notice.className = "session-banner";
  notice.setAttribute("role", "status");
  notice.innerHTML = `<p>${WALK_OVER}</p><div class="row-actions">${page === "journey" ? "" : '<a class="btn sm" href="/session">Start another journey</a>'}<button type="button" class="sm">Hide</button></div>`;
  notice.querySelector("button").onclick = () => showIn(stack, notice, false);
  stack.append(notice);
  showIn(stack, notice, true);
}
