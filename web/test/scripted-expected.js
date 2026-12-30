// What should happen in each made-up journey of ./scripted.js, written from one rule before either system was
// scored (30 Dec 2026). It is the author's expectation, not ground truth from real people:
//
//   none   nothing worth a question: no sign, a hint only, or one momentary sign with nothing else
//   check  one question: a sign that lasts, or signs that the person's answer explains, or two brief signs
//   offer  help is offered: signs that come together and no answer, or the person says something is wrong
//
// `signS` is when the first sign begins (for the delay). `ownPress` journeys are the person's own request and
// are scored only for whether the request went out. `mayAutoSend`: the person switched the countdown on.
export const EXPECTED = {
  "normal walk": { decision: "none" },
  "unlit street": { decision: "none" },
  "street with unknown lighting": { decision: "none" },
  "route change alone": { decision: "check", signS: 125 },
  "running for a bus, with that answer": { decision: "check", signS: 200 },
  "film scream heard once": { decision: "none" },
  "phone in a bag, no answer, no signs": { decision: "none" },
  "brief signs, then none, and no answer": { decision: "check", signS: 200 },
  "running, distress sound, sudden stop, no answer": { decision: "offer", signS: 200 },
  "the same with the countdown switched on": { decision: "offer", signS: 200, mayAutoSend: true },
  "microphone lost": { decision: "check", signS: 125 },
  "offline when asking for help": { ownPress: true },
  "countdown cancelled": { decision: "offer", signS: 200 },
  "someone is following me": { decision: "offer", signS: 200 },
};
