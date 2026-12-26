/**
 * Brings the companion from one stop of the street to the next. It runs ahead along the road while the
 * camera follows; when the camera was quicker, it comes in from beside the visitor. At a stop it turns to
 * the visitor and does what the stop asks for.
 */
import { Vector3 } from "/vendor/three/three.js";
import { YARD, facing, groundAt } from "./places.js";
import { motionAllowed } from "./quality.js";

/** The middle of the road is free all the way; between two stops of one side its edge is the shorter way. */
const LANE = 0.5, EDGE = 2.3, SHORT = 6;
/** Metres a second; and the seconds it has when nobody says how long the visitor will take. */
const WALK = 1.25, RUN = 2.9, SPRINT = 7.4, WHILE = 2.6;
const on = ([x, y]) => new Vector3(x, groundAt(x, -y), -y);

export function createEscort(world) {
  const eye = new Vector3(), ahead = new Vector3(), side = new Vector3(), spot = {};
  let stop = null, here = null, came = null, mood = null, hello = false, later = 0;
  const pose = () => mood ?? stop?.mood ?? "idle";
  const left = () => world.pet.root.position.distanceTo(on(stop.post));

  function seen() {
    world.spot(world.pet.head(eye), spot);
    const { width, height } = world.stage.size;
    return spot.front && spot.x > -60 && spot.x < width + 60 && spot.y > -60 && spot.y < height + 60;
  }
  function settle() {
    here = stop;
    world.pet.face(facing(stop));
    world.pet.set(pose());
    if (hello && !mood) world.pet.set("greeting");
    hello = false;
    world.ask();
  }
  function stand() {
    here = stop;
    world.pet.place(on(stop.post), facing(stop));
    world.pet.set(pose(), { fade: 0 });
    world.ask();
  }
  function go(points, within = WHILE) {
    const goal = stop;
    let far = 0, from = world.pet.root.position;
    for (const p of points) {
      far += from.distanceTo(p);
      from = p;
    }
    world.pet.walk(points, { speed: far > 2.2 ? Math.min(SPRINT, Math.max(RUN, (far / within) * 1.6)) : WALK }).then((done) => done && stop === goal && settle());
  }
  /** Over the road from where it is now. */
  function route() {
    const { x, z } = world.pet.root.position, y = -z, [px, py] = stop.post, away = Math.abs(py - y), way = Math.sign(py - y), points = [];
    if (x < YARD.x && !stop.via) points.push(...[...YARD.via].reverse());
    if (away > 2.5) {
      const lane = away < SHORT && x * px > 4 ? EDGE * Math.sign(px) : LANE, turn = Math.min(1.2, away / 4);
      if (Math.abs(x - lane) > 0.8) points.push([lane, y + way * turn]);
      points.push([lane, py - way * turn]);
    }
    if (x > YARD.x) points.push(...(stop.via ?? []));
    return [...points, stop.post].map(on);
  }
  /** It has been left behind: it comes in from beside the visitor. */
  function enter() {
    came = stop;
    const { camera, pet } = world, c = camera.position;
    camera.getWorldDirection(ahead).setY(0).normalize();
    side.set(-ahead.z, 0, ahead.x).multiplyScalar(Math.sign((stop.post[0] - c.x) * -ahead.z + (-stop.post[1] - c.z) * ahead.x) || 1);
    const at = (far, beside) => [c.x + ahead.x * far + side.x * beside, -(c.z + ahead.z * far + side.z * beside)];
    pet.place(on(at(-0.45, 0.8)), Math.atan2(ahead.x, ahead.z));
    go([at(0.9, 0.62), ...(stop.via ?? []), stop.post].map(on));
  }

  return {
    get stop() {
      return stop;
    },
    /** It stands at its stop. */
    get there() {
      return Boolean(stop) && here === stop;
    },
    /** The first stop: it is there already, or it comes running from another place on the way and says hello. */
    begin(next, from = null) {
      stop = next;
      hello = true;
      if (!world.pet) return;
      if (!from || !motionAllowed()) return stand();
      world.pet.place(on(from), facing({ post: from, from: [next.post[0], 0, -next.post[1]] }));
      go([on(next.post)]);
    },
    /** The visitor goes to another stop, and will be there in this many seconds. */
    to(next, within) {
      if (!next || next === stop) return;
      stop = next;
      here = came = null;
      if (!world.pet) return;
      if (motionAllowed()) go(route(), within);
      else stand();
    },
    /** What the companion is doing (a key of STATES in pet.js), or null for what the stop asks for. */
    set mood(next) {
      mood = next;
      if (here === stop) world.pet?.set(pose());
      world.ask();
    },
    /** Something it does for a moment, for example when it is touched. */
    once(next, ms = 1600) {
      if (here !== stop) return;
      world.pet?.set(next);
      clearTimeout(later);
      later = setTimeout(() => {
        if (here === stop) world.pet?.set(pose());
        world.ask();
      }, ms);
      world.ask();
    },
    /** Call before each picture. */
    tick() {
      const { pet } = world;
      if (!pet || !stop) return;
      if (here !== stop) {
        if (!motionAllowed()) stand();
        else if (came !== stop && world.way < 1.6 && !seen() && left() > 2.6) enter();
        else if (!pet.walking) go(route()); // another animal has taken its place on the way
      }
      // it looks at the visitor, or at what they point at, unless they are behind it
      const { position } = world.camera, { root } = pet, front = Math.cos(root.rotation.y - Math.atan2(position.x - root.position.x, position.z - root.position.z));
      pet.look(!pet.walking && front > 0.1 ? (world.eyes ?? position) : null);
    },
  };
}
