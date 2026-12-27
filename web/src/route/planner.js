/**
 * Walking routes, worked out on this device. The street map is a file of our own
 * (`vigilia.data.walkways`, from OpenStreetMap), so neither the start nor the destination is sent to
 * a routing service. The route is a suggestion by distance and kind of way. It is never called safe:
 * nothing here knows that.
 */

const M_PER_DEG = 111_320;
/** Metres count for more on these ways, so that a small detour avoids them: class of way → factor. */
const COST = [1.15, 1.0, 1.0, 1.15, 1.05];
const FAR_FROM_A_WAY_M = 400;
const LONGEST_M = 25_000;
const TYPES = { u1: Uint8Array, u2: Uint16Array, u4: Uint32Array };

/** The file as arrays (see the Python module for its layout). */
export function readMap(buffer) {
  const head = new Uint8Array(buffer, 0, 4);
  if (String.fromCharCode(...head) !== "VWG1") throw new Error("not a VIGILIA walking map");
  const length = new DataView(buffer).getUint32(4, true);
  const about = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length)));
  const map = { ...about };
  let at = 8 + length;
  for (const [name, type, count] of about.arrays) {
    at += -at & 3;
    map[name] = new TYPES[type](buffer, at, count);
    at += count * TYPES[type].BYTES_PER_ELEMENT;
  }
  return index(map);
}

/** Neighbour lists and lengths. */
function index(map) {
  const nodes = map.node.length / 2, pieces = map.from.length;
  const middle = map.south + (32768 * map.step);
  map.my = map.step * M_PER_DEG;
  map.mx = map.my * Math.cos((middle * Math.PI) / 180);
  map.length = new Float32Array(pieces);
  map.first = new Uint32Array(nodes + 1);
  for (let e = 0; e < pieces; e += 1) {
    map.first[map.from[e] + 1] += 1;
    map.first[map.to[e] + 1] += 1;
    let metres = 0;
    shape(map, e, (la, lo, lb, mo) => (metres += Math.hypot((lb - la) * map.my, (mo - lo) * map.mx)));
    map.length[e] = metres;
  }
  for (let n = 0; n < nodes; n += 1) map.first[n + 1] += map.first[n];
  const next = map.first.slice();
  map.out = new Uint32Array(2 * pieces); // piece · 2, plus 1 when it is walked backwards
  for (let e = 0; e < pieces; e += 1) {
    map.out[next[map.from[e]]++] = 2 * e;
    map.out[next[map.to[e]]++] = 2 * e + 1;
  }
  return map;
}

/** Every straight bit of a piece: fn(lat, lon, lat, lon) in the map's steps. */
function shape(map, e, fn) {
  const { node, bend, from, to } = map;
  let la = node[2 * from[e]], lo = node[2 * from[e] + 1];
  for (let b = e ? map.bend_end[e - 1] : 0; b < map.bend_end[e]; b += 1) {
    fn(la, lo, bend[2 * b], bend[2 * b + 1]);
    la = bend[2 * b];
    lo = bend[2 * b + 1];
  }
  fn(la, lo, node[2 * to[e]], node[2 * to[e] + 1]);
}

/** The closest place on any way that `keep(e)` allows: { e, metres, at: [lat, lon] in steps, along }, or null. */
function closest(map, [lat, lon], keep = null) {
  const y = (lat - map.south) / map.step, x = (lon - map.west) / map.step;
  const reachY = FAR_FROM_A_WAY_M / map.my, reachX = FAR_FROM_A_WAY_M / map.mx;
  let best = null, least = FAR_FROM_A_WAY_M;
  for (let e = 0; e < map.from.length; e += 1) {
    if (keep && !keep(e)) continue;
    const a = 2 * map.from[e], b = 2 * map.to[e], { node } = map;
    const slack = map.length[e];
    if (Math.min(Math.abs(node[a] - y), Math.abs(node[b] - y)) > reachY + slack / map.my) continue;
    if (Math.min(Math.abs(node[a + 1] - x), Math.abs(node[b + 1] - x)) > reachX + slack / map.mx) continue;
    let gone = 0;
    shape(map, e, (la, lo, lb, mo) => {
      const dy = (lb - la) * map.my, dx = (mo - lo) * map.mx, long = dy * dy + dx * dx;
      const t = long ? Math.min(1, Math.max(0, (((y - la) * map.my) * dy + ((x - lo) * map.mx) * dx) / long)) : 0;
      const p = [la + (lb - la) * t, lo + (mo - lo) * t];
      const metres = Math.hypot((p[0] - y) * map.my, (p[1] - x) * map.mx);
      if (metres < least) {
        least = metres;
        best = { e, metres, at: p, along: gone + Math.sqrt(long) * t };
      }
      gone += Math.sqrt(long);
    });
  }
  return best;
}

const LIT = ["unknown", "yes", "no"];
const ON_IT_M = 15;
/**
 * What the map says about lighting where somebody stands: { lit: "yes" | "no" | "unknown", toLitM }, with
 * the metres to the nearest way mapped as lit (null: none within 400 m), or null when they are on no way.
 */
export function lightingAt(map, lat, lon) {
  const here = closest(map, [lat, lon]);
  if (!here || here.metres > ON_IT_M) return null;
  const lit = LIT[map.kind[here.e] >> 3];
  return { lit, toLitM: lit === "no" ? closest(map, [lat, lon], (e) => map.kind[e] >> 3 === 1)?.metres ?? null : null };
}

/** A small binary heap of numbers with a priority. */
class Heap {
  items = [];
  push(id, cost) {
    const a = this.items;
    let i = a.push([cost, id]) - 1;
    for (let up; i && a[(up = (i - 1) >> 1)][0] > cost; i = up) [a[i], a[up]] = [a[up], a[i]];
  }
  pop() {
    const a = this.items, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ; ) {
        let c = 2 * i + 1;
        if (c >= a.length) break;
        if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c += 1;
        if (a[c][0] >= last[0]) break;
        [a[i], a[c]] = [a[c], a[i]];
        i = c;
      }
    }
    return top;
  }
}

const weight = (map, e) => map.length[e] * COST[map.kind[e] & 7];

/**
 * A walking route between two [lat, lon] places:
 * { points, lengthM, kinds: { class: metres }, lit: { yes, no, unknown } in metres, startGapM, endGapM },
 * or { reason: "far" | "none" | "long" }.
 */
export function plan(map, start, end) {
  const a = closest(map, start), b = closest(map, end);
  if (!a || !b) return { reason: "far" };
  const goal = b.at;
  const left = (n) => Math.hypot((map.node[2 * n] - goal[0]) * map.my, (map.node[2 * n + 1] - goal[1]) * map.mx);
  if (Math.hypot((a.at[0] - goal[0]) * map.my, (a.at[1] - goal[1]) * map.mx) > LONGEST_M) return { reason: "long" };
  const cost = new Map(), came = new Map(), done = new Set(), heap = new Heap();
  const reach = (n, c, by) => {
    if (c >= (cost.get(n) ?? Infinity)) return;
    cost.set(n, c);
    came.set(n, by);
    heap.push(n, c + left(n));
  };
  const factor = (at) => COST[map.kind[at.e] & 7];
  const bends = [(at) => at.along, (at) => map.length[at.e] - at.along];
  reach(map.from[a.e], bends[0](a) * factor(a), -1);
  reach(map.to[a.e], bends[1](a) * factor(a), -2);
  let best = Infinity, last = null; // the last crossing, and whether the end is reached from its "from" side
  if (a.e === b.e) {
    best = Math.abs(a.along - b.along) * factor(a);
    last = { same: true };
  }
  while (heap.items.length) {
    const [estimate, n] = heap.pop();
    if (estimate >= best) break;
    if (done.has(n)) continue;
    done.add(n);
    const here = cost.get(n);
    for (const side of [0, 1]) {
      if ((side ? map.to : map.from)[b.e] !== n) continue;
      const total = here + bends[side](b) * factor(b);
      if (total < best) [best, last] = [total, { n, side }];
    }
    for (let i = map.first[n]; i < map.first[n + 1]; i += 1) {
      const e = map.out[i] >> 1;
      reach(map.out[i] & 1 ? map.from[e] : map.to[e], here + weight(map, e), map.out[i]);
    }
  }
  if (!last) return { reason: "none" };
  return route(map, a, b, came, last);
}

/** Part of a piece between two distances along it, in steps. */
function part(map, e, fromM, toM) {
  const back = fromM > toM, low = Math.min(fromM, toM), high = Math.max(fromM, toM), out = [];
  let gone = 0;
  shape(map, e, (la, lo, lb, mo) => {
    const long = Math.hypot((lb - la) * map.my, (mo - lo) * map.mx), end = gone + long;
    if (end >= low && gone <= high) {
      const t0 = long ? Math.max(0, (low - gone) / long) : 0, t1 = long ? Math.min(1, (high - gone) / long) : 1;
      if (!out.length) out.push([la + (lb - la) * t0, lo + (mo - lo) * t0]);
      out.push([la + (lb - la) * t1, lo + (mo - lo) * t1]);
    }
    gone = end;
  });
  return back ? out.reverse() : out;
}

function route(map, a, b, came, last) {
  const legs = []; // [piece, from metres, to metres] in walking order
  if (last.same) legs.push([a.e, a.along, b.along]);
  else {
    legs.push([b.e, last.side ? map.length[b.e] : 0, b.along]);
    let n = last.n;
    for (let by = came.get(n); by >= 0; by = came.get(n)) {
      const e = by >> 1, back = by & 1;
      legs.push([e, back ? map.length[e] : 0, back ? 0 : map.length[e]]);
      n = back ? map.to[e] : map.from[e];
    }
    legs.push([a.e, a.along, came.get(n) === -1 ? 0 : map.length[a.e]]);
    legs.reverse();
  }
  const points = [], kinds = {}, lit = { yes: 0, no: 0, unknown: 0 };
  let lengthM = 0;
  for (const [e, from, to] of legs) {
    const metres = Math.abs(from - to), name = map.classes[map.kind[e] & 7];
    lengthM += metres;
    kinds[name] = (kinds[name] ?? 0) + metres;
    lit[LIT[map.kind[e] >> 3]] += metres;
    for (const [y, x] of part(map, e, from, to)) {
      const p = [map.south + y * map.step, map.west + x * map.step], before = points.at(-1);
      if (!before || before[0] !== p[0] || before[1] !== p[1]) points.push(p);
    }
  }
  return { points, lengthM, kinds, lit, startGapM: a.metres, endGapM: b.metres };
}

let loading = null;
/** The walking map, downloaded once (about the size of two photos). */
export function loadMap() {
  loading ??= fetch("/models/bengaluru_walk.bin.gz", { credentials: "same-origin" }).then(async (answer) => {
    if (!answer.ok) throw new Error("The walking map is not on this copy of VIGILIA.");
    const buffer = await answer.arrayBuffer(), head = new Uint8Array(buffer, 0, 2);
    const packed = head[0] === 0x1f && head[1] === 0x8b; // unless the host already unpacked it
    return readMap(packed ? await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : buffer);
  });
  loading.catch(() => (loading = null));
  return loading;
}

/** Stops on both sides of a road have the same name: keep one of each kind within 400 m. */
export function oneOfEach(found) {
  const kept = [];
  for (const stop of found) {
    const near = (other) => Math.hypot(stop.lat - other.lat, (stop.lon - other.lon) * 0.974) * 111_320 < 400;
    if (!kept.some((other) => other.n === stop.n && other.k === stop.k && near(other))) kept.push(stop);
  }
  return kept;
}

/** What the map says about lighting along a route, in words that claim no more than it does. */
export function lightingText({ lit, lengthM }) {
  const known = lit.yes + lit.no;
  if (known < 0.05 * lengthM) return "The map has almost no information about street lights here.";
  return `Mapped as lit: ${Math.round((100 * lit.yes) / lengthM)}% of the way; unknown: ${Math.round((100 * lit.unknown) / lengthM)}%. The map cannot tell whether a lamp works.`;
}
