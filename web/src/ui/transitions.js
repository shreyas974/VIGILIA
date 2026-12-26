// Page-to-page transitions (styled in motion.css). Redirects skip the transition, and an aborted
// transition (a page that sends you on before it is shown) ends quietly instead of as an error.
// A classic script in <head>, so it is listening before the page is first shown.
// It also adds `motion-ok` to <html> on the first animation frame (see motion.css), and is the
// page's error boundary: anything that fails without its own handling shows a short, actionable
// message with Reload, instead of leaving a half-drawn page.
(() => {
  const reducedMotion = () => {
    try {
      return matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      return false;
    }
  };
  // The transition still running on this page, so a new navigation can end it cleanly instead of
  // letting the browser abort it (an uncaught InvalidStateError on fast clicks).
  let active = null;
  const quiet = (transition) => {
    if (!transition) return;
    for (const step of [transition.ready, transition.finished, transition.updateCallbackDone]) step?.catch(() => {});
  };
  const track = (transition) => {
    if (!transition) return;
    quiet(transition);
    if (reducedMotion()) {
      transition.skipTransition?.();
      return;
    }
    active = transition;
    transition.finished?.then(
      () => active === transition && (active = null),
      () => active === transition && (active = null),
    );
  };
  const skipActive = () => {
    const transition = active;
    active = null;
    transition?.skipTransition?.();
  };
  addEventListener("pageswap", (event) => {
    if (!event.viewTransition) return;
    quiet(event.viewTransition);
    if (event.activation?.navigationType === "replace" || reducedMotion()) event.viewTransition.skipTransition();
  });
  addEventListener("pagereveal", (event) => {
    if (!event.viewTransition) return;
    track(event.viewTransition);
  });
  // Any new navigation (a link, a form, or script) ends the running transition first.
  globalThis.navigation?.addEventListener?.("navigate", skipActive);
  addEventListener("click", (event) => {
    if (event.target?.closest?.("a[href]")) skipActive();
  }, true);
  addEventListener("pagehide", skipActive);
  // Same-document transitions (document.startViewTransition) go through here too.
  if (typeof document.startViewTransition === "function") {
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (...args) => {
      skipActive();
      if (reducedMotion()) {
        const update = typeof args[0] === "function" ? args[0] : args[0]?.update;
        const done = Promise.resolve().then(() => update?.());
        const skipped = { ready: Promise.reject(new DOMException("Skipped (reduced motion)", "AbortError")), finished: done, updateCallbackDone: done, skipTransition() {} };
        quiet(skipped);
        return skipped;
      }
      const transition = start(...args);
      track(transition);
      return transition;
    };
  }
  // Entrance motion hides content only once the browser is actually drawing frames, so a paused
  // or throttled page (background tab, power saving) shows everything instead of nothing.
  requestAnimationFrame(() => document.documentElement.classList.add("motion-ok"));

  // Theme chosen earlier, or dark when the system asks for it or it is night: before the first paint,
  // so nothing flashes. Pages with the harbour (<html data-scene>) also get its sky: day, gold or night.
  // The sun's height over Bengaluru is worked out here because modules load later; the same formula
  // is in environment/sun.js, and a test compares the two.
  const root = document.documentElement;
  const sunHeight = (ms) => {
    const rad = Math.PI / 180, d = ms / 86400000 - 10957.5, tilt = 23.439 * rad, lat = 12.97 * rad;
    const g = (357.529 + 0.98560028 * d) * rad;
    const l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
    const dec = Math.asin(Math.sin(tilt) * Math.sin(l)), ra = Math.atan2(Math.cos(tilt) * Math.sin(l), Math.cos(l));
    const hour = ((18.697374558 + 24.06570982441908 * d) * 15 + 77.59) * rad - ra;
    return Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hour)) / rad;
  };
  const height = sunHeight(Date.now());
  const outside = height > 9 ? "day" : height > -5 ? "gold" : "night";
  let dark = outside === "night", sky = outside;
  try {
    const saved = localStorage.getItem("vigiliaTheme");
    dark = saved === "dark" || (saved !== "light" && (dark || matchMedia("(prefers-color-scheme: dark)").matches));
    const picked = sessionStorage.getItem("vigiliaSkyTime");
    sky = { now: outside, morning: "gold", noon: "day", evening: "gold", night: "night" }[picked] ?? (dark ? "night" : outside);
  } catch {
    /* storage blocked: the time of day decides */
  }
  root.dataset.theme = dark ? "dark" : "light";
  if (root.dataset.scene === "real") sky = outside; // signed-in pages always show the present hour
  if ("scene" in root.dataset) root.dataset.sky = sky;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", "scene" in root.dataset ? { day: "#a9c9d6", gold: "#dcc3ae", night: "#0b1a29" }[sky] : dark ? "#161513" : "#f7f4ee");

  // Kannada chosen earlier: keep the page hidden until it is translated (i18n.js), at most 1.5 s.
  try {
    if (localStorage.getItem("vigiliaLang") === "kn") {
      document.documentElement.lang = "kn";
      document.documentElement.classList.add("i18n-pending");
      setTimeout(() => document.documentElement.classList.remove("i18n-pending"), 1500);
    }
  } catch {
    /* storage blocked: English */
  }

  // Keep one small "No connection, call 112" page on this device (sw.js), once this page is ready.
  // Not on 127.0.0.1, where "no connection" only means that the practice server is not running.
  if (typeof navigator === "object" && navigator.serviceWorker && !["127.0.0.1", "[::1]"].includes(location.hostname)) {
    addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {})); // without it, nothing else changes
  }

  // Scripts handle every form here. Until the one that does has loaded, a press is held back and
  // remembered (forms.js): sent the browser's own way, a form puts what was typed, a password too,
  // in the page's address. This runs after the page's own handlers, which mark it as prevented.
  addEventListener("submit", (event) => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    event.target.dataset.early = "";
    event.target.setAttribute("aria-busy", "true");
  });

  let reported = false;
  const IGNORE = /ResizeObserver loop|^Script error\.?$|AbortError|aborted/i;
  const report = (message) => {
    if (reported || IGNORE.test(message)) return;
    reported = true;
    const bar = document.createElement("div");
    bar.className = "error-bar";
    bar.setAttribute("role", "alert");
    bar.innerHTML = '<span>Part of this page didn\u2019t load. Check your connection, then reload.</span><button type="button" class="sm primary" data-reload>Reload</button><button type="button" class="sm ghost" data-dismiss aria-label="Dismiss">\u2715</button>';
    bar.querySelector("[data-reload]").onclick = () => location.reload();
    bar.querySelector("[data-dismiss]").onclick = () => bar.remove();
    const attach = () => document.body.append(bar);
    if (document.body) attach();
    else addEventListener("DOMContentLoaded", attach, { once: true });
  };
  addEventListener("error", (event) => {
    // Something could not be fetched. Without its script a page does nothing; a picture can miss.
    if (event.target?.tagName) {
      if (event.target.tagName === "SCRIPT" && event.target.src.startsWith(location.origin)) report("Script not loaded");
      return;
    }
    if (event.filename && !event.filename.startsWith(location.origin)) return; // a browser extension
    report(String(event.message ?? ""));
  }, true); // a failed fetch does not bubble
  // A cross-document transition the browser abandons before any page script sees it (fast clicks:
  // "Transition was aborted because of invalid state. Page already revealed") rejects with no
  // handler anyone could attach; it is expected, so it is handled here instead of logged.
  const transitionAbort = (reason) =>
    reason instanceof DOMException && (reason.name === "InvalidStateError" || reason.name === "AbortError") && /transition/i.test(reason.message);
  addEventListener("unhandledrejection", (event) => {
    if (transitionAbort(event.reason)) {
      event.preventDefault();
      return;
    }
    report(String(event.reason?.message ?? event.reason ?? ""));
  });
})();
