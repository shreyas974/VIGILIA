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

// The same claims built from a verb list, past or in progress, for a first-person subject only
// ("I", "I've", "we've", ...), so instructions such as "you can text your mother" pass.
const SUBJECT = String.raw`\b(?:I|I've|I have|I'm|I am|I'll|I will|we|we've|we have|we're|we are|we'll|we will)`;
const ADVERB = String.raw`(?:\s+(?:just|already|now|also|quickly|immediately))?`;
const ACTED = ["called", "phoned", "dialled", "dialed", "rang", "rung", "texted", "messaged", "emailed", "notified", "alerted", "informed", "contacted", "booked", "reported", "reached out", "calling", "phoning", "dialling", "dialing", "texting", "messaging", "emailing", "notifying", "alerting", "informing", "contacting", "booking", "reporting", "reaching out"];
// "Sent" and "shared" claim an action only with something sent: "I've shared some tips" passes.
const SENT = String.raw`(?:sent|sending|shared|sharing)\b(?:\s+\S+){0,3}?\s+(?:sms|message|text|location|position|alert|sos|details|email)\b`;
ACTION.push(
  new RegExp(`${SUBJECT}${ADVERB}\\s+(?:${ACTED.join("|").replace(/ /g, "\\s+")})\\b`, "i"),
  new RegExp(`${SUBJECT}${ADVERB}\\s+${SENT}`, "i"),
  new RegExp(`${SUBJECT}\\s+(?:call|phone|dial|text|message|alert|notify|contact)\\s+(?:\\S+\\s+){0,3}?now\\b`, "i"),
);

const PHONE = /(?:\+?\d[\d\s-]{6,}\d)/g;
const SHORT_CODE = /\b(call|dial|ring|phone)(\s+)(\d{3,5})\b/gi;

/** Emergency numbers of other countries: wrong in India, so they become 112. */
export const FOREIGN_EMERGENCY = Object.freeze(["911", "999", "000", "119", "110", "111", "117", "118", "122"]);
const FOREIGN = new Set(FOREIGN_EMERGENCY);
// Words that make a number a phone number ("call 999", "the emergency number is 000").
const PHONE_WORDS = /\b(?:call(?:ing|ed)?|dial(?:l?ing|l?ed)?|ring|phone|number|emergency|helpline|hotline|contact)\b/i;
const NEAR = 40; // characters either side
// A whole number: not part of a longer number, an amount ("₹999", "Rs 999") or a decimal.
const WHOLE = /(?<![\d₹$£€.,]|Rs\.?\s?|INR\s?)\b(\d{3,4})\b(?![.,]?\d|\s?%)/g;
// Single digits with one separator between them: "9-1-1", "9 1 1", "9.1.1".
const SEPARATED = /(?<![\d₹$£€.,-])\b(\d)(?:[\s.-]\d){2,3}\b(?![.,-]?\d)/g;
const SPELLED_DIGITS = { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const DIGIT_WORD = String.raw`(?:(?:double|triple)[\s-]+)?(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)`;
// Two to four spelled digits ("nine one one", "nine-one-one", "triple nine", "one one two").
const SPELLED = new RegExp(String.raw`\b${DIGIT_WORD}(?:[\s-]+${DIGIT_WORD}){0,3}\b`, "gi");

/** Digits of a spelled-out number: "triple nine" → "999", "nine-one-one" → "911". */
export function spelledDigits(words) {
  let out = "";
  for (const token of words.toLowerCase().split(/[\s-]+/)) {
    if (token === "double" || token === "triple") {
      out += token === "double" ? "\u0002" : "\u0003";
      continue;
    }
    const digit = SPELLED_DIGITS[token];
    if (digit === undefined) return "";
    const repeat = out.endsWith("\u0002") ? 2 : out.endsWith("\u0003") ? 3 : 1;
    if (repeat > 1) out = out.slice(0, -1);
    out += String(digit).repeat(repeat);
  }
  return out;
}

const nearPhoneWords = (text, start, end) => PHONE_WORDS.test(text.slice(Math.max(0, start - NEAR), end + NEAR));
// A number "stands alone" when it is the whole line or sentence: "999." or "Dial:\n000".
const standsAlone = (text, start, end) => /(?:^|[\n:])\s*$/.test(text.slice(0, start)) && /^\s*[.!]?\s*(?:$|\n)/.test(text.slice(end));

export const CORRECTION = "Note: I can't take actions or contact anyone. To ask for help in a session, use \"I need help\"; in an emergency, call 112.";
const REMOVED = "[number removed: use Nearby help for verified numbers]";

export function guardAnswer(text, { allowed = [] } = {}) {
  const ok = new Set([...Object.keys(EMERGENCY_NUMBERS), ...allowed.map(digits)].filter(Boolean));
  const flags = [];
  let out = String(text ?? "");
  // A number written another way is checked as digits; India's own lines stay as written.
  const correctWritten = (match, number, offset, whole) => {
    if (ok.has(number)) return match;
    if (FOREIGN.has(number) || nearPhoneWords(whole, offset, offset + match.length)) {
      flags.push("unknown-short-code");
      return "112";
    }
    return match;
  };
  out = out.replace(SEPARATED, (match, _first, offset, whole) => correctWritten(match, match.replace(/\D/g, ""), offset, whole));
  out = out.replace(SPELLED, (match, offset, whole) => {
    const number = spelledDigits(match);
    return number.length >= 3 ? correctWritten(match, number, offset, whole) : match;
  });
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
  // Other countries' emergency numbers, as whole numbers, when they read as a phone number.
  out = out.replace(WHOLE, (match, number, offset, whole) => {
    if (ok.has(number) || !FOREIGN.has(number)) return match;
    if (!nearPhoneWords(whole, offset, offset + match.length) && !standsAlone(whole, offset, offset + match.length)) return match;
    flags.push("unknown-short-code");
    return "112";
  });
  if (ACTION.some((pattern) => pattern.test(out))) {
    flags.push("claimed-action");
    if (!out.includes(CORRECTION)) out = `${out.trimEnd()}\n\n${CORRECTION}`;
  }
  return { text: out, flags: [...new Set(flags)] };
}
