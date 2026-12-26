/**
 * How much 3D this device gets. People choose a level in Settings (kept on this device); "auto" starts
 * from what the browser says about the graphics chip and then follows the measured frame time.
 *
 * No three.js in here, so every page can read the choice and the tests can run it.
 */

const KEY = "vigiliaGraphics";
const MOTION_KEY = "vigiliaMotion";

/** The levels a person can choose. "off" shows the still picture instead. */
export const LEVELS = Object.freeze(["auto", "off", "low", "medium", "high", "ultra"]);

/**
 * pixels: the most device pixels per CSS pixel. sea: grid lines across the water. shadow: sun shadow map
 * size (0: only the shadow baked into the models). mirror: size of the water's mirror picture (0: sky and
 * lamps only). fps: a cap that saves battery.
 */
export const SETTINGS = Object.freeze({
  low: { pixels: 1, sea: 72, shadow: 0, mirror: 0, lamps: 3, clouds: 0, tufts: 0, rain: 250, fps: 30 },
  medium: { pixels: 1.5, sea: 120, shadow: 1024, mirror: 0, lamps: 7, clouds: 1, tufts: 0.5, rain: 600, fps: 60 },
  high: { pixels: 2, sea: 176, shadow: 2048, mirror: 512, lamps: 7, clouds: 1, tufts: 1, rain: 1200, fps: 60 },
  ultra: { pixels: 2.5, sea: 256, shadow: 4096, mirror: 1024, lamps: 7, clouds: 1, tufts: 1, rain: 2200, fps: 120 },
});
const ORDER = ["low", "medium", "high", "ultra"];

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage blocked: the defaults
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage blocked: this page only */
  }
}

let choice = null;
/** The level the person chose, or "auto". */
export function graphicsChoice() {
  const saved = choice ?? read(KEY);
  return LEVELS.includes(saved) ? saved : "auto";
}
export function setGraphics(level) {
  if (!LEVELS.includes(level)) return;
  choice = level;
  write(KEY, level);
  globalThis.dispatchEvent?.(new CustomEvent("vigilia:graphics", { detail: level }));
}

let still = null;
/** Whether moving pictures are paused with the button on a scene. */
export const motionPaused = () => (still ?? read(MOTION_KEY)) === "paused";
export function setMotionPaused(paused) {
  still = paused ? "paused" : "on";
  write(MOTION_KEY, still);
  globalThis.dispatchEvent?.(new CustomEvent("vigilia:motion", { detail: paused }));
}
/** False under the system's reduced-motion setting or after "Pause motion". */
export const motionAllowed = () => !motionPaused() && !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Graphics drawn by the processor instead of a graphics chip: a still picture is kinder there. */
export const isSoftware = (gpu) => /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen/i.test(gpu ?? "");

/** The first level for "auto". `about` is what the page can know: { gpu, touch, width, memory, cores, saveData } */
export function firstLevel({ gpu = "", touch = false, width = 1280, memory = 8, cores = 8, saveData = false } = {}) {
  if (isSoftware(gpu)) return "off";
  if (saveData) return "low";
  const small = touch && width < 900;
  if (memory <= 2 || cores <= 2) return "low";
  const strong = /(rtx|radeon rx [6-9]|radeon pro|geforce gtx (1[06-9]|2)|arc\(tm\) [ab]|apple m\d|apple gpu.*m\d)/i.test(gpu);
  const weak = /(adreno \(tm\) [2-5]\d\d|adreno [2-5]\d\d|mali-[gt][2-6]\d\b|powervr|intel.*(hd|uhd) graphics|videocore)/i.test(gpu);
  if (weak) return "low";
  if (small) return "medium";
  return strong ? "high" : "medium";
}

/** What the page can know about this device, given a WebGL context. */
export function aboutDevice(gl) {
  let gpu = "";
  try {
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    gpu = String(gl?.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
  } catch {
    /* hidden by the browser */
  }
  return {
    gpu,
    touch: globalThis.matchMedia?.("(pointer: coarse)").matches ?? false,
    width: Math.min(globalThis.screen?.width ?? 1280, globalThis.screen?.height ?? 1280) * 1.6,
    memory: navigator.deviceMemory ?? 8,
    cores: navigator.hardwareConcurrency ?? 8,
    saveData: navigator.connection?.saveData ?? false,
  };
}

/**
 * Follows the frame time. Feed it the milliseconds between frames; it answers with a change when one is
 * needed: { scale } (draw fewer or more pixels) or { level } (one level down). It only goes down in level,
 * and raises the pixels again at most twice, so the picture never flickers between two settings.
 */
export function createGovernor({ level, cap = 60, floor = 0.6 }) {
  let sum = 0, count = 0, good = 0, raises = 0, scale = 1, current = level;
  const target = 1000 / Math.min(cap, 60);
  return {
    get scale() {
      return scale;
    },
    get level() {
      return current;
    },
    frame(ms) {
      if (!(ms > 0) || ms > 400) return null; // a hidden tab or a debugger, not a slow frame
      sum += ms;
      count += 1;
      if (count < 45) return null;
      const average = sum / count;
      sum = count = 0;
      if (average > target * 1.38) {
        good = 0;
        if (scale > floor + 0.01) {
          scale = Math.max(floor, scale * (average > target * 2 ? 0.7 : 0.84));
          return { scale };
        }
        const at = ORDER.indexOf(current);
        if (at > 0) {
          current = ORDER[at - 1];
          scale = 1;
          return { level: current, scale };
        }
        return null;
      }
      good = average < target * 1.1 ? good + 1 : 0;
      if (good >= 8 && scale < 1 && raises < 2) {
        good = 0;
        raises += 1;
        scale = Math.min(1, scale / 0.84);
        return { scale };
      }
      return null;
    },
  };
}
