/**
 * Small motion helpers (no library: CSS animations and the Web Animations API, styled in
 * motion.css). Everything respects prefers-reduced-motion through the CSS.
 */

/** Split a heading's words into spans that rise in sequence; screen readers still read the text. */
export function splitWords(element) {
  const text = element.textContent.trim();
  element.setAttribute("aria-label", text);
  element.innerHTML = text
    .split(/\s+/)
    .map((word, i) => `<span class="word" aria-hidden="true" data-i="${i}">${word.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])}</span>`)
    .join(" ");
  stagger(element.querySelectorAll(".word"));
}

/** Give elements an index for CSS stagger delays (`--i`). */
export function stagger(elements, start = 0) {
  [...elements].forEach((el, i) => el.style.setProperty("--i", String(start + i)));
}

/** Reveal `.reveal` elements once, as they scroll into view. */
export function revealOnScroll(root = document) {
  const items = root.querySelectorAll(".reveal");
  if (!("IntersectionObserver" in globalThis)) {
    items.forEach((el) => el.classList.add("in"));
    return;
  }
  const seen = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          seen.unobserve(entry.target);
        }
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
  );
  items.forEach((el) => seen.observe(el));
}

/** Replay a one-shot CSS animation class on an element (restarts it if already running). */
export function play(element, className) {
  if (!element) return;
  element.classList.remove(className);
  void element.offsetWidth; // let the browser see the removal so the animation restarts
  element.classList.add(className);
  element.addEventListener("animationend", () => element.classList.remove(className), { once: true });
}

/** Load the glass V inline so its ribbons can assemble one by one. */
export async function inlineArt(container) {
  const img = container.querySelector('img[src$="v-glass.svg"]');
  if (!img) return;
  try {
    const svg = await (await fetch(img.src, { credentials: "same-origin" })).text();
    const holder = document.createElement("div");
    holder.className = "float";
    holder.innerHTML = svg;
    holder.querySelector("svg")?.setAttribute("aria-hidden", "true");
    img.replaceWith(holder);
  } catch {
    /* keep the plain image */
  }
}
