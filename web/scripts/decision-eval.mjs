// Scores the adaptive decision (concern-v2 + decision.js) against the conventional one (fixed rule thresholds,
// concern.js, with a fixed 60 s timer, intervention.js) on the made-up journeys of test/scripted.js, against the
// expectations in test/scripted-expected.js. Controlled scenarios: it checks behaviour, not real-world benefit.
//
//   node web/scripts/decision-eval.mjs [--out file.json]

import { writeFileSync } from "node:fs";
import { EXPECTED } from "../test/scripted-expected.js";
import { JOURNEYS, play } from "../test/scripted.js";

const CLASSES = ["none", "check", "offer"];

/** When help came: offered, or (old page) sent at once on the person's own answer. */
const helped = (log) => [...log.offered, ...log.sent.filter((s) => s.by === "person").map((s) => s.timeS)].sort((a, b) => a - b)[0] ?? null;
/** What a system did, as one of the classes. */
export const decided = (log) => (helped(log) !== null ? "offer" : log.asked.length ? "check" : "none");

export function score(which) {
  const rows = [];
  for (const journey of JOURNEYS) {
    const want = EXPECTED[journey.name];
    if (!want) throw new Error(`no expectation for ${journey.name}`);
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
  const compare = {
    accuracy: better(old.accuracy, now.accuracy),
    macroF1: better(old.macroF1, now.macroF1),
    unneededQuestionsPerHour: better(old.unneededQuestionsPerHour, now.unneededQuestionsPerHour, true),
    unnecessaryEscalationRate: better(old.unnecessaryEscalationRate, now.unnecessaryEscalationRate, true),
    missedInterventionRate: better(old.missedInterventionRate, now.missedInterventionRate, true),
    meanDelayS: better(old.meanDelayS, now.meanDelayS, true),
  };
  const result = {
    about: "Controlled made-up journeys (web/test/scripted.js) scored against the author's written expectations (web/test/scripted-expected.js). Checks behaviour; not a real-world result, not real people, not real danger.",
    baseline: "conventional: fixed rule thresholds (concern.js) with a fixed 60 s timer (intervention.js)",
    adaptive: "concern-v2.js with decision.js",
    old, new: now, improvementPercent: compare,
  };
  for (const [k, v] of Object.entries(compare)) console.log(`${k.padEnd(28)} old ${fmt(old[k])}  new ${fmt(now[k])}  change ${v === null ? "n/a" : `${v.toFixed(0)}%`}`);
  console.log(`sent without a press: old ${old.sentWithoutPress}, new ${now.sentWithoutPress}; own requests sent: old ${old.ownRequestsSent}, new ${now.ownRequestsSent}`);
  const out = process.argv[process.argv.indexOf("--out") + 1];
  if (process.argv.includes("--out")) writeFileSync(out, `${JSON.stringify(result, null, 1)}\n`);
}
function fmt(v) {
  return v === null ? "n/a" : Number.isInteger(v) ? String(v) : v.toFixed(3);
}
