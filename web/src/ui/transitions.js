// Page-to-page transitions (styled in motion.css). Redirects skip the transition, and an aborted
// transition (a page that sends you on before it is shown) ends quietly instead of as an error.
// A classic script in <head>, so it is listening before the page is first shown.
// It also adds `motion-ok` to <html> on the first animation frame (see motion.css), and is the
// page's error boundary: anything that fails without its own handling shows a short, actionable
// message with Reload, instead of leaving a half-drawn page.
(() => {
  const quiet = (transition) => {
    if (!transition) return;
    for (const step of [transition.ready, transition.finished, transition.updateCallbackDone]) step?.catch(() => {});
  };
  addEventListener("pageswap", (event) => {
    quiet(event.viewTransition);
    if (event.activation?.navigationType === "replace") event.viewTransition?.skipTransition();
  });
  addEventListener("pagereveal", (event) => quiet(event.viewTransition));
  // Entrance motion hides content only once the browser is actually drawing frames, so a paused
  // or throttled page (background tab, power saving) shows everything instead of nothing.
  requestAnimationFrame(() => document.documentElement.classList.add("motion-ok"));

  // Theme chosen earlier (or system dark mode): apply before first paint to prevent a flash.
  try {
    const savedTheme = localStorage.getItem("vigiliaTheme");
    const dark = savedTheme === "dark" || (savedTheme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#1c1612" : "#f7efe2");
  } catch {
    /* storage blocked: light */
  }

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
    if (event.filename && !event.filename.startsWith(location.origin)) return; // a browser extension
    report(String(event.message ?? ""));
  });
  addEventListener("unhandledrejection", (event) => report(String(event.reason?.message ?? event.reason ?? "")));
})();
