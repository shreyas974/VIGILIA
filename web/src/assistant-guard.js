/**
 * Checks on every assistant answer before it is shown, independent of the model.
 *
 * The assistant (./ui/assistant.js) explains VIGILIA; it cannot act and it does not know phone
 * numbers beyond India's emergency lines. Two failures would be dangerous in a safety app, so they
 * are caught here deterministically:
 *
 * - **Claimed actions.** "I've alerted your contacts", "I called 112": the assistant cannot do
 *   either, and someone might stop seeking help because of it. Such an answer gets a plain
 *   correction appended.
 * - **Invented phone numbers.** A made-up number for a hospital or helpline could cost minutes in
 *   an emergency. Any phone-like number that is not an emergency line, and not shown on the page
 *   the person is looking at, is removed; "call 1234"-style short codes that are not real
 *   emergency lines become 112.
 *
 * `guardAnswer(text, { allowed })` returns `{ text, flags }`; `allowed` holds numbers that the
 * page itself shows (from OpenStreetMap), which the assistant may repeat.
 */

/** India's emergency and helpline numbers the assistant may give. */
export const EMERGENCY_NUMBERS = Object.freeze({
  112: "emergency",
  100: "police",
  101: "fire",
  102: "ambulance (maternal and child)",
  108: "ambulance",
  181: "women's helpline",
  1091: "women's helpline (police)",
  1098: "child helpline",
});

const digits = (s) => String(s).replace(/\D/g, "").replace(/^(?:91|0)(?=\d{10}$)/, "");

// First-person claims of acting: past ("I've alerted"), promised ("I'll call") and sending or
// sharing something specific ("I've shared your location"). Advice like "I'll explain" passes.
const ACTION = [
  /\bI(?:'ve| have)?\s+(?:just\s+|already\s+|now\s+)?(?:alerted|notified|called|rung|contacted|messaged|texted|dialled|dialed|reported|emailed)\b/i,
  /\b(?:I'll|I will|I'm going to|let me)\s+(?:now\s+)?(?:alert|notify|call|contact|message|text|dial|report|email)\b/i,
  /\bI(?:'ve| have| will|'ll)?\s+(?:just\s+|already\s+)?(?:sent|send|shared|share|saved|save|recorded|record)\s+(?:your|an?|the)\s+(?:location|position|alert|message|sos|contacts?)\b/i,
];
const PHONE = /(?:\+?\d[\d\s-]{6,}\d)/g;
const SHORT_CODE = /\b(call|dial|ring|phone)(\s+)(\d{3,5})\b/gi;

export const CORRECTION = "Note: I can't take actions or contact anyone. To ask for help in a session, use \"I need help\"; in an emergency, call 112.";
const REMOVED = "[number removed: use Nearby help for verified numbers]";

export function guardAnswer(text, { allowed = [] } = {}) {
  const ok = new Set([...Object.keys(EMERGENCY_NUMBERS), ...allowed.map(digits)].filter(Boolean));
  const flags = [];
  let out = String(text ?? "");
  out = out.replace(PHONE, (match) => {
    const d = digits(match);
    if (d.length < 7 || ok.has(d)) return match; // dates, counts and verified numbers stay
    flags.push("invented-number");
    return REMOVED;
  });
  out = out.replace(SHORT_CODE, (match, verb, space, code) => {
    if (ok.has(code)) return match;
    flags.push("unknown-short-code");
    return `${verb}${space}112`;
  });
  if (ACTION.some((pattern) => pattern.test(out)) && !out.includes(CORRECTION)) {
    flags.push("claimed-action");
    out = `${out.trimEnd()}\n\n${CORRECTION}`;
  }
  return { text: out, flags };
}
