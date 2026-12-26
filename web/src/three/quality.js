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
 * pixels: the most device pixels per CSS pixel; area: the most pixels in all, in millions. finish: samples per
 * pixel for the picture with glow and film (0: the materials do the film themselves). fine: 1 for the large
 * pictures. haze: steps of light in the air. sharp: how clear the road is far away. shells: layers of fur
 * (0: painted hair only). shadow: size of the pet's shadow picture. around: size of what glass reflects.
 * rain: drops. fps: a cap that saves battery.
 */
export const SETTINGS = Object.freeze({
  low: { pixels: 1.25, area: 0.95, finish: 0, fine: 0, haze: 0, sharp: 2, shells: 0, shadow: 384, around: 64, rain: 300, fps: 30 },
  medium: { pixels: 2, area: 1.6, finish: 0, fine: 0, haze: 2, sharp: 4, shells: 6, shadow: 512, around: 96, rain: 700, fps: 60 },
  high: { pixels: 2, area: 3.7, finish: 4, fine: 1, haze: 5, sharp: 8, shells: 12, shadow: 768, around: 128, rain: 1200, fps: 60 },
  ultra: { pixels: 3, area: 8.3, finish: 4, fine: 1, haze: 5, sharp: 8, shells: 18, shadow: 1024, around: 192, rain: 1800, fps: 120 },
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
