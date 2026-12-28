/**
 * How the companion behaves: it shows whether the assistant listens, thinks or speaks, is glad when somebody strokes
 * or presses it, and falls asleep when nothing happens. What the assistant does always comes first.
 * The first half has no page in it, so the tests can run every change of mood.
 */

/** What the assistant does, and what the pet does then. */
const SHOWS = Object.freeze({ off: "idle", ready: "idle", listening: "listening", thinking: "thinking", speaking: "speaking" });
/** Read out by screen readers, at most every five seconds. */
export const SAYS = Object.freeze({
  listening: "Companion is listening.",
  thinking: "Companion is thinking.",
  speaking: "Companion is speaking.",
  resting: "Companion is asleep.",
  wake: "Companion woke up.",
  happy: "Companion is happy.",
});

export const DOCK_STORAGE_KEY = "vigiliaDock";
export const CORNERS = Object.freeze(["bottom-right", "bottom-left", "top-right", "top-left"]);
export const IDLE_SLEEP_MS = 45_000;
export const GLAD_MS = 1700;
export const ANNOUNCE_COOLDOWN_MS = 5_000;

/** Snap a point (x, y) inside a viewport (width, height) to the nearest screen corner. */
export const snapCorner = (x, y, width, height) => `${y >= height / 2 ? "bottom" : "top"}-${x >= width / 2 ? "right" : "left"}`;

/** Load dock preferences ({ corner, collapsed }) safely from storage. */
export function loadDockPrefs(storage) {
  let saved = null;
  try {
    saved = JSON.parse(storage?.getItem(DOCK_STORAGE_KEY) ?? "null");
  } catch {
    /* damaged or blocked: the defaults */
  }
  return { corner: CORNERS.includes(saved?.corner) ? saved.corner : "bottom-right", collapsed: Boolean(saved?.collapsed) };
}

/** Save dock preferences safely to storage. */
export function saveDockPrefs(storage, prefs) {
  const clean = { corner: CORNERS.includes(prefs?.corner) ? prefs.corner : "bottom-right", collapsed: Boolean(prefs?.collapsed) };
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

export const createCompanionState = (now = 0) => ({ talk: "idle", mood: "idle", moodUntil: 0, lastActivityAt: now, stroke: { direction: 0, turns: [], x: null } });

/** The one pose to show: what the assistant does, else the pet's own mood. */
export const poseOf = (state) => (state.talk !== "idle" ? state.talk : state.mood);

/** Pure reducer: returns `{ state, says }`, where `says` is a key of SAYS or null. */
export function reduceCompanionState(before, event, now = 0) {
  const state = { ...before };
  let says = null;
  const awake = () => {
    if (state.mood === "resting") [state.mood, says] = ["idle", "wake"];
    state.lastActivityAt = now;
  };
  const glad = () => {
    awake();
    Object.assign(state, { mood: "happy", moodUntil: now + GLAD_MS });
    says = event.quiet ? says : "happy";
  };
  switch (event.type) {
    case "talk": {
      const next = SHOWS[event.state] ?? "idle";
      if (next === state.talk) break;
      awake();
      state.talk = next;
      says = next === "idle" ? null : next;
      break;
    }
    case "activity": awake(); break;
    case "greet": glad(); break;
    case "stroke": { // to and fro over the pet, three times
      const { x: last, direction, turns } = state.stroke, move = event.x - last;
      awake();
      if (last === null || Math.abs(move) < 8) {
        if (last === null) state.stroke = { direction, turns, x: event.x };
        break;
      }
      const way = Math.sign(move), recent = turns.filter((t) => now - t <= 1400);
      if (direction && way !== direction) recent.push(now);
      state.stroke = { direction: way, turns: recent.length >= 3 ? [] : recent, x: event.x };
      if (recent.length >= 3) glad();
      break;
    }
    case "tick":
      if (state.mood === "happy" && now >= state.moodUntil) state.mood = "idle";
      if (state.talk === "idle" && state.mood === "idle" && now - state.lastActivityAt >= IDLE_SLEEP_MS) state.mood = says = "resting";
      break;
    default:
  }
  return { state, says };
}

/* ---------- On the page: the dock and the live companion ---------- */

/**
 * Follows the assistant and the person, and calls `show(pose)` at each change.
 * @param pet the element that is stroked · @param liveNode where a screen reader is told
 */
export function followMoods({ pet, liveNode = null, show }) {
  let state = createCompanionState(Date.now()), shown = null, said = "", saidAt = 0;
  function dispatch(event) {
    const now = Date.now(), next = reduceCompanionState(state, event, now), text = SAYS[next.says];
    state = next.state;
    if (poseOf(state) !== shown) show((shown = poseOf(state)));
    if (!liveNode || !shouldAnnounce(said, saidAt, text, now)) return;
    [said, saidAt] = [text, now];
    liveNode.textContent = text; // i18n.js puts it into Kannada on the page
  }
  document.addEventListener("vigilia:assistant-state", ({ detail }) => dispatch({ type: "talk", state: detail?.state }));
  for (const sign of ["pointermove", "keydown", "scroll"]) addEventListener(sign, () => dispatch({ type: "activity" }), { passive: true });
  pet.addEventListener("pointermove", ({ clientX, pointerType }) => pointerType !== "touch" && dispatch({ type: "stroke", x: clientX }), { passive: true });
  addEventListener("vigilia:toast", ({ detail }) => detail?.kind !== "error" && dispatch({ type: "greet", quiet: true }));
  setInterval(() => document.hidden || dispatch({ type: "tick" }), 1000);
  show((shown = "idle"));
  return { greet: () => dispatch({ type: "greet" }) };
}
