/**
 * The Guide's intent routing: a short phrase (spoken or typed by the Guide's own cards) becomes one
 * of six screens, the 112 card, a question it can answer, something it can point at (questions.js), or the
 * choices again. Fully local and deterministic: no model, no network. It only ever names a screen; opening it is the person's tap (controller.js), and the
 * actions that matter (sharing location, help requests, calls, deleting data, permissions) stay on
 * their own screens, where the person confirms them.
 */

import { WALK_MINUTES, requestedCheckIn } from "../session/check-in-plan.js";
import { FINDING, ORDER, QUESTIONS, THINGS } from "./questions.js";
export { WALK_MINUTES };

/** The only places the Guide can open. */
export const ROUTES = Object.freeze({
  home: "/app",
  walk: "/session",
  contacts: "/contacts",
  nearby: "/nearby",
  activity: "/activity",
  settings: "/settings",
});
export const CARDS = Object.freeze(Object.keys(ROUTES));
const ALLOWED = new Set(Object.values(ROUTES));

export const isAllowedRoute = (path) => typeof path === "string" && ALLOWED.has(path);

// Words that start a word in the phrase (English: "contact" matches "contacts") or appear anywhere
// in it (Kannada, whose endings attach to the word).
const WORDS = {
  home: {
    en: ["home", "main page", "main screen", "overview", "dashboard", "start page", "front page"],
    kn: ["ಮನೆ", "ಮುಖಪುಟ", "ಮುಖ್ಯ ಪುಟ", "ಆರಂಭದ ಪುಟ"],
  },
  walk: {
    en: ["walk", "session", "check in", "checkin", "journey", "going out", "go out", "trip", "travel", "commute", "way home"],
    kn: ["ನಡಿಗೆ", "ನಡೆ", "ಸೆಷನ್", "ಚೆಕ್ ಇನ್", "ಚೆಕ್-ಇನ್", "ಪ್ರಯಾಣ", "ಹೊರಗೆ ಹೋಗ"],
  },
  contacts: {
    en: ["contact", "trusted", "family", "friend", "circle", "invite", "people i trust", "guardian"],
    kn: ["ಸಂಪರ್ಕ", "ನಂಬಿಕೆ", "ಕುಟುಂಬ", "ಸ್ನೇಹಿತ", "ಆಹ್ವಾನ", "ನನ್ನವರು"],
  },
  nearby: {
    en: ["nearby", "near me", "close by", "hospital", "police station", "pharmacy", "chemist", "medical shop", "clinic", "where to go"],
    kn: ["ಹತ್ತಿರ", "ಆಸ್ಪತ್ರೆ", "ಪೊಲೀಸ್ ಠಾಣೆ", "ಠಾಣೆ", "ಔಷಧ", "ಮೆಡಿಕಲ್", "ಕ್ಲಿನಿಕ್"],
  },
  activity: {
    en: ["activity", "history", "past", "before", "record", "earlier", "what happened"],
    kn: ["ಚಟುವಟಿಕೆ", "ಇತಿಹಾಸ", "ಹಿಂದಿನ", "ದಾಖಲೆ", "ಏನಾಯಿತು"],
  },
  settings: {
    en: ["setting", "language", "kannada", "english", "theme", "dark mode", "light mode", "account", "profile", "sign out", "log out"],
    kn: ["ಸೆಟ್ಟಿಂಗ್", "ಭಾಷೆ", "ಕನ್ನಡ", "ಇಂಗ್ಲಿಷ್", "ಖಾತೆ", "ಪ್ರೊಫೈಲ್", "ಥೀಮ್"],
  },
};

// Danger always wins: the 112 card comes first, before any screen.
const DANGER = {
  en: ["help me", "need help", "save me", "emergency", "danger", "unsafe", "not safe", "follow me", "following me", "followed", "attack", "hurt", "bleeding", "accident", "ambulance", "kidnap", "harass", "scared", "afraid", "sos", "112", "call police", "call the police", "bachao", "bachav"],
  kn: ["ತುರ್ತು", "ಅಪಾಯ", "ಕಾಪಾಡಿ", "ಬಚಾವ್", "ಸಹಾಯ ಮಾಡಿ", "ಸಹಾಯ ಬೇಕು", "ಭಯ", "ಹಿಂಬಾಲಿಸ", "ನೂರ ಹನ್ನೆರಡು", "ಆಂಬುಲೆನ್ಸ್"],
};

// Requests to act. The Guide never acts: it explains where the person confirms it.
const ACTS = [
  { note: "share", to: "walk", en: ["share my location", "share location", "send my location", "send location", "where i am"], kn: ["ಸ್ಥಳ ಹಂಚ", "ಲೊಕೇಶನ್ ಕಳುಹಿಸ", "ಸ್ಥಳ ಕಳುಹಿಸ"] },
  { note: "delete", to: "settings", en: ["delete", "remove my", "erase"], kn: ["ಅಳಿಸ"] },
  { note: "permission", to: "settings", en: ["allow", "permission", "microphone", "turn on location", "give access"], kn: ["ಅನುಮತಿ", "ಮೈಕ್"] },
  { note: "call", to: "contacts", en:["call", "phone", "dial", "ring"], kn: ["ಕರೆ", "ಫೋನ್ ಮಾಡಿ"] },
];

const SPOKEN_LINES = new Set(["112", "108", "100", "101", "102", "181", "1091", "1098"]);

/** Lower case, punctuation to spaces (Kannada vowel signs kept), single spaces. */
function normalise(text) {
  return ` ${String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s]+/gu, " ").replace(/\s+/g, " ").trim()} `;
}
const prepare = (phrase) => normalise(phrase).trim();
const hasEnglish = (said, phrase) => said.includes(` ${prepare(phrase)}`);
const hasKannada = (said, phrase) => said.includes(prepare(phrase));
const matches = (said, { en = [], kn = [] }) => en.some((p) => hasEnglish(said, p)) || kn.some((p) => hasKannada(said, p));
const count = (said, { en = [], kn = [] }) => en.filter((p) => hasEnglish(said, p)).length + kn.filter((p) => hasKannada(said, p)).length;

/**
 * What a phrase asks for:
 * - `{ kind: "go", intent, route, note? }`: one screen (opened only on the person's tap);
 * - `{ kind: "emergency", note? }`: the 112 card;
 * - `{ kind: "answer", topic }`: a question of questions.js;
 * - `{ kind: "point", target }`: "where is …", for something of that list;
 * - `{ kind: "choose", choices }`: not understood, or two screens at once;
 * - `{ kind: "empty" }`: nothing was said.
 * `note` names a request the Guide will not carry out ("share", "delete", "permission", "call").
 */
export function routeIntent(text) {
  const said = normalise(text);
  if (!said.trim()) return { kind: "empty" };
  const act = ACTS.find((a) => matches(said, a));
  if (matches(said, DANGER)) return act?.note === "call" ? { kind: "emergency", note: "call" } : { kind: "emergency" };
  const minutes = requestedCheckIn(said);
  if (!act && minutes) return { kind: "go", intent: "walk", route: ROUTES.walk, minutes };
  if (matches(said, FINDING)) {
    const [target] = THINGS.find(([, phrases]) => matches(said, phrases)) ?? [];
    if (target) return { kind: "point", target };
  }
  if (act) {
    return { kind: "go", intent: act.to, route: ROUTES[act.to], note: act.note };
  }
  const [topic] = (!ORDER.test(said) && QUESTIONS.find(([, phrases]) => matches(said, phrases))) || [];
  if (topic) return { kind: "answer", topic };
  const scores = CARDS.map((card) => [card, count(said, WORDS[card])]);
  const best = Math.max(...scores.map(([, s]) => s));
  if (!best) return { kind: "choose", choices: [...CARDS] };
  const top = scores.filter(([, s]) => s === best).map(([card]) => card);
  if (top.length > 1) return { kind: "choose", choices: top };
  return { kind: "go", intent: top[0], route: ROUTES[top[0]] };
}

// Web addresses with a query string keep only their host ("maps.example.com/p?q=me" → host).
const URL_WITH_QUERY = /\b(?:https?:\/\/)?((?:[\p{L}\p{N}-]+\.)+\p{L}{2,})(?::\d+)?(?:\/[^\s?#]*)?\?\S*/giu;
const EMAIL = /[\p{L}\p{N}._%+-]+@(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}/gu;
// Aadhaar-like: 12 digits, together or as 4-4-4 ("1234 5678 9012"), hidden as one.
const AADHAAR = /(?<!\d)\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)/g;

/**
 * A heard phrase as the Guide shows it: at most 160 characters, with email addresses, Aadhaar-like
 * numbers and long numbers hidden (emergency lines stay) and web addresses with a query string
 * cut to their host. Redaction runs before the cut, so nothing leaks from a half-cut address.
 */
export function redactTranscript(text) {
  return String(text ?? "")
    .replace(URL_WITH_QUERY, (_url, host) => host)
    .replace(EMAIL, "•••")
    .replace(AADHAAR, "•••")
    .replace(/\d{3,}/g, (digits) => (SPOKEN_LINES.has(digits) ? digits : "•••"))
    .slice(0, 160);
}
