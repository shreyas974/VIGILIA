/** How high the street is under a foot or a camera. Numbers only, so that the places can be checked without a browser. */

/** The shape of the road and the footpath, as in scripts/street/street.py: higher in the middle, one hump. */
const ROAD = 3.2, STEP = 0.16, KNOTS = [0, 1.2, 2.2, 2.9, 3.2], HUMP = { at: 25.5, half: 0.9 };
const crown = (x) => 0.075 * (1 - (x / ROAD) ** 1.8);
/** The house at the end: two steps and a porch behind the gate. */
const PORCH = { x: -6.05, from: 57.9, to: 66.1, steps: [62.65, 64.45], high: 0.45, deep: 0.32 };
/** How high the ground is at a place of the scene (the road, the kerb, the footpath and the porch at home; not the ramps). */
export function groundAt(x, z) {
  const a = Math.abs(x), y = -z;
  if (x < PORCH.x + 2 * PORCH.deep && y > PORCH.from && y < PORCH.to) {
    if (x < PORCH.x) return STEP + PORCH.high;
    if (y > PORCH.steps[0] && y < PORCH.steps[1]) return STEP + 0.15 * (x < PORCH.x + PORCH.deep ? 2 : 1);
  }
  if (a >= ROAD) return STEP;
  const i = KNOTS.findIndex((k) => a <= k) || 1, t = (a - KNOTS[i - 1]) / (KNOTS[i] - KNOTS[i - 1]);
  const from = Math.abs(-z - HUMP.at) / HUMP.half, hump = from < 1 ? 0.085 * Math.cos((from * Math.PI) / 2) ** 1.2 : 0;
  return crown(KNOTS[i - 1]) + (crown(KNOTS[i]) - crown(KNOTS[i - 1])) * t + hump;
}
