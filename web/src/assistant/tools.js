/**
 * What the companion can do: the closed list in ./tools.json, and nothing else. The language model may name tools and
 * fill in their values; `checked()` refuses everything that is not on the list, and the words about a result are made
 * here from what the app answered, so nothing is said to be done before it is.
 *
 * Harmless steps happen at once. Whatever starts or ends a journey, sends, shares, deletes or changes contacts or safety
 * settings is only prepared: the result is `held`, with a button for the person's own press.
 *
 * A result: { state: "done" | "held" | "ask" | "failed", say: [sentences], card?, actions?, go?: { href, steps } }
 */

import { areaLabel } from "../area-search.js";
import { weatherWords } from "../environment/weather.js";
import { KINDS, USABLE_M, covered, formatDistance, mapsLink, nearest } from "../nearby.js";
import { distanceToLine } from "../session/route.js";
import { answerTo } from "./answers.js";
import { weatherNow } from "./awareness.js";
import { isLabel } from "./memory.js";

const PAGES = { overview: ["/app", "Overview"], journey: ["/session", "Journey"], contacts: ["/contacts", "Contacts"], insights: ["/insights", "Insights"], activity: ["/activity", "History"], nearby: ["/nearby", "Nearby help"], research: ["/research", "Research"], help: ["/help", "Help"], settings: ["/settings", "Settings"], companion: ["/assistant", "AI Companion"] };
/** What is asked for -> the tour of ../ui/tours.js. A visitor on the front page has a tour of its own. */
const TOUR = { everything: "all", walk: "walk", contacts: "people", nearby: "near", decisions: "how" };
const ON_THE_WAY_M = 1000;
const ANSWERS = { journey_status: "status", explain_check_in: "why", microphone: "microphone", location: "location", information: "information", abilities: "abilities", how_it_decides: "decides", who_is_told: "told", place_safety: "place_safety", start_journey: "start", end_journey: "stop", share_location: "share", prepare_help: "help" };
const RAIN = { thunder: "There is a thunderstorm.", thunderSoon: "Thunder is expected within three hours.", heavyRain: "It is raining hard.", rain: "It is raining a little.", rainSoon: "Rain is likely within three hours." };

const SPOKEN = { 5: /\b(?:5|five)\b/, 10: /\b(?:10|ten)\b/, 20: /\b(?:20|twenty)\b/ };
/**
 * The steps of the language model whose values come from the person: a place must have been said in this
 * conversation, and a number of minutes in this sentence. The model does not choose them.
 */
export function grounded(steps, sentence, before = "") {
  const now = sentence.toLowerCase(), all = `${now} ${before.toLowerCase()}`;
  return steps.filter(({ tool, value }) => {
    if (tool === "set_check_in") return SPOKEN[value]?.test(now) ?? true;
    if (tool === "tour") return /\b(?:tour|around|explain|website|site|app|new here|guide|everything|understand|what is (?:this|all this)|how to use)\b/.test(now);
    if (tool !== "plan_route" || /^(?:it|there)$/i.test(value)) return true;
    const words = value.toLowerCase().match(/[\p{L}\p{M}\d]{3,}/gu) ?? [];
    return words.length > 0 && words.every((w) => all.includes(w));
  });
}

/**
 * The steps that may run: every tool on the list, every value allowed, at most four.
 * @returns { steps: [{ tool, value }], refused: [names] }
 */
export function checked(raw, { tools, maxSteps }) {
  const steps = [], refused = [];
  for (const one of Array.isArray(raw) ? raw : []) {
    const about = typeof one?.tool === "string" && Object.hasOwn(tools, one.tool) ? tools[one.tool] : null;
    const value = one?.value === undefined || one?.value === null ? "" : one.value;
    const words = typeof value === "string" ? value.replace(/[\u0000-\u001f<>{}[\]`]/g, " ").trim() : null;
    const right = about && words !== null && (about.values ? about.values.includes(words) : about.text ? words.length > 0 && words.length <= about.text : true);
    if (!right) refused.push(String(one?.tool ?? "?").slice(0, 40));
    else steps.push({ tool: one.tool, ...(about.values || about.text ? { value: words } : {}), ...(one.place && about.text ? { place: one.place } : {}) });
  }
  return { steps: steps.slice(0, maxSteps), refused, more: steps.length > maxSteps };
}

const kindName = (kind) => KINDS[kind].label.toLowerCase();
const urgentKind = (kind) => kind === "hospital" || kind === "police";
const named = (place) => place.n ?? `Unnamed ${kindName(place.k)}`;

/** The weather in a sentence or two, with its age when it is not fresh. */
export function weatherSay(readings, now) {
  const w = weatherNow(readings, now);
  if (!w.known) return w.why === "off" ? ["The weather is switched off in Settings, so I don't know."] : ["I don't know the weather right now. The last reading is missing or too old."];
  const wet = w.advice.find((a) => a in RAIN);
  return [
    `It is ${w.temperature} °C in Bengaluru.`, `${w.words}.`,
    ...(wet ? [RAIN[wet]] : [`The chance of rain in the next three hours is ${w.rainChance}%.`]),
    ...(w.ageMin >= 45 ? [`That reading is ${w.ageMin} minutes old.`] : []),
  ];
}
/** Only what matters for setting out: rain now or soon. */
export function rainSay(readings, now) {
  const w = weatherNow(readings, now), wet = w.known && w.advice.find((a) => a in RAIN);
  return wet ? [RAIN[wet]] : [];
}

const STOPS = { bus: "bus stop", metro: "metro station", train: "railway station" };
export const placeLabel = (p) => (STOPS[p.k] ? `${p.n} (${STOPS[p.k]})` : areaLabel(p));
const norm = (text) => String(text ?? "").toLowerCase().replace(/[^a-z0-9\u0c80-\u0cff]/g, "");
/** One place for a name, or up to three to choose from. */
export function pick(found, asked) {
  const same = found.filter((p) => norm(p.n) === norm(asked) || norm(p.kn) === norm(asked));
  if (same.length || found.length === 1) return { place: (same[0] ?? found[0]) };
  const different = found.filter((p, i) => found.findIndex((o) => placeLabel(o) === placeLabel(p)) === i).slice(0, 3);
  return different.length === 1 ? { place: different[0] } : { options: different };
}

/**
 * @param app what the tools reach, all of it given from outside so that a test can stand in for it:
 *   page, situation(), readings(), talk (Conversation), remembered, state() for ./answers.js,
 *   places() the map's places, find(name) places by name, locate() a position,
 *   language(set?), motion(on), checkIn(minutes),
 *   pet(what, value) lets the pet on this page act, false when there is none, touring(), tourLater(id) its first page, joke()
 */
export function makeTools(app) {
  const done = (say, more = {}) => ({ state: "done", say, ...more });
  const failed = (...say) => ({ state: "failed", say });
  const ask = (say, more = {}) => ({ state: "ask", say: [say], ...more });
  const journey = () => app.situation().journey();
  const hooks = () => app.situation().tools ?? {};
  /** Another page, unless that would end a running journey. */
  const go = (href, say, steps = null) => (journey()
    ? { state: "held", say: ["Leaving this page would end your journey, so I stay here. Press if you want to leave it."], actions: [{ label: "Leave the journey page", href, kind: "danger-soft", leave: true }] }
    : done(say, { go: { href, steps } }));

  function placeCard(place, metres, away) {
    return { icon: "pin", title: named(place), named: true, rows: [["Kind", KINDS[place.k].label], [away, formatDistance(metres)], ...(place.oh === "24/7" ? [["Hours", "Mapped as open 24 hours"]] : [])], links: [{ label: "Open in maps", href: mapsLink(place) }] };
  }

  async function here() {
    const fix = app.situation().here?.() ?? null;
    return fix ?? app.locate();
  }

  function offer(place, metres, kind) {
    const marked = Boolean(hooks().point?.(place));
    return done([
      `The nearest ${kindName(kind)} on the map is ${named(place)}, ${formatDistance(metres)} away.`,
      ...(marked ? ["It is marked on the map."] : []),
      ...(urgentKind(kind) ? ["In an emergency, call 112 first."] : []),
    ], {
      card: placeCard(place, metres, "Distance"),
      actions: journey() ? [] : [{ label: "Take me there", steps: [{ tool: "plan_route", value: "it" }] }],
    });
  }

  const run = {
    async open_page(value) {
      const [href, name] = PAGES[value];
      if (value === app.page || (app.page === "home" && value === "overview") || (app.page === "assistant" && value === "companion")) return done([`You are on that page already.`]);
      return go(href, [`Opening ${name}.`]);
    },

    async find_place(kind) {
      let data, at;
      try {
        data = await app.places();
      } catch {
        return failed("The list of places could not be loaded, so I can't search it.");
      }
      try {
        at = await here();
      } catch (error) {
        return { ...failed("I can't tell where you are, so I can't say which is nearest.", error.message), actions: [{ label: "Open Nearby help", href: `/nearby?view=${kind}` }] };
      }
      if (at.accuracy > USABLE_M) return { ...failed(`This device knows your position only to about ${formatDistance(at.accuracy)}, so I can't say which is nearest.`), actions: [{ label: "Open Nearby help", href: `/nearby?view=${kind}` }] };
      if (!covered(data, at.lat, at.lon)) return failed("You seem to be outside the Bengaluru districts, the only area on my map.");
      const places = nearest(data, at.lat, at.lon, [kind], 5);
      if (!places.length) return failed(`There is no ${kindName(kind)} on the map near you.`);
      app.talk.set({ found: { kind, at: 0, places: places.map(({ n, k, lat, lon, oh, distance }) => ({ n, k, lat, lon, oh, distance })) } });
      return offer(places[0], places[0].distance, kind);
    },

    async tour(value) {
      if (journey()) return failed("A journey is running, and the tour would end it. Ask me again when you have arrived.");
      if (value === "stop" || value === "next") {
        if (!app.touring()) return ask("No tour is running. Shall I show you around?", { actions: [{ label: "Show me everything", steps: [{ tool: "tour", value: "everything" }] }] });
        app.pet("tour", value);
        return done([value === "stop" ? "The tour is over." : "Next stop."], { aloud: value === "stop" });
      }
      const id = app.page === "front page" ? "round" : TOUR[value];
      app.talk.set({ tourAloud: true });
      if (app.pet("tour", id)) return done(["Come along, I'll show you around.", "Press Next, or say “next”."], { aloud: false }); // the first stop is said aloud
      return go(app.tourLater(id), ["Come along, I'll show you around."]);
    },
    async joke() {
      app.pet("joke");
      return done([app.joke()]);
    },
    async trick() {
      return app.pet("trick") ? done(["Watch this."]) : ask("There is no pet on this page. Shall I open its own page?", { actions: [{ label: "Open the companion", steps: [{ tool: "open_page", value: "companion" }] }] });
    },

    async next_place() {
      if (app.touring()) return run.tour("next");
      const { found } = app.talk.now;
      if (!found) return ask("Which kind of place do you mean?");
      if (found.at + 1 >= found.places.length) return failed("I have no more of them in my short list. Nearby help shows the rest.");
      app.talk.set({ found: { ...found, at: found.at + 1 } });
      const place = app.talk.place;
      hooks().point?.(place);
      return done([`The next one is ${named(place)}, ${formatDistance(place.distance)} away.`], { card: placeCard(place, place.distance, "Distance"), actions: journey() ? [] : [{ label: "Take me there", steps: [{ tool: "plan_route", value: "it" }] }] });
    },

    async place_on_route(kind) {
      const route = app.situation().route?.();
      if (!route?.points?.length) return failed("There is no route yet, so I can't say what is on the way.");
      let data;
      try {
        data = await app.places();
      } catch {
        return failed("The list of places could not be loaded, so I can't search it.");
      }
      const near = data.places.filter((p) => p.k === kind).map((p) => ({ ...p, distance: distanceToLine(p.lat, p.lon, route.points) })).sort((a, b) => a.distance - b.distance).slice(0, 5);
      const place = near[0];
      if (!place || place.distance > ON_THE_WAY_M) return done([`No. The map shows no ${kindName(kind)} within 1 km of your route.`]);
      app.talk.set({ found: { kind, at: 0, places: near.map(({ n, k, lat, lon, oh, distance }) => ({ n, k, lat, lon, oh, distance })) } });
      const marked = Boolean(hooks().point?.(place));
      return done([`Yes: ${named(place)}, about ${formatDistance(place.distance)} off your route.`, ...(marked ? ["I've marked it on the map."] : [])], { card: placeCard(place, place.distance, "Off your route") });
    },

    async plan_route(value, step) {
      if (journey()) return failed("A journey is running, and its route stays as it is. You can plan another way when it has ended.");
      let place = step.place ?? null, words = value;
      if (!place && /^(?:it|there|that|that one|this)$/i.test(words)) {
        place = app.talk.place;
        if (!place) return ask("Which place do you mean?");
      }
      if (!place && isLabel(words)) {
        const kept = app.remembered.place(words);
        if (!kept) return { ...ask(`I don't know where your ${words.toLowerCase()} is yet.`), say: [`I don't know where your ${words.toLowerCase()} is yet.`, `Which area, bus stop or metro station is it near? To keep it, say “remember this: my ${words.toLowerCase()} is near” and the name.`] };
        words = kept;
      }
      if (!place) {
        let found;
        try {
          found = await app.find(words);
        } catch {
          return failed("The list of places could not be loaded, so I can't plan a way.");
        }
        if (!found.length) return ask(`I have no place called “${words}” on my map. Which area, bus stop or metro station is it near?`);
        const { place: one, options } = pick(found, words);
        if (options) {
          app.talk.set({ options });
          return ask("Which one do you mean?", { actions: options.map((o) => ({ label: placeLabel(o), named: true, steps: [{ tool: "plan_route", value: o.n.slice(0, 60), place: slim(o) }] })) });
        }
        place = one;
      }
      const label = isLabel(value) ? value.toLowerCase() : null;
      if (!hooks().planTo) return go("/session", ["Checking the route."], [{ tool: "plan_route", value, place: slim(place) }]);
      const made = await hooks().planTo({ ...place, n: place.n ?? KINDS[place.k]?.label ?? "Place" });
      app.talk.set({ options: null });
      const name = label === "home" ? "Home" : named({ ...place, k: place.k in KINDS ? place.k : "bus_stop", n: place.n });
      if (made.ride) return done([`${name} is set as your destination.`, "By bus, metro or cab I follow no line, because I can't know the vehicle's route.", ...rainSay(app.readings()), "Press Start monitoring when you are ready."]);
      if (made.error) return failed(`I could not work out a way to ${name}.`, made.error);
      return done([`${name} is about ${made.minutes} minute${made.minutes === 1 ? "" : "s"} on foot, ${formatDistance(made.lengthM)}.`, ...rainSay(app.readings()), "The route is ready.", "Press Start monitoring when you are."], {
        card: { icon: "route", title: name, named: true, rows: [["On foot", `${made.minutes} min`], ["Length", formatDistance(made.lengthM)]] },
      });
    },

    async set_travel(value) {
      if (journey()) return failed("A journey is running. You can change how you travel before the next one.");
      if (!hooks().setMode) return go("/session", ["Opening Journey."], [{ tool: "set_travel", value }]);
      hooks().setMode(value);
      return done([value === "walk" ? "Set to walking." : "Set to bus, metro or cab."]);
    },

    async set_check_in(value) {
      if (!hooks().setCheckIn) return go("/session", ["Opening Journey."], [{ tool: "set_check_in", value }]);
      const minutes = value === "off" ? 0 : Number(value);
      if (hooks().setCheckIn(minutes) !== minutes) return failed("The timed check-in could not be set.");
      if (!minutes) return done(["The timed check-in is off."]);
      return done([journey() ? `I'll ask how you are in ${minutes} minutes.` : `I'll ask how you are ${minutes} minutes after you start.`, "It needs this page open, and nobody is told if you don't answer."]);
    },

    async weather() {
      const say = weatherSay(app.readings()), w = weatherNow(app.readings());
      return w.known ? done(say, { card: { icon: "sun", title: "Weather in Bengaluru", rows: [["Now", `${w.temperature} °C`], ["Sky", w.words], ["Rain, next 3 hours", `${w.rainChance}%`], ["Reading", w.ageMin < 2 ? "just now" : `${w.ageMin} min ago`]], links: [{ label: "Open-Meteo", href: "https://open-meteo.com/" }] } }) : { state: "failed", say };
    },

    async show_contacts() {
      const { contacts } = app.readings();
      if (!contacts) return failed("Your contacts could not be read right now.");
      const accepted = contacts.filter((c) => c.accepted), invited = contacts.length - accepted.length;
      return done([contacts.length ? `${accepted.length} accepted, ${invited} still invited.` : "You have no trusted contacts yet.", ...(contacts.length ? ["Only accepted contacts can get a request from you."] : [])], {
        card: contacts.length ? { icon: "contacts", title: "Trusted contacts", rows: contacts.slice(0, 6).map((c) => [c.name, c.accepted ? "Accepted" : "Invited"]), namedRows: true } : null,
        actions: app.page === "contacts" || journey() ? [] : [{ label: "Open contacts", href: "/contacts" }],
      });
    },

    async set_language(value) {
      const wanted = value === "kannada" ? "kn" : "en";
      app.language(wanted);
      if (app.language() !== wanted) return failed("The language could not be changed.");
      return done(wanted === "kn" ? ["The pages are now in Kannada.", "I answer in writing, because this computer has no Kannada voice."] : ["The pages are now in English."]);
    },

    async set_motion(value) {
      app.motion(value === "on");
      return done([value === "on" ? "Pictures and lights move again." : "Moving pictures and lights are paused."]);
    },

    async change_settings(value) {
      const [say, label, href] = {
        contacts: ["I don't add or remove contacts myself. The contacts page has the buttons.", "Open contacts", "/contacts"],
        safety: ["I don't change safety settings myself. The switch is in Settings.", "Open help request settings", "/settings#safety"],
        account: ["I don't delete anything myself. Settings has the button, and it asks you to confirm.", "Open Settings", "/settings"],
      }[value];
      return { state: "held", say: [say], actions: journey() ? [] : [{ label, href }] };
    },
  };

  for (const [tool, name] of Object.entries(ANSWERS)) {
    run[tool] = async () => {
      const state = await app.state(), { text, actions } = answerTo(name, state);
      return { state: actions.some((a) => a.press && a.press !== "route") ? "held" : "done", say: [text], actions };
    };
  }

  /** Carry out one checked step. A tool that breaks says so. */
  return async (step) => {
    try {
      return await run[step.tool](step.value, step);
    } catch {
      return failed("That did not work, and nothing was changed.");
    }
  };
}

const slim = ({ n, kn, k, t, lat, lon, near, oh }) => JSON.parse(JSON.stringify({ n, kn, k, t, lat, lon, near, oh }));
