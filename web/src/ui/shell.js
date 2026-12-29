/**
 * The frame of every signed-in page: the menu on the left (at the bottom on phones), the page's name,
 * "I need help", language, look and account, and the assistant in a drawer. `appShell(page)` draws it and
 * returns the signed-in user; signed-out visitors go to the log-in page.
 */

import { auth, call, contacts, firstUser, profile, watchContacts, watchInbox, watchSeen } from "../firebase.js";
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
import { companion, petPicture } from "./pets.js";
import { mountDock } from "./dock.js";
import { riseOnScroll } from "./motion.js";

export { LOGO, esc, icon, logoHtml } from "./icons.js";

/** The menu: [page, address, name, icon]. */
const NAV = [
  ["home", "/app", "Overview", "home"],
  ["assistant", "/assistant", "AI Companion", "pet"],
  ["journey", "/session", "Journey", "route"],
  ["contacts", "/contacts", "Contacts", "contacts"],
  ["insights", "/insights", "Insights", "insights"],
  ["activity", "/activity", "History", "activity"],
  ["nearby", "/nearby", "Nearby help", "nearby"],
  ["citymap", "/map", "City map", "route"],
  ["research", "/research", "Research", "flask"],
  ["help", "/help", "Help", "help"],
  ["settings", "/settings", "Settings", "settings"],
];
const TABS = ["home", "journey", "assistant", "contacts"]; // at the bottom of a phone, in this order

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

/** Where somebody may need help quickly there is no pet: a plain button opens the assistant. */
const NO_PET = new Set(["journey", "help"]);
/** Here the companion stands in the page itself, with the assistant beside it. */
const HAS_STAGE = new Set(["home", "assistant"]);
/** Here it looks over the card. */
const HAS_PEEK = new Set(["setup", "invite"]);

/** Draw the frame. Returns the parts the rest needs. */
function frame(page) {
  const skip = document.createElement("a");
  Object.assign(skip, { className: "skip-link", href: "#main", textContent: "Skip to main content" });
  const rail = document.createElement("aside");
  rail.className = "rail";
  rail.innerHTML = `<a class="brand" href="/app" aria-label="VIGILIA home">${logoHtml()}</a>
    <nav class="rail-nav" aria-label="Main">${links(NAV, page)}</nav>
    <p class="rail-note tiny">A student research prototype, not an emergency service.</p>`;
  const top = document.createElement("header");
  top.className = "top";
  top.innerHTML = `<a class="brand top-brand" href="/app" aria-label="VIGILIA home">${logoHtml()}</a>
    <span class="top-page">${NAV.find(([id]) => id === page)?.[2] ?? ""}</span>
    <div class="top-right">
      <span class="lang-slot"></span><span class="theme-slot"></span>
      <a class="avatar-link" href="/settings" aria-label="Settings"><span class="avatar" id="shell-avatar"></span></a>
      <button type="button" class="danger top-help" id="top-help">${icon("lifebuoy")}<span>I need help</span></button>
    </div>`;
  const tabs = document.createElement("nav");
  tabs.className = "tabs";
  tabs.setAttribute("aria-label", "Main");
  const rest = NAV.filter(([id]) => !TABS.includes(id));
  tabs.innerHTML = `${links(TABS.map((id) => NAV.find(([other]) => other === id)), page).replace("AI Companion", "Companion")}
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
  if (!NO_PET.has(page)) petInMenu(document.querySelectorAll('[data-nav="assistant"] .icon'));
  mountThemeSwitch(top);
  mountLanguageSwitch(top);
  addEventListener("vigilia:walk-state", ({ detail }) => {
    top.querySelector("#top-help").hidden = detail.active; // the journey has its own, always on screen
  });
  return top;
}

/** The chosen pet's face stands for the companion in the menu. */
function petInMenu(icons) {
  for (const drawn of icons) {
    const face = document.createElement("span");
    face.className = "nav-pet";
    face.setAttribute("aria-hidden", "true");
    drawn.replaceWith(face);
    const draw = () => (face.innerHTML = petPicture(companion().pet, { pose: "face" }));
    draw();
    addEventListener("vigilia:pet", draw);
  }
}

let companionHere = null;
/** The page's one companion (../assistant/core.js), made when it is first needed. */
export async function companionOf() {
  await new Promise((resolve) => setTimeout(resolve, 0)); // `appShell` starts it right after the page's own script
  return companionHere;
}
/**
 * The companion is part of every page: it goes on with what the last page left, listens for its name if that is
 * switched on, and speaks first for a real event. It loads after the page and nothing waits for it.
 */
function startCompanion(page, uid, name) {
  companionHere ??= (async () => {
    const [{ Companion }, { mountStrip }, { watchAhead }] = await Promise.all([import("../assistant/core.js"), import("../assistant/strip.js"), import("../assistant/ahead.js")]);
    const companion = new Companion({ page, uid, name, readings: () => readings.now, read: assistantReads, press: assistantPresses });
    mountStrip(companion, () => Boolean(here?.visible() || drawerOpen?.()));
    await companion.check();
    watchAhead(companion, { readings, uid, watchSeen });
    companion.goOn();
    return companion;
  })();
  companionHere.catch(() => (companionHere = null));
  return companionHere;
}
let drawerOpen = null;

let here = null; // the assistant in the page itself, if it has one
/** A page with the assistant in it says so, and nothing opens a drawer over it. */
export function assistantIsHere(panel) {
  here = panel;
}

/** The ways to the assistant: the pet in the corner, or a button in the top bar. It opens nothing (no microphone) by itself. */
function mountDrawer(page, start) {
  const drawer = document.createElement("aside");
  drawer.className = "drawer";
  drawer.id = "assistant-drawer";
  drawer.hidden = true;
  drawer.setAttribute("aria-label", "Assistant");
  drawer.innerHTML = `<header class="sheet-head"><h2>Assistant</h2>${NO_PET.has(page) ? "" : '<button type="button" class="sm" data-pet-do="tour">Show me around</button>'}<button type="button" class="icon-button ghost" aria-label="Close">${icon("x")}</button></header><div></div>`;
  let panel = null, open = null;
  drawerOpen = () => !drawer.hidden;
  const show = async (on) => {
    drawer.hidden = !on;
    open.setAttribute("aria-expanded", String(on));
    if (!on) {
      panel?.close();
      open.focus();
      return;
    }
    if (!panel) {
      const [{ mountAssistant }, companion] = await Promise.all([import("../assistant/panel.js"), start()]);
      panel = mountAssistant(drawer.lastElementChild, companion);
    }
    await panel.check();
    panel.focus();
  };
  const ask = () => {
    if (here) here.focus();
    else show(drawer.hidden).catch(() => say("The assistant could not be loaded. Check your connection."));
  };
  if (NO_PET.has(page)) {
    open = document.createElement("button");
    open.type = "button";
    open.className = "ask-open";
    open.setAttribute("aria-label", "Ask VIGILIA");
    open.innerHTML = `${icon("mic")}<span>Ask VIGILIA</span>`;
    open.onclick = ask;
    document.querySelector(".top-right").prepend(open);
  } else if (!HAS_STAGE.has(page) && !HAS_PEEK.has(page)) open = mountDock({ onPress: ask, page });
  if (open) {
    open.setAttribute("aria-expanded", "false");
    open.setAttribute("aria-controls", drawer.id);
    document.body.append(drawer);
  }
  drawer.querySelector(".icon-button").onclick = () => show(false);
  drawer.querySelector("[data-pet-do]")?.addEventListener("click", () => show(false));
  document.addEventListener("vigilia:pet-do", ({ detail }) => detail.what === "tour" && !drawer.hidden && show(false));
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
  let called = user.displayName || "";
  const start = () => startCompanion(page, user.uid, () => called);
  mountDrawer(page, start);
  if (!NO_PET.has(page)) riseOnScroll(".panel, .page-head ~ .table-wrap");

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
    called = me.displayName || user.displayName || "";
    if (me.language === "kn" && !chosenHere()) setLanguage("kn"); // the profile's language, on a new device
    return { me, name, meKnown: true };
  });
  if (needProfile) setTimeout(goOn, PROFILE_WAIT_MS);
  else goOn();
  const { me, name, meKnown } = await Promise.race([needProfile ? profileKnown : waited, waited]);
  followInbox(user.uid, page);
  readings.start();
  readWhenReachable(() => contacts(user.uid), () => readings.set({ contacts: null })).then((list) => {
    readings.set({ contacts: list });
    watchContacts(user.uid, (now, { known }) => known && readings.set({ contacts: now })); // somebody accepts meanwhile
  });
  // A position that a closed page could not take back from the contacts' inbox (see that module).
  readWhenReachable(() => new SharedAlerts().clearLeftovers(user.uid, (alert) => call("stopSharingLocation", alert)));
  queueMicrotask(() => {
    document.body.dataset.ready = "1"; // the page's own script has its user and runs next
    setTimeout(() => start().catch(() => {}), 0);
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
