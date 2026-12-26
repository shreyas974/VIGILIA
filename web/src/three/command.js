/**
 * The street on the signed-in pages, at the real hour and in the real weather. On the overview it is a
 * tour: every section of the page is a stop on the way home, and the companion runs ahead to show it. On
 * every other page it is the one place that page stands for. Everything it shows is also written on the
 * page, which stays complete without it.
 */
import { Vector3 } from "/vendor/three/three.js";
import { createDiyas } from "./diyas.js";
import { createEscort } from "./escort.js";
import { follow, freeRoom } from "./follow.js";
import { createLamps } from "./lamps.js";
import { BANDS, MEET, P, STOPS, closeUps } from "./places.js";
import { createSignals } from "./signals.js";
import { watchTouch } from "./touch.js";
import { openStreet } from "./world.js";

/** Things on the way that lead to their stop: a point in Blender's axes and a radius. */
const THINGS = [
  ["nearby", 5.3, 14.9, 1.7, 1.9], ["talk", -4.9, 25.2, 1.6, 1.5], ["research", 4.6, 29.7, 1.75, 0.85], ["walk", 4.9, 33, 1.4, 0.9],
  ["contacts", -5.4, 37.6, 1.6, 0.7], ["settings", -5.4, 62.6, 1.2, 1.2], ["home", -8.1, 63.5, 1.6, 0.9],
];

/**
 * @param page a key of STOPS or MEET in places.js · sections [{ el, card, place }] of the overview, or null for the
 *   one place of `page` · band: that place is shown in the strip at the top of a page
 * @param state { live: loadWeather()'s answer or null, contacts: [{ accepted }] or null, alerts, last: the
 *   highest level of the last walk or null }
 * @param from where the companion comes running from at the start, or null when it is there already
 * @param room see world.js, for the pages with one place
 * @param entered(place) another section of the overview is being read · touched(name) somebody touched the
 *   companion ("pet") or a thing on the way (the name of its stop)
 */
export async function openCommand(host, { page = "now", sections = null, band = false, when, state: first, pet, most, room, from = null, entered, touched, onProgress, onReady, onLost }) {
  const tour = Boolean(sections), stops = band ? BANDS[host.clientWidth > 700 ? "low" : "small"] : { ...STOPS, ...MEET }, places = tour ? { ...stops } : { [page]: stops[page] };
  let state = first, feeling = null, talk = null, row = -1, signal = -1, telling = false, close = false, led = null, leaving = 0, view = page, diyas = null, signals = null, escort = null, way = null;
  const at = () => (tour ? (way?.place ?? sections[0].place) : page);
  const sky = () => ({ when, weather: state.live?.sky ?? null });
  function room2(name) {
    const section = tour && sections.find((s) => s.place === (name === "near" ? at() : name));
    if (section) return freeRoom(section.el, section.card);
    return tour ? null : room?.(name) ?? null;
  }
  const world = await openStreet(host, {
    places, start: at(), lane: 0.2, pet, room: room2, ...sky(), most, onProgress, onReady, onLost, split: tour ? undefined : 0,
    async built(api) {
      const { settings } = api.stage, { street, light } = api, options = { street, light, direct: !settings.finish, haze: settings.haze };
      if (tour || page === "contacts") {
        diyas = await createDiyas(options);
        api.scene.add(diyas.group);
        api.apart.push(diyas.group);
      }
      if (tour) {
        signals = createSignals({ ...options, at: STOPS.notice.post });
        api.scene.add(signals.mesh);
        api.apart.push(signals.mesh);
      }
      escort = createEscort(api);
      api.each(tick);
    },
  });
  if (!world) return null;
  const lamps = createLamps(world.light);

  /** What the lamps say: the step somebody reads about, how far the last walk went, or only that it is dark. */
  function wanted() {
    const place = at();
    if (place === "levels" && row >= 0) return row;
    if (place === "activity" && Number.isInteger(state.last)) return state.last;
    return -1;
  }
  let relit = 0;
  function tick(time) {
    const { dt, step } = time;
    if (led && !world.flying) {
      led = null;
      way.look();
    }
    escort.tick();
    const changed = lamps.update(wanted(), time);
    signals?.update(dt);
    if (diyas) {
      relit += step;
      if (changed || relit > 1 || !dt) {
        relit = 0;
        diyas.relight();
      }
      diyas.update(dt);
    }
  }

  /** While it tells about a stop it goes on pointing or explaining there; where it only stood, it talks. */
  const told = () => (telling && escort.stop?.mood === "idle" ? "speaking" : null);
  const doing = () => talk ?? (state.alerts ? "warning" : feeling ?? told());
  function come(next) {
    close = next;
    world.stage.calm = view !== page && !tour;
    if (tour) {
      if (close) {
        places.near = closeUps(stops[at()]).near;
        world.measure();
        world.go("near");
      } else way.look();
    } else world.go(view !== page ? view : close ? "near" : page);
  }
  function show() {
    diyas?.set(state.contacts ?? null);
    escort.mood = doing();
    world.ask();
  }

  if (tour) {
    way = follow({ go: (...to) => led || world.go(...to) }, sections, {
      entered(place) {
        if (!led) escort.to(STOPS[place]);
        escort.mood = doing();
        signals.show(place === "notice");
        if (close) come(false);
        entered?.(place);
      },
      moved: () => close && world.go("near"),
    });
  } else Object.assign(places, closeUps(stops[page]));
  escort.begin(stops[at()], from);
  way?.look();
  show();
  world.jump();

  const unwatch = watchTouch(world, {
    things: tour ? THINGS.map(([name, x, y, z, radius]) => ({ name, at: new Vector3(...P(x, y, z)), radius })) : [],
    touched(name) {
      if (name === "pet") escort.once("petted");
      if (name !== at()) touched?.(name);
    },
  });
  const words = () => world.measure();
  addEventListener("vigilia:language", words);

  return {
    world,
    /** New readings: any part of `state`, or another hour. */
    set({ when: moment, state: next }) {
      if (moment) when = moment;
      if (next) state = { ...state, ...next };
      world.set(sky());
      show();
    },
    /** What the companion is doing (a key of STATES in pet.js), or null. The camera comes near while it talks. */
    mood(next) {
      talk = next;
      escort.mood = doing();
      clearTimeout(leaving);
      if (next && !close) come(true);
      else if (!next && close) leaving = setTimeout(() => come(false), 3000);
    },
    /** What happens around it: petted, a success, nothing for a while … (a key of STATES, or null). */
    feel(next) {
      if (next === feeling) return;
      feeling = next;
      escort.mood = doing();
    },
    /** It says something aloud: the shapes of its lips (companion/visemes.js), or null at the end. */
    say(lips) {
      world.say(lips);
      if (telling === Boolean(lips)) return;
      telling = Boolean(lips);
      escort.mood = doing();
    },
    /** It looks at a point of the window for a moment, for example at the field somebody types in. */
    regard(x, y) {
      const box = world.stage.canvas.getBoundingClientRect();
      world.regard(x - box.left, y - box.top);
    },
    /** The page goes to a stop: the companion runs ahead and the camera follows. null: somebody goes their own way. */
    lead(place) {
      if (!place && !led) return;
      led = place;
      if (!place) return way.look();
      const { from } = STOPS[place], { position } = world.camera, seconds = Math.min(5, 1.5 + 0.135 * Math.hypot(from[0] - position.x, from[2] - position.z));
      clearTimeout(leaving);
      if (close) come(false);
      escort.to(STOPS[place], seconds);
      world.fly(place, seconds);
    },
    /** The step somebody is reading about (0 to 4), or −1. */
    read(index) {
      row = index;
      world.ask();
    },
    /** The signal somebody is reading about (0 to 4), or −1 for all five. */
    signal(index) {
      signal = index;
      signals?.pick(signal);
      world.ask();
    },
    /** The cards have changed their size. */
    measure() {
      world.measure();
      way?.look();
    },
    /** On the pages with one place: its own view, or "face" in the round window. */
    look(name, into) {
      if (into) world.stage.move(into);
      if (name === view) return;
      view = name;
      come(close);
      if (into) {
        world.jump(); // into the round window and out of it: a cut, because the canvas itself moves
        world.stage.draw();
      }
    },
    dispose() {
      clearTimeout(leaving);
      removeEventListener("vigilia:language", words);
      way?.dispose();
      unwatch();
      diyas?.dispose();
      signals?.dispose();
      world.dispose();
    },
  };
}
