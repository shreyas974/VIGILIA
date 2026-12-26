/**
 * The harbour on the signed-in pages, at the real hour and in the real weather: all of it from the sea on
 * the overview, and on every other page the place that page stands for. Each boat is a trusted contact, the
 * five jetty lamps are the five levels, the signal mast says whether now is a good time to walk, and the
 * lighthouse is lit while there is a connection. Everything it shows is also written on the page, which
 * stays complete without it.
 */
import { Color, Vector3 } from "/vendor/three/three.js";
import { motionAllowed } from "./quality.js";
import { createObjects, signFor } from "./objects.js";
import { createPatrol } from "./patrol.js";
import { COMMAND, STAND, STATIONS, VIEWS, closeUps } from "./places.js";
import { watchTouch } from "./touch.js";
import { openHarbour } from "./world.js";

/** The mooring each contact gets, nearest to the visitor first. */
const MOORINGS = [0, 2, 5, 7, 1, 3, 4, 6];
const RED = new Color("#ff3d2e");

/**
 * @param page a key of VIEWS in places.js, or "command" for the overview
 * @param state { live: loadWeather()'s answer or null, sign, care, contacts: [{ accepted }] or null, online, alerts }
 * @param room see world.js · touched(kind) called when someone touches the keeper or an instrument
 * @param track(spots, whole) called for every picture with { name: { x, y, front } } in pixels of the window;
 *   whole is false while the camera is somewhere else
 */
export async function openCommand(host, { page = "command", when, state: first, keeper: who, most, room, touched, track, onProgress, onReady, onLost }) {
  const all = page === "command", post = all ? [...STAND, -0.42] : VIEWS[page].post;
  let ready = false, state = first, mood = null, feeling = null, greeted = !all, row = -1, view = page, near = false, leaving = 0;
  const air = () => ({ when, weather: state.live?.sky ?? null, tide: state.live?.tide?.now ?? 0 });
  const world = await openHarbour(host, {
    places: all ? COMMAND : { [page]: VIEWS[page], ...closeUps(post), ...(VIEWS[page].near ? { talk: VIEWS[page] } : {}) }, start: page, split: all ? undefined : (VIEWS[page].split ?? 2), keeper: who, room, air: air(), most, onProgress, onLost,
    onReady(api) {
      ready = true;
      onReady?.(api);
    },
  });
  if (!world) return null;
  const { harbour } = world, { settings } = world.stage;
  const objects = await createObjects({ air: harbour.air, lamps: settings.lamps, shadow: Boolean(settings.shadow) });
  for (const [name, [x, y, z, yaw]] of Object.entries(STATIONS)) {
    objects.nodes[name].position.set(x, y, z);
    objects.nodes[name].rotation.y = yaw;
    world.scene.add(objects.nodes[name]);
  }
  const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z), above = (name, up) => objects.nodes[name].position.clone().add(V(0, up, 0));
  const patrol = createPatrol(world);
  world.keeper?.place(V().fromArray(post), post[3]);

  // ---- where the labels of the page point to
  const { anchors } = harbour;
  const points = {
    contacts: harbour.boats[MOORINGS[1]].at.clone().add(V(-1.3, 1, -1.4)), // above the two nearest boats, clear of the signal
    weather: above("weather", 0.75),
    signal: above("signal", 3.7),
    nearby: above("signpost", 2.6),
    activity: above("logbook", 1.4),
    settings: above("compass", 1.3),
    walk: above("lantern", 1.7),
    sea: anchors.Tide.at.clone().add(V(0, 1.7, 0)),
    light: anchors.Lens.at.clone().add(V(0, 1.5, 0)),
  };
  const spots = Object.fromEntries([...Object.keys(points), ...(world.keeper ? ["talk"] : [])].map((name) => [name, { x: 0, y: 0, front: false }]));

  const signal = { at: V(), colour: new Color(), size: 1.5, power: 0 };
  const bell = { at: anchors.Bell.at.clone().add(V(0, 0.35, 0)), colour: RED, size: 1.9, power: 0 };
  harbour.extra[0] = signal;
  harbour.extra[1] = bell;
  const lampAt = V(), headAt = V();

  function react() {
    world.keeper?.set(mood ?? (state.alerts ? "warning" : (feeling ?? (greeted ? "idle" : "greeting"))));
  }
  function come(close) {
    near = close;
    world.stage.calm = view !== page;
    world.go(view !== page ? view : near ? "talk" : page);
  }
  function show() {
    const { live, sign = null, care = null, contacts, online = true, alerts = 0 } = state, sky = live?.sky ?? null;
    objects.sky(sky ? signFor(sign, sky.code) : null);
    objects.wind(sky?.wind ?? null, sky?.windFrom);
    objects.walk(care);
    const { level } = harbour, count = contacts?.length ?? 0;
    level.boats.fill(contacts ? 0 : 1);
    level.boatLamps.fill(0);
    for (let i = 0; i < Math.min(count, MOORINGS.length); i += 1) {
      level.boats[MOORINGS[i]] = 1;
      level.boatLamps[MOORINGS[i]] = contacts[i].accepted ? 1 : 0.06;
    }
    if (contacts && !count) level.boats[MOORINGS[0]] = 1; // one boat waits for the first person
    for (const i of VIEWS[page]?.clear ?? []) level.boats[i] = 0;
    level.beam = online ? 1 : 0;
    level.window = online ? 1 : 0.5;
    if (alerts) harbour.level.beam = 1.5;
    react();
    world.ask();
  }

  world.each(({ dt }) => {
    const night = harbour.air.uniforms.uNight.value, lamps = harbour.level.lamps;
    patrol.tick();
    for (let i = 0; i < 5; i += 1) lamps[i] = row >= 0 ? (4 - i <= row ? 1 : 0.05) : 0.08 + 0.92 * Math.min(1, night * 1.6);
    objects.update(dt, night);
    const lit = objects.lit(lampAt);
    signal.power = lit ? lit.power * 0.8 : 0;
    if (lit) {
      signal.at.copy(lit.at);
      signal.colour.copy(lit.colour);
    }
    const beat = 0.5 + 0.5 * Math.sin(harbour.air.uniforms.uTime.value * 4.2);
    bell.power += ((state.alerts ? 0.5 + beat * 1.1 : 0) - bell.power) * (dt ? 1 - Math.exp(-dt * 6) : 1);
    if (ready && !greeted && world.travel < 0.4) {
      greeted = true;
      if (!mood && !state.alerts) world.keeper?.set("greeting");
    }
    for (const name in points) world.spot(points[name], spots[name]);
    if (world.keeper) world.spot(world.keeper.head(headAt).setY(headAt.y + 0.62), spots.talk);
    track?.(spots, view === page && !near);
  });
  show();

  const kinds = ["signpost", "logbook", "compass", "signal", "vane", "lantern", "weather"];
  const more = [{ kind: "tide", at: anchors.Tide.at, up: 0.9, radius: 0.8 }];
  const HEIGHT = { signpost: 1.4, logbook: 0.7, compass: 0.6, signal: 2.2, vane: 1.4, lantern: 0.8, weather: 0 };
  const unwatch = watchTouch(world, {
    things: [...kinds.map((kind) => ({ kind, at: objects.nodes[kind].position, up: HEIGHT[kind], radius: { signpost: 1.1, signal: 0.9, weather: 1 }[kind] ?? 0.75 })), ...more],
    hovered: (hit) => hit && kinds.includes(hit.kind) && objects.hop(hit.kind, 0.35),
    touched({ kind }) {
      if (kind === "keeper") {
        world.keeper.set("petted", { once: true });
        setTimeout(() => {
          react();
          touched?.("keeper");
        }, motionAllowed() ? 700 : 0);
        return true;
      }
      if (kinds.includes(kind)) {
        objects.hop(kind);
        touched?.(kind);
        return true;
      }
      return touched?.(kind) ?? false; // boats, the tide staff and the lighthouse also move by themselves
    },
  });

  return {
    world,
    /** New readings: any part of `state`, or another hour. */
    set({ when: moment, state: next }) {
      if (moment) when = moment;
      if (next) state = { ...state, ...next };
      world.setAir(air());
      show();
    },
    /** What the companion is doing (a key of STATES in keeper.js), or null. The camera comes near while it talks. */
    mood(next) {
      mood = next;
      react();
      clearTimeout(leaving);
      if (next && !near) come(true);
      else if (!next && near) leaving = setTimeout(() => come(false), 4000);
      world.ask();
    },
    /** What happens around it: petted, a success, nothing for a while … (a key of STATES, or null). It stays where it is. */
    feel(next) {
      if (next === feeling) return;
      feeling = next;
      react();
      world.ask();
    },
    /** It looks at a point of the window for a moment, for example at the field somebody types in. */
    regard(x, y) {
      const box = world.stage.canvas.getBoundingClientRect();
      world.regard(x - box.left, y - box.top);
    },
    /** The instrument a label belongs to answers when the label is touched. */
    hop: (kind) => objects.hop(kind, 0.6),
    /** The level somebody is reading about (0 to 4), or −1. */
    read(index) {
      row = index;
      world.ask();
    },
    /** The page's own view; on the overview also "below" and "lamps", on the others "face". */
    look(name, at) {
      if (at) world.stage.move(at);
      if (name === view) return;
      view = name;
      come(near);
      if (at) {
        world.jump(); // into the round window and out of it: a cut, because the canvas itself moves
        world.stage.draw();
      }
    },
    dispose() {
      clearTimeout(leaving);
      unwatch();
      objects.dispose();
      world.dispose();
    },
  };
}
