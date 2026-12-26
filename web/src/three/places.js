/**
 * Where the camera stands on the street for each chapter of the front page, and what has to be in the picture.
 *
 * Written the way the street was built in Blender: metres to the right of the middle of the road, metres
 * along the way, metres up. fit: points that have to be in the free part of the page (see world.js); fov is
 * then the closest the camera comes. shade: how much more light the camera lets in there by day.
 */
/** From Blender's axes to the scene's: x to the right, y up, and the way runs towards −z. */
export const P = (x, y, z = 0) => [x, z, -y];
const view = (from, to, fov, fit, more = {}) => Object.freeze({ from: P(...from), to: P(...to), fov, fit, ...more });

export const CHAPTERS = Object.freeze({
  /** The whole way ahead at eye level. */
  arrive: view([0.95, 0.1, 1.62], [0.3, 12, 2.1], 46, [P(-3.4, 15, 5.4), P(3.6, 15, 5.4), P(0.3, 6, 0)]),
  /** Sound: shops, the tea stall, people's noise. */
  sound: view([-0.3, 20.4, 1.6], [-4.6, 25.4, 1.4], 42, [P(-4.9, 26.7, 2.9), P(-4.9, 23.9, 2.9), P(-3, 24, 0)], { shade: 2.2 }),
  /** Movement: the ground somebody walks on. */
  movement: view([-2.9, 4.2, 1.6], [-2.5, 14, 0.9], 44, [P(-3.6, 11, 0), P(-1.6, 11, 0), P(-3.2, 15, 4)]),
  /** The route: from above the road, the way onwards. */
  route: view([0.2, 26, 4.6], [0.1, 44, 0.6], 46, [P(-2.6, 40, 0), P(2.6, 40, 0), P(1.83, 45.5, 7.6)]),
  /** Signs together: the bus stop, where somebody may stand for a long time. */
  concern: view([0.95, 30.9, 1.6], [4.9, 33.8, 1.45], 42, [P(4.9, 32.5, 0.5), P(4.9, 35.6, 2.8), P(3.4, 34, 0)], { shade: 1.45 }),
  /** Asking: under one lamp, further on. */
  ask: view([-1.05, 42.1, 1.62], [0.9, 48, 1.9], 44, [P(1.83, 45.5, 6.4), P(2.9, 50, 0.4), P(-0.6, 47, 0)]),
  /** The voice: the gate of the house at the end. */
  voice: view([-0.85, 58.6, 1.6], [-5.4, 62.2, 1.5], 42, [P(-5.4, 60.8, 2.6), P(-5.4, 64.2, 2.6)], { shade: 2.1 }),
});
