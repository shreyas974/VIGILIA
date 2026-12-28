/**
 * Whether pictures are drawn in 3D and whether anything on the page moves. Both are chosen in Settings and
 * kept on this device. The system's own "reduce motion" setting always counts as well.
 */

const KEYS = { graphics: "vigiliaGraphics", motion: "vigiliaMotion" };
const now = {};
function read(what) {
  if (what in now) return now[what];
  try {
    return localStorage.getItem(KEYS[what]);
  } catch {
    return null; // storage blocked: the defaults
  }
}
function write(what, value) {
  now[what] = value;
  try {
    localStorage.setItem(KEYS[what], value);
  } catch {
    /* storage blocked: this page only */
  }
  globalThis.dispatchEvent?.(new CustomEvent(`vigilia:${what}`));
}

/** Off: the drawn pictures stay, and three.js is never loaded. */
export const graphicsOn = () => read("graphics") !== "off";
export const setGraphics = (on) => write("graphics", on ? "on" : "off");

export const motionPaused = () => read("motion") === "paused";
export const setMotionPaused = (paused) => write("motion", paused ? "paused" : "on");

/** False without a graphics chip: the processor would draw instead, and hold up every button on the page. */
function hasChip() {
  const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
  if (!gl) return false;
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext(); // only asked, not kept
  return !/swiftshader|llvmpipe|softpipe|basic render/i.test(name);
}

let worn = false; // this device cannot keep up, see easeWhenSlow
/** The style sheets stand still as well (motion.css). */
const tellStyles = () => globalThis.document?.documentElement?.toggleAttribute?.("data-still", motionPaused() || worn);
tellStyles();
globalThis.addEventListener?.("vigilia:motion", tellStyles);

/** Like matchMedia for "reduce motion", and true as well while the person has paused moving pictures. */
export function stillness() {
  const system = matchMedia("(prefers-reduced-motion: reduce)");
  return {
    get matches() {
      return system.matches || motionPaused() || worn;
    },
    addEventListener(_type, listener) {
      system.addEventListener("change", listener);
      addEventListener("vigilia:motion", listener);
    },
    removeEventListener(_type, listener) {
      system.removeEventListener("change", listener);
      removeEventListener("vigilia:motion", listener);
    },
  };
}

/**
 * Blurred glass over moving lights is too much for a small graphics chip, and a page that cannot keep up is slow
 * to answer a press on "I need help". Once a page has settled its frames are timed. When they are slow the glass
 * is no longer blurred ([data-effects="light"] in design.css); when that is not enough, nothing moves any more.
 * The first lasts for the visit; whether anything may move is measured again on each page, because one busy moment
 * must not make every page after it stand still.
 */
const SLOW_MS = 28, STUCK_MS = 90, SETTLE_MS = 1200, FRAMES = 30, SAMPLE_MS = 2000;

/** The middle time between two frames, or null while the page is hidden. */
const frameTime = () => new Promise((done) => {
  const times = [], from = performance.now();
  let last = 0;
  requestAnimationFrame(function frame(now) {
    if (document.hidden) return done(null); // a hidden page says nothing about the chip
    if (last) times.push(now - last);
    last = now;
    if (times.length < 3 || (times.length < FRAMES && now - from < SAMPLE_MS)) return requestAnimationFrame(frame);
    done(times.sort((a, b) => a - b)[times.length >> 1]);
  });
});
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function measure() {
  const ease = (how) => {
    document.documentElement.dataset.effects = "light";
    if (how === "still") {
      worn = true;
      dispatchEvent(new CustomEvent("vigilia:motion"));
    }
    try {
      sessionStorage.setItem("vigiliaEffects", how);
    } catch {
      // no storage: measured again on each page
    }
  };
  let known = null;
  try {
    known = sessionStorage.getItem("vigiliaEffects");
  } catch {
    // as above
  }
  if (known) ease(known);
  if (known === "still") {
    await wait(SETTLE_MS * 2);
    if ((await frameTime()) >= STUCK_MS) return;
    worn = false;
    try {
      sessionStorage.setItem("vigiliaEffects", "light");
    } catch {
      // as above
    }
    dispatchEvent(new CustomEvent("vigilia:motion"));
    return;
  }
  await wait(SETTLE_MS);
  if (!known) {
    if (!((await frameTime()) >= SLOW_MS)) return;
    ease("light");
    await wait(500);
  }
  if ((await frameTime()) >= STUCK_MS) ease("still");
}

let eased = null;
export const easeWhenSlow = () => (eased ??= measure());

/**
 * May this page load a 3D picture? Answered once the page has settled and has shown that it can keep up, so that
 * preparing a picture never holds up a press. Until then, and otherwise, the drawn picture stays.
 */
export async function wants3d() {
  const wanted = () => graphicsOn() && !globalThis.navigator?.connection?.saveData && !stillness().matches;
  if (!wanted()) return false;
  await easeWhenSlow();
  return wanted() && hasChip();
}
