/**
 * The companion of one page: it takes what somebody says or types, decides what it is (./decide.js), carries out
 * harmless tools (./tools.js), prepares the others, and answers in words made from the page's real state. Only what no
 * fixed rule knows goes to the language model, which may name tools or talk; it can change nothing itself.
 *
 * It has no looks of its own. ./panel.js and ./voice-ui.js draw what it tells through its events:
 *   entry { who, text: [sentences], card, actions, note }   state { state }   status { … }
 */

import { language, setLanguage } from "../i18n.js";
import { loadAreas, searchAreas } from "../area-search.js";
import { loadPlaces, locate } from "../nearby.js";
import { oneOfEach } from "../route/planner.js";
import { setMotionPaused } from "../ui/graphics.js";
import { answerTo } from "./answers.js";
import { clockAt, summary } from "./awareness.js";
import { VoiceClient, serviceStatus } from "./client.js";
import { decide, mayNeedHelp, soundsWorried } from "./decide.js";
import { TO_GEMINI } from "./live-words.js";
import { Conversation, Remembered, itemFrom } from "./memory.js";
import { loadRecogniser } from "./requests.js";
import { situation } from "./state.js";
import { checked, grounded, makeTools } from "./tools.js";

export const PROBLEMS = {
  hosted: "Voice and open conversation run only on a computer where VIGILIA is installed, so they are not available on this website. You can still type a request below.",
  "service-off": "The local voice service is not running on this computer. Start VIGILIA with START_VIGILIA.cmd to talk. You can still type a request below.",
  "old-service": "The voice service on this computer is an older one. Close VIGILIA with STOP_VIGILIA.cmd and start it again to talk. You can still type a request below.",
  "ollama-off": "Ollama is not running on this computer, so I can answer fixed requests but not have a conversation.",
  "model-missing": "The language model Qwen3 4B is not installed on this computer, so I can answer fixed requests but not have a conversation.",
};
const MISSED = ["I did not catch that. Please say it again.", "I could not hear that clearly. A little closer to the microphone, please."];
const WELCOME = ["You're welcome.", "Any time.", "Glad to help."];
const FAILED = "That did not work. Please try again.";
const ONLY_FIXED = "I can only answer fixed requests here, such as “Is my microphone working?”, “Find a nearby hospital” or “Take me to Jayanagar”.";
const WHILE = { plan_route: "Checking the route.", place_on_route: "Checking the route.", find_place: "Looking at the map." };
const SLOW_MS = 700, PLAN_MS = 20000, PENDING_MS = 30000;
const IN_REACH = "If somebody is bothering you or somebody is hurt, the help options are one press away.";
const HELPING = "I keep nothing that is said during a help request.";

const permission = (name) => navigator.permissions?.query({ name }).then((p) => p.state, () => null) ?? Promise.resolve(null);
let list = null;
const loadTools = () => (list ??= fetch("/src/assistant/tools.json", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error("tools")))).catch((error) => {
  list = null;
  throw error;
}));
let stops = null;
/** Named areas and stops, searched on this device. */
async function findByName(name) {
  stops ??= fetch("/models/bengaluru_transport.json", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : { stops: [] })).then((j) => ({ areas: j.stops })).catch(() => {
    stops = null;
    return { areas: [] };
  });
  const [areas, transport] = await Promise.all([loadAreas(), stops]);
  const plain = name.replace(/\b(?:bus stop|bus stand|metro station|railway station|station|area)\b/gi, "").trim() || name;
  const both = [...searchAreas(areas, name, 5), ...oneOfEach(searchAreas(transport, name, 20)).slice(0, 5)];
  return both.length ? both : [...searchAreas(areas, plain, 5), ...oneOfEach(searchAreas(transport, plain, 20)).slice(0, 5)];
}

export class Companion extends EventTarget {
  /**
   * @param page the page's name in the menu · @param uid · @param name () => the person's own name
   * @param readings () => ../environment/readings.js now · @param read () => { contacts, online } in numbers
   * @param press what buttons do on pages that offer nothing of their own: { help, start }
   */
  constructor({ page, uid, name = () => "", readings, read, press }) {
    super();
    Object.assign(this, { page, name, readings, read, fallback: press });
    this.client = new VoiceClient();
    this.talk = new Conversation();
    this.remembered = new Remembered(uid);
    this.status = null;
    this.holding = this.suspended = this.starting = false;
    this.run = 0; // each request; an interruption makes the ones before it silent
    this.queue = [];
    this.tools = makeTools({
      page, situation, readings, talk: this.talk, remembered: this.remembered, state: () => this.state(),
      places: loadPlaces, find: findByName, locate, checkIn: null,
      language: (to) => (to ? setLanguage(to) : language()), motion: (on) => setMotionPaused(!on),
    });
    const { client } = this;
    client.addEventListener("state", () => this.changed());
    client.addEventListener("microphone", () => this.changed());
    client.addEventListener("interrupt", () => {
      this.run += 1;
      this.busy = false; // what was being worked out is over: the next words must find it ready
      this.changed();
    });
    client.addEventListener("heard", ({ detail }) => this.ask(detail.text, { spoken: true, sure: detail.sure !== false }));
    client.addEventListener("error", ({ detail }) => this.tell([PROBLEMS[detail.code] ?? FAILED], { aloud: false }));
    client.addEventListener("live-heard", ({ detail }) => this.liveHeard(detail.text));
    client.addEventListener("live-said", ({ detail }) => this.tell([detail.text], { aloud: false }));
    client.addEventListener("live-step", ({ detail }) => this.liveStep(detail));
    client.addEventListener("claim", () => this.tell(["I can't do that or see around you myself.", "Use the buttons here, or call 112 in danger."], { aloud: false }));
    client.addEventListener("live-over", ({ detail }) => this.liveOver(detail.reason));
    client.addEventListener("lost", () => this.lost());
    document.addEventListener("visibilitychange", () => (document.hidden ? this.away() : this.back()));
    addEventListener("pagehide", () => this.away());
    addEventListener("vigilia:spoken-check", ({ detail }) => this.suspend(detail.on));
  }

  emit(type, detail) {
    this.dispatchEvent(Object.assign(new Event(type), { detail }));
  }

  /** off, ready, waiting, following, listening, thinking, speaking, or needs: something waits for a press. */
  get doing() {
    if (this.holding) return "listening";
    if (this.busy && this.client.state !== "speaking") return "thinking";
    const now = this.client.state;
    return this.talk.now.held && ["off", "ready", "waiting", "following"].includes(now) ? "needs" : now;
  }

  /** Sound for the journey is not judged while a command is given or VIGILIA speaks, and only then. */
  changed() {
    const now = this.client.state;
    if (now === "speaking" || now === "listening" || this.holding) this.resume ??= situation().quiet();
    else {
      this.resume?.();
      this.resume = null;
    }
    this.emit("state", { state: this.doing });
    document.dispatchEvent(new CustomEvent("vigilia:assistant-state", { detail: { state: this.doing } }));
    if (this.queue.length && this.idle) this.next();
  }
  get idle() {
    return !this.busy && !this.holding && !["listening", "thinking", "speaking"].includes(this.client.state);
  }

  async state() {
    const [micState, locationState] = await Promise.all([permission("microphone"), permission("geolocation")]);
    return { journey: situation().journey(), micState, locationState, ...this.read() };
  }

  async check() {
    const found = await serviceStatus();
    // A service from before "Hey Vigilia" would answer by itself: it must be started anew.
    this.status = found.voice && !found.handsFree ? { ready: false, problem: "old-service" } : found;
    this.emit("status", this.status);
    this.changed();
    return this.status;
  }

  /** Whether help is being asked for: then nothing is kept. */
  get helping() {
    return Boolean(situation().helping?.() || document.querySelector("dialog.sheet[open]"));
  }

  /** Words of VIGILIA: shown, and spoken where there is a voice for the language. */
  async tell(text, { card = null, actions = [], state = "done", aloud = true, note = false, keep = true, unasked = false } = {}) {
    if (this.inReach && !note && !actions.some((a) => a.press === "help")) {
      text = [...text, IN_REACH];
      actions = [...actions, { label: "I need help", press: "options", kind: "danger" }];
    }
    this.inReach = false;
    this.talk.private = this.helping || !keep;
    this.talk.add({ who: "it", text, ...(card ? { card } : {}) });
    this.talk.set({ held: state === "held" && actions.length > 0 });
    this.emit("entry", { who: "it", text, card, actions, note });
    if (aloud) await this.speak(text.join(" "), unasked);
    this.changed();
  }

  async speak(words, unasked = false) {
    if (!this.status?.voice || language() !== "en") return this.client.settle();
    const { run } = this;
    try {
      if (!(await this.client.mayPlay())) return this.client.settle();
      await this.connect();
      if (run !== this.run) return;
      this.client.finished = false;
      this.client.send("say", { text: words.replace(/[“”]/g, ""), ...(unasked ? { unasked } : {}) });
    } catch {
      /* the service stopped: the words are on the page */
    }
  }

  async connect() {
    await this.client.connect(this.status?.sampleRate);
    this.client.send("language", { language: language() });
    this.client.send("checkin", { on: true }); // the page decides what a sentence means
  }

  /** Something somebody said or typed. */
  async ask(sentence, { spoken = false, sure = true } = {}) {
    const words = sentence.trim().slice(0, 300);
    if (!words) return;
    const run = (this.run += 1), mine = () => run === this.run;
    if (this.client.live) {
      if (!(await this.liveHeard(words))) this.client.send("text", { text: words });
      return;
    }
    this.talk.private = this.helping;
    let recognise;
    try {
      recognise = await loadRecogniser();
    } catch (error) {
      return this.tell([error.message], { aloud: false });
    }
    const { journey } = await this.state();
    const what = decide(words, recognise, { asked: Boolean(journey?.asked), held: this.talk.now.held, timed: Boolean(situation().timed?.()) });
    if (what.kind === "help" || what.kind === "answer") this.talk.private = true;
    // A guess of the recogniser is neither shown nor kept as the person's words, and nothing is done because of it.
    if (!sure && what.kind !== "help" && !journey?.asked) return this.tell([MISSED[(this.missed = (this.missed ?? -1) + 1) % MISSED.length]], { keep: false });
    const before = this.talk.now.lines.filter((l) => l.who === "me").at(-1);
    this.talk.add({ who: "me", text: [words] });
    this.emit("entry", { who: "me", text: [words], spoken });
    this.busy = true;
    this.changed();
    try {
      await this.act(what, words, { mine, journey, before });
    } finally {
      if (mine()) this.busy = false;
      this.changed();
    }
  }

  async act(what, words, { mine, journey, before }) {
    const { talk } = this, expected = talk.now.expect;
    talk.set({ expect: null });
    if (what.kind === "help") {
      const { text, actions } = answerTo("help", await this.state());
      (situation().press.options ?? this.fallback.options ?? this.fallback.help)?.();
      return this.tell([text], { actions, keep: false });
    }
    if (what.kind === "answer") return this.tell(situation().press.answer(what.meant), { keep: false });
    if (what.kind === "unclear") {
      this.unclear = (this.unclear ?? 0) + 1;
      return this.tell([this.unclear % 2 ? "Sorry, I did not understand. Are you okay, or do you need help?" : "I did not understand. Please use the buttons."], { keep: false });
    }
    if (what.kind === "hush") {
      this.quiet();
      talk.set({ held: false, options: null });
      return;
    }
    if (what.kind === "thanks") return this.tell([WELCOME[(this.thanked = (this.thanked ?? -1) + 1) % WELCOME.length]]);
    if (what.kind === "yes") return this.tell(["That one needs your own press. The button is on the screen."], { state: "held" });
    if (what.kind === "memory") return this.remember(what, before);
    if (what.kind === "request") {
      const { text, actions } = answerTo(what.name, await this.state());
      return mine() && this.tell([text], { actions, state: actions.some((a) => a.press && a.press !== "route") ? "held" : "done" });
    }
    let { steps } = what;
    if (!steps) {
      const said = words.toLowerCase().replace(/[.?!,]/g, "").trim();
      const chosen = talk.now.options?.find((o) => [o.n, o.kn].filter(Boolean).some((n) => said.includes(n.toLowerCase())));
      if (chosen) steps = [{ tool: "plan_route", value: chosen.n.slice(0, 60), place: chosen }];
      else if (expected === "place" && said.split(" ").length <= 6 && !words.includes("?")) steps = [{ tool: "plan_route", value: said.replace(/^(?:(?:it'?s|it is|its|near|at|in|to|the|somewhere)\s+)+/, "") }];
    }
    if (steps) return this.carryOut(steps, mine);
    await this.think(words, { mine, journey });
  }

  /** The language model: it proposes tools or talks. Its words are checked by the service before they come here. */
  async think(words, { mine, journey }) {
    this.inReach = mayNeedHelp(words);
    try {
      await this.consider(words, { mine, journey });
    } finally {
      this.inReach = false;
    }
  }
  async consider(words, { mine, journey }) {
    if (!this.status) await this.check();
    if (this.status.problem || !this.status.voice) return this.tell([this.status.problem === "ollama-off" || this.status.problem === "model-missing" ? PROBLEMS[this.status.problem] : ONLY_FIXED]);
    let plan;
    try {
      await this.connect();
      plan = await this.propose(words, journey);
    } catch {
      this.check();
      return mine() && this.tell(["The voice service on this computer did not answer.", ONLY_FIXED], { aloud: false });
    }
    if (!mine()) return;
    const allowed = checked(plan.steps, await loadTools()), { refused } = allowed;
    const steps = grounded(allowed.steps, words, this.talk.turns().map((t) => t.content).join(" "));
    if (steps.length < allowed.steps.length) return this.tell(["I'm not sure what you mean. Could you say it another way?"]);
    if (steps.length) return this.carryOut(steps, mine);
    if (refused.length && !plan.say) return this.tell(["That is not something I can do here."]);
    if (soundsWorried(plan.say)) this.inReach = true;
    return this.tell([plan.say || "I'm not sure what you mean. Could you say it another way?"]);
  }

  propose(words, journey) {
    const id = `p${this.run}`, concern = journey?.concern?.state;
    const turns = this.talk.turns().slice(0, -1);
    return new Promise((resolve, reject) => {
      const over = (why) => {
        clearTimeout(timer);
        this.client.removeEventListener("plan", got);
        this.client.removeEventListener("error", bad);
        why ? reject(new Error(why)) : null;
      };
      const got = ({ detail }) => {
        if (detail.id !== id) return;
        over();
        resolve(detail);
      };
      const bad = () => over("failed");
      const timer = setTimeout(() => over("slow"), PLAN_MS);
      this.client.addEventListener("plan", got);
      this.client.addEventListener("error", bad);
      this.client.send("plan", {
        id, text: words, turns,
        context: summary({ page: this.page, situation: situation(), readings: this.readings(), talk: this.talk, remembered: this.remembered }),
        plain: this.helping || Boolean(concern && concern !== "routine"),
        person: this.called,
        name: this.talk.now.replies % 5 === 4 ? this.called : "",
      });
      this.talk.set({ replies: this.talk.now.replies + 1 });
    });
  }

  get called() {
    return this.remembered.name ?? String(this.name() ?? "").split(/\s+/)[0].slice(0, 24);
  }
  /** "Good evening." once in a visit, and never beside a concern. */
  greeting() {
    const concern = situation().journey()?.concern?.state;
    if (this.talk.now.greeted || this.helping || (concern && concern !== "routine")) return [];
    this.talk.set({ greeted: true });
    return [`Good ${clockAt().part === "night" ? "evening" : clockAt().part}.`];
  }

  /** Run steps that code allows, one after the other; the first that does not end well is the last. */
  async carryOut(raw, mine = () => true, lead = []) {
    let list;
    try {
      list = await loadTools();
    } catch {
      return this.tell(["My list of tools could not be loaded, so I can't do that now."], { aloud: false });
    }
    const { steps, refused, more } = checked(raw, list);
    if (!steps.length) return this.tell([refused.length ? "That is not something I can do here." : FAILED]);
    this.busy = true;
    this.changed();
    const say = [...lead];
    let last = null;
    for (const [i, step] of steps.entries()) {
      const slow = WHILE[step.tool] && setTimeout(() => mine() && this.working(WHILE[step.tool]), SLOW_MS);
      last = await this.tools(step);
      clearTimeout(slow);
      if (!mine()) return; // something newer was asked meanwhile
      const rest = steps.slice(i + 1);
      if (last.go) {
        this.busy = false;
        return this.move(last, [...(last.go.steps ?? []), ...rest], say);
      }
      const end = !rest.length || last.state !== "done";
      say.push(...(end ? last.say : last.say.slice(0, 1)));
      if (last.state !== "done") {
        if (rest.length && last.state === "failed") say.push("So I stopped there.");
        break;
      }
    }
    if (last.state === "done" && (more || refused.length)) say.push(more ? "I do at most four things at once, so I left out the rest." : "One part of that is not something I can do.");
    this.talk.set({ expect: last.state === "ask" && steps.at(-1).tool === "plan_route" ? "place" : null });
    this.busy = false;
    await this.tell([...this.greeting(), ...say], { card: last.card, actions: last.actions, state: last.state });
  }

  /** Real work takes a moment: say so once, only while it lasts. */
  working(words) {
    this.emit("working", { text: words });
    if (this.client.state !== "speaking") this.speak(words);
  }

  /** Go to another page and finish there. The conversation is kept for the visit. */
  async move({ say, go }, steps, lead) {
    this.talk.set({ pending: steps.length ? { steps, lead, at: Date.now() } : null });
    const { run } = this;
    if (!steps.length) {
      await this.tell(say);
      await this.spoken(2500);
      if (run !== this.run) return;
    } else this.emit("working", { text: say[0] });
    this.leaving = true;
    location.assign(go.href);
  }
  /** Until the voice has finished, at most `most` ms. */
  async spoken(most) {
    for (const end = performance.now() + most; performance.now() < end; ) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      if (this.client.finished && !this.client.playing.size) return;
    }
  }

  /** What the last page left to do here. */
  async goOn() {
    const { pending, handsfree } = this.talk.now;
    if (pending) this.talk.set({ pending: null });
    if (handsfree) await this.handsfree(true, { again: true });
    if (!pending || Date.now() - pending.at > PENDING_MS) return;
    if (!this.status) await this.check();
    const run = (this.run += 1);
    await this.carryOut(pending.steps, () => run === this.run, pending.lead);
    this.changed();
  }

  async remember({ do: what, item }, before) {
    if (this.helping) return this.tell([HELPING], { keep: false });
    if (what === "list") {
      const kept = this.remembered.list();
      return this.tell([kept.length ? `You asked me to remember ${kept.length} thing${kept.length === 1 ? "" : "s"}.` : "Nothing yet. Say “remember this” and what I should keep."], {
        card: kept.length ? { icon: "log", title: "Remembered on this device", rows: kept.slice(0, 8).map((i) => [i.label, i.value]), namedRows: true } : null, actions: [{ label: "Change or delete", href: "/settings#companion" }],
      });
    }
    const wanted = what === "last" ? before && itemFrom(before.text.join(" ")) : item;
    if (!wanted) return this.tell(["What should I remember? Say it after “remember this”."]);
    const kept = this.remembered.add(wanted);
    if (!kept) return this.tell(["I could not keep that: there is no room, or this browser blocks storage."]);
    return this.tell([kept.kind === "name" ? `I'll call you ${kept.value}.` : kept.kind === "place" ? `Kept: your ${kept.label} is ${kept.value}.` : "Kept, in your own words.", "It stays on this device, and Settings can delete it."], { actions: [{ label: "Change or delete", href: "/settings#companion" }] });
  }

  /** What a button in the conversation does. */
  press(action) {
    this.talk.set({ held: false });
    if (action.steps) {
      const run = (this.run += 1);
      this.carryOut(action.steps, () => run === this.run).finally(() => this.changed());
    } else (situation().press[action.press] ?? this.fallback[action.press === "options" ? "help" : action.press])?.();
    this.changed();
  }

  // Talking

  /** Hold to talk. */
  async begin() {
    if (this.holding) return;
    this.holding = true;
    this.quiet();
    this.changed();
    try {
      if (!this.status) await this.check();
      await this.connect();
      if (this.holding && !this.client.open) await this.client.listen();
      if (!this.holding && !this.client.open) this.client.rest();
      else if (this.client.open) this.client.send("attend"); // hands-free is on: no phrase needed while the button is held
    } catch (error) {
      this.holding = false;
      this.tell([microphoneWords(error)], { aloud: false });
    }
    this.changed();
  }
  end() {
    if (!this.holding) return;
    this.holding = false;
    if (this.client.open) this.client.send("release");
    else this.client.rest();
    this.changed();
  }

  /** Stop speaking and thinking at once. */
  quiet() {
    this.run += 1;
    this.busy = false;
    this.client.stop();
    this.changed();
  }

  /** "Hey Vigilia". Off until the person switches it on, and off again with the visit. */
  async handsfree(on, { again = false } = {}) {
    if (!on) {
      this.talk.set({ handsfree: false });
      this.client.handsfree(false);
      this.client.stop();
      this.emit("handsfree", { on: false });
      return this.changed();
    }
    this.starting = true;
    this.emit("handsfree", { on: true });
    try {
      await this.check();
      if (!this.status.voice || !this.status.handsFree) throw Object.assign(new Error("no service"), { problem: this.status.problem ?? "service-off" });
      if (language() !== "en") throw Object.assign(new Error("language"), { problem: "language" });
      if (document.hidden) return this.talk.set({ handsfree: true });
      await this.connect();
      await this.client.handsfree(true);
      this.talk.set({ handsfree: true });
      this.emit("handsfree", { on: true });
      this.changed();
    } catch (error) {
      this.starting = this.client.open = false;
      this.talk.set({ handsfree: false });
      this.emit("handsfree", { on: false });
      this.tell([error.problem ? HANDS[error.problem] ?? PROBLEMS[error.problem] ?? FAILED : microphoneWords(error)], { aloud: false, note: again });
    } finally {
      this.starting = false;
      this.emit("handsfree", { on: this.client.open });
    }
  }
  get listensForPhrase() {
    return this.client.open || this.starting;
  }

  // Live talk with Gemini (voice/gemini.py): only everyday conversation, and only after the person's own press.

  /** Whether it may be offered here: never on a journey or help page, during a journey, or to a visitor. */
  get mayTalkLive() {
    return Boolean(this.status?.live && !this.visitor && !["journey", "help"].includes(this.page) && !situation().journey() && !this.helping);
  }
  async talkLive(on) {
    if (!on) return this.client.live && this.liveOver("ended");
    if (this.client.live || !this.mayTalkLive) return;
    this.quiet();
    this.client.close();
    const { client } = this, { time, page, weather } = summary({ page: this.page, situation: situation(), readings: this.readings() });
    client.live = this.busy = true;
    this.changed();
    try {
      await client.mayPlay();
      await client.connect(24000);
      const begun = new Promise((resolve, reject) => {
        client.addEventListener("live-on", resolve, { once: true });
        client.addEventListener("live-over", reject, { once: true });
        this.giveUp = reject; // ended by the person before it began
        setTimeout(reject, 20_000);
      });
      client.send("live", { context: { time, page, weather }, person: this.called });
      await begun;
      if (!client.live) return;
      await client.listen();
      client.to("following");
      this.guard = setInterval(() => (this.helping || situation().journey()) && this.liveOver("help-open"), 300);
      this.emit("live", { on: true });
    } catch (error) {
      if (client.live) this.liveOver(error?.name === "NotAllowedError" ? "microphone" : "service");
    } finally {
      if (client.live) this.busy = false;
      this.changed();
    }
  }
  /** What the person said in a live talk. Words of danger end it and open the help options. */
  async liveHeard(text) {
    this.talk.private = this.helping;
    const help = decide(text, await loadRecogniser()).kind === "help";
    if (help) {
      await this.liveOver("help", text);
      return true;
    }
    this.talk.add({ who: "me", text: [text] });
    this.emit("entry", { who: "me", text: [text], spoken: true });
    return false;
  }
  /** A step Gemini asks for: the same closed list, checked again here. What is private is shown, and Gemini is only told that. */
  async liveStep({ id, tool, value, open }) {
    const { steps } = checked([{ tool, value }], await loadTools());
    const sure = grounded(steps, this.talk.turns().filter((t) => t.role === "user").map((t) => t.content).join(" "));
    if (!sure.length) return this.client.send("result", { id, text: TO_GEMINI.unclear });
    if (tool === "prepare_help") return this.liveOver("help");
    const done = await this.tools(sure[0]);
    if (!this.client.live) return;
    if (done.go) {
      this.client.send("result", { id, text: TO_GEMINI.leaving });
      await this.liveOver("moved");
      return this.move(done, done.go.steps ?? [], []);
    }
    this.client.send("result", { id, text: open ? done.say.join(" ") : done.state === "failed" ? TO_GEMINI.failed : TO_GEMINI.shown });
    await this.tell(done.say, { card: done.card, actions: done.actions, state: done.state, aloud: false });
  }
  async liveOver(reason, words = "") {
    clearInterval(this.guard);
    this.client.close();
    this.giveUp?.();
    this.busy = false;
    this.emit("live", { on: false });
    this.changed();
    if (reason === "help") return this.act({ kind: "help" }, words, { mine: () => true });
    if (LIVE_OVER[reason]) await this.tell([LIVE_OVER[reason]], { aloud: false });
    if (reason !== "moved") this.back();
  }

  /** The check-in uses the microphone and the voice itself. */
  suspend(on) {
    if (on && this.client.live) this.liveOver("help-open");
    if (on === this.suspended) return;
    this.suspended = on;
    if (!this.talk.now.handsfree) return;
    if (on) this.client.close();
    else this.goBack();
  }
  /** The page is hidden or left: nothing listens. */
  away() {
    this.holding = false;
    if (document.hidden || !this.leaving) this.run += 1;
    this.client.close();
    this.changed();
  }
  back() {
    if (this.talk.now.handsfree && !this.suspended) this.goBack();
  }
  goBack() {
    setTimeout(() => !document.hidden && !this.suspended && !this.client.open && this.talk.now.handsfree && this.handsfree(true, { again: true }), 200);
  }

  async lost() {
    this.talk.set({ handsfree: false });
    this.emit("handsfree", { on: false });
    await this.check();
    this.tell(["The voice service stopped, so I no longer listen for you.", "The buttons and typed requests still work."], { aloud: false, note: true });
  }

  // Speaking first (./ahead.js decides whether)
  notice(event) {
    this.queue.push(event);
    this.queue.sort((a, b) => a.rank - b.rank);
    if (this.idle) this.next();
  }
  next() {
    const event = this.queue.shift();
    if (event) this.tell(event.text, { actions: event.actions, aloud: event.aloud, note: true, keep: event.keep !== false, unasked: !event.checkIn });
  }

  close() {
    this.holding = false;
    if (!this.client.open) this.client.close();
    this.changed();
  }
}

const LIVE_OVER = {
  ended: "The live talk is over. Nothing goes to Google any more.",
  quiet: "I ended the live talk because nobody spoke. Nothing goes to Google any more.",
  long: "I ended the live talk after ten minutes, to save your credit. You can start it again.",
  "help-open": "The live talk is over, because help or a journey comes first.",
  microphone: "The microphone is blocked in this browser. Allow it in the site settings, or type your request.",
  service: "The voice service on this computer did not answer.",
  "gemini-key": "Google did not accept the key. Check the file voice/gemini-key.txt.",
  "gemini-credit": "Google says that the credit or the limit is used up. The voice on this computer still works.",
  "gemini-model": "Google does not offer this live voice to your key.",
  "gemini-offline": "Google could not be reached. The voice on this computer still works.",
};
const HANDS = {
  language: "“Hey Vigilia” works in English only. Kannada answers are in writing.",
  hosted: "“Hey Vigilia” needs the voice service on your own computer, so it is not available on this website. You can type the same requests.",
};
const microphoneWords = (error) => (error?.name === "NotAllowedError" ? "The microphone is blocked in this browser. Allow it in the site settings, or type your request." : "The microphone or the voice service did not answer. You can type your request.");
