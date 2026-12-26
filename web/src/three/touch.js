/**
 * Pointing at the harbour: boats and buoys rock, the V turns, the lighthouse flares, the water rings, and
 * the keeper answers. Links and buttons on the page always come first; everything here is also reachable
 * without it.
 */
import { Vector3 } from "/vendor/three/three.js";
import { motionAllowed } from "./quality.js";

const OVER_PAGE = "a, button, input, select, textarea, label, summary, iframe, .deck, .on-sky, .nav, .topbar, .workspace-rail, .tabbar, .scene-tools, .leaflet-container, dialog";

/**
 * @param things more things to touch, as [{ kind, at, up, radius }]: `at` is a point of the scene, `up` how
 *   far above it the middle is, `radius` in metres
 * @param touched({ kind, i }) called for a click or tap; return true when the page has dealt with it
 * @param hovered({ kind, i } or null) called when the pointer moves to another thing
 */
export function watchTouch(world, { things = [], touched, hovered } = {}) {
  const { harbour } = world;
  const fine = matchMedia("(pointer: fine)"), root = document.documentElement, { canvas } = world.stage;
  const spotA = {}, spotB = {}, middle = new Vector3(), side = new Vector3(), drop = new Vector3();
  let hover = null, lastAt = 0, seaX = 0, seaY = 0;

  /** How far a point of the page is from a thing: under 1 is on it. */
  function reach(x, y, point, radius) {
    world.spot(point, spotA);
    if (!spotA.front) return Infinity;
    side.setFromMatrixColumn(world.camera.matrixWorld, 0).multiplyScalar(radius).add(point);
    world.spot(side, spotB);
    return Math.hypot(x - spotA.x, y - spotA.y) / Math.max(14, Math.hypot(spotB.x - spotA.x, spotB.y - spotA.y));
  }
  function find(x, y) {
    let best = null, least = 1;
    const test = (kind, at, up, radius, i) => {
      const far = reach(x, y, middle.copy(at).setY(at.y + up), radius);
      if (far < least) [best, least] = [{ kind, i }, far];
    };
    if (world.keeper) test("keeper", world.keeper.root.position, 1.05, 1);
    if (harbour.mark) test("mark", harbour.mark.root.position, 0.7, 0.8);
    test("light", harbour.anchors.Lens.at, 0, 1.7);
    for (const t of things) test(t.kind, t.at, t.up ?? 0, t.radius);
    harbour.boats.forEach((b, i) => harbour.level.boats[i] > 0.5 && test("boat", b.at, 0.35, 1.25, i));
    harbour.buoys.forEach((b, i) => test("buoy", b.at, 0.9, 1, i));
    return best;
  }
  /** The place of a pointer on the picture, in its own pixels. */
  const inside = (event) => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top, on: event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom };
  };
  const onPage = (target) => target instanceof Element && target.closest(OVER_PAGE);

  const onMove = (event) => {
    if (!fine.matches || !motionAllowed()) return;
    world.point((event.clientX / innerWidth) * 2 - 1, (event.clientY / innerHeight) * 2 - 1);
    if (event.timeStamp - lastAt < 90) return;
    lastAt = event.timeStamp;
    const p = inside(event);
    world.regard(p.x, p.y);
    const free = p.on && !onPage(event.target), hit = free ? find(p.x, p.y) : null;
    const name = hit && `${hit.kind}${hit.i ?? ""}`;
    if (name !== hover) {
      hover = name;
      root.classList.toggle("can-touch", Boolean(hit));
      if (hit?.kind === "boat" || hit?.kind === "buoy") harbour.nudge(hit.kind, hit.i, 0.045);
      hovered?.(hit);
    }
    if (free && !hit && Math.hypot(p.x - seaX, p.y - seaY) > 46 && world.water(p.x, p.y, drop) && drop.distanceTo(world.camera.position) < 60) {
      harbour.sea.touch(drop.x, drop.z, 0.13);
      [seaX, seaY] = [p.x, p.y];
    }
  };
  const onClick = (event) => {
    if (event.defaultPrevented || onPage(event.target)) return;
    const p = inside(event);
    if (!p.on) return;
    const hit = find(p.x, p.y);
    if (hit && touched?.(hit)) return world.ask();
    if (hit?.kind === "mark") harbour.mark.turn();
    else if (hit?.kind === "light") {
      const before = Math.min(1, harbour.level.beam); // 0 while there is no connection
      harbour.level.beam = 1.7;
      setTimeout(() => (harbour.level.beam = before), 3000);
    } else if (hit) harbour.nudge(hit.kind, hit.i, 0.13);
    else if (world.water(p.x, p.y, drop)) harbour.sea.touch(drop.x, drop.z, 0.3);
    world.ask();
  };
  addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("click", onClick);
  return () => {
    removeEventListener("pointermove", onMove);
    document.removeEventListener("click", onClick);
    root.classList.remove("can-touch");
  };
}
