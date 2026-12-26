/**
 * Where the camera stands, page by page. `wide` is for landscape windows, `tall` for phones.
 * from: the camera · to: what it looks at · fov: how wide it sees, in degrees · shift: moves the picture
 * right and down, in parts of the window, so the text beside it has calm sea or sky behind it. fit: points
 * that have to be in the free part of the page; then fov is the closest it comes and shift is worked out.
 */

/** Where the keeper waits: the end of the jetty, between the life ring and the crates. */
export const STAND = Object.freeze([-2.5, 0.95, 8.75]);
/** The keeper from its feet to the top of its head, with room to move its arms: for `fit`. */
const KEEPER = [[-3.7, 0.95, 8.75], [-1.3, 0.95, 8.75], [-2.5, 3.1, 8.75]];
/** Where the V floats: x and z. */
export const FLOAT = Object.freeze({ wide: [-5.75, 9.1], tall: [0.7, 12.4], size: 0.86 });

export const PLACES = Object.freeze({
  arrive: {
    wide: { from: [-4.5, 2.9, 22.5], to: [2.6, 4.6, -4], fov: 40, shift: [0.14, 0.03] },
    tall: { from: [-4.5, 3.6, 29], to: [3.9, 4.5, -4], fov: 60, shift: [0, 0.225] },
  },
  talk: {
    wide: { from: [-3.6, 2.05, 13.4], to: [-2.35, 1.78, 8.75], fov: 34, shift: [0.2, 0.02] },
    tall: { from: [-2.95, 1.95, 13.9], to: [-2.5, 1.6, 8.75], fov: 44, shift: [0, -0.2] },
  },
  jetty: {
    wide: { from: [-9.5, 4.2, 14.5], to: [0.2, 2.3, 1], fov: 40, shift: [0.16, 0], fit: [...KEEPER, [-5, 0, 6], [6.6, 6.2, -5]] },
    tall: { from: [-8.5, 5.2, 17], to: [0.6, 2.4, 0], fov: 56, shift: [0, -0.14] },
  },
  ask: {
    wide: { from: [-0.6, 2.2, 12.6], to: [-2.6, 1.8, 8.5], fov: 34, shift: [-0.2, 0.02] },
    tall: { from: [-1.6, 2.1, 12.9], to: [-2.5, 1.65, 8.75], fov: 46, shift: [0, -0.2] },
  },
  lamps: {
    wide: { from: [-5.6, 2.7, 12.4], to: [0.2, 2.4, -1.5], fov: 42, shift: [0.16, 0], fit: [...KEEPER, [-3.4, 0.6, 5], [6.6, 6.2, -5]] },
    tall: { from: [-5, 2.8, 12.8], to: [-0.4, 2.4, 0], fov: 54, shift: [0, -0.17] },
  },
  home: {
    wide: { from: [0.6, 4.7, 3.4], to: [4.7, 4.5, -6], fov: 42, shift: [-0.2, 0], fit: [[0.9, 2.6, -5], [7.4, 3, -3.95], [3.6, 7.2, -6]] },
    tall: { from: [1.2, 4.8, 4.6], to: [4.7, 4.5, -6], fov: 56, shift: [0, -0.18] },
  },
  light: {
    wide: { from: [2.5, 10.2, 8.5], to: [10.8, 11.6, -6.6], fov: 38, shift: [0.24, 0.02] },
    tall: { from: [3.5, 9.5, 10], to: [10.8, 11.4, -6.6], fov: 52, shift: [0, -0.2] },
  },
  shore: {
    wide: { from: [-10.5, 1.9, 19.5], to: [3.2, 4.6, -4], fov: 42, shift: [0.1, 0.02] },
    tall: { from: [-7.5, 2.2, 24], to: [3.8, 4.8, -4], fov: 58, shift: [0, -0.1] },
  },
});

/** The V on its own, far out: for a page that is not there. */
export const ADRIFT = Object.freeze({ wide: [-17.5, 25], tall: [-17.2, 24.6], size: 1.15 });

/** The log-in and sign-up pages: the form stands on the right (or below, on a phone). */
export const GATES = Object.freeze({
  login: {
    wide: { from: [-4.6, 1.9, 15.2], to: [-1.7, 2.3, 6], fov: 40, shift: [-0.2, 0.02] },
    tall: { from: [-3.6, 2, 15.6], to: [-2.4, 1.5, 8], fov: 50, shift: [0, -0.24] },
  },
  signup: {
    wide: { from: [1.6, 4.4, 3.2], to: [5.3, 4.6, -5.6], fov: 44, shift: [-0.2, 0.02] },
    tall: { from: [3.4, 4.6, 5.4], to: [5.5, 4.2, -5.6], fov: 54, shift: [0, -0.24] },
  },
  reset: {
    wide: { from: [2.5, 10.2, 8.5], to: [10.8, 11.6, -6.6], fov: 40, shift: [-0.2, 0.02] },
    tall: { from: [4.5, 10, 8], to: [10.8, 12, -6.6], fov: 50, shift: [0, -0.26] },
  },
  verify: {
    wide: { from: [6.2, 12.6, 3.4], to: [10.6, 12.7, -6], fov: 38, shift: [-0.2, 0.02] },
    tall: { from: [7, 12.6, 3], to: [10.6, 12.6, -6], fov: 50, shift: [0, -0.26] },
  },
  lost: {
    wide: { from: [-19.2, 1.35, 31], to: [-9.5, 3.2, 8], fov: 42, shift: [-0.17, 0.05] },
    tall: { from: [-18.6, 1.7, 33], to: [-12.5, 2.4, 10], fov: 54, shift: [0, -0.18] },
  },
});

/** What has to be in sight on the overview: the nearest boats, the end of the jetty, the signpost, the weather and the compass. */
const SIGHTS = [[-6.4, 0, 6.2], [-5.2, 0, 8.6], [-1.6, 0.4, 9.9], [-4.6, 3.2, -5.6], [-0.4, 7.4, -7.6], [9.2, 4, -3.3]];

/** The command centre: the harbour from the sea, in the part of the page beside the panels (or above them, on a phone). */
export const COMMAND = Object.freeze({
  command: {
    wide: { from: [-9.5, 6.8, 25], to: [3.4, 5.2, -1.5], fov: 50, shift: [0.24, -0.135], fit: SIGHTS },
    tall: { from: [-9.5, 9.5, 26], to: [2.2, 3.2, -1.5], fov: 54, shift: [0, -0.27], fit: SIGHTS },
  },
  /** Close to the keeper while somebody talks with it. */
  talk: {
    wide: { from: [-4.6, 2.3, 15], to: [-2.2, 2.0, 8.75], fov: 38, shift: [0.24, -0.1], fit: KEEPER },
    tall: { from: [-3.4, 2.1, 14.6], to: [-2.5, 1.7, 8.75], fov: 46, shift: [0, -0.27], fit: KEEPER },
  },
  /** While the map and the contacts are read: calm water behind them. */
  below: {
    wide: { from: [-14, 3.4, 20], to: [2.5, 4, -4], fov: 44, shift: [0.2, 0] },
    tall: { from: [-9, 3.4, 24], to: [3, 4.4, -4], fov: 58, shift: [0, -0.1] },
  },
  /** The five lamps of the jetty, one for each level. */
  lamps: {
    wide: { from: [-16.5, 4.2, 11.5], to: [-1.3, 2.5, 3], fov: 42, shift: [0.24, 0.02] },
    tall: { from: [-19.5, 5.2, 13.5], to: [-1.5, 2.2, 3.2], fov: 52, shift: [0, -0.24] },
  },
});

/** Where its instruments stand: x, height of the ground, z and which way they face. */
export const STATIONS = Object.freeze({
  signpost: [-3.5, 0.56, -5.6, -0.25],
  signal: [-2.05, 0.5, -3.3, -0.42],
  logbook: [4.25, 1.98, -3, -0.35],
  compass: [8.3, 2.62, -3.3, -0.4],
  vane: [0.95, 1.95, -7.6, 0],
  lantern: [-0.7, 0.5, -2.45, -0.3],
  weather: [-0.4, 6.5, -7.6, -0.45],
});

/**
 * Every other signed-in page is a place in the same harbour, the one its label on the overview points to.
 * The picture is a band behind the page's heading: `wide` is for the long band of a computer, `tall` for
 * the short one of a phone. post: where the keeper stands there (x, ground, z, yaw) · clear: boats that
 * would lie in front of it · near: the camera does not come closer when they talk · split: see world.js.
 */
export const VIEWS = Object.freeze({
  /** Its own page: large, in the free half beside the Guide (or above it, on a phone). */
  companion: {
    post: [-2.5, 0.95, 8.75, -0.12],
    split: 0.95,
    near: true,
    wide: { from: [-3, 2.35, 15.6], to: [-2.45, 1.75, 8.75], fov: 31, shift: [-0.075, 0.03] },
    tall: { from: [-3, 2.2, 15.8], to: [-2.5, 1.6, 8.75], fov: 42, shift: [0, -0.22] },
  },
  contacts: {
    post: [-2.5, 0.95, 8.75, -0.42],
    wide: { from: [-7.4, 2.7, 17.5], to: [-2.4, 1.55, 7.6], fov: 24, shift: [0.22, 0.08] },
    tall: { from: [-6.6, 2.7, 18.5], to: [-2.9, 1.7, 8], fov: 27, shift: [0, -0.02] },
  },
  activity: {
    post: [5.6, 2.35, -3.1, -0.3],
    wide: { from: [1.4, 3.9, 6.4], to: [4.9, 3.1, -3.4], fov: 26, shift: [0.22, 0.08] },
    tall: { from: [2.4, 3.8, 6.8], to: [4.9, 3.1, -3.4], fov: 30, shift: [0, -0.02] },
  },
  nearby: {
    post: [-2.2, 0.68, -5, -0.3],
    clear: [5],
    wide: { from: [-6.6, 2.5, 5], to: [-2.7, 1.75, -5.4], fov: 23, shift: [0.2, 0.08] },
    tall: { from: [-6.2, 2.5, 5.4], to: [-2.8, 1.75, -5.4], fov: 28, shift: [0, -0.02] },
  },
  settings: {
    post: [9.6, 2.49, -3, -0.25],
    wide: { from: [6.2, 4, 6.8], to: [9.1, 3.35, -3.4], fov: 25, shift: [0.22, 0.08] },
    tall: { from: [6.6, 4, 7], to: [9, 3.35, -3.4], fov: 30, shift: [0, -0.02] },
  },
  session: {
    post: [-2.05, 0.96, 5.7, 0.62],
    clear: [1, 3],
    wide: { from: [2.9, 2.5, 13.4], to: [-2, 1.75, 5.2], fov: 24, shift: [0.22, 0.08] },
    tall: { from: [2.5, 2.5, 13.8], to: [-2, 1.8, 5.2], fov: 29, shift: [0, -0.02] },
  },
  research: {
    post: [10.45, 12.21, -5.38, -0.3],
    wide: { from: [6.4, 13.2, 5.4], to: [10.4, 13, -6.2], fov: 24, shift: [0.22, 0.08] },
    tall: { from: [6.8, 13.2, 5.8], to: [10.4, 13, -6.2], fov: 30, shift: [0, -0.02] },
  },
  help: {
    post: [5.45, 3.22, -4.05, 0],
    wide: { from: [4.4, 4.5, 6.4], to: [5.2, 4.2, -4.4], fov: 25, shift: [0.22, 0.08] },
    tall: { from: [4.8, 4.5, 6.6], to: [5.3, 4.2, -4.4], fov: 31, shift: [0, -0.02] },
  },
});

/** In front of the keeper wherever it stands: `talk` while somebody speaks with it, `face` for the round window. */
export function closeUps([x, y, z, yaw]) {
  const at = (away, side, up, look, fov, shift) => ({ from: [x + Math.sin(yaw) * away + Math.cos(yaw) * side, y + up, z + Math.cos(yaw) * away - Math.sin(yaw) * side], to: [x, y + look, z], fov, shift });
  return {
    talk: { wide: at(6.2, -0.6, 1.45, 1.05, 21, [0.22, 0.08]), tall: at(6.6, -0.2, 1.45, 1.05, 24, [0, -0.02]) },
    face: { wide: at(3.4, -0.35, 1.5, 1.3, 25, [0, 0]) },
  };
}
