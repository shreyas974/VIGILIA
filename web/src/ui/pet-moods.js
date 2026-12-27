/**
 * How the companion behaves: it looks at the pointer, tilts its head, enjoys being stroked, falls asleep
 * when nothing happens, and shows whether the assistant listens, thinks or speaks. During a journey it is calm.
 * The first half has no page in it, so the tests can run every change of mood.
 */

import { burstParticles } from "./ambient.js";
import { stillness } from "./graphics.js";

/** What the assistant does, and what the pet does then. */
const SHOWS = Object.freeze({ off: "idle", ready: "idle", listening: "listening", thinking: "thinking", speaking: "speaking" });
/** Read out by screen readers, at most every five seconds. */
export const SAYS = Object.freeze({
  listening: "Companion is listening.",
  thinking: "Companion is thinking.",
  speaking: "Companion is speaking.",
  sleep: "Companion is asleep.",
  wake: "Companion woke up.",
  petted: "Companion is happy.",
  worried: "Companion noticed a problem.",
});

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
    talk: "idle",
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
  if (state.talk && state.talk !== "idle") return state.talk;
  return state.mood || "idle";
}

/**
 * Pure reducer for companion reactions.
 * Returns `{ state, announceKey }` where `announceKey` is a key of SAYS or null.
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

  if (event.type === "talk") {
    const next = SHOWS[event.state] ?? "idle";
    if (next !== state.talk) {
      state.talk = next;
      state.lastActivityAt = now;
      if (next === "listening") announceKey = "listening";
      else if (next === "thinking") announceKey = "thinking";
      else if (next === "speaking") announceKey = "speaking";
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
      if (wasSleeping) announceKey = "wake";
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
        announceKey = "worried";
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
            announceKey = "petted";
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
      announceKey = "petted";
      break;
    }
    case "tick": {
      if (state.moodUntil > 0 && now >= state.moodUntil) {
        state.mood = "idle";
        state.moodUntil = 0;
      }
      if (state.talk === "idle" && (state.mood === "idle" || state.mood === "yawn")) {
        const idleFor = now - state.lastActivityAt;
        if (idleFor >= IDLE_SLEEP_MS && state.mood !== "sleep") {
          state.mood = "sleep";
          state.moodUntil = 0;
          announceKey = "sleep";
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

/* ===================== Shared DOM Reaction Engine (the dock and the companion's page) ===================== */

const INTERACTIVE_HOVER = "a, button, summary, [role='button'], [role='tab']";

/**
 * Attach live eye tracking, head tilt, hover perk, typing bob, click hop/dizzy, fast scroll sway,
 * toast celebrate/worried, petting hearts, the assistant's state and idle yawn/sleep to any pet host.
 */
export function attachCompanionReactions({ host, petContainer, liveNode = null, spotlight = false, allowGlobalClick = true }) {
  if (!host || !petContainer) return { destroy() {} };

  const reduceQuery = stillness();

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
    const text = SAYS[key]; // i18n.js puts it into Kannada on the page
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
  const onTalk = (event) => dispatch({ type: "talk", state: event.detail?.state });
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
  document.addEventListener("vigilia:assistant-state", onTalk);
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
      document.removeEventListener("vigilia:assistant-state", onTalk);
      removeEventListener("vigilia:walk-state", onWalkState);
    },
  };
}
