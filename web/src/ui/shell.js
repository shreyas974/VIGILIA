/**
 * The signed-in app shell: the glass sidebar (Overview, Sessions, Contacts, Activity, Nearby help,
 * Research, Settings), the top bar (city and initials) and, on phones, a
 * bottom tab bar (Home, Session, Contacts, Help). `appShell(page)` draws it and returns the signed-in
 * user, sending signed-out visitors to the log-in page.
 */

import { LOCAL, auth, call, firebaseApp, firstUser, profile, watchInbox } from "../firebase.js";
import { SharedAlerts } from "../session/shared-alerts.js";
import { takeLeft } from "../session/left-walk.js";
import { readWhenReachable } from "../connection.js";
import { mountConnectionBanner, showIn, statusStack } from "./connection-banner.js";
import { chosenHere, mountLanguageSwitch, setLanguage, t } from "../i18n.js";
import { mountThemeSwitch } from "./theme.js";
import { PETS, PET_NAMES, calledName, choosePet, currentPet, petSvg } from "./pets.js";
import { mountWorkspace, workspaceLinks } from "./workspace.js";
import { mountLiquidGlass } from "./glass.js";
import { startCursorEffects } from "./cursor.js";
import { mountCompanionDock } from "./companion-dock.js";
import { mountPlace } from "./place.js";
import { readings } from "../companion/readings.js";

const PATHS = {
  home: '<path d="M4 11 12 4.5 20 11v8.5a1 1 0 0 1-1 1h-4.5V15h-5v5.5H5a1 1 0 0 1-1-1z"/>',
  sessions: '<path d="M7 4.5v15l12-7.5z"/>',
  contacts: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9.5" r="2.4"/><path d="M16 14.6c2.6-.3 4.2 1.4 4.6 4.4"/>',
  activity: '<path d="M5 19v-6M10 19V9M15 19v-9M20 19V5"/>',
  nearby: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  research: '<path d="M9 3.5h6M10 3.5v6L4.8 18.6A1.6 1.6 0 0 0 6.2 21h11.6a1.6 1.6 0 0 0 1.4-2.4L14 9.5v-6"/><path d="M7.5 15h9"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2.2-2.4 3.7"/><circle cx="12" cy="17.3" r="0.6" fill="currentColor"/>',
  pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  flask: '<path d="M9 3.5h6M10 3.5v6L4.8 18.6A1.6 1.6 0 0 0 6.2 21h11.6a1.6 1.6 0 0 0 1.4-2.4L14 9.5v-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r="0.7" fill="currentColor"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  chat: '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-4.2A2.5 2.5 0 0 1 4 14.5z"/><circle cx="8.5" cy="10.5" r="0.8" fill="currentColor"/><circle cx="12" cy="10.5" r="0.8" fill="currentColor"/><circle cx="15.5" cy="10.5" r="0.8" fill="currentColor"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  pet: '<ellipse cx="6" cy="8" rx="2" ry="2.7"/><ellipse cx="11" cy="5.8" rx="2" ry="2.7"/><ellipse cx="16" cy="6.5" rx="2" ry="2.7"/><ellipse cx="20" cy="10" rx="1.8" ry="2.5"/><path d="M6.5 17c0-2 3.5-5.5 6-5.5s6 3.5 6 5.5c0 2-1.4 2.8-3.4 2-1.7-.7-3.5-.7-5.2 0-2 .8-3.4 0-3.4-2z"/>',
  mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',
  route: '<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8 17c6 0 2-9 8-10"/>',
  walk: '<circle cx="13.5" cy="4.5" r="1.8"/><path d="M10 21l2-6 2.5 2.5V21M8 12l2.5-4h3.5l2 3.5 2.5 1M10.5 8 9 14l3 1"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  shield: '<path d="M12 3.5 19 6v5.5c0 4.4-3 8-7 9.5-4-1.5-7-5.1-7-9.5V6z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  cross: '<path d="M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z"/>',
  pill: '<rect x="3.5" y="8.5" width="17" height="7" rx="3.5" transform="rotate(-40 12 12)"/><path d="m9.5 9.5 5 5"/>',
  phone: '<path d="M6.6 3.5h3l1.6 4.2-2 1.4a11.5 11.5 0 0 0 5.7 5.7l1.4-2 4.2 1.6v3a2 2 0 0 1-2.2 2A17.5 17.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  share: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13"/>',
  user: '<circle cx="12" cy="8.5" r="3.6"/><path d="M4.8 20c.9-3.8 3.7-5.8 7.2-5.8s6.3 2 7.2 5.8"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4 7 8 6 8-6"/>',
  eye: '<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  log: '<rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/>',
  lifebuoy: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="m5.6 5.6 3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6"/>',
  layers: '<path d="m12 4 8.5 4.5L12 13 3.5 8.5z"/><path d="m3.5 12.5 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5"/>',
  wave: '<path d="M4 12h1M7 9v6M10 6v12M13 9v6M16 7.5v9M19 10.5v3"/>',
  sun: '<circle cx="12" cy="12" r="3.8"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"/>',
  moon: '<path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z"/>',
};

/** An inline icon (24px grid, 1.5 stroke). */
export function icon(name, cls = "icon") {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] ?? ""}</svg>`;
}

export const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Brand logo: solid V mark (lamp gold on dark, evergreen on light via CSS). */
export function logoHtml() {
  return '<span class="logo"><svg viewBox="0 0 40 34" aria-hidden="true"><path d="M3 3h9l8 18 8-18h9L24 31h-8z" fill="currentColor"/></svg><b>VIGILIA</b></span>';
}
export const LOGO = logoHtml();

// The main links, centred in the top bar on computers (Settings is under the avatar).
const NAV = [
  ["home", "/app", "Overview", "home"],
  ["sessions", "/session", "Sessions", "sessions"],
  ["contacts", "/contacts", "Contacts", "contacts"],
  ["activity", "/activity", "Activity", "activity"],
  ["nearby", "/nearby", "Nearby help", "nearby"],
  ["research", "/research", "Research", "research"],
  ["help", "/help", "Help", "help"],
  ["settings", "/settings", "Settings", "settings"],
];
const TABS = [
  ["home", "/app", "Home", "home"],
  ["sessions", "/session", "Session", "sessions"],
  ["contacts", "/contacts", "Contacts", "contacts"],
  ["nearby", "/nearby", "Nearby help", "nearby"],
];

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

/** Draw the top bar (logo, the main links centred, then language, city and account) and the phone
 * tab bar at once, then return { user, me, name, meKnown, profileKnown } once signed in
 * (signed-out visitors go to the log-in page). Drawing first keeps the layout from jumping.
 * Only pages that use the profile (`profile: true`) wait for it; the others go on as soon as the
 * person is known, and the avatar fills in when the profile arrives.
 *
 * `meKnown` is false when the profile could not be read (no connection): `me` is then empty, which
 * must not be taken for a new person. `profileKnown` resolves with { me, name } once it is read. */
export async function appShell(page, { profile: needProfile = false } = {}) {
  // Back shows a page just as it was left: a walk that ended on leaving would still seem to listen,
  // and someone who signed out would still seem signed in. Load it afresh instead.
  addEventListener("pageshow", ({ persisted }) => persisted && location.reload());
  const skip = document.createElement("a");
  skip.className = "skip-link";
  skip.href = "#main";
  skip.textContent = "Skip to main content";
  const top = document.createElement("header");
  top.className = "topbar glass";
  const links = workspaceLinks(NAV, page, icon, BADGE);
  const petLabel = '<span data-workspace-word="companion" translate="no"></span>';
  const companionCurrent = page === "companion" ? ' aria-current="page"' : "";
  const companionItem = `<a class="companion-nav" href="/companion" data-companion-nav${companionCurrent}>${icon("pet")}${petLabel}</a>`;
  top.innerHTML = `<a class="brand mobile-brand" href="/app" aria-label="VIGILIA overview">${logoHtml()}</a>
    <div class="workspace-crumb" aria-hidden="true" translate="no"><b data-workspace-word="page"></b></div>
    <div class="top-right">
      <a class="btn workspace-emergency" href="tel:112">${icon("phone")}<span>Call 112</span></a>
      <span class="theme-slot"></span><span class="lang-slot"></span>
      <a class="avatar-link" href="/settings" aria-label="Settings"><span class="avatar" id="shell-avatar"></span></a>
      <details class="workspace-menu"><summary aria-label="Menu">${icon("layers")}</summary>
       <nav class="workspace-nav" aria-label="Menu">${companionItem}${links}</nav></details>
    </div>`;
  const rail = document.createElement("aside");
  rail.className = "workspace-rail";
  rail.innerHTML = `<a class="brand" href="/app" aria-label="VIGILIA overview">${logoHtml()}</a>
    <p class="rail-label" translate="no" data-workspace-word="eyebrow"></p>
    <nav class="workspace-nav" aria-label="Main">${companionItem}${links}</nav>
    <div class="rail-guide"><a class="rail-pet-art" href="/settings#companion" data-pet-art data-pet-class="rail-pet-svg" data-customise-pet>${petSvg(currentPet(), { className: "rail-pet-svg" })}</a><b class="rail-pet-title"><span data-pet-name translate="no">${esc(calledName())}</span><span translate="no" data-workspace-word="companion"></span></b>
      <p translate="no" data-workspace-word="guideHint"></p>
      <button class="btn" type="button" data-open-guide disabled>${icon("mic")}<span translate="no" data-workspace-word="talk"></span></button>
      <details class="pet-picker"><summary translate="no" data-workspace-word="choosePet"></summary>
       <div class="pet-options" role="radiogroup" translate="no">${PETS.map((pet) => `<button type="button" role="radio" data-pet-choice="${pet}">${petSvg(pet, { className: "pet-option-svg" })}<span></span></button>`).join("")}</div>
       <a class="pet-customise" href="/settings#companion" translate="no" data-workspace-word="customisePet"></a>
      </details>
    </div>`;
  const tabs = document.createElement("nav");
  tabs.className = "tabbar glass";
  tabs.setAttribute("aria-label", "Main");
  tabs.innerHTML = TABS.map(([id, href, label, ic]) => `<a href="${href}" data-nav="${id}"${id === page ? ' aria-current="page"' : ""}>${icon(ic)}<span>${label}</span>${id === "contacts" ? BADGE : ""}</a>`).join("");
  document.body.classList.add("app");
  document.body.dataset.workspace = page;
  document.body.prepend(skip, top, rail);
  mountThemeSwitch(top);
  mountLanguageSwitch(top);
  document.body.append(tabs);
  mountWorkspace(page, icon);
  mountPetPicker(rail);
  mountLiquidGlass();
  startCursorEffects();
  const place = mountPlace(page, mountCompanionDock({ page }));
  mountConnectionBanner(); // before anything waits: the wait itself may be the connection
  if (takeLeft()) tellWalkOver(page);
  if (page === "sessions") document.addEventListener("click", (event) => {
    if (!event.target.closest?.("[data-companion-nav], [data-dock-link]")) return;
    const controller=globalThis.vigiliaSession?.session?.controller;
    const active=[...document.querySelectorAll('[data-view="active"],[data-view="check"]')].some(node=>!node.hidden);
    if ((controller && !controller.ended) || active || document.querySelector("#start")?.disabled) {
      event.preventDefault();
      say(document.documentElement.lang==="kn"
        ? "ಧ್ವನಿ ಸಹಚರವನ್ನು ತೆರೆಯುವ ಮೊದಲು ನಡಿಗೆಯನ್ನು ಮುಗಿಸಿ."
        : "Finish your walk before opening the AI Companion.");
    }
  });
  const user = await firstUser;
  if (!user) {
    location.replace(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    return new Promise(() => {});
  }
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
  import("./assistant.js").then(({ mountAssistant }) => {
    mountAssistant({ page, firebaseApp, local: LOCAL });
    for (const button of document.querySelectorAll(".rail-guide button, .companion-nav[data-open-guide]")) button.disabled = false;
  }).catch(() => {});
  followInbox(user.uid, page);
  readings.start();
  place?.begin();
  // A position that a closed page could not take back from the contacts' inbox (see that module).
  readWhenReachable(() => new SharedAlerts().clearLeftovers(user.uid, (alert) => call("stopSharingLocation", alert)));
  queueMicrotask(() => {
    document.body.dataset.ready = "1"; // the page's own script has its user and runs next
  });
  return { user: user ?? auth.currentUser, me, name, meKnown, profileKnown };
}

const WALK_OVER = "Your live session has ended: it runs only while its page is open. VIGILIA is not listening now.";
/** After a live session's page was left: stays until the person has read it. */
function tellWalkOver(page) {
  const stack = statusStack();
  const notice = document.createElement("div");
  notice.className = "session-banner";
  notice.setAttribute("role", "status");
  notice.innerHTML = `<p>${WALK_OVER}</p><div class="row-actions">${page === "sessions" ? "" : '<a class="btn sm" href="/session">Start another session</a>'}<button type="button" class="sm">Hide</button></div>`;
  notice.querySelector("button").onclick = () => showIn(stack, notice, false);
  stack.append(notice);
  showIn(stack, notice, true);
}

/** The pet picker in the sidebar: six pets, one chosen, kept on this device. */
function mountPetPicker(rail) {
  const label = () => {
    const names = PET_NAMES[document.documentElement.lang === "kn" ? "kn" : "en"];
    const chosen = currentPet();
    for (const button of rail.querySelectorAll("[data-pet-choice]")) {
      const pet = button.dataset.petChoice;
      button.querySelector("span").textContent = names[pet];
      button.setAttribute("aria-checked", String(pet === chosen));
    }
    const pet = names[chosen];
    for (const link of rail.querySelectorAll("[data-customise-pet]")) link.setAttribute("aria-label", document.documentElement.lang === "kn" ? `${pet}: ಹೆಸರು ಮತ್ತು ಕಾಲರ್ ಬದಲಿಸಿ` : `${pet}: change its name and collar`);
  };
  rail.addEventListener("click", (event) => {
    const button = event.target.closest?.("[data-pet-choice]");
    if (!button) return;
    choosePet(button.dataset.petChoice);
    label();
  });
  addEventListener("vigilia:language", label);
  addEventListener("vigilia:pet", label);
  label();
}
