/**
 * The street behind the front page. Scrolling moves the camera from chapter to chapter, and the evening goes
 * on from dusk into the night. It is a picture of a model street, not of any place or of live data;
 * everything it stands for is written on the page.
 */
import { follow, freeRoom } from "./follow.js";
import { CHAPTERS } from "./places.js";
import { motionAllowed } from "./quality.js";
import { openStreet } from "./world.js";

const HOUR = 3600000;
/** How much later it is at the end of the page than at its beginning. */
const LATER = 1.6 * HOUR;

/** @param sections [{ el, card, place }] in page order · when the moment the first chapter shows */
export async function openLanding(host, { sections, when, most, onProgress, onReady, onLost }) {
  let start = +when, hour = start, goal = start, wait = 0, way = null;
  function room(name) {
    const section = sections.find((s) => s.place === name);
    if (!section) return null;
    const free = freeRoom(section.el, section.card);
    if (free.w > 260) return free;
    const under = section.card.getBoundingClientRect().height + 104; // on a phone: below the words
    return { x: 16, y: Math.min(under, innerHeight - 220), w: innerWidth - 32, h: Math.max(200, innerHeight - under - 84) };
  }
  const world = await openStreet(host, {
    places: CHAPTERS, start: sections[0].place, lane: 0.2, room, when, most, onProgress, onReady, onLost,
    built(api) {
      api.each((time) => {
        wait -= time.step;
        if (Math.abs(goal - hour) < 20000 || wait > 0) return;
        wait = 0.1; // the light of the whole street follows ten times a second
        hour += (goal - hour) * (time.dt ? 0.32 : 1);
        world?.set({ when: new Date(hour) });
      });
    },
  });
  if (!world) return null;

  const at = (place) => sections.findIndex((s) => s.place === place) / (sections.length - 1);
  way = follow(world, sections, {
    moved({ from, to, share }) {
      goal = start + LATER * (at(from) + (to ? (at(to) - at(from)) * share : 0));
      if (motionAllowed()) return;
      hour = goal;
      world.set({ when: new Date(hour) });
    },
  });
  way.look();
  world.jump();
  const measure = () => world.measure();
  addEventListener("vigilia:language", measure);

  return {
    world,
    /** Another time of day. */
    set({ when: moment }) {
      start = +moment;
      way.look();
    },
    dispose() {
      removeEventListener("vigilia:language", measure);
      way.dispose();
      world.dispose();
    },
  };
}
