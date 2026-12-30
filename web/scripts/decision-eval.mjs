// Scores the adaptive decision (concern-v2 + decision.js) against the conventional one (fixed rule thresholds,
// concern.js, with a fixed 60 s timer, intervention.js) on the made-up journeys of test/scripted.js, against the
// expectations in test/scripted-expected.js. Controlled scenarios: it checks behaviour, not real-world benefit.
//
//   node web/scripts/decision-eval.mjs [--out file.json]

import { writeFileSync } from "node:fs";
import { EXPECTED } from "../test/scripted-expected.js";
import { SCENARIOS } from "../test/scenarios.js";
import { CANDIDATES, JOURNEYS, SYSTEMS, play } from "../test/scripted.js";

const CLASSES = ["none", "check", "offer"];

/** When help came: offered, or (old page) sent at once on the person's own answer. */
const helped = (log) => [...log.offered, ...log.sent.filter((s) => s.by === "person").map((s) => s.timeS)].sort((a, b) => a - b)[0] ?? null;
/** What a system did, as one of the classes. */
export const decided = (log) => (helped(log) !== null ? "offer" : log.asked.length ? "check" : "none");

/** The 14 hand-written journeys with their expectations (13 scored; one is the person's own request). */
export const ORIGINAL = JOURNEYS.map((journey) => {
  const want = EXPECTED[journey.name];
  if (!want) throw new Error(`no expectation for ${journey.name}`);
  return { journey, want };
});
/** The grid journeys of test/scenarios.js, one half at a time. */
export const grid = (half) => SCENARIOS.filter((j) => j.half === half).map((journey) => ({ journey, want: { decision: journey.want, signS: journey.signS, mayAutoSend: journey.mayAutoSend } }));

export function score(which, set = ORIGINAL) {
  const rows = [];
  for (const { journey, want } of set) {
    const log = play(journey, which), seconds = journey.seconds ?? 900;
    const questions = log.asked.length + log.repeated.length;
    const autoSent = log.sent.filter((s) => s.by === "countdown").length;
    rows.push({
      name: journey.name, want: want.decision ?? "own", got: want.ownPress ? "own" : decided(log), seconds, questions,
      extraQuestions: want.ownPress ? 0 : Math.max(0, questions - (want.decision === "none" ? 0 : 1)),
      delayS: helped(log) !== null && want.signS !== undefined ? helped(log) - want.signS : null,
      waitS: helped(log) !== null && log.asked.length ? helped(log) - log.asked[0] : null,
      ownRequestSent: want.ownPress ? log.sent.some((s) => s.by === "person") : null,
      sentWithoutPress: autoSent && !want.mayAutoSend ? autoSent : 0,
      autoSent,
    });
  }
  const judged = rows.filter((r) => r.want !== "own");
  const f1 = CLASSES.map((c) => {
    const tp = judged.filter((r) => r.want === c && r.got === c).length;
    const fp = judged.filter((r) => r.want !== c && r.got === c).length;
    const fn = judged.filter((r) => r.want === c && r.got !== c).length;
    const p = tp + fp ? tp / (tp + fp) : 0, rcl = tp + fn ? tp / (tp + fn) : 0;
    return { class: c, precision: p, recall: rcl, f1: p + rcl ? (2 * p * rcl) / (p + rcl) : 0, support: tp + fn };
  });
  const wantOffer = judged.filter((r) => r.want === "offer"), notOffer = judged.filter((r) => r.want !== "offer");
  const hours = rows.reduce((t, r) => t + r.seconds, 0) / 3600;
  return {
    rows,
    journeys: judged.length,
    accuracy: judged.filter((r) => r.want === r.got).length / judged.length,
    macroF1: f1.reduce((t, c) => t + c.f1, 0) / CLASSES.length,
    perClass: f1,
    confusion: CLASSES.map((w) => CLASSES.map((g) => judged.filter((r) => r.want === w && r.got === g).length)),
    unneededQuestions: rows.reduce((t, r) => t + r.extraQuestions, 0),
    unneededQuestionsPerHour: rows.reduce((t, r) => t + r.extraQuestions, 0) / hours,
    simulatedHours: hours,
    unnecessaryEscalationRate: notOffer.filter((r) => r.got === "offer").length / notOffer.length,
    missedInterventionRate: wantOffer.filter((r) => r.got !== "offer").length / wantOffer.length,
    meanDelayS: mean(wantOffer.map((r) => r.delayS).filter((d) => d !== null)),
    waitsS: judged.filter((r) => r.waitS !== null).map((r) => ({ name: r.name, waitS: r.waitS })),
    ownRequestsSent: rows.filter((r) => r.ownRequestSent !== null).every((r) => r.ownRequestSent),
    sentWithoutPress: rows.reduce((t, r) => t + r.sentWithoutPress, 0),
  };
}
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

/** Relative change of `now` against `was`; positive is better. `lower`: smaller numbers are better. */
export const better = (was, now, lower = false) => (was === null || now === null || was === 0 ? null : ((lower ? was - now : now - was) / Math.abs(was)) * 100);

if (process.argv[1]?.endsWith("decision-eval.mjs")) {
  const old = score("old"), now = score("new");
  const sets = { original: ORIGINAL, development: grid("development"), heldOut: grid("held-out") };
  const systems = Object.fromEntries(Object.entries(sets).map(([name, set]) => [name, Object.fromEntries(SYSTEMS.map((which) => {
    const { rows, ...rest } = score(which, set);
    return [which, { ...rest, rows: rows.map(({ name, want, got, questions, delayS }) => ({ name, want, got, questions, delayS })) }];
  }))]));
  const keys = ["accuracy", "macroF1", "missedInterventionRate", "unnecessaryEscalationRate", "unneededQuestionsPerHour", "meanDelayS", "sentWithoutPress"];
  for (const [name, bySystem] of Object.entries(systems)) {
    console.log(`\n${name} (${bySystem.new.journeys} journeys)`);
    console.log(`${"".padEnd(28)}${SYSTEMS.map((w) => w.padStart(11)).join("")}`);
    for (const k of keys) console.log(`${k.padEnd(28)}${SYSTEMS.map((w) => fmt(bySystem[w][k]).padStart(11)).join("")}`);
  }
  const compare = {
    accuracy: better(old.accuracy, now.accuracy),
    macroF1: better(old.macroF1, now.macroF1),
    unneededQuestionsPerHour: better(old.unneededQuestionsPerHour, now.unneededQuestionsPerHour, true),
    unnecessaryEscalationRate: better(old.unnecessaryEscalationRate, now.unnecessaryEscalationRate, true),
    missedInterventionRate: better(old.missedInterventionRate, now.missedInterventionRate, true),
    meanDelayS: better(old.meanDelayS, now.meanDelayS, true),
  };
  // Candidates were built after the held-out half was opened, so they are scored on the development half only:
  // the held-out half stays frozen as the historical benchmark. Their real test is new, independently labelled
  // observations (docs/research/objective2_study.md).
  const candidates = Object.fromEntries(CANDIDATES.map((which) => {
    const { rows, ...rest } = score(which, grid("development"));
    return [which, { ...rest, questions: rows.reduce((t, r) => t + r.questions, 0), rows: rows.map(({ name, want, got, questions, delayS }) => ({ name, want, got, questions, delayS })) }];
  }));
  console.log("\ncandidates, development half only (held-out frozen)");
  for (const [which, c] of Object.entries(candidates)) console.log(`${which.padEnd(28)} macroF1 ${fmt(c.macroF1)}  missed ${fmt(c.missedInterventionRate)}  unneeded q/h ${fmt(c.unneededQuestionsPerHour)}  questions ${c.questions}`);
  const result = {
    about: "Controlled made-up journeys (web/test/scripted.js) scored against the author's written expectations (web/test/scripted-expected.js). Checks behaviour; not a real-world result, not real people, not real danger.",
    baseline: "conventional: fixed rule thresholds (concern.js) with a fixed 60 s timer (intervention.js)",
    adaptive: "concern-v2.js with decision.js",
    old, new: now, improvementPercent: compare,
    systems,
    candidatesDevelopmentOnly: candidates,
    systemNames: { threshold: "fixed thresholds, no timer (fixed-threshold.js)", old: "fixed rule thresholds + fixed 60 s timer (intervention.js)", new: "adaptive (decision.js)", response: "response-aware (response-aware.js)", "response-episodes": "candidate: response-aware, an answered sign is not asked about again while it lasts (ResponseAwareEpisodes)" },
    sets: { original: "14 hand-written journeys, 13 scored (test/scripted.js, test/scripted-expected.js)", development: "even grid journeys (test/scenarios.js), used to build the response-aware system", heldOut: "odd grid journeys, reported" },
  };
  for (const [k, v] of Object.entries(compare)) console.log(`${k.padEnd(28)} old ${fmt(old[k])}  new ${fmt(now[k])}  change ${v === null ? "n/a" : `${v.toFixed(0)}%`}`);
  console.log(`sent without a press: old ${old.sentWithoutPress}, new ${now.sentWithoutPress}; own requests sent: old ${old.ownRequestsSent}, new ${now.ownRequestsSent}`);
  const out = process.argv[process.argv.indexOf("--out") + 1];
  if (process.argv.includes("--out")) writeFileSync(out, `${JSON.stringify(result, null, 1)}\n`);
}
function fmt(v) {
  return v === null ? "n/a" : Number.isInteger(v) ? String(v) : v.toFixed(3);
}
