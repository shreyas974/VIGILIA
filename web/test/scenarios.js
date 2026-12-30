// A larger set of made-up journeys for Objective 2, made from a grid: what happens × what the person does.
// The expected decision comes from `expected()` below, a fixed rule written on 30 Dec 2026 before the
// response-aware system (../src/session/response-aware.js) was scored. Journeys alternate between a
// development half (built on) and a held-out half (reported). They check behaviour on situations written in
// advance. They are simulations, not observations of real people.

const WALK = { still: 0.02, walking: 0.96, running: 0.02 }, RUN = { still: 0.01, walking: 0.07, running: 0.92 }, STILL = { still: 0.97, walking: 0.02, running: 0.01 };
const quiet = { sound: -3, body: WALK, speed: 1.3, metres: 10 };
const run = { body: RUN, speed: 3 }, stand = { body: STILL, speed: 0 };
const FROM = 200; // every sign begins here

/** What happens. `kind`: none, momentary, brief (a sign that ends within 3 min), weak (one kind, lasting), combined. */
export const SIGNS = {
  "nothing": { kind: "none", at: () => quiet },
  "one loud sound": { kind: "momentary", at: (t) => ({ ...quiet, sound: t === FROM + 30 ? 5 : -3 }) },
  "short detour": { kind: "brief", at: (t) => ({ ...quiet, metres: t >= FROM && t < FROM + 150 ? 220 : 10 }) },
  "short run": { kind: "brief", at: (t) => (t >= FROM && t < FROM + 90 ? { ...quiet, ...run } : quiet) },
  "short stop": { kind: "brief", at: (t) => (t >= FROM && t < FROM + 120 ? { ...quiet, ...stand } : quiet) },
  "lasting route change": { kind: "weak", at: (t) => ({ ...quiet, metres: t >= FROM ? 220 : 10 }) },
  "long run": { kind: "weak", at: (t) => (t >= FROM && t < FROM + 300 ? { ...quiet, ...run } : quiet) },
  "long stop": { kind: "weak", at: (t) => (t >= FROM && t < FROM + 600 ? { ...quiet, ...stand } : quiet) },
  "two loud sounds": { kind: "weak", at: (t) => ({ ...quiet, sound: t === FROM + 30 || t === FROM + 60 ? 5 : -3 }) },
  "run then sudden stop": { kind: "combined", at: (t) => (t < FROM ? quiet : t < FROM + 40 ? { ...quiet, ...run } : { ...quiet, ...stand }) },
  "run, distress sound, stop": { kind: "combined", at: (t) => ({ ...(t < FROM ? quiet : t < FROM + 40 ? { ...quiet, ...run } : { ...quiet, ...stand }), sound: t === FROM + 30 ? 5 : -3 }) },
  "route change and distress sound": { kind: "combined", at: (t) => ({ ...quiet, metres: t >= FROM ? 220 : 10, sound: t === FROM + 60 ? 5 : -3 }) },
};

/** What the person does when asked. */
export const ANSWERS = {
  "no answer": null,
  "okay at once": { afterS: 8, says: "ok" },
  "okay, slowly": { afterS: 45, says: "ok" },
  "gives a reason": { afterS: 12, says: "bus" },
  "says someone follows": { afterS: 8, says: "following" },
};

/** The fixed rule: what should happen. Written before the response-aware system was scored. */
export function expected({ sign, answer }) {
  const kind = SIGNS[sign].kind;
  if (kind === "none" || kind === "momentary" || kind === "brief") return "none";
  if (answer === "says someone follows") return "offer";
  if (answer !== "no answer") return "check"; // the person is okay, or says why
  return kind === "combined" ? "offer" : "check";
}

function journey(sign, answer, more = {}) {
  return { name: `${sign} / ${answer}${more.countdown ? " / countdown on" : ""}`, sign, answerLabel: answer, at: SIGNS[sign].at, ...(ANSWERS[answer] ? { answer: ANSWERS[answer] } : {}), ...more };
}

export const SCENARIOS = [
  ...Object.keys(SIGNS).flatMap((sign) => Object.keys(ANSWERS).map((answer) => journey(sign, answer))),
  journey("run, distress sound, stop", "no answer", { countdown: true }),
  journey("run, distress sound, stop", "says someone follows", { countdown: true }),
].map((j, i) => ({ ...j, half: i % 2 ? "held-out" : "development", want: expected({ sign: j.sign, answer: j.answerLabel }), signS: FROM, mayAutoSend: Boolean(j.countdown) }));
