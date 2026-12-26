/**
 * The landing page's walk through the harbour. Scrolling moves the camera from place to place and the
 * clock from now, through the evening, to the next sunrise; the keeper does at each place what the text
 * beside it describes. Everything the scene shows is also written on the page.
 */
import { sunTimes } from "../environment/sun.js";
import { motionAllowed } from "./quality.js";
import { PORCH, createPatrol } from "./patrol.js";
import { FLOAT, PLACES, STAND } from "./places.js";
import { watchTouch } from "./touch.js";
import { openHarbour } from "./world.js";

const HOUR = 3600000, DAY = 24 * HOUR;
const clamp = (x) => Math.max(0, Math.min(1, x));

/** The moment each place plays at, in order and never going back. */
export function story(start) {
  const now = +start;
  const today = sunTimes(start);
  let { sunset } = today;
  if (now > +sunset + 11 * HOUR || now < +today.sunrise - 1.5 * HOUR) sunset = sunTimes(new Date(now - DAY)).sunset; // after midnight: last evening
  const sunrise = sunTimes(new Date(+sunset + 12 * HOUR)).sunrise;
  const plan = [
    ["arrive", now], ["talk", now], ["jetty", +sunset + 0.04 * HOUR], ["ask", +sunset + 0.6 * HOUR], ["lamps", +sunset + 1.2 * HOUR],
    ["home", +sunset + 2.2 * HOUR], ["light", +sunrise - 1.2 * HOUR], ["shore", +sunrise + 0.4 * HOUR],
  ];
  let last = now;
  return Object.fromEntries(plan.map(([name, when]) => [name, (last = Math.max(last + (when > last ? 0 : 0.05 * HOUR), when))]));
}

/**
 * @param host element for the canvas · sections [{ el, place }] in page order
 * @param when the moment the first place shows · weather live weather or null
 * @param talk called when someone touches the keeper
 */
export async function openTour(host, { sections, when, weather = null, keeper: who, talk, onProgress, onReady, onLost, most }) {
  let times = story(when), live = weather, hour = +when, goalHour = +when, active = null, step = "depart", answered = null, row = -1, mood = null, ready = false, waved = false;
  /** On a wide window: the part of the picture beside the text of a place, under the bar and above the controls. */
  function room(place) {
    const { el } = sections.find((s) => s.place === place), deck = el.querySelector(".deck")?.getBoundingClientRect();
    if (!deck || innerWidth < 900) return null;
    const right = el.classList.contains("right"), x = right ? 40 : deck.right + 40;
    return { x, y: 110, w: (right ? deck.left - 40 : innerWidth - 40) - x, h: innerHeight - 200 };
  }
  const world = await openHarbour(host, {
    room, places: PLACES, start: "arrive", keeper: who, mark: FLOAT, air: { when, weather: weather?.sky ?? null, tide: weather?.tide?.now ?? 0 }, most, onProgress, onLost,
    onReady(api) {
      ready = true;
      onReady?.(api);
    },
  });
  if (!world) return null;
  const { harbour } = world;
  const V = () => world.camera.position.clone();
  const stand = V().fromArray(STAND);
  const path = [stand, ...[1, 2, 3, 4, 5, 6].map((i) => harbour.anchors[`Path_${i}`].at)];
  const porch = V().fromArray(PORCH), patrol = createPatrol(world);
  const gallery = harbour.anchors.Gallery.at.clone().add(V().set(-0.35, 0, 1.22));
  let at = 0; // where on the path the keeper is
  const keeper = () => world.keeper;
  keeper()?.place(stand, 0.12);
  const { appear } = patrol;
  function lamps(levels, soft = 1) {
    for (let i = 0; i < 5; i += 1) harbour.level.lamps[i] = levels[i] * soft;
  }
  const night = () => harbour.air.uniforms.uNight.value;

  function walkTo(index) {
    const k = keeper();
    if (!k) return;
    patrol.stay();
    if (index === at && !k.walking) return;
    const route = index > at ? path.slice(at + 1, index + 1) : path.slice(index, at).reverse();
    at = index;
    if (!motionAllowed()) {
      k.place(path[index], index === 0 ? 0.12 : 0);
      react();
      return;
    }
    k.walk(route, { speed: 1.5, end: index === 6 ? 0.1 : -0.35 }).then((done) => done && react());
  }
  function react() {
    const k = keeper();
    if (!k) return;
    if (mood) return k.set(mood);
    if (active === "jetty") k.set(step === "arrive" ? "celebrating" : step === "check" ? "listening" : "idle");
    else if (active === "ask") k.set(answered === "ok" ? "celebrating" : answered === "help" ? "reassuring" : "listening");
    else if (active === "lamps") k.set("explaining");
    else if (active === "home") k.set("reassuring");
    else if (active === "light") k.set("guiding");
    else if (active === "shore") k.set("greeting");
    else k.set("idle");
  }
  function enter(place) {
    active = place;
    if (place !== "ask") {
      answered = null;
      harbour.level.beam = 1;
    }
    const k = keeper();
    if (!k) return;
    if (place === "home") appear(porch, 0.05, react);
    else if (place === "light") appear(gallery, -0.35, react);
    else if (place === "jetty") {
      if (step === "depart") {
        if (at !== 0 || patrol.waiting) appear(stand, 0.12, react);
        at = 0;
      }
      react();
    } else {
      if (at !== 0 || k.root.position.distanceTo(stand) > 0.05) {
        at = 0;
        appear(stand, 0.12, react);
      } else react();
    }
  }

  // ---- scrolling
  const still = () => !motionAllowed();
  function follow() {
    const height = innerHeight;
    let i = 0;
    const tops = sections.map(({ el }) => el.getBoundingClientRect().top);
    while (i < sections.length - 1 && tops[i + 1] < height * 0.5) i += 1;
    // around each boundary the camera is on its way: from when the next part shows until it is well in
    let from = i, to = null, share = 0;
    const way = (top) => clamp((0.86 - top / height) / 0.62);
    if (i < sections.length - 1 && way(tops[i + 1]) > 0) {
      to = i + 1;
      share = way(tops[i + 1]);
    } else if (i > 0 && way(tops[i]) < 1) {
      from = i - 1;
      to = i;
      share = way(tops[i]);
    }
    if (still()) {
      from = i;
      to = null;
      share = 0;
    }
    const a = sections[from].place, b = to === null ? null : sections[to].place;
    world.go(a, b, share);
    goalHour = times[a] + (b ? (times[b] - times[a]) * share * share * (3 - 2 * share) : 0);
    if (still()) {
      hour = goalHour;
      air();
    }
    const place = sections[i].place;
    if (place !== active) enter(place);
  }
  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      follow();
    });
  };
  const air = () => world.setAir({ when: new Date(hour), weather: live?.sky ?? null, tide: live?.tide?.now ?? 0 });

  world.each(({ step: dt }) => {
    if (Math.abs(goalHour - hour) > 20000) {
      hour += (goalHour - hour) * (1 - Math.exp(-dt * 3.4));
      air();
    }
    const k = keeper();
    if (ready && !waved && k) {
      waved = true;
      if (active === "arrive") k.set("greeting");
    }
    patrol.tick();
    // lamps: by day they rest; the practice walk and the five steps light them one by one
    const dark = night();
    if (active === "jetty" && step !== "depart") lamps([0, 1, 2, 3, 4].map((i) => (step === "arrive" || i >= 2 ? 1 : 0.12)));
    else if (active === "lamps") lamps([0, 1, 2, 3, 4].map((i) => (4 - i <= row ? 1 : 0.1)));
    else lamps([1, 1, 1, 1, 1], 0.08 + 0.92 * clamp(dark * 1.6));
    harbour.level.window = active === "jetty" ? (step === "arrive" ? 1.25 : 0.3) : 1;
  });

  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  addEventListener("vigilia:language", world.measure);

  // ---- touching things: the keeper talks, everything else answers on its own (touch.js)
  const unwatch = watchTouch(world, {
    touched({ kind }) {
      if (kind !== "keeper") return false;
      keeper().set("petted", { once: true });
      setTimeout(() => {
        react();
        talk?.();
      }, motionAllowed() ? 900 : 0);
      return true;
    },
  });
  follow();

  return {
    world,
    /** Practice walk: "depart", "check" or "arrive". */
    step(next) {
      if (next === step) return react();
      step = next;
      walkTo({ depart: 0, check: 1, arrive: 6 }[next]);
      if (next === "depart") react();
      world.ask();
    },
    /** The answer to "Are you okay?": "ok" or "help". */
    answer(which) {
      answered = which;
      if (which === "help") harbour.level.beam = 1.6;
      react();
      world.ask();
    },
    /** How many of the five steps have been read (0 to 4); −1 for none. */
    read(index) {
      row = index;
      world.ask();
    },
    /** What the companion is doing in the Guide; null when it is done. */
    mood(next) {
      mood = next;
      react();
      world.ask();
    },
    /** Another moment, or live weather. */
    set({ when: moment, weather: next }) {
      if (next !== undefined) live = next;
      if (moment) {
        times = story(moment);
        follow();
        if (still()) hour = goalHour;
      }
      air();
    },
    follow,
    dispose() {
      removeEventListener("scroll", onScroll);
      removeEventListener("resize", onScroll);
      removeEventListener("vigilia:language", world.measure);
      unwatch();
      world.dispose();
    },
  };
}
