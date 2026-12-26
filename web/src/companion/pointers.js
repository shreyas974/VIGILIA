/**
 * The things on the pages that the companion may point at. It only shows where something is: it scrolls there,
 * marks it and puts the keyboard on it. It never presses anything, so whatever has consequences stays the
 * person's own tap. The list is closed: neither a spoken phrase nor the optional AI can name anything else.
 */
import { selectPageTool } from "../guide/voice-actions.js";

/** page: where it is (null: on every page) · path, view: how to get there · selector: what is marked */
export const POINTERS = Object.freeze({
  call: { page: null, selector: '.workspace-emergency, .street-emergency, a[href="tel:112"]' },
  language: { page: null, selector: ".lang-switch" },
  theme: { page: null, selector: ".theme-switch" },
  readings: { page: "home", path: "/app", selector: "#now" },
  walkSignal: { page: "home", path: "/app", selector: "#walk-now" },
  addContact: { page: "contacts", path: "/contacts", selector: "#add" },
  startWalk: { page: "sessions", path: "/session", selector: "#start" },
  checkIn: { page: "sessions", path: "/session", selector: "#walk-companion-options" },
  myArea: { page: "nearby", path: "/nearby", selector: "#pick" },
  petName: { page: "settings", path: "/settings", view: "pet", selector: "#pet-name" },
  graphics: { page: "settings", path: "/settings", view: "profile", selector: "select[name=graphics]" },
  weatherSwitch: { page: "settings", path: "/settings", view: "privacy", selector: "#weather-switch" },
  exportData: { page: "settings", path: "/settings", view: "privacy", selector: "#export-data" },
  signOut: { page: "settings", path: "/settings", view: "profile", selector: "#signout" },
  deleteAccount: { page: "settings", path: "/settings", view: "profile", selector: "#to-delete" },
});
export const isPointer = (id) => typeof id === "string" && Object.hasOwn(POINTERS, id);

const MARK_MS = 6000;
let marked = null, timer = 0;
const seen = (el) => el.getClientRects().length > 0 && !el.closest("[hidden]");
const FOCUSABLE = "a[href], button, input, select, textarea";

/**
 * Shows where `id` is. Returns "here" once it is marked, the address to open first when it is on another
 * page, or null when it is not on the list or not on the screen at the moment.
 */
export function pointAt(id, page, doc = document) {
  if (!isPointer(id)) return null;
  const { page: home, path, view, selector } = POINTERS[id];
  if (home && home !== page) return `${path}?show=${id}`;
  if (view) selectPageTool(doc, view, page);
  const target = [...doc.querySelectorAll(selector)].find(seen);
  if (!target) return null;
  clearTimeout(timer);
  marked?.classList.remove("is-pointed");
  marked = target;
  target.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  target.classList.add("is-pointed");
  (target.matches(FOCUSABLE) ? target : target.querySelector(FOCUSABLE))?.focus({ preventScroll: true });
  timer = setTimeout(() => target.classList.remove("is-pointed"), MARK_MS);
  const box = target.getBoundingClientRect();
  dispatchEvent(new CustomEvent("vigilia:point", { detail: { x: box.left + box.width / 2, y: box.top + box.height / 2 } })); // the companion looks there
  return "here";
}

/** Somebody came here to be shown something: "/contacts?show=addContact". Read once, then out of the address. */
export function pointerFromAddress() {
  const params = new URLSearchParams(location.search), id = params.get("show");
  if (!id) return null;
  params.delete("show");
  history.replaceState(history.state, "", `${location.pathname}${params.size ? `?${params}` : ""}${location.hash}`);
  return isPointer(id) ? id : null;
}
