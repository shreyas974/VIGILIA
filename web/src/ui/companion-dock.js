/**
 * Living AI Companion Dock + Shared Reaction Engine.
 *
 * Pure state/geometry functions are exported at the top so Node unit tests can exercise every
 * transition, corner snap, eye clamp, head tilt, idle/sleep timer, petting detector, night hour
 * rule, and aria-live throttle without a browser DOM.
 */

import { petStateFor } from "../guide/controller.js";
import { mountGuide } from "../guide/panel.js";
import { say } from "../guide/strings.js";
import { pageTool, selectPageTool } from "../guide/voice-actions.js";
import { burstParticles } from "./ambient.js";
import { companion, currentPet, petSvg } from "./pets.js";

/* ===================== Pure state & geometry logic (tested in Node) ===================== */

export const DOCK_STORAGE_KEY = "vigiliaDock";
export const CORNERS = Object.freeze(["bottom-right", "bottom-left", "top-right", "top-left"]);
export const IDLE_YAWN_MS = 20_000;
export const IDLE_SLEEP_MS = 45_000;
export const ANNOUNCE_COOLDOWN_MS = 5_000;

/** Snap a point (x, y) inside a viewport (width, height) to the nearest screen corner. */
export function snapCorner(x, y, width, height) {
  const right = x >= width / 2;
  const bottom = y >= height / 2;
  if (bottom && right) return "bottom-right";
  if (bottom && !right) return "bottom-left";
  if (!bottom && right) return "top-right";
  return "top-left";
}

/** Clamp eye gaze vector (dx, dy) inside a circle of radius `maxRadius` (SVG units / px). */
export function clampEyeOffset(dx, dy, maxRadius = 3.2, sensitivity = 0.018) {
  const sx = dx * sensitivity;
  const sy = dy * sensitivity;
  const dist = Math.hypot(sx, sy);
  if (dist <= maxRadius || dist === 0) return { x: Number(sx.toFixed(2)), y: Number(sy.toFixed(2)) };
  const scale = maxRadius / dist;
  return { x: Number((sx * scale).toFixed(2)), y: Number((sy * scale).toFixed(2)) };
}

/** Compute head tilt angle (degrees) when pointer is within `radius` px, else 0. */
export function computeHeadTilt(dx, dy, radius = 300, maxDeg = 9) {
  const dist = Math.hypot(dx, dy);
  if (dist >= radius || radius <= 0) return 0;
  const strength = 1 - dist / radius;
  const angle = Math.max(-1, Math.min(1, dx / Math.max(40, radius * 0.6))) * maxDeg * strength;
  return Number(angle.toFixed(2));
}

/** Night lantern hours: 19:00 through 05:59 local time. */
export function isNightHour(hour) {
  const h = ((Number(hour) % 24) + 24) % 24;
  return h >= 19 || h < 6;
}

/** Load dock preferences ({ corner, collapsed }) safely from storage. */
export function loadDockPrefs(storage) {
  const defaults = { corner: "bottom-right", collapsed: false };
  if (!storage) return defaults;
  try {
    const parsed = JSON.parse(storage.getItem(DOCK_STORAGE_KEY) ?? "null");
    if (!parsed || typeof parsed !== "object") return defaults;
    return {
      corner: CORNERS.includes(parsed.corner) ? parsed.corner : defaults.corner,
      collapsed: Boolean(parsed.collapsed),
    };
  } catch {
    return defaults;
  }
}

/** Save dock preferences safely to storage. */
export function saveDockPrefs(storage, prefs) {
  const clean = {
    corner: CORNERS.includes(prefs?.corner) ? prefs.corner : "bottom-right",
    collapsed: Boolean(prefs?.collapsed),
  };
  try {
    storage?.setItem?.(DOCK_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    /* storage blocked */
  }
  return clean;
}

/** Enforce at most one polite live announcement every `cooldownMs` (default 5s). */
export function shouldAnnounce(lastText, lastAt, nextText, now, cooldownMs = ANNOUNCE_COOLDOWN_MS) {
  if (!nextText || !String(nextText).trim()) return false;
  if (nextText === lastText && now - lastAt < cooldownMs * 2) return false;
  if (lastAt > 0 && now - lastAt < cooldownMs) return false;
  return true;
}

/** Initial pure companion reaction state. */
export function createCompanionState(now = 0, { hour = 12, walkActive = false } = {}) {
  return {
    guideState: "idle",
    mood: "idle",
    moodUntil: 0,
    sway: "none",
    lastActivityAt: now,
    clicks: [],
    petDirection: 0,
    petReversals: [],
    petLastX: null,
    night: isNightHour(hour),
    walkActive: Boolean(walkActive),
  };
}

/** Resolve the single dominant visual mood to render on the pet. */
export function visualMood(state) {
  if (!state) return "idle";
  if (state.walkActive) return "calm";
  if (state.guideState && state.guideState !== "idle") return state.guideState;
  return state.mood || "idle";
}

/**
 * Pure reducer for companion reactions.
 * Returns `{ state, announceKey }` where `announceKey` is a strings.js key or null.
 */
export function reduceCompanionState(prev, event, now = 0) {
  if (!event || typeof event !== "object") return { state: prev, announceKey: null };
  let state = { ...prev };
  let announceKey = null;

  if (event.type === "hour") {
    state.night = isNightHour(event.hour);
    return { state, announceKey: null };
  }

  if (event.type === "walk") {
    state.walkActive = Boolean(event.active);
    if (state.walkActive) {
      state.mood = "idle";
      state.moodUntil = 0;
      state.sway = "none";
    }
    return { state, announceKey: null };
  }

  if (event.type === "guide") {
    const nextGuide = typeof event.guideState === "string" ? event.guideState : petStateFor(event.detail);
    if (nextGuide !== state.guideState) {
      state.guideState = nextGuide;
      state.lastActivityAt = now;
      if (nextGuide === "listening") announceKey = "dock.announce.listening";
      else if (nextGuide === "thinking") announceKey = "dock.announce.thinking";
      else if (nextGuide === "speaking") announceKey = "dock.announce.speaking";
    }
    return { state, announceKey };
  }

  // While a live walk is running, keep the pet calm and skip playful interruptions.
  if (state.walkActive) {
    return { state, announceKey: null };
  }

  const wakeIfResting = () => {
    if (state.mood === "sleep" || state.mood === "yawn") {
      const wasSleeping = state.mood === "sleep";
      state.mood = "wake";
      state.moodUntil = now + 450;
      if (wasSleeping) announceKey = "dock.announce.wake";
    }
    state.lastActivityAt = now;
  };

  switch (event.type) {
    case "activity": {
      wakeIfResting();
      break;
    }
    case "hover": {
      state.lastActivityAt = now;
      if (event.active) {
        if (state.mood === "idle" || state.mood === "yawn" || state.mood === "sleep") {
          state.mood = "curious";
          state.moodUntil = 0;
        }
      } else if (state.mood === "curious") {
        state.mood = "idle";
      }
      break;
    }
    case "typing": {
      wakeIfResting();
      if (state.mood !== "dizzy" && state.mood !== "petted") {
        state.mood = "typing";
        state.moodUntil = now + 260;
      }
      break;
    }
    case "click": {
      wakeIfResting();
      const recent = [...state.clicks.filter((t) => now - t <= 1200), now];
      state.clicks = recent;
      if (recent.length >= 4) {
        state.mood = "dizzy";
        state.moodUntil = now + 1000;
        state.clicks = [];
      } else {
        state.mood = "hop";
        state.moodUntil = now + 360;
      }
      break;
    }
    case "scroll": {
      wakeIfResting();
      const speed = Math.abs(Number(event.speed) || 0);
      if (speed >= 18) {
        state.sway = event.direction < 0 ? "left" : "right";
      } else {
        state.sway = "none";
      }
      break;
    }
    case "scroll_stop": {
      state.sway = "none";
      break;
    }
    case "toast": {
      wakeIfResting();
      if (event.kind === "error") {
        state.mood = "worried";
        state.moodUntil = now + 600;
        announceKey = "dock.announce.worried";
      } else {
        state.mood = "celebrate";
        state.moodUntil = now + 600;
      }
      break;
    }
    case "pet_sweep": {
      wakeIfResting();
      const x = Number(event.x);
      if (!Number.isFinite(x)) break;
      if (state.petLastX !== null) {
        const dx = x - state.petLastX;
        if (Math.abs(dx) >= 8) {
          const dir = dx > 0 ? 1 : -1;
          let reversals = state.petReversals.filter((t) => now - t <= 1400);
          if (state.petDirection !== 0 && dir !== state.petDirection) {
            reversals = [...reversals, now];
          }
          state.petDirection = dir;
          state.petReversals = reversals;
          state.petLastX = x;
          if (reversals.length >= 3) {
            state.mood = "petted";
            state.moodUntil = now + 600;
            state.petReversals = [];
            announceKey = "dock.announce.petted";
          }
        }
      } else {
        state.petLastX = x;
      }
      break;
    }
    case "long_press": {
      wakeIfResting();
      state.mood = "petted";
      state.moodUntil = now + 600;
      announceKey = "dock.announce.petted";
      break;
    }
    case "tick": {
      if (state.moodUntil > 0 && now >= state.moodUntil) {
        state.mood = "idle";
        state.moodUntil = 0;
      }
      if (state.guideState === "idle" && (state.mood === "idle" || state.mood === "yawn")) {
        const idleFor = now - state.lastActivityAt;
        if (idleFor >= IDLE_SLEEP_MS && state.mood !== "sleep") {
          state.mood = "sleep";
          state.moodUntil = 0;
          announceKey = "dock.announce.sleep";
        } else if (idleFor >= IDLE_YAWN_MS && idleFor < IDLE_SLEEP_MS && state.mood !== "yawn") {
          state.mood = "yawn";
          state.moodUntil = 0;
        }
      }
      break;
    }
    default:
      break;
  }

  return { state, announceKey };
}

/* ===================== Shared DOM Reaction Engine (Dock + /companion Stage) ===================== */

const INTERACTIVE_HOVER = "a, button, summary, [role='button'], [role='tab']";

/**
 * Attach live eye tracking, head tilt, hover perk, typing bob, click hop/dizzy, fast scroll sway,
 * toast celebrate/worried, petting hearts, Guide state syncing and idle yawn/sleep to any pet host.
 */
export function attachCompanionReactions({ host, petContainer, liveNode = null, spotlight = false, allowGlobalClick = true }) {
  if (!host || !petContainer) return { destroy() {} };

  const reduceQuery = matchMedia("(prefers-reduced-motion: reduce)");
  const lang = () => (document.documentElement.lang === "kn" ? "kn" : "en");

  let state = createCompanionState(Date.now(), {
    hour: new Date().getHours(),
    walkActive: document.body.classList.contains("walk-active"),
  });
  let lastAnnounceText = "";
  let lastAnnounceAt = 0;
  let gazeRaf = 0;
  let pendingGaze = null;
  let scrollLastY = window.scrollY || 0;
  let scrollTimer = 0;
  let pressTimer = 0;

  function render() {
    const mood = visualMood(state);
    host.dataset.mood = mood;
    host.dataset.sway = state.sway;
    host.dataset.night = state.night ? "true" : "false";
    host.classList.toggle("is-walk-active", state.walkActive);
  }

  function announce(key) {
    if (!key || !liveNode) return;
    const text = say(lang(), key);
    const now = Date.now();
    if (!shouldAnnounce(lastAnnounceText, lastAnnounceAt, text, now)) return;
    lastAnnounceText = text;
    lastAnnounceAt = now;
    liveNode.textContent = text;
  }

  function dispatch(event) {
    const next = reduceCompanionState(state, event, Date.now());
    state = next.state;
    render();
    if (next.announceKey) announce(next.announceKey);
  }

  function applyGaze(clientX, clientY) {
    const rect = petContainer.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const eye = clampEyeOffset(dx, dy, 3.4);
    const tilt = reduceQuery.matches || state.walkActive ? 0 : computeHeadTilt(dx, dy, 300, 9);

    host.style.setProperty("--eye-x", `${eye.x}px`);
    host.style.setProperty("--eye-y", `${eye.y}px`);
    host.style.setProperty("--head-tilt", `${tilt}deg`);
    const eyes = petContainer.querySelector(".pet-eye");
    if (eyes) {
      eyes.style.setProperty("--eye-x", `${eye.x}px`);
      eyes.style.setProperty("--eye-y", `${eye.y}px`);
    }
    const head = petContainer.querySelector(".pet-head");
    if (head) {
      head.style.setProperty("--head-tilt", `${tilt}deg`);
    }
    if (spotlight) {
      const hostRect = host.getBoundingClientRect();
      host.style.setProperty("--sx", `${(clientX - hostRect.left).toFixed(1)}px`);
      host.style.setProperty("--sy", `${(clientY - hostRect.top).toFixed(1)}px`);
    }
  }

  function scheduleGaze(x, y) {
    pendingGaze = { x, y };
    if (gazeRaf || document.hidden) return;
    gazeRaf = requestAnimationFrame(() => {
      gazeRaf = 0;
      if (pendingGaze && !document.hidden) applyGaze(pendingGaze.x, pendingGaze.y);
      pendingGaze = null;
    });
  }

  const onPointerMove = (event) => {
    if (document.hidden) return;
    scheduleGaze(event.clientX, event.clientY);
    if (state.mood === "sleep" || state.mood === "yawn") dispatch({ type: "activity" });
    else state.lastActivityAt = Date.now();

    const el = event.target instanceof Element ? event.target : null;
    const hoveringInteractive = Boolean(el && !host.contains(el) && el.closest(INTERACTIVE_HOVER));
    dispatch({ type: "hover", active: hoveringInteractive });
  };

  const onPetMove = (event) => {
    if (document.hidden) return;
    const before = state.mood;
    dispatch({ type: "pet_sweep", x: event.clientX });
    if (before !== "petted" && state.mood === "petted") {
      burstParticles(event.clientX, event.clientY, { count: 10, kind: "gold" });
    }
  };

  const onTouchStart = (event) => {
    const touch = event.touches?.[0];
    if (touch) scheduleGaze(touch.clientX, touch.clientY);
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      dispatch({ type: "long_press" });
      if (touch) burstParticles(touch.clientX, touch.clientY, { count: 10, kind: "gold" });
    }, 450);
  };
  const clearLongPress = () => clearTimeout(pressTimer);

  const onDocClick = (event) => {
    if (!allowGlobalClick || document.hidden) return;
    if (event.target instanceof Element && event.target.closest(".pet-dock-collapse, .pet-dock-close")) return;
    dispatch({ type: "click" });
    if (event.clientX || event.clientY) {
      burstParticles(event.clientX, event.clientY, { count: 10, kind: "gold" });
    }
  };

  const onTyping = (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (!target.matches("input, textarea")) return;
    // Privacy rule: use ONLY the field's screen position, never its value.
    const rect = target.getBoundingClientRect();
    if (rect.width && rect.height) scheduleGaze(rect.left + rect.width / 2, rect.top + rect.height / 2);
    dispatch({ type: "typing" });
  };

  const onScroll = () => {
    const y = window.scrollY || 0;
    const delta = y - scrollLastY;
    scrollLastY = y;
    dispatch({ type: "scroll", speed: Math.abs(delta), direction: delta });
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => dispatch({ type: "scroll_stop" }), 220);
  };

  const onToast = (event) => {
    const kind = event.detail?.kind === "error" ? "error" : "success";
    dispatch({ type: "toast", kind });
    if (kind === "success") {
      const rect = petContainer.getBoundingClientRect();
      if (rect.width) burstParticles(rect.left + rect.width / 2, rect.top + rect.height / 3, { count: 14, kind: "sage" });
    }
  };

  const onInvalid = () => dispatch({ type: "toast", kind: "error" });
  const onGuideState = (event) => dispatch({ type: "guide", detail: event.detail });
  const onWalkState = (event) => dispatch({ type: "walk", active: Boolean(event.detail?.active) });

  let tickTimer = setInterval(() => {
    if (document.hidden) return;
    dispatch({ type: "hour", hour: new Date().getHours() });
    dispatch({ type: "tick" });
  }, 1000);

  addEventListener("pointermove", onPointerMove, { passive: true });
  petContainer.addEventListener("pointermove", onPetMove, { passive: true });
  petContainer.addEventListener("touchstart", onTouchStart, { passive: true });
  petContainer.addEventListener("touchend", clearLongPress, { passive: true });
  petContainer.addEventListener("touchcancel", clearLongPress, { passive: true });
  document.addEventListener("click", onDocClick, { passive: true });
  document.addEventListener("keydown", onTyping, { passive: true });
  document.addEventListener("input", onTyping, { passive: true });
  document.addEventListener("invalid", onInvalid, true);
  window.addEventListener("scroll", onScroll, { passive: true });
  addEventListener("vigilia:toast", onToast);
  document.addEventListener("vigilia:guide-state", onGuideState);
  addEventListener("vigilia:walk-state", onWalkState);

  render();

  return {
    getState: () => state,
    refresh() {
      render();
    },
    destroy() {
      clearInterval(tickTimer);
      clearTimeout(scrollTimer);
      clearTimeout(pressTimer);
      if (gazeRaf) cancelAnimationFrame(gazeRaf);
      removeEventListener("pointermove", onPointerMove);
      petContainer.removeEventListener("pointermove", onPetMove);
      petContainer.removeEventListener("touchstart", onTouchStart);
      petContainer.removeEventListener("touchend", clearLongPress);
      petContainer.removeEventListener("touchcancel", clearLongPress);
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onTyping);
      document.removeEventListener("input", onTyping);
      document.removeEventListener("invalid", onInvalid, true);
      window.removeEventListener("scroll", onScroll);
      removeEventListener("vigilia:toast", onToast);
      document.removeEventListener("vigilia:guide-state", onGuideState);
      removeEventListener("vigilia:walk-state", onWalkState);
    },
  };
}

/* ===================== Floating Pet Dock (every workspace page + public home) ===================== */

const LANTERN_SVG =
  '<svg viewBox="0 0 24 28" aria-hidden="true" focusable="false">' +
    '<circle cx="12" cy="15" r="10" fill="#ffda82" opacity="0.28"/>' +
    '<path d="M9 5h6M12 3v2M8 8h8l1.2 11a2 2 0 0 1-2 2.2H8.8a2 2 0 0 1-2-2.2z" fill="none" stroke="#e8b86d" stroke-width="1.6" stroke-linejoin="round"/>' +
    '<circle cx="12" cy="14.5" r="3" fill="#ffe7a3"/>' +
  "</svg>";

const CHEVRON_SVG =
  '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8l4 4 4-4"/></svg>';

const CLOSE_SVG =
  '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg>';

let dockMounted = false;

/**
 * Mount the floating liquid-glass companion dock.
 * Hidden on /companion (where the full stage is already the companion).
 */
export function mountCompanionDock({ mode = "app", page = "" } = {}) {
  if (typeof document === "undefined" || dockMounted || page === "companion") return null;
  dockMounted = true;

  const lang = () => (document.documentElement.lang === "kn" ? "kn" : "en");
  const isPublic = mode === "public";
  const storage = globalThis.localStorage;
  let prefs = loadDockPrefs(storage);

  const dock = document.createElement("div");
  dock.className = "pet-dock";
  dock.dataset.corner = prefs.corner;
  dock.dataset.collapsed = String(prefs.collapsed);
  dock.setAttribute("translate", "no");

  dock.innerHTML =
    '<span class="sr-only" aria-live="polite" data-dock-live></span>' +
    '<div class="pet-dock-anchor">' +
      '<button type="button" class="pet-dock-collapse" data-dock-collapse>' + CHEVRON_SVG + "</button>" +
      '<button type="button" class="pet-dock-btn" aria-expanded="false" aria-controls="pet-dock-panel">' +
        '<span class="pet-dock-ring" aria-hidden="true"></span>' +
        '<span class="pet-dock-art" data-dock-art></span>' +
        '<span class="pet-dock-lantern" aria-hidden="true">' + LANTERN_SVG + "</span>" +
        '<span class="pet-dock-fx" aria-hidden="true">' +
          '<span class="fx-dots">…</span>' +
          '<span class="fx-zzz">z z</span>' +
          '<span class="fx-hearts">♥ ♥</span>' +
          '<span class="fx-sparkles">✦ ✦</span>' +
          '<span class="fx-dizzy">◎</span>' +
        "</span>" +
      "</button>" +
    "</div>" +
    '<section class="pet-dock-panel" id="pet-dock-panel" role="dialog" aria-labelledby="pet-dock-greeting" hidden>' +
      '<header class="pet-dock-head">' +
        '<div class="pet-dock-title-wrap">' +
          '<b class="pet-dock-name" data-dock-name></b>' +
          '<p class="pet-dock-greeting" id="pet-dock-greeting" tabindex="-1"></p>' +
        "</div>" +
        '<button type="button" class="icon-button pet-dock-close" data-dock-close>' + CLOSE_SVG + "</button>" +
      "</header>" +
      '<div class="pet-dock-scroll"><div class="pet-dock-guide"></div></div>' +
      '<footer class="pet-dock-foot">' +
        `<a class="btn sm pet-dock-link" data-dock-link href="${isPublic ? "/login?next=%2Fcompanion" : "/companion"}"></a>` +
      "</footer>" +
    "</section>";

  document.body.classList.add("has-pet-dock");
  document.body.append(dock);

  const trigger = dock.querySelector(".pet-dock-btn");
  const collapseBtn = dock.querySelector("[data-dock-collapse]");
  const artHost = dock.querySelector("[data-dock-art]");
  const panel = dock.querySelector("#pet-dock-panel");
  const closeBtn = dock.querySelector("[data-dock-close]");
  const greetingEl = dock.querySelector("#pet-dock-greeting");
  const nameEl = dock.querySelector("[data-dock-name]");
  const linkEl = dock.querySelector("[data-dock-link]");
  const guideSlot = dock.querySelector(".pet-dock-guide");
  const liveNode = dock.querySelector("[data-dock-live]");

  let guideInstance = null;

  function renderPet() {
    const info = isPublic ? { pet: "dog", collar: "green", name: "" } : companion();
    artHost.innerHTML = petSvg(info.pet, { collar: info.collar, className: "pet-dock-svg" });
    nameEl.textContent = info.name || (lang() === "kn" ? "ಎಐ ಸಹಚರ" : "AI Companion");
  }

  function renderLabels() {
    const l = lang();
    const isOpen = !panel.hidden;
    const night = isNightHour(new Date().getHours());
    greetingEl.textContent = say(l, night ? "dock.greetingNight" : "dock.greeting");
    linkEl.textContent = say(l, "dock.openCompanion");
    closeBtn.setAttribute("aria-label", say(l, "dock.close"));
    collapseBtn.setAttribute("aria-label", say(l, prefs.collapsed ? "dock.expand" : "dock.collapse"));
    collapseBtn.setAttribute("aria-pressed", String(prefs.collapsed));
    const petLabel = nameEl.textContent || (l === "kn" ? "ಸಹಚರ" : "Companion");
    trigger.setAttribute("aria-label", `${petLabel}: ${say(l, isOpen ? "dock.close" : "dock.open")}`);
  }

  function ensureGuide() {
    if (guideInstance) return guideInstance;
    guideInstance = mountGuide(guideSlot, {
      mode,
      page: page || (isPublic ? "landing" : "home"),
      voiceFirst: false,
      onCommand(id) {
        if (id === "close") {
          setOpen(false);
          return true;
        }
        if (id === "light" || id === "dark") {
          import("./theme.js").then(({ setTheme }) => setTheme(id)).catch(() => {});
          return true;
        }
        if (id === "english" || id === "kannada") {
          import("../i18n.js").then(({ setLanguage }) => setLanguage(id === "english" ? "en" : "kn")).catch(() => {});
          return true;
        }
        const tool = pageTool(id);
        if (!tool) return false;
        if (tool[0] === page) {
          if (tool[2] && !selectPageTool(document, id, page)) return "message.tapRequired";
          setOpen(false);
        } else {
          location.assign(tool[2] ? `${tool[1]}?view=${encodeURIComponent(id)}` : tool[1]);
        }
        return true;
      },
    });
    return guideInstance;
  }

  function setOpen(show) {
    if (show && prefs.collapsed) {
      prefs = saveDockPrefs(storage, { ...prefs, collapsed: false });
      dock.dataset.collapsed = "false";
    }
    panel.hidden = !show;
    dock.classList.toggle("is-open", show);
    trigger.setAttribute("aria-expanded", String(show));
    if (show) {
      const g = ensureGuide();
      g.refresh();
      greetingEl.focus({ preventScroll: true });
    } else {
      guideInstance?.close();
      trigger.focus({ preventScroll: true });
    }
    renderLabels();
  }

  // Drag to any corner (threshold 7px so ordinary clicks/taps open the speech panel cleanly)
  let drag = null;
  let suppressClick = false;

  trigger.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    drag = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
  });

  addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 7) {
      drag.moved = true;
      dock.classList.add("is-dragging");
      try {
        trigger.setPointerCapture(drag.id);
      } catch {
        /* ignore */
      }
    }
    if (drag.moved) {
      dock.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    }
  });

  function finishDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const wasMoved = drag.moved;
    drag = null;
    dock.classList.remove("is-dragging");
    dock.style.transform = "";
    if (wasMoved) {
      suppressClick = true;
      setTimeout(() => {
        suppressClick = false;
      }, 60);
      const corner = snapCorner(event.clientX, event.clientY, window.innerWidth, window.innerHeight);
      prefs = saveDockPrefs(storage, { ...prefs, corner });
      dock.dataset.corner = corner;
    }
  }
  addEventListener("pointerup", finishDrag);
  addEventListener("pointercancel", finishDrag);

  trigger.addEventListener("click", () => {
    if (suppressClick) return;
    setOpen(panel.hidden);
  });

  collapseBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    const collapsed = !prefs.collapsed;
    prefs = saveDockPrefs(storage, { ...prefs, collapsed });
    dock.dataset.collapsed = String(collapsed);
    if (collapsed && !panel.hidden) setOpen(false);
    renderLabels();
  });

  closeBtn.addEventListener("click", () => setOpen(false));
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      setOpen(false);
    }
  });

  // Close the dock panel if the sidebar's full assistant opens
  document.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("[data-open-guide]") && !panel.hidden) {
      panel.hidden = true;
      dock.classList.remove("is-open");
      trigger.setAttribute("aria-expanded", "false");
      guideInstance?.close();
    }
  });

  renderPet();
  renderLabels();

  const reactions = attachCompanionReactions({
    host: dock,
    petContainer: artHost,
    liveNode,
    spotlight: false,
    allowGlobalClick: true,
  });

  addEventListener("vigilia:pet", () => {
    renderPet();
    renderLabels();
  });
  addEventListener("vigilia:language", () => {
    renderPet();
    renderLabels();
  });
  addEventListener("storage", (event) => {
    if (event.key === "vigiliaCompanion") {
      renderPet();
      renderLabels();
    }
  });

  return { dock, setOpen, reactions };
}
