// Objective 2: the five levels, the bounded wait, the cost table, the answers, and made-up journeys.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { ConcernMonitorV2, rulesV2FromJson } from "../src/forecast/concern-v2.js";
import { meaning } from "../src/session/check-answers.js";
import { COSTS, COUNTDOWN_S, Decision, WAIT, choose, evidence, replyTimes, waitFor, weight, worthAsking } from "../src/session/decision.js";
import { Hints, LIMITS } from "../src/session/hints.js";
import { MEASURES, SCRIPTED } from "../src/measures.js";
import { JOURNEYS, compared, play } from "./scripted.js";

// The page's language is read from the page: here there is none.
globalThis.document = { documentElement: { lang: "en", classList: { remove() {} } }, querySelectorAll: () => [] };
const { SpokenCheck } = await import("../src/session/spoken-check.js");

const concern = (more = {}) => ({ ask: true, state: "check", because: "together", causes: 2, askForS: 10, signs: [{ kind: "route", strength: 1, forS: 60 }], trend: { is: "steady" }, confidence: { level: "high", why: [] }, ...more });
const calm = concern({ ask: false, signs: [], causes: 0, state: "routine", because: "nothing" });
const few = concern({ ask: false, causes: 1, state: "monitor", because: "one-sign" });
const one = concern({ causes: 1, because: "strong" });
const rising = concern({ trend: { is: "rising" } }), easing = concern({ trend: { is: "easing" } });
const low = { confidence: { level: "low", why: [] } };

test("the wait is 30 to 120 seconds: short for rising signs of several causes, long for few or easing ones", () => {
  assert.deepEqual([waitFor(rising), waitFor(concern()), waitFor(one), waitFor(easing), waitFor(few), waitFor(calm)], [30, 60, 60, 120, 120, 120]);
  for (const usual of [null, 30, 47, 120]) for (const c of [rising, concern(), easing, calm]) assert.ok(waitFor(c, usual) >= WAIT.least && waitFor(c, usual) <= WAIT.most);
  assert.equal(waitFor(concern({ causes: 1, trend: { is: "rising" } })), 60, "one cause that rises is still one cause");
});

test("the cost table chooses between waiting, asking and offering", () => {
  assert.deepEqual([choose(calm), choose(few), choose(one), choose(concern())], ["wait", "wait", "ask", "ask"]);
  assert.deepEqual([choose(concern(), 1), choose(one, 1), choose(one, 2)], ["offer", "ask", "offer"], "one cause is asked about twice first");
  assert.equal(choose(concern(low), 1), "offer");
  assert.equal(worthAsking({ ...one, ...low, trend: { is: "easing" } }), false, "uncertain and easing: rather wait");
  for (const row of Object.values(COSTS)) assert.ok(row.needed >= 0 && row.unneeded >= 0);
});

test("the fixed rules win over the table: silence without signs never leads further", () => {
  for (const c of [calm, few]) {
    assert.equal(weight(c, 2), weight(c, 0), "silence was counted");
    assert.equal(choose(c, 2), "wait");
    assert.equal(worthAsking(c), false);
  }
  assert.equal(evidence(few), "few");
});

/** Asks at 0 and gives the same concern every five seconds until something happens. */
function wait(d, c, until, from = 0) {
  if (!from) d.asked(0);
  const out = [];
  for (let t = from + 5; t <= until; t += 5) {
    const u = d.update(t, typeof c === "function" ? c(t) : c);
    for (const what of ["repeat", "lapsed", "send"]) if (u[what]) out.push([what, t]);
    if (u.level === 3 && !out.some(([w]) => w === "offer")) out.push(["offer", t]);
  }
  return out;
}

test("few or easing signs: the question is repeated once, then VIGILIA goes back to observing", () => {
  for (const c of [calm, few, easing]) {
    const d = new Decision({ countdown: true });
    assert.deepEqual(wait(d, c, 600), [["repeat", 120], ["lapsed", 240]]);
    assert.equal(d.level, 0);
  }
});

test("rising signs of several causes: help is offered after half a minute, and nothing is sent", () => {
  const d = new Decision();
  assert.deepEqual(wait(d, rising, 900), [["offer", 30]]);
  assert.equal(d.requested, false);
});

test("the countdown runs only when it was allowed, stops with the signs, can be cancelled, and sends once", () => {
  assert.deepEqual(wait(new Decision({ countdown: true }), rising, 600), [["offer", 30], ["send", 30 + COUNTDOWN_S]]);
  assert.deepEqual(wait(new Decision({ countdown: true }), (t) => (t < 45 ? rising : calm), 600), [["offer", 30], ["lapsed", 165]]);
  const d = new Decision({ countdown: true });
  wait(d, rising, 40);
  assert.equal(d.update(42, rising).countdownS, 18);
  d.cancelCountdown();
  assert.deepEqual(wait(d, rising, 600, 40).filter(([w]) => w === "send"), []);
});

test("a request: sent, seen and failed; 112 comes first when it reached nobody or stays unseen", () => {
  const d = new Decision();
  d.request(10);
  assert.equal(d.update(15, calm).level, 3);
  d.delivery("failed", 16);
  assert.equal(d.update(20, calm).level, 4);
  d.delivery("sent", 25);
  assert.equal(d.update(30, calm).level, 3);
  assert.equal(d.update(150, calm).level, 4, "nobody has seen it for two minutes");
  d.delivery("seen", 151);
  assert.equal(d.update(155, calm).level, 3);
  d.okay(160);
  assert.equal(d.update(165, calm).level, 0);
});

test("only the person reaches the 112 step without a request, and closing the options goes back", () => {
  const d = new Decision();
  d.options(5);
  for (let t = 10; t < 2000; t += 5) assert.equal(d.update(t, rising).level, 3);
  assert.equal(d.requested, false);
  d.confirm(2000);
  assert.equal(d.update(2005, calm).level, 4);
  d.close(2010);
  assert.equal(d.update(2015, calm).level, 0);
});

test("the person's own reply time counts after five answers, stays in bounds and can be deleted", () => {
  const kept = new Map(), storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  for (const s of [20, 25, 22, 24]) replyTimes.add(s, storage);
  assert.equal(replyTimes.wait(storage), null);
  replyTimes.add(23, storage);
  assert.equal(replyTimes.wait(storage), 46);
  for (let i = 0; i < 30; i += 1) replyTimes.add(2, storage);
  assert.equal(replyTimes.wait(storage), WAIT.least);
  assert.equal(replyTimes.read(storage).length, 20);
  replyTimes.add(5000, storage);
  assert.ok(!replyTimes.read(storage).includes(5000), "a forgotten phone is not a reply time");
  replyTimes.clear(storage);
  assert.equal(replyTimes.wait(storage), null);
});

test("a hint is given where the map says not lit after dark, never where it does not know, and rarely", () => {
  const fix = { lat: 0, lon: 0, accuracy: 8 };
  const all = (street, dark, more = {}) => {
    const h = new Hints({ lighting: () => street, openPlace: () => ({ kind: "hospital", metres: 200 }) });
    for (let t = 0; t <= 10800; t += 5) h.update({ timeS: t, fix, dark, concern: calm, busy: false, ...more });
    return h.given;
  };
  assert.equal(all({ lit: "unknown" }, true).length, 0);
  assert.equal(all({ lit: "yes" }, true).length, 0);
  assert.equal(all({ lit: "no" }, false).length, 0, "in daylight");
  assert.equal(all({ lit: "no" }, true, { busy: true }).length, 0, "while VIGILIA asks");
  assert.equal(all({ lit: "no" }, true, { fix: { ...fix, accuracy: 80 } }).length, 0, "the position does not tell which street");
  const given = all({ lit: "no" }, true, { concern: { ...few, state: "monitor", signs: [{ kind: "stop" }] } });
  assert.ok(given.length <= LIMITS.most && given.length >= 2);
  given.forEach((g, i) => i && assert.ok(g.timeS - given[i - 1].timeS >= LIMITS.gapS));
});

test("spoken answers: fixed patterns, and what is unclear is never okay", () => {
  const says = {
    okay: ["Yes.", "I'm okay", "Yes, I'm fine, thank you.", "I am okay.", "All good.", "Hey VIGILIA, I'm alright"],
    help: ["Help!", "I need help", "No.", "I'm not okay", "Call the police", "I am not safe", "I'm scared"],
    following: ["Someone is following me", "I'm okay but someone is following me", "There is a man behind me", "They are chasing me"],
    bus: ["I'm catching a bus", "I ran for the bus."],
    exercise: ["I'm jogging", "I am exercising"],
    "other-way": ["I took another way", "It's a shortcut"],
    waiting: ["I'm waiting for my friend"],
  };
  for (const [name, list] of Object.entries(says)) for (const said of list) assert.equal(meaning(said), name, said);
  for (const said of ["", "What?", "I was", "okay but", "Maybe", "I don't know", "Is it okay to cross here", "nobody is following me", "I don't need help", "I am not waiting", "the bus or the metro is not there", "okay then she told me that the road was closed and we all had to walk back"]) assert.equal(meaning(said), null, said);
});

/** A voice service that is not there: what the page does with it is what is tested. */
function fakeVoice(answers) {
  const sent = [];
  class Client extends EventTarget {
    state = "ready"; playing = new Set(); finished = true;
    async connect() {}
    send(type, more) {
      sent.push([type, more?.text]);
      if (type === "say") setTimeout(() => { this.finished = true; this.dispatchEvent(new Event("state")); }, 1);
    }
    async listen() {
      sent.push(["listen"]);
      const text = answers.shift();
      if (text !== undefined) setTimeout(() => this.dispatchEvent(Object.assign(new Event("heard"), { detail: { text } })), 1);
    }
    rest() {}
    close() { sent.push(["close"]); }
  }
  return { sent, client: () => new Client() };
}
async function converse(answers, service = { voice: "Kokoro", sampleRate: 24000, checkIn: true }, on = true) {
  const { sent, client } = fakeVoice(answers), got = [], states = [];
  const spoken = new SpokenCheck({ onAnswer: (a) => got.push(a), onState: (s) => states.push(s), client, status: async () => service });
  await spoken.available();
  spoken.on = on;
  await spoken.ask("You started running. Are you okay?");
  await new Promise((resolve) => setTimeout(resolve, 60));
  spoken.stop();
  return { sent, got, states };
}

test("the spoken check-in asks, listens, asks once more when unclear, and then leaves it to the buttons", async () => {
  assert.deepEqual((await converse(["I'm okay"])).got, ["okay"]);
  assert.deepEqual((await converse(["What?", "I'm catching a bus"])).got, ["bus"]);
  const lost = await converse(["What?", "Maybe"]);
  assert.deepEqual(lost.got, []);
  assert.equal(lost.sent.filter(([type]) => type === "say").length, 2);
  assert.equal(lost.states.at(-1), "unclear");
  assert.deepEqual((await converse([])).got, [], "silence is not an answer");
});

test("discreet mode and a copy without the service say nothing", async () => {
  assert.deepEqual((await converse(["yes"], undefined, false)).sent, []);
  assert.deepEqual((await converse(["yes"], { ready: false, problem: "hosted" })).sent, []);
  const old = await converse(["yes"], { voice: "Kokoro", sampleRate: 24000 });
  assert.ok(old.sent.some(([t]) => t === "say") && !old.sent.some(([t]) => t === "listen"), "an older service cannot listen for this");
});

// --- The made-up journeys --------------------------------------------------------------------------------
const done = Object.fromEntries(JOURNEYS.map((j) => [j.name, play(j)]));
const nothing = (name) => {
  const { asked, offered, sent } = done[name];
  assert.deepEqual([asked, offered, sent], [[], [], []], name);
};

test("journeys that must stay quiet do", () => {
  for (const name of ["normal walk", "unlit street", "street with unknown lighting", "film scream heard once", "phone in a bag, no answer, no signs", "microphone lost"]) nothing(name);
  assert.deepEqual(done["unlit street"].hints.map((h) => h.kind), ["unlit"]);
  assert.deepEqual(done["unlit street"].concerns, ["routine"], "darkness raised the concern");
  assert.deepEqual(done["street with unknown lighting"].hints, []);
  assert.ok(done["microphone lost"].trends.at(-1) === "unknown" && !done["microphone lost"].trends.includes("easing"));
});

test("a changed route alone is watched for ten minutes before a question", () => {
  const { asked, sent } = done["route change alone"];
  assert.ok(asked.length === 1 && asked[0] >= 720);
  assert.deepEqual(sent, []);
});

test("'catching a bus' explains the run, the detour and the ride", () => {
  const { asked, offered } = done["running for a bus, with that answer"];
  assert.deepEqual([asked.length, offered.length], [1, 0]);
});

test("running, a cry, a sudden stop and no answer: help is offered soon, and sent only if that was allowed", () => {
  const plain = done["running, distress sound, sudden stop, no answer"], allowed = done["the same with the countdown switched on"], cancelled = done["countdown cancelled"];
  assert.ok(plain.offered[0] - plain.asked[0] === WAIT.least);
  assert.deepEqual([plain.sent, cancelled.sent], [[], []]);
  assert.deepEqual(allowed.sent, [{ timeS: allowed.offered[0] + COUNTDOWN_S, by: "countdown" }]);
});

test("brief signs and no answer: asked twice, then left, and nothing is sent", () => {
  const { asked, repeated, lapsed, offered, sent } = done["brief signs, then none, and no answer"];
  assert.deepEqual([asked.length, repeated.length, lapsed.length, offered.length, sent.length], [1, 1, 1, 0, 0]);
});

test("offline, the 112 step comes first; 'someone is following me' opens the options and sends nothing", () => {
  assert.equal(done["offline when asking for help"].levels.at(-1).level, 4);
  const followed = done["someone is following me"];
  assert.deepEqual([followed.offered.length, followed.sent.length, followed.levels.at(-1).level], [1, 0, 3]);
});

test("whatever the readings do, nothing is sent without a press or the countdown, and no level is skipped to 112", () => {
  const cases = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/reference_cases/concern_v2.json.gz", import.meta.url))));
  const rules = rulesV2FromJson(JSON.parse(readFileSync(new URL("../../docs/models/browser/concern_rules_v2.json", import.meta.url))));
  for (const { rows, mode, name } of cases) {
    const monitor = new ConcernMonitorV2({ rules, mode }), d = new Decision();
    for (const [t, sound, body, speed, metres, rough] of rows) {
      const c = monitor.judge(t, { sound, body: body && { still: body[0], walking: body[1], running: body[2] }, speed, metres, rough });
      if (d.askedAt === null && worthAsking(c)) d.asked(t);
      const u = d.update(t, c);
      assert.ok(!u.send && u.level <= 3, `${name} at ${t}`);
      if (u.level === 3) assert.ok(c.ask, `${name} at ${t}: help offered without signs`);
    }
  }
});

test("the Research page shows what the made-up journeys give now, and measured values as they were recorded", () => {
  assert.deepEqual(SCRIPTED, compared());
  const json = (name) => JSON.parse(readFileSync(new URL(`../../docs/${name}`, import.meta.url)));
  const sound = json("results/sound_test_fsd50k.json"), { stop, stay, leave } = json("models/short_forecast_v1.json").results;
  const said = JSON.stringify(MEASURES);
  for (const value of [sound.calibration.brier, sound.calibration.ece, ...[10, 30, 60].map((h) => stop[h].average_precision.estimate)]) assert.ok(said.includes(value.toFixed(3)), String(value));
  assert.ok(said.includes(sound.clips.toLocaleString("en")));
  const shown = [stop[10], stop[30], stop[60], stay[10], stay[30], stay[60], leave[10]].map((r) => r.calibration_error);
  assert.equal(Math.max(...shown).toFixed(3), "0.044");
  assert.deepEqual([stop[60], stop[10]].map((r) => Math.round(100 * r.brier_skill.estimate)), [15, 20]);
  assert.ok(MEASURES.every((m) => m.rows.length === 7 && m.rows.every((r) => r.why && r.value === null)), "nothing here has been measured for the objective itself");
});
