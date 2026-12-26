/**
 * Labels that stand at things in a 3D scene. They are ordinary links and buttons; the scene only says
 * where on the page its things are. `arrange` finds each label a free place above its thing, and a thin
 * line joins the two.
 */

const STEPS = [0, 0.3, -0.3, 0.55, -0.55, 0.8, -0.8];

/**
 * @param items [{ id, x, y, w, h }]: the point on the page and the size of the label, in pixels
 * @param area { left, top, right, bottom } the labels have to stay in · avoid [{ x, y, w, h }] what they must not hide
 * @param stem least length of the line · gap least distance between two labels · reach longest line
 * @returns Map id → { x, y } of the label's top left corner; a label with no free place is left out
 */
export function arrange(items, area, { gap = 6, stem = 12, reach = 260, avoid = [] } = {}) {
  const placed = [...avoid], out = new Map();
  const free = (b) => placed.every((p) => b.x + b.w + gap <= p.x || p.x + p.w + gap <= b.x || b.y + b.h + gap <= p.y || p.y + p.h + gap <= b.y);
  // lowest first: a label moves up into the open sky, never down over the things below it
  for (const { id, x, y, w, h } of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    if (x < area.left || x > area.right || y < area.top || y > area.bottom + h || w > area.right - area.left) continue;
    let best = null, least = Infinity;
    for (let up = stem; up <= reach; up += 6) {
      if (up >= least) break;
      for (const step of STEPS) {
        const cost = up + Math.abs(step) * w * 0.55;
        if (cost >= least) continue;
        const box = { x: Math.min(area.right - w, Math.max(area.left, x - w / 2 + step * w)), y: y - up - h, w, h };
        if (box.y < area.top || box.y + h > area.bottom || !free(box)) continue;
        [best, least] = [box, cost];
      }
    }
    if (!best) continue;
    placed.push(best);
    out.set(id, { x: best.x, y: best.y });
  }
  return out;
}

/**
 * @param layer the element with the labels, each with `data-spot` · area() the free part of the page
 * @param keep { id: [width, above, below] }: things without a label that no label may hide, around their point
 * @param taken() boxes of the page itself that stand in the area, such as buttons
 * @returns track(points, whole): call it for every picture with { id: { x, y, front } }; `whole` is false
 *   while the scene shows something else · measure(): sizes or words have changed
 */
export function mountSpots(layer, { area, keep = {}, taken = () => [] }) {
  let labels = [], last = 0, sized = false, shown = null;
  function measure() {
    labels = [...layer.querySelectorAll("[data-spot]")].filter((el) => getComputedStyle(el).display !== "none").map((el) => {
      const stem = el.querySelector(".stem") ?? el.appendChild(Object.assign(document.createElement("i"), { className: "stem" }));
      return { id: el.dataset.spot, el, stem, w: el.offsetWidth, h: el.offsetHeight, dx: null, dy: 0, to: null, x: NaN, y: NaN };
    });
    sized = labels.every((l) => l.w > 0);
    last = 0;
  }
  function track(points, whole) {
    if (whole !== shown) {
      shown = whole;
      layer.classList.toggle("is-away", !whole);
      last = 0;
    }
    if (!whole) return;
    if (!sized) measure();
    const now = performance.now();
    if (now - last > 500) {
      last = now;
      const items = labels.filter((l) => points[l.id]?.front && !l.el.hidden).map((l) => ({ id: l.id, x: points[l.id].x, y: points[l.id].y, w: l.w, h: l.h }));
      const avoid = Object.entries(keep).filter(([id]) => points[id]?.front).map(([id, [w, above, below]]) => ({ x: points[id].x - w / 2, y: points[id].y - above, w, h: above + below })).concat(taken());
      const places = arrange(items, area(), { avoid });
      for (const l of labels) {
        const place = places.get(l.id), point = points[l.id];
        l.to = place ? { dx: place.x - point.x, dy: place.y - point.y } : null;
        l.el.classList.toggle("is-hidden", !place);
      }
    }
    for (const l of labels) {
      if (!l.to) continue;
      // the label follows its thing exactly; only its distance to it changes slowly
      const step = l.dx === null ? 1 : 0.14, dx = (l.dx ?? l.to.dx) + (l.to.dx - (l.dx ?? l.to.dx)) * step, dy = l.dx === null ? l.to.dy : l.dy + (l.to.dy - l.dy) * step;
      if (l.dx === null || Math.abs(dx - l.dx) + Math.abs(dy - l.dy) > 0.05) {
        const x = -dx - l.w / 2, y = -dy - l.h;
        l.stem.style.height = `${Math.hypot(x, y).toFixed(1)}px`;
        l.stem.style.transform = `rotate(${(-Math.atan2(x, y)).toFixed(4)}rad)`;
      }
      [l.dx, l.dy] = [dx, dy];
      const x = points[l.id].x + dx, y = points[l.id].y + dy;
      if (Math.abs(x - l.x) + Math.abs(y - l.y) < 0.2) continue;
      [l.x, l.y] = [x, y];
      l.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
  }
  return { track, measure };
}
