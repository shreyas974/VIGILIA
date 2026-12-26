/**
 * Liquid glass runtime:
 * - Injects one hidden inline SVG <filter id="vg-liquid"> per page (strict-CSP safe: no inline
 *   style sheets or style attributes; sized by .vg-svg-defs in design.css).
 * - Updates specular pointer highlights (--mx / --my via CSSOM) on hovered liquid-glass controls
 *   and glass cards. Depth itself comes from the harbour behind the page, not from tilted cards.
 */

let mounted = false;

const SHEEN_SELECTOR = [
  ".primary:not(.danger)",
  ".guide-mic:not(:disabled)",
  ".workspace-nav a[aria-current='page']",
  ".topnav a[aria-current='page']",
  ".pet-dock-btn",
  ".rail-guide > button[data-open-guide]",
  ".glass:not(dialog):not(.topbar):not(.tabbar):not(.nav)",
  ".step-card",
  ".ladder-steps li",
  ".data-col",
  ".guide-card:not(.sos)",
  ".work-plain",
  ".walk-home",
  ".companion-stage",
  ".companion-notes",
  "[data-workspace='settings'] [data-panel]",
  "[data-workspace='contacts'] #invite-panel",
  "[data-workspace='contacts'] .contact-board > section:first-child",
  "[data-workspace='help'] .help-layout > *",
].join(",");

/** Inject the single hidden SVG displacement filter once per document. */
export function ensureLiquidFilter() {
  if (typeof document === "undefined") return null;
  const existing = document.getElementById("vg-liquid-defs");
  if (existing) return existing;
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.id = "vg-liquid-defs";
  svg.setAttribute("class", "vg-svg-defs");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.innerHTML =
    '<defs>' +
      '<filter id="vg-liquid" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">' +
        '<feTurbulence type="fractalNoise" baseFrequency="0.014 0.022" numOctaves="2" seed="7" result="noise"/>' +
        '<feGaussianBlur in="noise" stdDeviation="1.6" result="softNoise"/>' +
        '<feDisplacementMap in="SourceGraphic" in2="softNoise" scale="11" xChannelSelector="R" yChannelSelector="G"/>' +
      "</filter>" +
    "</defs>";
  document.body.prepend(svg);
  return svg;
}

/** Mount the liquid SVG filter and the highlight that follows the pointer. */
export function mountLiquidGlass() {
  if (typeof document === "undefined" || mounted) return;
  mounted = true;
  ensureLiquidFilter();

  const fineQuery = matchMedia("(hover: hover) and (pointer: fine)");

  let activeSheen = null;
  let pendingEvent = null;
  let rafId = 0;

  function clearSheen() {
    if (!activeSheen) return;
    activeSheen.classList.remove("vg-lit");
    activeSheen = null;
  }

  function frame() {
    rafId = 0;
    const event = pendingEvent;
    pendingEvent = null;
    if (!event || document.hidden || !fineQuery.matches) return;

    const target = event.target instanceof Element ? event.target : null;
    const sheenEl = target?.closest?.(SHEEN_SELECTOR) ?? null;
    if (sheenEl !== activeSheen) {
      clearSheen();
      activeSheen = sheenEl;
      if (activeSheen) activeSheen.classList.add("vg-lit");
    }
    if (activeSheen) {
      const rect = activeSheen.getBoundingClientRect();
      activeSheen.style.setProperty("--mx", `${(event.clientX - rect.left).toFixed(1)}px`);
      activeSheen.style.setProperty("--my", `${(event.clientY - rect.top).toFixed(1)}px`);
    }
  }

  addEventListener(
    "pointermove",
    (event) => {
      if (document.hidden || !fineQuery.matches) return;
      pendingEvent = event;
      if (!rafId) rafId = requestAnimationFrame(frame);
    },
    { passive: true },
  );

  addEventListener("pointerleave", clearSheen);
  addEventListener("blur", clearSheen);
}
