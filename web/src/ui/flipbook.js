/**
 * Clay pictures that move, like a film made by hand: short scenes of the same 3D figures, drawn beforehand by
 * scripts/render-companions.mjs as one sheet of small pictures each (img/companions/books/). A page shows them
 * without any 3D. A sheet is fetched when it is first needed; until then, and when nothing should move, the still
 * picture stays.
 */

import { stillness } from "./graphics.js";
import { PETS } from "./pets.js";

export const CELL = 184, COLUMNS = 6, ROOM = 1.24; // the figure has room around it, for jumps
/** scene -> pictures a second, and `swing` for one that goes to and fro without a seam. The length is the act's own (three/acts.js). */
export const BOOKS = Object.freeze({
  breathe: { fps: 6, seconds: 3.4, swing: true },
  laugh: { fps: 10, seconds: 2.9 },
  cry: { fps: 8, seconds: 3.6 },
  sad: { fps: 6, seconds: 3 },
  wave: { fps: 8, seconds: 2.4 },
  point: { fps: 6, seconds: 2.6 },
  hop: { fps: 14, seconds: 0.62 },
  startled: { fps: 10, seconds: 1.3 },
  sneeze: { fps: 8, seconds: 2.5 },
  dance: { fps: 8, seconds: 3.2 },
});
export const framesOf = (name) => Math.max(2, Math.round(BOOKS[name].fps * BOOKS[name].seconds));
/** Scenes that only the live figure can play, and what a picture shows instead. */
const LIKE = Object.freeze({ giggle: "laugh", jump: "dance", spin: "dance", flap: "dance", bob: "dance", dizzy: "startled", bat: "startled", faint: "cry", yawn: "sad" });
export const bookOf = (name) => (name in BOOKS ? name : (LIKE[name] ?? null));

const ROWS = ["blue", "red", "gold"]; // the collars on a second sheet, one block for each
const sheets = new Map();
function sheet(address) {
  if (!sheets.has(address)) {
    const picture = new Image();
    picture.src = address;
    sheets.set(address, picture.decode().then(() => picture, () => (sheets.delete(address), null)));
  }
  return sheets.get(address);
}

/** Lets the pet in `holder` (an element with one `.clay` in it) move. It answers like the live figure: pose, act, stop. */
export function mountFlipbook(holder) {
  const canvas = Object.assign(document.createElement("canvas"), { className: "flip", width: CELL, height: CELL });
  const ink = canvas.getContext("2d"), still = stillness();
  let round = 0, waiting = null, pose = "idle", shown = true;
  canvas.setAttribute("aria-hidden", "true");
  const clay = () => holder.querySelector(".clay");
  const hide = () => delete holder.dataset.flip;

  async function play(name, again = () => false) {
    const mine = (round += 1), now = clay();
    clearTimeout(waiting);
    if (!now || still.matches) return hide(), false;
    const pet = PETS.includes(now.dataset.pet) ? now.dataset.pet : "dog", row = ROWS.indexOf(now.dataset.collar), many = framesOf(name), base = `/img/companions/books/${pet}-${name}`;
    const [figure, collar] = await Promise.all([sheet(`${base}.webp`), row < 0 ? null : sheet(`${base}-collars.webp`)]);
    if (mine !== round) return false;
    if (!figure) return hide(), false;
    if (canvas.parentNode !== now) now.append(canvas);
    const lines = Math.ceil(many / COLUMNS), step = 1000 / BOOKS[name].fps, path = [...Array(many).keys()];
    if (BOOKS[name].swing) path.push(...path.slice(1, -1).reverse());
    return new Promise((done) => {
      let i = 0;
      const turn = () => {
        if (mine !== round) return done(false);
        if (still.matches) return hide(), done(false);
        if (i >= path.length) {
          if (!again()) return done(true);
          i = 0;
        }
        if (shown && !document.hidden) {
          const n = path[i], x = (n % COLUMNS) * CELL, y = Math.floor(n / COLUMNS) * CELL;
          ink.clearRect(0, 0, CELL, CELL);
          ink.drawImage(figure, x, y, CELL, CELL, 0, 0, CELL, CELL);
          if (collar) ink.drawImage(collar, x, y + row * lines * CELL, CELL, CELL, 0, 0, CELL, CELL);
          holder.dataset.flip = name;
          i += 1;
        }
        waiting = setTimeout(turn, step);
      };
      turn();
    });
  }
  /** Between scenes it breathes and looks about; asleep, or while the assistant does something, its picture says so. */
  function rest() {
    if (pose === "idle") play("breathe", () => pose === "idle");
    else {
      round += 1;
      clearTimeout(waiting);
      hide();
    }
  }
  const sight = new IntersectionObserver(([entry]) => (shown = entry.isIntersecting));
  sight.observe(holder);
  still.addEventListener("change", rest);
  rest();
  return {
    pose(name) {
      if (name === pose) return;
      pose = name;
      if (name === "happy") play("dance").then((finished) => finished && rest());
      else rest();
    },
    async act(name, { round: again = false } = {}) {
      const book = bookOf(name);
      if (!book || !["idle", "happy"].includes(pose)) return false;
      const finished = await play(book, () => again);
      if (finished) rest();
      return finished;
    },
    stop: rest,
    /** Another pet or collar was drawn. */
    refresh: rest,
    destroy() {
      round += 1;
      clearTimeout(waiting);
      sight.disconnect();
      still.removeEventListener("change", rest);
      canvas.remove();
      hide();
    },
  };
}
