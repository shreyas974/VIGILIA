/**
 * Pointing at the street: the companion answers a touch, and the places of the way can be chosen where
 * they stand. Links and buttons on the page always come first; everything here is also reachable without it.
 */
import { Vector3 } from "/vendor/three/three.js";
import { motionAllowed } from "./quality.js";

const OVER_PAGE = "a, button, input, select, textarea, label, summary, iframe, .deck, .on-sky, .nav, .topbar, .workspace-rail, .tabbar, .scene-tools, .way-bar, .leaflet-container, dialog";

/**
 * @param things places to touch, as [{ name, at: Vector3, radius }], radius in metres
 * @param touched(name, part) called for a click or tap on one of them; the companion is "pet", with the part
 *   of it that was touched: "head" or "body"
 */
export function watchTouch(world, { things = [], touched } = {}) {
  const fine = matchMedia("(pointer: fine)"), root = document.documentElement, { canvas } = world.stage;
  const middle = {}, edge = {}, side = new Vector3();
  let over = null, lastAt = 0;

  function find(x, y) {
    const part = world.touched(x, y);
    if (part) return { name: "pet", part };
    let best = null, least = 1;
    for (const { name, at, radius } of things) {
      world.spot(at, middle);
      if (!middle.front) continue;
      world.spot(side.setFromMatrixColumn(world.camera.matrixWorld, 0).multiplyScalar(radius).add(at), edge);
      const far = Math.hypot(x - middle.x, y - middle.y) / Math.max(18, Math.hypot(edge.x - middle.x, edge.y - middle.y));
      if (far < least) [best, least] = [{ name }, far];
    }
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
    const hit = p.on && !onPage(event.target) ? find(p.x, p.y)?.name ?? null : null;
    if (hit === over) return;
    over = hit;
    root.classList.toggle("can-touch", Boolean(hit));
  };
  const onClick = (event) => {
    if (event.defaultPrevented || onPage(event.target)) return;
    const p = inside(event), hit = p.on ? find(p.x, p.y) : null;
    if (!hit) return;
    touched?.(hit.name, hit.part);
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
