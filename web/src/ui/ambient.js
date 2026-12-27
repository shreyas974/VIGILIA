/**
 * Living ambient background for every VIGILIA page:
 * - Slow aurora / night-sky gradient mesh (CSS animated transforms)
 * - Blurred colour orbs with gentle scroll + pointer parallax
 * - 2D canvas of warm lamp-light fireflies & soft dust that drift, twinkle, gently repel from
 *   the pointer (~120px), and subtly drift toward hovered primary buttons.
 *
 * Strict rules:
 * - Zero inline styles (only CSSOM transforms/properties)
 * - Caps DPR at 1.5, particles <= 60 on mobile and <= 140 on desktop
 * - Pauses RAF when document.hidden, off-screen (IntersectionObserver), prefers-reduced-motion,
 *   or during an active walk on session.html (body.walk-active).
 */

import { easeWhenSlow, stillness } from "./graphics.js";

const FRAME_MS = 1000 / 30; // slow drifting needs no more
let mounted = false;
let burstHandler = null;

/** Trigger a brief warm sparkle burst at viewport coordinates (x, y). */
export function burstParticles(x, y, { count = 12, kind = "gold" } = {}) {
  burstHandler?.(x, y, { count, kind });
}

/** Mount the fixed full-viewport living background once per document. */
export function mountAmbient() {
  if (typeof document === "undefined" || mounted) return;
  mounted = true;

  const root = document.createElement("div");
  root.className = "vg-ambient";
  root.setAttribute("aria-hidden", "true");
  root.innerHTML =
    '<div class="vg-aurora vg-aurora-a"></div>' +
    '<div class="vg-aurora vg-aurora-b"></div>' +
    '<div class="vg-orb vg-orb-1"></div>' +
    '<div class="vg-orb vg-orb-2"></div>' +
    '<div class="vg-orb vg-orb-3"></div>' +
    '<canvas class="vg-particles"></canvas>';
  document.body.prepend(root);

  const canvas = root.querySelector(".vg-particles");
  const orbs = [...root.querySelectorAll(".vg-orb")];
  const ctx = canvas?.getContext?.("2d");
  if (!ctx) return;

  const reduceQuery = stillness();
  if (!reduceQuery.matches) setTimeout(easeWhenSlow); // after the listeners below
  const fineQuery = matchMedia("(hover: hover) and (pointer: fine)");

  let width = 0;
  let height = 0;
  let dpr = 1;
  let rafId = 0;
  let visible = true;
  let particles = [];
  let sparks = [];
  let pointer = { x: -9999, y: -9999, active: false };
  let magnet = { x: 0, y: 0, active: false };
  let scrollY = window.scrollY || 0;
  let lastNow = 0;

  const isDark = () => {
    const t = document.documentElement.dataset.theme;
    if (t === "dark") return true;
    if (t === "light") return false;
    return matchMedia("(prefers-color-scheme: dark)").matches;
  };
  const isWalkActive = () => document.body.classList.contains("walk-active");
  const canAnimate = () => !document.hidden && visible && !reduceQuery.matches && !isWalkActive();

  function targetCount() {
    return width < 768 ? 48 : 112; // <=60 mobile, <=140 desktop
  }

  function makeParticle(randomY = true) {
    const firefly = Math.random() < 0.36;
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : height + 10,
      vx: (Math.random() - 0.5) * (firefly ? 0.36 : 0.18),
      vy: -(firefly ? 0.12 + Math.random() * 0.24 : 0.05 + Math.random() * 0.12),
      r: firefly ? 1.7 + Math.random() * 2.1 : 0.9 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
      speed: 0.9 + Math.random() * 1.5,
      firefly,
      hue: Math.random() < 0.72 ? "gold" : "sage",
    };
  }

  function resize() {
    width = window.innerWidth || 1024;
    height = window.innerHeight || 768;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const want = targetCount();
    while (particles.length < want) particles.push(makeParticle(true));
    if (particles.length > want) particles.length = want;
    if (!canAnimate()) ctx.clearRect(0, 0, width, height);
  }

  function updateOrbs() {
    if (reduceQuery.matches || isWalkActive()) return;
    const nx = pointer.active ? pointer.x / Math.max(1, width) - 0.5 : 0;
    const ny = pointer.active ? pointer.y / Math.max(1, height) - 0.5 : 0;
    const sy = Math.min(400, scrollY) * 0.06;
    const factors = [
      [26, 20, -0.8],
      [-32, 24, 0.5],
      [18, -22, -0.4],
    ];
    for (let i = 0; i < orbs.length; i++) {
      const [fx, fy, sf] = factors[i];
      orbs[i].style.transform = `translate3d(${(nx * fx).toFixed(1)}px, ${(ny * fy + sy * sf).toFixed(1)}px, 0)`;
    }
  }

  burstHandler = (x, y, { count = 12, kind = "gold" } = {}) => {
    if (!canAnimate()) return;
    const n = Math.min(18, Math.max(4, count));
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.4;
      const spd = 1.1 + Math.random() * 2.4;
      sparks.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 0.6,
        r: 1.5 + Math.random() * 2,
        life: 1,
        decay: 0.022 + Math.random() * 0.016,
        kind,
      });
    }
    if (sparks.length > 60) sparks.splice(0, sparks.length - 60);
    startLoop();
  };

  function tick(now) {
    rafId = 0;
    if (!canAnimate()) {
      ctx.clearRect(0, 0, width, height);
      return;
    }
    if (lastNow && now - lastNow < FRAME_MS - 4) {
      rafId = requestAnimationFrame(tick);
      return;
    }
    const dt = lastNow ? Math.min(50, now - lastNow) / 16.67 : 1;
    lastNow = now;
    const t = now * 0.001;
    const dark = isDark();

    ctx.clearRect(0, 0, width, height);

    const repelR = 120;
    const repelR2 = repelR * repelR;
    const pullR = 260;
    const pullR2 = pullR * pullR;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.x += p.vx * dt + Math.sin(t * 0.6 + p.phase) * 0.14 * dt;
      p.y += p.vy * dt;

      // Repel gently from cursor within 120px
      if (pointer.active) {
        const dx = p.x - pointer.x;
        const dy = p.y - pointer.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 1 && d2 < repelR2) {
          const d = Math.sqrt(d2);
          const force = (1 - d / repelR) * 0.55 * dt;
          p.x += (dx / d) * force * 3.2;
          p.y += (dy / d) * force * 3.2;
        }
      }

      // Gently pull toward hovered primary CTA
      if (magnet.active) {
        const dx = magnet.x - p.x;
        const dy = magnet.y - p.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 140 && d2 < pullR2) {
          const d = Math.sqrt(d2);
          const pull = (1 - d / pullR) * 0.72 * dt;
          p.x += (dx / d) * pull;
          p.y += (dy / d) * pull;
        }
      }

      // Wrap smoothly around viewport edges
      if (p.y < -12) {
        p.y = height + 10;
        p.x = Math.random() * width;
      } else if (p.y > height + 14) {
        p.y = -10;
      }
      if (p.x < -12) p.x = width + 10;
      else if (p.x > width + 12) p.x = -10;

      const twinkle = 0.45 + 0.55 * Math.sin(t * p.speed + p.phase);
      const alpha = p.firefly
        ? (dark ? 0.28 + twinkle * 0.58 : 0.22 + twinkle * 0.42)
        : (dark ? 0.1 + twinkle * 0.22 : 0.08 + twinkle * 0.18);

      if (p.firefly) {
        const glowR = p.r * 4.2;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowR);
        if (p.hue === "gold") {
          g.addColorStop(0, dark ? `rgba(248, 210, 134, ${alpha})` : `rgba(184, 126, 28, ${alpha})`);
          g.addColorStop(0.45, dark ? `rgba(232, 184, 109, ${alpha * 0.35})` : `rgba(218, 162, 68, ${alpha * 0.32})`);
          g.addColorStop(1, "rgba(232, 184, 109, 0)");
        } else {
          g.addColorStop(0, dark ? `rgba(126, 196, 164, ${alpha})` : `rgba(47, 93, 74, ${alpha * 0.85})`);
          g.addColorStop(0.5, dark ? `rgba(60, 132, 102, ${alpha * 0.28})` : `rgba(47, 93, 74, ${alpha * 0.24})`);
          g.addColorStop(1, "rgba(47, 93, 74, 0)");
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = dark
          ? `rgba(239, 233, 222, ${alpha})`
          : `rgba(116, 100, 76, ${alpha})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Celebratory click/success burst sparks
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= 0.96;
      s.vy = s.vy * 0.96 + 0.04 * dt;
      s.life -= s.decay * dt;
      if (s.life <= 0) {
        sparks.splice(i, 1);
        continue;
      }
      const rgb = s.kind === "sage" ? "126, 196, 164" : dark ? "248, 210, 134" : "196, 134, 30";
      ctx.fillStyle = `rgba(${rgb}, ${(s.life * 0.85).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r * s.life, 0, Math.PI * 2);
      ctx.fill();
    }

    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (rafId || !canAnimate()) return;
    lastNow = 0;
    rafId = requestAnimationFrame(tick);
  }

  function syncState() {
    const paused = isWalkActive() || reduceQuery.matches;
    root.classList.toggle("is-calm", paused);
    if (canAnimate()) startLoop();
    else {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      ctx.clearRect(0, 0, width, height);
    }
  }

  // Track pointer + hovered primary buttons (desktop only)
  addEventListener(
    "pointermove",
    (event) => {
      if (!fineQuery.matches) return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.active = true;
      const primary = event.target instanceof Element ? event.target.closest(".primary:not(.danger)") : null;
      if (primary) {
        const box = primary.getBoundingClientRect();
        magnet.x = box.left + box.width / 2;
        magnet.y = box.top + box.height / 2;
        magnet.active = true;
      } else {
        magnet.active = false;
      }
      updateOrbs();
    },
    { passive: true },
  );
  addEventListener("pointerleave", () => {
    pointer.active = false;
    magnet.active = false;
  });
  addEventListener(
    "scroll",
    () => {
      scrollY = window.scrollY || 0;
      updateOrbs();
    },
    { passive: true },
  );
  addEventListener("resize", resize, { passive: true });
  document.addEventListener("visibilitychange", syncState);
  reduceQuery.addEventListener?.("change", syncState);
  addEventListener("vigilia:walk-state", syncState);

  if ("IntersectionObserver" in globalThis) {
    const io = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      syncState();
    });
    io.observe(canvas);
  }

  resize();
  syncState();
}
