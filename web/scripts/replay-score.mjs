// Objective 2 on real journeys: replays every decision system over the sensor rows that consenting volunteers
// kept (Settings, Research) and scores what each would have done against blind annotations (/annotate). Real
// records only: simulated journeys are scored by decision-eval.mjs and never pooled with these.
//
//   node web/scripts/replay-score.mjs --journeys DIR --annotations DIR [--out file.json]
//
// - Ground truth: only journeys that two annotators labelled the same (study.js agree). Disagreements are counted.
// - "live": what the app really did on the journey (its own decision record).
// - Replays: each system on the recorded rows, every 5 s. The rows keep only the most likely movement, so the
//   replay gives the motion model a clear reading of it. A replayed question has no real answer (nobody was asked),
//   so a replay treats every question as unanswered: the replays show what a system would ask, not what the
//   person would have said. Only "live" uses the person's real answers.
// - Nothing is sent anywhere; the files stay where they are.

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agree, outcome, score } from "../src/research/study.js";
import { CANDIDATES, SYSTEMS, play } from "../test/scripted.js";
import { decided } from "./decision-eval.mjs";

const MOVES = {
  still: { still: 0.97, walking: 0.02, running: 0.01 },
  walking: { still: 0.02, walking: 0.96, running: 0.02 },
  running: { still: 0.01, walking: 0.07, running: 0.92 },
};
export const ENOUGH = 20; // agreed journeys before systems are compared at all

/** Every JSON value in a folder: one per file, or each item of a list (a volunteer's download). */
export function readAll(folder) {
  return readdirSync(folder).filter((n) => n.endsWith(".json")).sort().flatMap((name) => {
    const found = JSON.parse(readFileSync(join(folder, name), "utf8"));
    return Array.isArray(found) ? found : [found];
  });
}

/** A kept journey as the scripted harness plays it: the sensor rows in time, nothing else. */
export function asJourney(record) {
  const rows = [...record.rows].sort((a, b) => a.t - b.t);
  const at = (t) => {
    let row = rows[0];
    for (const r of rows) if (r.t <= t) row = r;
    return { sound: row.sound ?? null, body: MOVES[row.movement] ?? null, speed: row.speed ?? null, metres: row.routeM ?? null };
  };
  return { name: record.session, at, seconds: Math.max(5, Math.floor(rows.at(-1).t / 5) * 5) };
}

export function replayScore(journeys, annotations) {
  const usable = journeys.filter((r) => /^vigilia-journey-\d+$/.test(r.schema ?? "") && r.decisions && String(r.source ?? "").startsWith("live sensors") && r.consent);
  const decisions = annotations.map((a) => a.decision ?? a).filter((a) => a && ["none", "check", "offer"].includes(a.label));
  const { kappa, pairs, agreed } = agree(decisions);
  const judged = usable.filter((r) => agreed.has(r.session));
  const systems = ["live", ...SYSTEMS, ...CANDIDATES];
  const rows = Object.fromEntries(systems.map((s) => [s, []]));
  for (const record of judged) {
    const want = agreed.get(record.session);
    rows.live.push({ got: outcome(record.decisions), want });
    const journey = asJourney(record);
    for (const which of [...SYSTEMS, ...CANDIDATES]) rows[which].push({ got: decided(play(journey, which)), want });
  }
  const enough = judged.length >= ENOUGH;
  return {
    kind: "real-world",
    about: "Real journeys of consenting volunteers, labelled blind by two annotators. Replays assume every replayed question went unanswered.",
    journeysKept: usable.length,
    annotatedPairs: pairs,
    kappa,
    agreedJourneys: judged.length,
    disagreements: pairs - agreed.size,
    enoughToCompare: enough,
    why: enough ? null : `${judged.length} of ${ENOUGH} agreed journeys: too few to compare systems`,
    systems: enough ? Object.fromEntries(systems.map((s) => [s, score(rows[s])])) : null,
  };
}

if (process.argv[1]?.endsWith("replay-score.mjs")) {
  const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
  if (!process.argv.includes("--journeys") || !process.argv.includes("--annotations")) {
    console.error("usage: node web/scripts/replay-score.mjs --journeys DIR --annotations DIR [--out file.json]");
    process.exit(2);
  }
  const result = replayScore(readAll(arg("--journeys")), readAll(arg("--annotations")));
  console.log(JSON.stringify({ ...result, systems: result.systems ? Object.fromEntries(Object.entries(result.systems).map(([k, v]) => [k, { macroF1: v.macroF1, missed: v.missedAssistance, n: v.journeys }])) : null }, null, 1));
  if (process.argv.includes("--out")) writeFileSync(arg("--out"), `${JSON.stringify(result, null, 1)}\n`);
}
