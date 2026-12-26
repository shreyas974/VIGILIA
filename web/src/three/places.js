/**
 * The street as places: where the camera stands for each part of the site, where the companion waits
 * there, and what has to be in the picture.
 *
 * Written the way the street was built in Blender: metres to the right of the middle of the road, metres
 * along the way, metres up. `wide` is for landscape windows, `tall` for phones; a place without them looks
 * the same in both. fit: points that have to be in the free part of the page (see world.js); fov is then the
 * closest the camera comes.
 */
import { groundAt } from "./ground.js";

/** From Blender's axes to the scene's: x to the right, y up, and the way runs towards −z. */
export const P = (x, y, z = 0) => [x, z, -y];
/** The five lamps, one for each level: how far along the way, and the middle of the light. */
export const LAMPS = Object.freeze([5, 18.5, 32, 45.5, 59].map((y) => P(1.83, y, 7.5)));

/** A box around the companion at a place, for `fit`. */
const pet = (x, y, tall = 0.78) => {
  const ground = groundAt(x, -y);
  return [P(x - 0.42, y, ground), P(x + 0.42, y, ground), P(x, y, ground + tall)];
};
/** Behind the gate of the house at the end: from there on, and the way in from the road. */
export const YARD = Object.freeze({ x: -4.9, via: Object.freeze([[-3.6, 62.9], [-5.5, 63.3]]) });
/** The companion from `above` the ground up, and one thing behind it, for a low picture. */
const band = (x, y, above, thing) => {
  const ground = groundAt(x, -y);
  return [P(x - 0.36, y, ground + above), P(x + 0.36, y, ground + above), P(x, y, ground + 0.8), thing];
};
const view = (from, to, fov, fit, more = {}) => ({ from: P(...from), to: P(...to), fov, fit, ...more });

/**
 * The stops of the way home, from where somebody sets out to their door. post: where the companion waits (to
 * the right, along the way) · via: how it gets there from the road, where that is not straight · turn: how far
 * it is turned away from the visitor there, in degrees · mood: what it does there (a key of STATES in pet.js) ·
 * shade: see world.js.
 */
export const STOPS = Object.freeze({
  /** Right now: the sky, the light, and the whole way ahead. */
  now: {
    post: [0.42, 2.7], turn: 14, mood: "idle",
    ...view([0.95, 0.1, 0.92], [0.3, 9, 1.55], 44, [...pet(0.42, 2.7), P(-3.4, 15, 5.4), P(3.6, 15, 5.4)]),
  },
  /** What it notices: seen from above, so that the signals can be drawn on the ground around it. */
  notice: {
    post: [0.25, 5.9], turn: -8, mood: "listening",
    ...view([0.95, 2.35, 1.72], [0.1, 6.9, 0.42], 46, [P(-1.5, 5.9, 0), P(2.0, 5.9, 0), P(0.4, 4.1, 0), P(0, 11, 1.5)]),
  },
  /** What it does: a few steps back, all five lamps in one line, one for each level. */
  levels: {
    post: [-1.05, -2.6], turn: 16, mood: "explaining",
    ...view([-2.35, -5.6, 1.9], [0.8, 16, 4.2], 46, [...pet(-1.05, -2.6), P(1.83, 5, 7.9), P(2.6, 24, 6)]),
  },
  /** The chemist with its green cross. */
  nearby: {
    post: [2.05, 14.3], turn: 26, mood: "pointing",
    ...view([-0.95, 12.55, 1.28], [5.1, 15.5, 1.62], 42, [...pet(2.05, 14.3), P(5.3, 16.9, 3.7), P(5.3, 13.1, 3.7)]),
  },
  /** The tea stall: a place to sit and talk. */
  talk: {
    post: [-3.05, 24.35], turn: -10, mood: "idle", shade: 2.8,
    ...view([-0.7, 21.75, 1.06], [-4.6, 25.4, 1.2], 40, [...pet(-3.05, 24.35), P(-4.9, 26.7, 2.9), P(-4.9, 23.9, 2.9)]),
  },
  /** The notice board: what the tests say. */
  research: {
    post: [3.72, 30.55], turn: -22, mood: "explaining",
    ...view([1.3, 27.7, 1.32], [4.6, 30.1, 1.42], 40, [...pet(3.72, 30.55), P(4.6, 28.7, 2.5), P(4.6, 30.7, 1)]),
  },
  /** The bus stop with its lit question. */
  walk: {
    post: [3.6, 34.25], turn: 8, mood: "idle", shade: 1.45,
    ...view([0.95, 31.5, 1.16], [4.9, 33.8, 1.28], 42, [...pet(3.6, 34.25), P(4.9, 32.5, 0.7), P(4.9, 35.6, 2.8)]),
  },
  /** One small lamp on the wall for everyone who said yes. */
  contacts: {
    post: [-4.15, 38.25], turn: 16, mood: "idle", shade: 2.2,
    ...view([-2.35, 36.05, 1.78], [-5.4, 37.9, 1.3], 40, [...pet(-4.15, 38.25), P(-5.45, 36.75, 1.95), P(-5.45, 39.1, 1.95)]),
  },
  /** Looking back along the way: the walks somebody has made. */
  activity: {
    post: [0.55, 58.1], turn: -12, mood: "idle", shade: 1.4,
    ...view([0.1, 61.3, 1.5], [-0.05, 40, 2.4], 42, [...pet(0.55, 58.1), P(-3.2, 47, 5.5), P(3.4, 47, 5.5)]),
  },
  /** The gate of the house: what stays inside and what goes out. */
  settings: {
    post: [-3.9, 61.1], turn: 18, mood: "idle", shade: 2.3,
    ...view([-0.85, 59.1, 1.36], [-5.4, 62.2, 1.3], 40, [...pet(-3.9, 61.1), P(-5.4, 60.8, 2.4), P(-5.4, 64.2, 2.4)]),
  },
  /** The porch: a brass lamp beside the door. */
  home: {
    post: [-6.6, 63.35], via: YARD.via, turn: 10, mood: "greeting", shade: 2.9,
    ...view([-3.75, 61.75, 1.2], [-7.9, 63.75, 1.4], 42, [...pet(-6.6, 63.35), P(-8.1, 62.6, 3), P(-8.1, 65, 2.4)]),
  },
});

/** The home page: the same street, from the first lamp to the door, with room for what is written there. */
const again = (stop, more = {}) => Object.freeze({ ...stop, ...more });
export const LANDING = Object.freeze({
  arrive: again(STOPS.now, { mood: "idle" }),
  notice: STOPS.notice,
  lamps: STOPS.levels,
  /** Looking down the road, where the next ten minutes are. */
  ahead: Object.freeze({
    post: [-0.55, 5.2], turn: 150, mood: "guiding",
    ...view([0.75, 2.2, 1.3], [-0.1, 16, 1.2], 44, [...pet(-0.55, 5.2), P(-2.6, 16, 0), P(2.6, 16, 0), P(1.83, 18.5, 7.6)]),
  }),
  talk: STOPS.talk,
  research: STOPS.research,
  ask: again(STOPS.walk, { mood: "listening" }),
  privacy: again(STOPS.settings, { mood: "reassuring" }),
  close: STOPS.home,
});
/** The practice walk: from the bus stop, past the fourth lamp, to the door. */
export const PRACTICE = Object.freeze({
  depart: STOPS.walk,
  check: Object.freeze({
    post: [0.35, 45.2], turn: 10, mood: "listening",
    ...view([-1.05, 42.1, 1.2], [0.6, 48, 1.3], 42, [...pet(0.35, 45.2), P(1.83, 45.5, 5.2), P(2.9, 50, 0.4)]),
  }),
  arrive: again(STOPS.home, { mood: "celebrating" }),
});

/** The pages at the door: log in at the porch, sign up at the open gate, and the road outside for the rest. */
export const GATES = Object.freeze({
  login: STOPS.home,
  signup: again(STOPS.settings, { mood: "idle" }),
  reset: Object.freeze({
    post: [0.35, 57.7], turn: 8, mood: "idle",
    ...view([-0.7, 55.6, 0.98], [1.3, 60, 0.95], 36, [...pet(0.35, 57.7), P(1.83, 59, 3), P(2.6, 62, 0.3)]),
  }),
  verify: again(STOPS.activity, { mood: "listening" }),
  /** Nobody meant to come here: the empty road, and the companion that knows the way back. */
  lost: again(STOPS.now, { turn: 40, mood: "guiding" }),
});

/** On its own page: the companion sits in front of the tea stall and has all the time in the world. */
export const MEET = Object.freeze({
  companion: Object.freeze({
    ...STOPS.talk, turn: 4,
    ...view([-1.3, 22.55, 0.74], [-4.5, 25.35, 0.96], 34, [...pet(-3.05, 24.35, 0.86), P(-4.9, 26.3, 2.05), P(-4.9, 24.0, 2.05)]),
  }),
});

/**
 * The same places in the band at the top of the other signed-in pages: the companion close by, and behind it
 * what the page is about. `low` for the long strip on a computer, `small` for the one on a phone.
 */
const banded = (views) => Object.freeze(Object.fromEntries(Object.entries(views).map(([name, more]) => [name, Object.freeze({ ...STOPS[name], ...more })])));
export const BANDS = Object.freeze({
  low: banded({
    nearby: { post: [0.8, 13.9], turn: 10, ...view([-1.0, 13.2, 0.86], [5.3, 15.4, 1.0], 24, band(0.8, 13.9, 0.3, P(5.4, 15.9, 2.35))) },
    talk: { post: [-0.75, 23.45], turn: -8, ...view([0.95, 22.6, 0.86], [-4.9, 25.4, 1.0], 24, band(-0.75, 23.45, 0.3, P(-4.9, 25.8, 2.2))) },
    research: { post: [0.85, 28.75], turn: 8, ...view([-0.95, 28.1, 0.88], [4.6, 29.9, 1.1], 24, band(0.85, 28.75, 0.3, P(4.6, 29.4, 2.5))) },
    walk: { post: [1.05, 32.7], turn: 8, ...view([-0.75, 32.0, 0.86], [4.9, 34.4, 1.0], 24, band(1.05, 32.7, 0.3, P(5.0, 35.5, 2.15))) },
    contacts: { post: [-1.3, 37.25], turn: 10, ...view([0.35, 36.3, 0.86], [-5.4, 38.1, 1.1], 24, band(-1.3, 37.25, 0.3, P(-5.45, 37.2, 2.15))) },
    activity: { post: [0.6, 59.35], turn: -12, ...view([0.15, 61.2, 0.84], [0.0, 40, 1.4], 24, band(0.6, 59.35, 0.3, P(1.83, 32, 7.6))) },
    settings: { post: [-2.0, 60.4], turn: 12, ...view([-0.35, 59.5, 0.86], [-5.4, 62.2, 1.0], 24, band(-2.0, 60.4, 0.3, P(-5.4, 61.2, 2.5))) },
  }),
  small: banded({
    nearby: { post: [3.75, 14.75], turn: 12, ...view([2.3, 14.0, 0.82], [5.2, 15.4, 0.95], 26, band(3.75, 14.75, 0.2, P(5.5, 16.2, 2.3))) },
    talk: { post: [-3.7, 24.6], turn: -10, ...view([-2.35, 23.7, 0.82], [-4.9, 25.4, 0.95], 26, band(-3.7, 24.6, 0.2, P(-4.9, 26, 2.1))) },
    research: { post: [4.0, 30.7], turn: -14, ...view([2.6, 29.6, 0.85], [4.6, 30.6, 1.05], 26, band(4.0, 30.7, 0.2, P(4.6, 29.2, 2.4))) },
    walk: { post: [3.95, 33.7], turn: 8, ...view([2.5, 32.7, 0.84], [4.9, 34.4, 0.95], 26, band(3.95, 33.7, 0.2, P(5.1, 35.6, 2.1))) },
    contacts: { post: [-4.45, 38.15], turn: 14, ...view([-3.1, 37.15, 0.8], [-5.4, 38.5, 1.1], 28, band(-4.45, 38.15, 0.2, P(-5.45, 36.9, 2.1))) },
    activity: { post: [0.35, 59.0], turn: -12, ...view([0.15, 60.95, 0.82], [0.0, 40, 1.4], 24, band(0.35, 59.0, 0.2, P(1.83, 32, 7.6))) },
    settings: { post: [-4.35, 61.3], turn: 14, ...view([-2.8, 60.5, 0.84], [-5.4, 61.9, 0.95], 26, band(-4.35, 61.3, 0.2, P(-5.4, 60.8, 2.2))) },
  }),
});

/** Which way the companion is turned at its post: towards the visitor, less a little. Radians; 0 is towards +z. */
export function facing({ post: [x, y], from, wide, turn = 0 }) {
  const [cx, , cz] = from ?? wide.from;
  return Math.atan2(cx - x, cz + y) + (turn * Math.PI) / 180;
}

/** In front of the companion wherever it waits: `near` while somebody speaks with it, `face` for the round window. */
export function closeUps(stop) {
  const [x, y] = stop.post, yaw = facing(stop), ground = groundAt(x, -y), s = Math.sin(yaw), c = Math.cos(yaw);
  const at = (away, side, up, look, fov, fit) => ({ from: [x + s * away + c * side, ground + up, -y + c * away - s * side], to: [x, ground + look, -y], fov, fit });
  const head = [[x, ground + 0.8, -y], [x - 0.3, ground + 0.12, -y], [x + 0.3, ground + 0.12, -y]];
  const { shade } = stop;
  return { near: { ...at(2.1, -0.25, 0.72, 0.46, 30, head), shade }, face: { ...at(1.05, -0.12, 0.66, 0.53, 24), shade } };
}
export { groundAt };
