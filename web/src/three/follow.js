/**
 * The page and the street belong together: while a section of the page is being read, the camera stands at
 * its place, and while the page scrolls from one section to the next, the camera goes there.
 */
import { motionAllowed } from "./quality.js";

const clamp = (x) => Math.max(0, Math.min(1, x));

/**
 * Where the camera is for the tops of the sections (in window heights, in page order):
 * { active, from, to, share }. Around each boundary it is on its way, from when the next section shows
 * until that one is well in the window.
 */
export function between(tops, still = false) {
  let active = 0;
  while (active < tops.length - 1 && tops[active + 1] < 0.5) active += 1;
  const way = (top) => clamp((0.88 - top) / 0.64);
  if (!still && active < tops.length - 1 && way(tops[active + 1]) > 0) return { active, from: active, to: active + 1, share: way(tops[active + 1]) };
  if (!still && active > 0 && way(tops[active]) < 1) return { active, from: active - 1, to: active, share: way(tops[active]) };
  return { active, from: active, to: null, share: 0 };
}

/**
 * The part of the window that a section leaves free while it is being read: beside its card, or above it
 * where the section begins with a lot of room for the picture. In pixels of the window.
 */
export function freeRoom(section, card, { top = 84, side = 32, foot = 96 } = {}) {
  const box = card.getBoundingClientRect(), all = section.getBoundingClientRect(), pad = parseFloat(getComputedStyle(section).paddingTop) || 0;
  if (pad > innerHeight * 0.3) return { x: all.left, y: top - 8, w: all.width, h: Math.max(120, pad - top - 4) };
  const right = box.left > innerWidth / 2, x = right ? side : box.right + side;
  return { x, y: top, w: (right ? box.left : innerWidth) - side - x, h: innerHeight - top - foot };
}

/**
 * @param sections [{ el, place }] in page order · entered(place) called when another one is being read
 * @param moved({ from, to, share }) called with the names of the places, for every step of the way
 */
export function follow(world, sections, { entered, moved } = {}) {
  let place = null, queued = 0;
  function look() {
    queued = 0;
    const height = innerHeight || 1, at = between(sections.map(({ el }) => el.getBoundingClientRect().top / height), !motionAllowed());
    const from = sections[at.from].place, to = at.to === null ? null : sections[at.to].place;
    world.go(from, to, at.share);
    moved?.({ from, to, share: at.share });
    const next = sections[at.active].place;
    if (next === place) return;
    place = next;
    entered?.(place);
  }
  const later = () => {
    queued ||= requestAnimationFrame(look);
  };
  addEventListener("scroll", later, { passive: true });
  addEventListener("resize", later);
  return {
    get place() {
      return place;
    },
    look,
    dispose() {
      cancelAnimationFrame(queued);
      removeEventListener("scroll", later);
      removeEventListener("resize", later);
    },
  };
}
