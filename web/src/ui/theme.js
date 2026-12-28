/**
 * Light and dark looks. The page follows the system until the person chooses; the choice is stored in
 * localStorage (`vigiliaTheme`) and applied before the first paint by transitions.js.
 */

const KEY = "vigiliaTheme";
const COLORS = Object.freeze({ light: "#f8f1e5", dark: "#161513" });
const SUN = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>';
const MOON = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/></svg>';

function systemTheme() {
  return globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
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

/** The new look opens as a circle from the switch, where the browser can do that and motion is wanted. */
function turnWith(button) {
  const root = document.documentElement;
  if (!document.startViewTransition || root.hasAttribute("data-still") || matchMedia("(prefers-reduced-motion: reduce)").matches) return toggleTheme();
  const box = button.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2, far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root.dataset.turning = "";
  const turn = document.startViewTransition(toggleTheme);
  turn.ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] }, { duration: 620, easing: "cubic-bezier(0.4, 0, 0.2, 1)", pseudoElement: "::view-transition-new(root)" }), () => {});
  turn.finished.finally(() => delete root.dataset.turning).catch(() => {});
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
    button.onclick = () => turnWith(button);
    addEventListener("vigilia:theme", sync);
    slot.append(button);
  }
}

globalThis.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener?.("change", () => {
  if (!storedTheme()) apply(systemTheme());
});
