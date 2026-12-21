/**
 * Live cursor effects, only for a real mouse and never with prefers-reduced-motion:
 * - glass spotlight: the hovered `.glass` panel catches a soft light where the cursor is. One
 *   light element moves into that panel, behind its content, and slides by transform only (no
 *   variables on the panel, no blend modes: both forced the frosted panel to repaint);
 * - tilt: `[data-tilt]` cards lean toward the cursor in 3D (up to `data-tilt` degrees);
 * - magnetic: `[data-magnetic]` buttons drift a few pixels toward the cursor.
 * Transforms are written to each element directly (never through a parent variable), and the
 * spotlight updates at most once per frame. There is no glow behind the page: anything moving
 * behind the frosted panels makes each of them re-blur its backdrop on every frame, which
 * stuttered on laptop GPUs (measured 9 Dec 2026).
 */

const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

export function startCursorEffects() {
  if (!fine || reduce) return;
  document.documentElement.classList.add("cursor-fx");

  const clip = document.createElement("span");
  clip.className = "spot-clip";
  clip.setAttribute("aria-hidden", "true");
  const spot = document.createElement("span");
  spot.className = "spot";
  clip.append(spot);
  let lastPanel = null;
  let pending = null;
  const light = () => {
    const event = pending;
    pending = null;
    const panel = event.target.closest?.(".glass") ?? null;
    if (panel !== lastPanel) {
      clip.classList.remove("on");
      if (panel) {
        panel.prepend(clip);
        requestAnimationFrame(() => clip.classList.add("on"));
      } else clip.remove();
      lastPanel = panel;
    }
    if (panel) {
      const box = panel.getBoundingClientRect();
      spot.style.transform = `translate(${(event.clientX - box.left).toFixed(0)}px, ${(event.clientY - box.top).toFixed(0)}px)`;
    }
  };
  addEventListener(
    "pointermove",
    (event) => {
      if (!pending) requestAnimationFrame(light);
      pending = event;
    },
    { passive: true },
  );

  // Tilt and magnetic: the element's box is read once when the pointer enters (not on every
  // move, and never while it is transformed), the transform is written at most once per frame,
  // and the easing transition applies only to the return to rest.
  function follow(element, transform) {
    let box = null;
    let latest = null;
    const write = () => {
      if (latest && box) element.style.transform = transform(latest, box);
      latest = null;
    };
    element.addEventListener("pointerenter", () => {
      box = element.getBoundingClientRect();
      element.classList.add("following");
    });
    element.addEventListener("pointermove", (event) => {
      if (!latest) requestAnimationFrame(write);
      latest = event;
    });
    element.addEventListener("pointerleave", () => {
      latest = null;
      box = null;
      element.classList.remove("following");
      element.style.transform = "";
    });
  }

  for (const card of document.querySelectorAll("[data-tilt]")) {
    const max = Number(card.dataset.tilt) || 6;
    follow(card, (event, box) => {
      const px = (event.clientX - box.left) / box.width - 0.5;
      const py = (event.clientY - box.top) / box.height - 0.5;
      return `perspective(900px) rotateX(${(-py * max).toFixed(2)}deg) rotateY(${(px * max).toFixed(2)}deg)`;
    });
  }

  for (const button of document.querySelectorAll("[data-magnetic]")) {
    follow(button, (event, box) => {
      const dx = event.clientX - (box.left + box.width / 2);
      const dy = event.clientY - (box.top + box.height / 2);
      return `translate(${(dx * 0.18).toFixed(1)}px, ${(dy * 0.28).toFixed(1)}px)`;
    });
  }
}
