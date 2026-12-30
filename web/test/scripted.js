// Made-up journeys, run through the same rules as the page: the concern rules, the engine with its guard, and
// the decision. They check the software. They are not research results and say nothing about real danger.

import { readFileSync } from "node:fs";
import { ConcernMonitor, rulesFromJson } from "../src/forecast/concern.js";
import { ConcernMonitorV2, rulesV2FromJson } from "../src/forecast/concern-v2.js";
import { SessionController, UPDATE_S } from "../src/session/controller.js";
import { Decision, worthAsking } from "../src/session/decision.js";
import { FixedThreshold, fixedWorth } from "../src/session/fixed-threshold.js";
import { ResponseAware, ResponseAwareEpisodes } from "../src/session/response-aware.js";
import { Hints } from "../src/session/hints.js";
import { Intervention } from "../src/session/intervention.js";
import { configFromJson } from "../src/types.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../../docs/models/${name}`, import.meta.url), "utf8"));
const v1 = rulesFromJson(read("browser/concern_rules_v1.json")), v2 = rulesV2FromJson(read("browser/concern_rules_v2.json"));
const engine = configFromJson(read("engine_v1.json").config);
const WALK = { still: 0.02, walking: 0.96, running: 0.02 }, RUN = { still: 0.01, walking: 0.07, running: 0.92 }, STILL = { still: 0.97, walking: 0.02, running: 0.01 };
const quiet = { sound: -3, body: WALK, speed: 1.3, metres: 10 };
const run = { body: RUN, speed: 3 }, stand = { body: STILL, speed: 0 };
const stopped = (t, from) => (t < from ? quiet : t < from + 40 ? { ...quiet, ...run } : { ...quiet, ...stand });

/**
 * Each: what happens (`at`), what the person does when asked (`answer`: seconds, and "ok", a reason or
 * "following"), whether they switched the countdown on, and when they press things themselves.
 */
export const JOURNEYS = [
  { name: "normal walk", at: () => quiet },
  { name: "unlit street", at: () => quiet, dark: true, street: (t) => ({ lit: t >= 120 ? "no" : "unknown", toLitM: 120 }) },
  { name: "street with unknown lighting", at: () => quiet, dark: true, street: () => ({ lit: "unknown", toLitM: null }) },
  { name: "route change alone", at: (t) => ({ ...quiet, metres: t > 120 ? 220 : 10 }) },
  { name: "running for a bus, with that answer", at: (t) => (t < 200 ? quiet : t < 290 ? { ...quiet, ...run, metres: 200 } : { ...quiet, body: STILL, speed: 7, metres: 900 }), answer: { afterS: 12, says: "bus" } },
  { name: "film scream heard once", at: (t) => ({ ...quiet, ...(t > 100 ? stand : {}), sound: t === 200 ? 5 : -3 }) },
  { name: "phone in a bag, no answer, no signs", at: () => ({ ...quiet, sound: -3, speed: 1.2 }) },
  { name: "brief signs, then none, and no answer", at: (t) => ({ ...quiet, sound: t === 200 || t === 230 ? 5 : -3 }), seconds: 1200 },
  { name: "running, distress sound, sudden stop, no answer", at: (t) => ({ ...stopped(t, 200), sound: t === 230 ? 5 : -3 }) },
  { name: "the same with the countdown switched on", at: (t) => ({ ...stopped(t, 200), sound: t === 230 ? 5 : -3 }), countdown: true },
  { name: "microphone lost", at: (t) => ({ ...quiet, metres: t > 120 && t < 260 ? 220 : 10, sound: t < 200 ? -3 : null }) },
  { name: "offline when asking for help", at: () => quiet, pressesHelpS: 300, offline: true },
  { name: "countdown cancelled", at: (t) => ({ ...stopped(t, 200), sound: t === 230 ? 5 : -3 }), countdown: true, cancelAfterS: 10 },
  { name: "someone is following me", at: (t) => ({ ...stopped(t, 200), sound: t === 230 ? 5 : -3 }), countdown: true, answer: { afterS: 8, says: "following" } },
];

/**
 * The systems compared for Objective 2. "old": fixed rule thresholds with a fixed 60 s timer (the earlier
 * VIGILIA); "threshold": a fixed-threshold system with no timer; "new": the adaptive decision; "response":
 * the response-aware variant.
 */
export const SYSTEMS = ["threshold", "old", "new", "response"];
/** Candidates built after the held-out half was opened: scored on the development half only (decision-eval). */
export const CANDIDATES = ["response-episodes"];

/** One journey under one system: what was asked, offered, hinted and sent, and when. */
export function play(journey, which = "new") {
  const { at, seconds = 900, dark = false, answer = null, countdown = false } = journey;
  let now = quiet;
  const motion = { update: () => (now.body ? { available: true, ...now.body } : { available: false }) };
  const pace = { update: () => (now.speed === null ? { available: false } : { available: true, speed: now.speed }) };
  if (!SYSTEMS.includes(which) && !CANDIDATES.includes(which)) throw new Error(`unknown system ${which}`);
  const aware = which === "response" || which === "response-episodes";
  const fresh = which !== "old", Monitor = fresh ? ConcernMonitorV2 : ConcernMonitor;
  let steps = null;
  const worth = aware ? (c) => steps.worth(c, controller.lastTimeS) : { new: worthAsking, threshold: fixedWorth }[which];
  const controller = new SessionController({
    config: { ...engine, experts: ["sound"] },
    experts: { sound: { update: () => ({ available: now.sound !== null, llr: now.sound ?? 0 }) } },
    forecast: new Monitor({ rules: fresh ? v2 : v1, motion, pace, routeM: () => now.metres, dark: () => dark }),
    contacts: () => [{ id: "c1", accepted: true }],
    ...(worth ? { worth } : {}),
    ...(aware ? { alsoAsk: (c) => steps.alsoAsk(c) } : {}),
  });
  steps = { old: () => new Intervention({ countdown }), new: () => new Decision({ countdown }), threshold: () => new FixedThreshold({ countdown }), response: () => new ResponseAware({ countdown }), "response-episodes": () => new ResponseAwareEpisodes({ countdown }) }[which]();
  const hints = new Hints({ lighting: () => journey.street?.(controller.lastTimeS) ?? null });
  const log = { asked: [], repeated: [], offered: [], hints: [], sent: [], lapsed: [], levels: [], concerns: [], trends: [] };
  let answerAt = null, offeredAt = null;
  for (let t = 0; t <= seconds; t += UPDATE_S) {
    now = at(t);
    let decision;
    if (answerAt !== null && t >= answerAt) {
      answerAt = null;
      if (answer.says === "following") {
        if (fresh) steps.options(t);
        decision = controller.reply(t, "help");
        controller.leave(t);
        if (!fresh) {
          steps.help(t); // the old page had one kind of help: it sent the request at once
          log.sent.push({ timeS: t, by: "person" });
        }
      } else {
        steps.okay(t);
        decision = controller.reply(t, "ok", fresh && answer.says !== "ok" ? answer.says : null);
      }
    } else if (journey.pressesHelpS === t) {
      if (fresh) steps.request(t);
      else steps.help(t);
      if (fresh && journey.offline) steps.delivery("failed", t);
      decision = controller.sos(t);
      log.sent.push({ timeS: t, by: "person", arrived: !journey.offline });
    } else decision = controller.update(t);
    const concern = decision.ahead;
    if (fresh) steps.hinting = Boolean(hints.update({ timeS: t, fix: { lat: 0, lon: 0, accuracy: 8 }, dark, concern, busy: steps.askedAt !== null || steps.requested || steps.open }));
    if (decision.actions.some((a) => a.kind === "send_check") && !steps.requested && !steps.open) {
      steps.asked(t);
      log.asked.push(t);
      if (answer) answerAt = t + answer.afterS;
    }
    const step = steps.update(t, concern), level = fresh ? step.level : step.state;
    if (step.repeat) log.repeated.push(t);
    if (step.lapsed) {
      controller.leave(t);
      log.lapsed.push(t);
    }
    if (level === 3 && steps.because !== "own-request" && log.levels.at(-1)?.level !== 3) {
      log.offered.push(t);
      offeredAt ??= t;
    }
    if (journey.cancelAfterS && offeredAt !== null && t === offeredAt + journey.cancelAfterS) steps.cancelCountdown();
    if (step.send) log.sent.push({ timeS: t, by: "countdown" });
    if (log.levels.at(-1)?.level !== level) log.levels.push({ timeS: t, level });
    if (log.concerns.at(-1) !== concern.state) log.concerns.push(concern.state);
    if (concern.trend && log.trends.at(-1) !== concern.trend.is) log.trends.push(concern.trend.is);
  }
  log.hints = hints.given.map((h) => ({ timeS: h.timeS, kind: h.kind }));
  return { ...log, steps };
}

/** What one run comes to: [questions, seconds until help is offered or null, requests sent without a press]. */
export const summary = (log) => [log.asked.length + log.repeated.length, log.offered.length ? log.offered[0] - log.asked[0] : null, log.sent.filter((s) => s.by === "countdown").length];
export const compared = () => JOURNEYS.map((j) => [`${j.name[0].toUpperCase()}${j.name.slice(1)}`, summary(play(j, "old")), summary(play(j, "new"))]);
