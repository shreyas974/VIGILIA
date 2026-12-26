/**
 * The home page's walk along the street. Scrolling moves the camera from stop to stop, and the clock from now
 * through the evening to the next sunrise; the companion runs ahead and does at each stop what the text beside
 * it describes. Everything the scene shows is also written on the page.
 */
import { sunTimes } from "../environment/sun.js";
import { createEscort } from "./escort.js";
import { follow, freeRoom } from "./follow.js";
import { createLamps } from "./lamps.js";
import { LANDING, PRACTICE, STOPS, closeUps } from "./places.js";
import { motionAllowed } from "./quality.js";
import { createSignals } from "./signals.js";
import { watchTouch } from "./touch.js";
import { openStreet } from "./world.js";

const HOUR = 3600000, DAY = 24 * HOUR;

/** The moment each stop plays at, in the order of the page and never going back. */
export function story(start) {
  const now = +start, today = sunTimes(start);
  let { sunset } = today;
  if (now > +sunset + 11 * HOUR || now < +today.sunrise - 1.5 * HOUR) sunset = sunTimes(new Date(now - DAY)).sunset; // after midnight: last evening
  const sunrise = sunTimes(new Date(+sunset + 12 * HOUR)).sunrise;
  const plan = [
    ["arrive", now], ["notice", now], ["lamps", +sunset + 0.5 * HOUR], ["ahead", +sunset + 0.7 * HOUR], ["talk", +sunset + 0.9 * HOUR], ["research", +sunset + 1.1 * HOUR],
    ["ask", +sunset + 1.4 * HOUR], ["practice", +sunset + 1.7 * HOUR], ["privacy", +sunset + 2.2 * HOUR], ["close", +sunrise + 0.4 * HOUR],
  ];
  let last = now;
  return Object.fromEntries(plan.map(([name, when]) => [name, (last = Math.max(last, when))]));
}

/**
 * @param sections [{ el, card, place }] in page order · when the moment the first stop shows · weather
 *   loadWeather()'s answer or null · talk called when somebody touches the companion
 */
export async function openLanding(host, { sections, when, weather = null, pet, talk, most, onProgress, onReady, onLost }) {
  let times = story(when), live = weather, hour = +when, goalHour = hour, row = -1, step = "depart", answered = null, mood = null, close = false, leaving = 0, wait = 0, signals = null, escort = null, lamps = null, way = null;
  const places = { ...LANDING, practice: PRACTICE[step] }, at = () => way?.place ?? sections[0].place;
  function room(name) {
    const section = sections.find((s) => s.place === (name === "near" ? at() : name));
    if (!section) return null;
    const free = freeRoom(section.el, section.card);
    if (free.w > 260) return free;
    const under = section.card.getBoundingClientRect().height + 104; // the first stop on a phone: below the words
    return { x: 16, y: Math.min(under, innerHeight - 220), w: innerWidth - 32, h: Math.max(200, innerHeight - under - 84) };
  }
  const air = () => ({ when: new Date(hour), weather: live?.sky ?? null });
  const world = await openStreet(host, {
    places, start: sections[0].place, lane: 0.2, pet, room, ...air(), most, onProgress, onReady, onLost,
    async built(api) {
      const { settings } = api.stage;
      signals = createSignals({ street: api.street, light: api.light, direct: !settings.finish, haze: settings.haze, at: STOPS.notice.post });
      api.scene.add(signals.mesh);
      api.apart.push(signals.mesh);
      escort = createEscort(api);
      lamps = createLamps(api.light);
      api.each(tick);
    },
  });
  if (!world) return null;

  function tick(time) {
    wait -= time.step;
    if (Math.abs(goalHour - hour) > 20000 && wait <= 0) {
      wait = 0.1; // the light of the whole street follows ten times a second
      hour += (goalHour - hour) * (time.dt ? 0.32 : 1);
      world.set(air());
    }
    escort.tick();
    lamps.update(at() === "lamps" ? row : -1, time);
    signals.update(time.dt);
  }
  const doing = () => mood ?? (at() === "ask" ? { ok: "celebrating", help: "reassuring" }[answered] ?? null : null);
  function react() {
    escort.mood = doing();
    world.ask();
  }
  function clock({ from, to = null, share = 0 }) {
    goalHour = times[from] + (to ? (times[to] - times[from]) * share * share * (3 - 2 * share) : 0);
    if (!motionAllowed()) {
      hour = goalHour;
      world.set(air());
    }
  }
  function near(next) {
    close = next;
    if (close) {
      places.near = closeUps(places[at()]).near;
      world.measure();
      world.go("near");
    } else way.look();
  }
  way = follow(world, sections, {
    entered(place) {
      if (place !== "ask") answered = null;
      if (escort.stop) escort.to(places[place]);
      signals.show(place === "notice" || place === "ahead");
      signals.pick(place === "ahead" ? 3 : -1);
      escort.mood = doing();
      if (close) near(false);
    },
    moved(where) {
      clock(where);
      if (close) world.go("near");
    },
  });
  way.look();
  const first = places[at()];
  escort.begin(first, at() === "arrive" ? [0.7, 17] : null);
  world.jump();

  const unwatch = watchTouch(world, {
    touched() {
      escort.once("petted");
      setTimeout(() => talk?.(), motionAllowed() ? 900 : 0);
    },
  });
  const words = () => world.measure();
  addEventListener("vigilia:language", words);

  return {
    world,
    /** Practice walk: "depart", "check" or "arrive". The companion walks there and the camera goes along. */
    step(next) {
      if (next === step) return;
      step = next;
      places.practice = PRACTICE[step];
      world.measure();
      if (at() !== "practice") return;
      const { from } = PRACTICE[step], { position } = world.camera, seconds = Math.min(5, 1.5 + 0.135 * Math.hypot(from[0] - position.x, from[2] - position.z));
      escort.to(PRACTICE[step], seconds);
      if (motionAllowed()) world.fly("practice", seconds);
      else world.jump();
    },
    /** The answer to "Are you okay?": "ok" or "help". */
    answer(which) {
      answered = which;
      react();
    },
    /** How many of the five steps have been read (0 to 4); −1 for none. */
    read(index) {
      row = index;
      world.ask();
    },
    /** What the companion is doing in the Guide, or null when it is done. */
    mood(next) {
      mood = next;
      react();
      clearTimeout(leaving);
      if (next && !close && at() === "talk") near(true);
      else if (!next && close) leaving = setTimeout(() => near(false), 3000);
    },
    /** Another moment, or live weather. */
    set({ when: moment, weather: next }) {
      if (next !== undefined) live = next;
      if (moment) {
        times = story(moment);
        way.look();
      }
      world.set(air());
    },
    dispose() {
      clearTimeout(leaving);
      removeEventListener("vigilia:language", words);
      way.dispose();
      unwatch();
      signals.dispose();
      world.dispose();
    },
  };
}
