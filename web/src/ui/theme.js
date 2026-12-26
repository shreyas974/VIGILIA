/**
 * Light and dark theme support. Until the person toggles it, dark when the system asks for dark or it
 * is night in Bengaluru (a bright page at night dazzles, and walks home happen at night). The choice is
 * stored in localStorage (`vigiliaTheme`) and applied before first paint by
 * transitions.js so there is no flash of the wrong theme.
 */

import { skyPhase, sunAt } from "../environment/sun.js";

const KEY = "vigiliaTheme";
const COLORS = Object.freeze({ light: "#f7f4ee", dark: "#161513" });
const SUN = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>';
const MOON = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/></svg>';

function systemTheme() {
  return globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches || skyPhase(sunAt(Date.now()).altitude) === "night" ? "dark" : "light";
}

export function storedTheme() {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : null;
  } catch {
    return null;
  }
}

export function theme() {
  return document.documentElement.dataset.theme || storedTheme() || systemTheme();
}

function apply(next) {
  document.documentElement.dataset.theme = next;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", COLORS[next] ?? COLORS.light);
  dispatchEvent(new CustomEvent("vigilia:theme", { detail: next }));
}

export function setTheme(next) {
  if (next !== "light" && next !== "dark") return;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* storage blocked: this page only */
  }
  apply(next);
}

export function toggleTheme() {
  setTheme(theme() === "dark" ? "light" : "dark");
}

/** Mount a sun/moon toggle button inside every `.theme-slot` under `root`. */
export function mountThemeSwitch(root = document) {
  for (const slot of root.querySelectorAll(".theme-slot")) {
    if (slot.firstChild) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sm theme-switch";
    const sync = () => {
      const dark = theme() === "dark";
      button.innerHTML = dark ? SUN : MOON;
      button.setAttribute("aria-pressed", String(dark));
      button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
      button.title = dark ? "Light theme" : "Dark theme";
    };
    sync();
    button.onclick = () => toggleTheme();
    addEventListener("vigilia:theme", sync);
    slot.append(button);
  }
}

globalThis.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener?.("change", () => {
  if (!storedTheme()) apply(systemTheme());
});

