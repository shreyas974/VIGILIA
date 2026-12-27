/**
 * Liquid glass runtime:
 * - Injects one hidden inline SVG <filter id="vg-liquid"> per page (strict-CSP safe: no inline
 *   style sheets or style attributes; sized by .vg-svg-defs in design.css).
 * - Updates specular pointer highlights (--mx / --my via CSSOM) on hovered liquid-glass controls
 *   and glass cards.
 * - Applies subtle 3D depth tilt (up to 4 deg) toward the pointer on eligible cards, only on
 *   hover-capable desktop pointers and never under prefers-reduced-motion or during an active walk.
 */

import { stillness } from "./graphics.js";

let mounted = false;

const SHEEN = [
  ".primary:not(.danger)", ".rail-nav a[aria-current='page']", ".pet-dock-btn", ".glass:not(dialog)", ".panel", ".walk-home",
  ".ladder-steps li", ".data-col", ".companion-stage",
].join(",");

/** Cards that lean a little toward the pointer: never one with a map, a form in use, or a way to get help. */
const TILTS = [".home-grid .panel", ".ladder-steps li", ".data-col", ".street-figure", ".app-frame"].join(",");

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

function canTilt(card) {
  if (!card) return false;
  if (document.body.classList.contains("walk-active")) return false;
  if (card.querySelector(".live-map")) return false;
  const active = document.activeElement;
  if (active && card.contains(active) && active.matches("input, textarea, select")) return false;
  return true;
}

/** Mount the liquid SVG filter, specular sheen tracking and <=4 deg card tilt. */
export function mountLiquidGlass() {
  if (typeof document === "undefined" || mounted) return;
  mounted = true;
  ensureLiquidFilter();

  const fineQuery = matchMedia("(hover: hover) and (pointer: fine)");
  const reduceQuery = stillness();

  let activeTilt = null;
  let tiltBox = null;
  let activeSheen = null;
  let pendingEvent = null;
  let rafId = 0;

  function clearTilt() {
    if (!activeTilt) return;
    activeTilt.classList.remove("vg-tilting");
    activeTilt.style.transform = "";
    activeTilt = null;
    tiltBox = null;
  }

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
    const sheenEl = target?.closest?.(SHEEN) ?? null;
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

    if (reduceQuery.matches || document.body.classList.contains("walk-active")) {
      clearTilt();
      return;
    }

    const tiltEl = target?.closest?.(TILTS) ?? null;
    const eligible = tiltEl && canTilt(tiltEl) ? tiltEl : null;
    if (eligible !== activeTilt) {
      clearTilt();
      activeTilt = eligible;
      if (activeTilt) {
        tiltBox = activeTilt.getBoundingClientRect();
        activeTilt.classList.add("vg-tilting");
      }
    }
    if (activeTilt && tiltBox && tiltBox.width > 0 && tiltBox.height > 0) {
      const maxDeg = Math.min(4, Math.max(1.8, 1200 / Math.max(tiltBox.width, tiltBox.height)));
      const px = Math.max(-0.5, Math.min(0.5, (event.clientX - tiltBox.left) / tiltBox.width - 0.5));
      const py = Math.max(-0.5, Math.min(0.5, (event.clientY - tiltBox.top) / tiltBox.height - 0.5));
      const rx = (-py * maxDeg * 2).toFixed(2);
      const ry = (px * maxDeg * 2).toFixed(2);
      activeTilt.style.transform = `perspective(1000px) rotateX(${rx}deg) rotateY(${ry}deg)`;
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

  addEventListener("pointerleave", () => {
    clearTilt();
    clearSheen();
  });
  addEventListener("blur", () => {
    clearTilt();
    clearSheen();
  });
  addEventListener("scroll", () => {
    if (activeTilt) tiltBox = activeTilt.getBoundingClientRect();
  }, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      clearTilt();
    }
  });
  reduceQuery.addEventListener?.("change", () => {
    if (reduceQuery.matches) clearTilt();
  });
}
