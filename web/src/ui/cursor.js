/**
 * Live decorative cursor + magnetic buttons across all VIGILIA pages:
 * - Soft glowing dot + spring-following outer ring + short fading light trail
 * - Ring grows into a glass lens over links/buttons, turns into an I-beam over text inputs,
 *   and hides smoothly while dragging over maps or 3D canvases
 * - Magnetic pull (up to 6px) on buttons toward the cursor (never on emergency 112 controls)
 * - Native cursor stays visible at all times for accessibility and text selection
 * - Desktop fine-pointer only; completely off on touch devices, under prefers-reduced-motion,
 *   and during an active walk on session.html (body.walk-active).
 */

let mounted = false;

const INTERACTIVE_SEL = "a, button, summary, [role='button'], [role='tab'], .pet-dock-btn, label.check";
const TEXT_SEL = "input:not([type='checkbox']):not([type='radio']):not([type='range']):not([type='submit']):not([type='button']), textarea, [contenteditable='true']";
const DRAG_HIDE_SEL = ".live-map, .leaflet-container, .street-stage, .v3d, .overview-3d";
const MAGNETIC_SEL = ".primary:not(.danger), .btn:not(.danger):not(.workspace-emergency):not(.street-emergency):not(.companion-call), .guide-mic:not(:disabled), .street-steps button, [data-magnetic]";
const MAX_PULL_PX = 6;
const TRAIL_COUNT = 7;

export function startCursorEffects() {
  if (typeof document === "undefined" || mounted) return;
  const fineQuery = matchMedia("(hover: hover) and (pointer: fine)");
  const reduceQuery = matchMedia("(prefers-reduced-motion: reduce)");
  if (!fineQuery.matches || reduceQuery.matches) return;
  mounted = true;

  document.documentElement.classList.add("cursor-fx");

  const layer = document.createElement("div");
  layer.className = "vg-cursor-layer";
  layer.setAttribute("aria-hidden", "true");

  const trails = [];
  for (let i = 0; i < TRAIL_COUNT; i++) {
    const t = document.createElement("span");
    t.className = "vg-cursor-trail";
    t.style.setProperty("--ti", String(i));
    layer.append(t);
    trails.push({ el: t, x: -100, y: -100 });
  }
  const ring = document.createElement("span");
  ring.className = "vg-cursor-ring";
  const dot = document.createElement("span");
  dot.className = "vg-cursor-dot";
  layer.append(ring, dot);
  document.body.append(layer);

  let targetX = -100;
  let targetY = -100;
  let ringX = -100;
  let ringY = -100;
  let vx = 0;
  let vy = 0;
  let active = false;
  let draggingSurface = false;
  let rafId = 0;
  let magTarget = null;
  let magBox = null;

  const isDisabled = () => document.hidden || reduceQuery.matches || !fineQuery.matches || document.body.classList.contains("walk-active");

  function releaseMagnet() {
    if (!magTarget) return;
    magTarget.classList.remove("vg-magnetic-on");
    magTarget.style.transform = "";
    magTarget = null;
    magBox = null;
  }

  function syncVisibility() {
    const off = isDisabled() || !active || draggingSurface;
    layer.classList.toggle("is-visible", !off);
    if (isDisabled()) {
      releaseMagnet();
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }
  }

  function updateContext(el) {
    if (!el || !(el instanceof Element)) {
      ring.classList.remove("is-lens", "is-text");
      releaseMagnet();
      return;
    }
    const isText = Boolean(el.closest(TEXT_SEL));
    const isInteractive = !isText && Boolean(el.closest(INTERACTIVE_SEL));
    ring.classList.toggle("is-text", isText);
    ring.classList.toggle("is-lens", isInteractive);

    const nextMag = el.closest(MAGNETIC_SEL);
    if (nextMag !== magTarget) {
      releaseMagnet();
      if (nextMag && !nextMag.disabled && !isDisabled()) {
        magTarget = nextMag;
        magBox = nextMag.getBoundingClientRect();
        magTarget.classList.add("vg-magnetic-on");
      }
    }
    if (magTarget && magBox && magBox.width > 0 && magBox.height > 0) {
      const cx = magBox.left + magBox.width / 2;
      const cy = magBox.top + magBox.height / 2;
      const dx = Math.max(-MAX_PULL_PX, Math.min(MAX_PULL_PX, (targetX - cx) * 0.16));
      const dy = Math.max(-MAX_PULL_PX, Math.min(MAX_PULL_PX, (targetY - cy) * 0.22));
      magTarget.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    }
  }

  function tick() {
    rafId = 0;
    if (isDisabled() || !active) return;

    // Spring physics for the outer ring
    const stiffness = 0.22;
    const damping = 0.72;
    vx = (vx + (targetX - ringX) * stiffness) * damping;
    vy = (vy + (targetY - ringY) * stiffness) * damping;
    ringX += vx;
    ringY += vy;

    dot.style.transform = `translate3d(${targetX.toFixed(1)}px, ${targetY.toFixed(1)}px, 0)`;
    ring.style.transform = `translate3d(${ringX.toFixed(1)}px, ${ringY.toFixed(1)}px, 0)`;

    // Short fading light trail
    let prevX = targetX;
    let prevY = targetY;
    let trailMoving = false;
    for (let i = 0; i < trails.length; i++) {
      const node = trails[i];
      const ease = 0.34 - i * 0.025;
      node.x += (prevX - node.x) * ease;
      node.y += (prevY - node.y) * ease;
      const scale = Math.max(0.25, 1 - i * 0.11);
      node.el.style.transform = `translate3d(${node.x.toFixed(1)}px, ${node.y.toFixed(1)}px, 0) scale(${scale.toFixed(2)})`;
      if (Math.abs(prevX - node.x) + Math.abs(prevY - node.y) > 0.35) trailMoving = true;
      prevX = node.x;
      prevY = node.y;
    }

    const settled = Math.abs(targetX - ringX) + Math.abs(targetY - ringY) < 0.25 && Math.abs(vx) + Math.abs(vy) < 0.1 && !trailMoving;
    if (!settled) rafId = requestAnimationFrame(tick);
  }

  function wake() {
    if (!rafId && !isDisabled() && active) rafId = requestAnimationFrame(tick);
  }

  addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType === "touch" || isDisabled()) return;
      targetX = event.clientX;
      targetY = event.clientY;
      if (!active) {
        ringX = targetX;
        ringY = targetY;
        for (const node of trails) {
          node.x = targetX;
          node.y = targetY;
        }
        active = true;
        syncVisibility();
      }
      updateContext(event.target);
      wake();
    },
    { passive: true },
  );

  addEventListener(
    "pointerdown",
    (event) => {
      if (isDisabled()) return;
      ring.classList.add("is-pressed");
      if (event.target instanceof Element && event.target.closest(DRAG_HIDE_SEL)) {
        draggingSurface = true;
        syncVisibility();
      }
    },
    { passive: true },
  );

  addEventListener(
    "pointerup",
    () => {
      ring.classList.remove("is-pressed");
      if (draggingSurface) {
        draggingSurface = false;
        syncVisibility();
      }
    },
    { passive: true },
  );

  addEventListener("pointerleave", () => {
    active = false;
    draggingSurface = false;
    releaseMagnet();
    syncVisibility();
  });

  addEventListener("blur", () => {
    active = false;
    releaseMagnet();
    syncVisibility();
  });

  document.addEventListener("visibilitychange", syncVisibility);
  reduceQuery.addEventListener?.("change", syncVisibility);
  addEventListener("vigilia:walk-state", syncVisibility);
}
