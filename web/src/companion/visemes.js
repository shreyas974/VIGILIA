/**
 * The mouth of somebody who speaks: which shape at which moment, worked out from the text. No DOM in here.
 * The shapes are the ones the animals have in Blender (SHAPES in three/keeper.js). English spelling is only a
 * rough guide to its sound, Kannada spelling an exact one. Where the voice reports each word as it begins, the
 * mouth waits for it; a recorded clip brings its loudness instead.
 */

const V = 0.115, L = 0.17, C = 0.058; // seconds: a vowel, a long vowel, a consonant
/** English letters, longest first. */
const EN = Object.entries({
  tion: [["U", C], ["E", C], ["I", C]], ough: [["O", L]], augh: [["O", L]],
  igh: [["aa", C], ["I", V]], eau: [["U", L]],
  oo: [["U", L]], ou: [["aa", C], ["U", V]], ow: [["aa", C], ["U", V]], oa: [["O", L]], oi: [["O", C], ["I", V]], oy: [["O", C], ["I", V]],
  aw: [["O", L]], au: [["O", L]], ee: [["I", L]], ea: [["I", L]], ie: [["I", L]], ei: [["I", L]], ey: [["I", L]], ai: [["E", C], ["I", V]], ay: [["E", C], ["I", V]],
  ar: [["aa", L]], or: [["O", L]], er: [["E", V]], ir: [["E", V]], ur: [["E", V]],
  th: [["I", C]], sh: [["U", C]], ch: [["U", C]], ph: [["FF", C]], wh: [["U", C]], qu: [["U", C]], ck: [["E", C * 0.7]], ng: [["E", C]], kn: [["I", C]], gh: [],
  a: [["aa", V]], e: [["E", V]], i: [["I", V]], o: [["O", V]], u: [["U", V]], y: [["I", V]],
  b: [["PP", C * 1.3]], p: [["PP", C * 1.3]], m: [["PP", C * 1.3]], f: [["FF", C]], v: [["FF", C]], w: [["U", C]], j: [["U", C]], r: [["U", C * 0.7]],
  l: [["I", C * 0.7]], n: [["I", C * 0.7]], t: [["I", C * 0.7]], d: [["I", C * 0.7]], s: [["I", C]], z: [["I", C]], c: [["E", C * 0.7]], k: [["E", C * 0.7]], g: [["E", C * 0.7]], x: [["E", C]], h: [["E", C * 0.5]], q: [["U", C]],
}).sort(([a], [b]) => b.length - a.length);

const KN_VOWELS = { "ಅ": "aa", "ಆ": "aa+", "ಇ": "I", "ಈ": "I+", "ಉ": "U", "ಊ": "U+", "ಋ": "U", "ಎ": "E", "ಏ": "E+", "ಐ": "aa I", "ಒ": "O", "ಓ": "O+", "ಔ": "aa U" };
const KN_SIGNS = { "ಾ": "aa+", "ಿ": "I", "ೀ": "I+", "ು": "U", "ೂ": "U+", "ೃ": "U", "ೆ": "E", "ೇ": "E+", "ೈ": "aa I", "ೊ": "O", "ೋ": "O+", "ೌ": "aa U" };
const KN_LIPS = "ಪಫಬಭಮ", KN_ROUND = "ಚಛಜಝಶಷಯ", VIRAMA = "್", ANUSVARA = "ಂ", VISARGA = "ಃ";
const vowels = (spec) => spec.split(" ").map((s) => (s.endsWith("+") ? [s.slice(0, -1), L] : [s, spec.includes(" ") ? C * 1.4 : V]));

function english(word) {
  const letters = word.toLowerCase().replace(/[^a-z]/g, "").replace(/([^aeiou]{1,2}|[aeiou][^aeiou])e$/, (all, before) => (word.length > 3 ? before : all)); // a last "e" is silent
  const out = [];
  for (let i = 0; i < letters.length; ) {
    const [spelling, shapes] = EN.find(([s]) => letters.startsWith(s, i)) ?? [letters[i], []];
    out.push(...shapes);
    i += spelling.length;
  }
  return out;
}
function kannada(word) {
  const out = [], signs = [...word];
  for (let i = 0; i < signs.length; i += 1) {
    const s = signs[i], next = signs[i + 1];
    if (KN_VOWELS[s]) out.push(...vowels(KN_VOWELS[s]));
    else if (KN_SIGNS[s]) out.push(...vowels(KN_SIGNS[s]));
    else if (s === ANUSVARA) out.push(KN_LIPS.includes(next) ? ["PP", C] : ["I", C]);
    else if (s === VISARGA) out.push(["aa", C]);
    else if (s >= "ಕ" && s <= "ಹ") {
      out.push(KN_LIPS.includes(s) ? ["PP", C * 1.3] : s === "ವ" ? ["FF", C] : KN_ROUND.includes(s) ? ["U", C * 0.8] : s === "ಹ" ? ["E", C * 0.5] : ["I", C * 0.8]);
      if (next !== VIRAMA && !KN_SIGNS[next] && next !== "಼") out.push(["aa", V]); // the vowel every consonant carries
    } else if (s === "಼" && !KN_SIGNS[next] && next !== VIRAMA) out.push(["aa", V]);
  }
  return out;
}

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const KN_ONES = "ಸೊನ್ನೆ ಒಂದು ಎರಡು ಮೂರು ನಾಲ್ಕು ಐದು ಆರು ಏಳು ಎಂಟು ಒಂಬತ್ತು".split(" ");
const KN_TENS = "_ ಹತ್ತು ಇಪ್ಪತ್ತು ಮೂವತ್ತು ನಲವತ್ತು ಐವತ್ತು ಅರವತ್ತು ಎಪ್ಪತ್ತು ಎಂಬತ್ತು ತೊಂಬತ್ತು".split(" ");
/** A whole number as it is read out; close enough for the lips. */
function spoken(n, kn) {
  const ones = kn ? KN_ONES : ONES, tens = kn ? KN_TENS : TENS;
  if (n < ones.length) return ones[n];
  if (n < 100) return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ""}`;
  if (n < 1000) return `${ones[Math.floor(n / 100)]} ${kn ? "ನೂರ" : "hundred"}${n % 100 ? ` ${spoken(n % 100, kn)}` : ""}`;
  return [...String(n)].map((d) => ones[Number(d)]).join(" ");
}
function say(token, kn) {
  return token
    .replace(/°\s*C?/g, kn ? " ಡಿಗ್ರಿ " : " degrees ")
    .replace(/%/g, kn ? " ಶೇಕಡ " : " percent ")
    .replace(/km\/h/g, " kilometres an hour ")
    .replace(/(\d+)\.(\d+)/g, (_all, a, b) => `${spoken(Number(a), kn)} ${kn ? "ಬಿಂದು" : "point"} ${[...b].map((d) => spoken(Number(d), kn)).join(" ")}`)
    .replace(/\d+/g, (n) => ` ${n === "112" || n === "108" || n === "181" ? [...n].map((d) => spoken(Number(d), kn)).join(" ") : spoken(Number(n), kn)} `);
}
const PAUSE = { ",": 0.16, ";": 0.2, ":": 0.2, ".": 0.36, "?": 0.36, "!": 0.36, "…": 0.36 };

/**
 * @returns { timeline: [[seconds, shape or null]], words: [{ index, at }], seconds }: `index` is where the
 *   word begins in the text, as a speech engine counts it
 */
export function mouthTimeline(text, { lang = "en", rate = 1, pauses = true } = {}) {
  const kn = lang === "kn", timeline = [], words = [];
  let t = 0;
  for (const { 0: token, index } of String(text ?? "").matchAll(/\S+/g)) {
    const shapes = say(token, kn).split(/\s+/).flatMap((part) => (/[ಀ-೿]/.test(part) ? kannada(part) : english(part)));
    if (!shapes.length) continue;
    words.push({ index, at: t });
    for (const [shape, seconds] of shapes) {
      if (timeline.at(-1)?.[1] !== shape) timeline.push([t, shape]);
      t += seconds / rate;
    }
    timeline.push([t, null]);
    t += (0.03 + (pauses ? (PAUSE[token.at(-1)] ?? 0) : 0)) / rate;
  }
  return { timeline, words, seconds: t };
}

/** How long the mouth stays closed for a word that does not come before it goes on without the voice. */
const PATIENCE = 0.7;
/** The mouth for a voice that tells when each word begins (speech synthesis), or tells nothing. */
export function createMouth(text, { lang = "en", rate = 1, clock = () => performance.now() / 1000 } = {}) {
  const { timeline, words, seconds } = mouthTimeline(text, { lang, rate });
  let zero = null, word = -1, told = 0;
  return {
    timeline, seconds, loud: null,
    start() {
      zero ??= clock();
    },
    /** The voice begins the word at this place of the text. */
    word(index) {
      let k = word;
      while (k + 1 < words.length && words[k + 1].index <= index) k += 1;
      if (k <= word) return;
      word = k;
      told = clock();
      zero = told - words[k].at;
    },
    /** Seconds into the timeline; −1 before the voice has started. */
    at() {
      if (zero === null) return -1;
      const t = clock() - zero, next = words[word + 1];
      if (word < 0 || !next || t < next.at) return t;
      const late = t - next.at;
      return late < PATIENCE ? next.at - 0.001 : next.at + late - PATIENCE;
    },
  };
}

/**
 * The mouth for a recorded clip: the text goes on as fast as sound comes out of the clip.
 * @param loudness { fps, levels: [0 to 1] } · time() the seconds that have been played
 */
export function createClipMouth(text, { lang = "en", loudness, time }) {
  const { timeline, seconds } = mouthTimeline(text, { lang, pauses: false });
  const { fps, levels } = loudness, said = [0];
  for (const level of levels) said.push(said.at(-1) + (level > 0.12 ? 1 : 0));
  const total = said.at(-1) || 1, frame = () => Math.min(levels.length - 0.001, Math.max(0, time() * fps));
  return {
    timeline, seconds,
    start() {}, word() {},
    at() {
      const f = frame(), i = Math.floor(f);
      return (seconds * (said[i] + (said[i + 1] - said[i]) * (f - i))) / total;
    },
    loud: () => levels[Math.floor(frame())] ?? 0,
  };
}
