/**
 * Small motion helpers (no library: CSS animations and the Web Animations API, styled in
 * motion.css). Everything respects prefers-reduced-motion through the CSS.
 */

import { stillness } from "./graphics.js";

/**
 * Parts below the first screen rise once they are reached. Only what cannot be seen yet is touched, so nothing on the
 * screen blinks or moves, and nothing with a way to get help in it is ever hidden.
 */
export function riseOnScroll(selector, root = document) {
  if (!("IntersectionObserver" in globalThis) || stillness().matches) return;
  const watch = new IntersectionObserver((entries) => {
    let i = 0;
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      watch.unobserve(target);
      target.style.setProperty("--i", String(i++));
      target.classList.add("came");
      target.classList.remove("to-come");
    }
  }, { rootMargin: "0px 0px -6% 0px" });
  for (const part of root.querySelectorAll(selector)) {
    if (part.getBoundingClientRect().top < innerHeight || part.querySelector('.danger, a[href^="tel:"]')) continue;
    part.classList.add("to-come");
    watch.observe(part);
  }
}

/** Replay a one-shot CSS animation class on an element (restarts it if already running). */
export function play(element, className) {
  if (!element) return;
  element.classList.remove(className);
  void element.offsetWidth; // let the browser see the removal so the animation restarts
  element.classList.add(className);
  element.addEventListener("animationend", () => element.classList.remove(className), { once: true });
}
