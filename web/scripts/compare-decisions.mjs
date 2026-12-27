// Plays the made-up journeys of test/scripted.js under the old fixed 60 second rule and the new rules, and
// writes what each did: node scripts/compare-decisions.mjs [--out file.json]. It checks the software only.
import { writeFileSync } from "node:fs";
import { JOURNEYS, compared, play } from "../test/scripted.js";

const out = process.argv[process.argv.indexOf("--out") + 1];
for (const [name, old, now] of compared()) console.log(`${name.padEnd(50)} old ${JSON.stringify(old).padEnd(14)} new ${JSON.stringify(now)}`);
if (process.argv.includes("--out")) {
  const kept = (j, which) => (({ steps, ...log }) => log)(play(j, which));
  writeFileSync(out, `${JSON.stringify({
    about: "Made-up inputs that check the software. Not a research result; says nothing about real danger or real people.",
    old: "web/src/forecast/concern.js with web/src/session/intervention.js (fixed 60 s)",
    new: "web/src/forecast/concern-v2.js with web/src/session/decision.js",
    journeys: JOURNEYS.map((j) => ({ name: j.name, old: kept(j, "old"), new: kept(j, "new") })),
  }, null, 1)}\n`);
}
