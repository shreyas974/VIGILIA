/**
 * One canvas and its clock: picks a graphics level, keeps the canvas at the right size, draws only while
 * it can be seen, slows down or stops when it should, and lets go of the graphics memory at the end.
 * createStage() returns null when there is nothing to draw with; the page then keeps its still picture.
 */
import { WebGLRenderer } from "/vendor/three/three.js";
import { SETTINGS, aboutDevice, createGovernor, firstLevel, graphicsChoice, motionAllowed } from "./quality.js";

const FOUND = "vigiliaGraphicsFound"; // the level "auto" settled on, for the next page of this visit
const recall = () => {
  try {
    const level = sessionStorage.getItem(FOUND);
    return level in SETTINGS ? level : null;
  } catch {
    return null;
  }
};
const remember = (level) => {
  try {
    sessionStorage.setItem(FOUND, level);
  } catch {
    /* storage blocked: start again on the next page */
  }
};

/** A canvas and its graphics context. `soft`: smooth edges, which the levels with a finish of their own do not need. */
function open(soft) {
  const canvas = document.createElement("canvas");
  canvas.className = "stage-canvas";
  return { canvas, gl: canvas.getContext("webgl2", { alpha: false, antialias: soft, depth: true, stencil: false, powerPreference: "high-performance" }) };
}

/**
 * @param host the element the canvas goes into (it decides the size)
 * @param most the highest level worth using here
 * @param frame called for every picture with { dt, step, time }; returns true while something still settles.
 *   dt is 0 while motion is paused; step is always the real time since the last picture.
 * @param lost called when the graphics card took the canvas away
 * @param lower called when "auto" had to go down a level: the page builds the stage again
 */
export function createStage(host, { most = "ultra", frame, lost, lower } = {}) {
  const choice = graphicsChoice();
  if (choice === "off") return null;
  const order = Object.keys(SETTINGS), upTo = (name) => order[Math.min(order.indexOf(name), order.indexOf(most))];
  const known = choice === "auto" ? recall() : choice;
  let soft = !(known && SETTINGS[upTo(known)].finish), { canvas, gl } = open(soft);
  if (!gl) return null;
  let level = known ?? firstLevel(aboutDevice(gl));
  if (level === "off") {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return null;
  }
  level = upTo(level);
  const settings = SETTINGS[level];
  if (soft && settings.finish) { // known only now, on the first page of a visit
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    ({ canvas, gl } = open((soft = false)));
    if (!gl) return null;
  }
  const renderer = new WebGLRenderer({ canvas, context: gl, alpha: false, antialias: soft, powerPreference: "high-performance" });
  const governor = choice === "auto" ? createGovernor({ level, cap: settings.fps }) : null;

  let raf = 0, last = 0, time = 0, seen = true, ended = false, asked = true, started = false, drawn = false, width = 0, height = 0, ratio = 0, calm = false;
  const visible = () => started && !ended && seen && !document.hidden;
  const queue = () => {
    if (!raf && visible()) raf = requestAnimationFrame(tick);
  };
  /** A canvas is empty after a change of size, so the picture is drawn again before the browser shows it. */
  function resize() {
    const box = host.getBoundingClientRect(), w = Math.max(1, Math.round(box.width)), h = Math.max(1, Math.round(box.height));
    const pixels = Math.max(0.5, Math.min(devicePixelRatio || 1, settings.pixels, Math.sqrt((settings.area * 1e6) / (w * h)))) * (governor?.scale ?? 1);
    if (w === width && h === height && pixels === ratio) return;
    [width, height, ratio] = [w, h, pixels];
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    stage.resized?.(width, height);
    stage.draw();
    stage.ask();
  }
  function tick(now) {
    raf = 0;
    const gap = now - last;
    if (gap < 1000 / (calm ? Math.min(30, settings.fps) : settings.fps) - 3 && last) return queue();
    last = now;
    const step = Math.min(0.06, gap / 1000), moves = motionAllowed();
    if (moves) time += step;
    asked = false;
    const settling = frame({ dt: moves ? step : 0, step, time });
    drawn = true;
    if (moves) {
      const change = calm ? null : governor?.frame(gap);
      if (change?.level) {
        remember(change.level);
        lower?.(change.level);
      } else if (change) resize();
    }
    if (moves || settling || asked) queue();
  }
  const watch = new IntersectionObserver((entries) => {
    seen = entries.at(-1).isIntersecting;
    if (seen) {
      last = 0;
      queue();
    }
  });
  const size = new ResizeObserver(resize);
  const wake = () => {
    last = 0;
    queue();
  };
  const onLost = (event) => {
    event.preventDefault();
    stage.dispose();
    lost?.();
  };

  const stage = {
    canvas,
    renderer,
    level,
    settings,
    resized: null,
    get size() {
      return { width, height };
    },
    /** At most 30 pictures a second, while the scene is only the background of something being read. */
    set calm(on) {
      calm = on;
    },
    /** Into another element of the page, with everything that has been loaded. */
    move(next) {
      if (ended || next === host) return;
      size.unobserve(host);
      watch.unobserve(host);
      host = next;
      host.append(canvas);
      size.observe(host);
      watch.observe(host);
      resize();
    },
    /** Draw right now, not with the next picture; nothing before the first one, which prepares the graphics card. */
    draw() {
      if (drawn && !ended) frame({ dt: 0, step: 0, time });
    },
    /** Draw at least one more picture, for example after a scroll while motion is paused. */
    ask() {
      asked = true;
      queue();
    },
    start() {
      started = true;
      host.append(canvas);
      size.observe(host);
      watch.observe(host);
      document.addEventListener("visibilitychange", wake);
      addEventListener("vigilia:motion", wake);
      canvas.addEventListener("webglcontextlost", onLost);
      resize();
    },
    dispose() {
      if (ended) return;
      ended = true;
      cancelAnimationFrame(raf);
      size.disconnect();
      watch.disconnect();
      document.removeEventListener("visibilitychange", wake);
      removeEventListener("vigilia:motion", wake);
      canvas.removeEventListener("webglcontextlost", onLost);
      renderer.dispose();
      if (!gl.isContextLost()) renderer.forceContextLoss(); // gives the memory back now, not some time later
      canvas.remove();
    },
  };
  if (choice === "auto") remember(level);
  return stage;
}
