/**
 * What is true right now, in plain words: weather, rain, wind, daylight, sea level, contacts and
 * connection. The overview shows it, the companion says it, and the optional AI gets it from here, so
 * nobody can say a number that was not checked in environment/weather.js. Missing data is named as missing.
 * English and Kannada stand side by side. No DOM and no network in here.
 */
import { sunAt, sunTimes } from "../environment/sun.js";
import { weatherAdvice, weatherSign, weatherWords } from "../environment/weather.js";

const MINUTE = 60000, HOUR = 60 * MINUTE;
const INDIA = 5.5 * HOUR;

const EN = {
  weather: "Weather", rain: "Rain", wind: "Wind", light: "Daylight", sea: "Sea level", contacts: "Trusted contacts", connection: "Connection", walking: "Walking now",
  none: "Not available right now", off: "Switched off in Settings", waiting: "Loading…",
  noneSaid: "I don’t have the weather right now. Look outside, or ask me again later.",
  offSaid: "The weather is switched off in Settings.",
  seaNone: "I don’t have the sea level right now.",
  feels: (t) => `Feels like ${t} °C`,
  wet: (p) => `Humidity ${p}%`,
  rainNow: "Raining now", rainChance: (p, at) => `${p}% chance by ${at}`, rainNo: "Unlikely in the next 3 hours", rainUnknown: "No rain forecast right now",
  windIs: (v, from) => (from ? `${v} km/h from the ${from}` : `${v} km/h`), windCalm: "Almost still",
  sunset: (at, left) => `Sunset at ${at}`, sunrise: (at) => `Dark. Sunrise at ${at}`, dusk: (at) => `Getting dark. The sun set at ${at}`, dawn: (at) => `Getting light. Sunrise at ${at}`, left: (h, m) => (h ? `${h} h ${m} min from now` : `${m} min from now`),
  up: "rising", down: "falling", level: (v, way) => `${v} m, ${way}`, high: (at) => `High water about ${at}`, low: (at) => `Low water about ${at}`,
  seaNote: "Mangaluru, model value. Not for boats or swimming.",
  accepted: (n, p) => (p ? `${n} accepted, ${p} pending` : `${n} accepted`), noContacts: "Nobody yet",
  online: "Online", offline: "Offline", offlineNote: "Call 112 works without internet.",
  updated: (at) => `Updated ${at}`, stale: (at) => `From ${at}. No newer reading arrived.`,
  sayWeather: (t, w) => `It is ${t} degrees in Bengaluru, ${w.toLowerCase()}.`,
  sayRain: (text) => `Rain: ${text}.`, sayWind: (text) => `Wind: ${text}.`,
  saySea: (v, above, way) => `Off Mangaluru the sea is ${v} metres ${above ? "above" : "below"} mean sea level, and ${way}.`,
  saySeaNote: "This is a model value. Do not use it for boats or swimming.",
  sayOld: (at) => `This reading is from ${at}.`,
  winds: ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"],
  advice: {
    thunder: "Thunderstorm now. Stay indoors until it has passed.",
    thunderSoon: "A thunderstorm may come within 3 hours. Be home before it.",
    heavyRain: "Heavy rain now. Wait if you can, and keep away from flooded roads and drains.",
    rain: "It is raining. Take an umbrella, and walk where drivers can see you.",
    rainSoon: "Rain is likely within 3 hours. Take an umbrella.",
    fog: "Thick mist. Drivers may not see you, so keep to the footpath.",
    heat: "It is very hot. Carry water, and rest in the shade.",
    wind: "Strong wind. Keep away from trees and loose boards.",
    dark: "It is dark. Choose lit streets, and keep your phone charged.",
    darkSoon: "It gets dark within an hour. Plan your way home.",
    fair: "Good weather for a walk.",
  },
};
const KN = {
  weather: "ಹವಾಮಾನ", rain: "ಮಳೆ", wind: "ಗಾಳಿ", light: "ಹಗಲು ಬೆಳಕು", sea: "ಸಮುದ್ರ ಮಟ್ಟ", contacts: "ನಂಬಿಕೆಯ ಸಂಪರ್ಕಗಳು", connection: "ಸಂಪರ್ಕ", walking: "ಈಗ ನಡೆಯಲು",
  none: "ಸದ್ಯಕ್ಕೆ ಲಭ್ಯವಿಲ್ಲ", off: "ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಆಫ್ ಮಾಡಲಾಗಿದೆ", waiting: "ತರಲಾಗುತ್ತಿದೆ…",
  noneSaid: "ಈಗಿನ ಹವಾಮಾನ ನನಗೆ ಸಿಗುತ್ತಿಲ್ಲ. ಹೊರಗೆ ನೋಡಿ, ಅಥವಾ ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಕೇಳಿ.",
  offSaid: "ಹವಾಮಾನವನ್ನು ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಆಫ್ ಮಾಡಲಾಗಿದೆ.",
  seaNone: "ಈಗಿನ ಸಮುದ್ರ ಮಟ್ಟ ನನಗೆ ಸಿಗುತ್ತಿಲ್ಲ.",
  feels: (t) => `${t} °C ಅನಿಸುತ್ತದೆ`,
  wet: (p) => `ತೇವಾಂಶ ${p}%`,
  rainNow: "ಈಗ ಮಳೆ ಬರುತ್ತಿದೆ", rainChance: (p, at) => `${at} ಒಳಗೆ ${p}% ಸಾಧ್ಯತೆ`, rainNo: "ಮುಂದಿನ 3 ಗಂಟೆ ಮಳೆ ಸಾಧ್ಯತೆ ಕಡಿಮೆ", rainUnknown: "ಮಳೆ ಮುನ್ಸೂಚನೆ ಸದ್ಯಕ್ಕೆ ಇಲ್ಲ",
  windIs: (v, from) => (from ? `${from} ದಿಕ್ಕಿನಿಂದ ಗಂಟೆಗೆ ${v} ಕಿ.ಮೀ` : `ಗಂಟೆಗೆ ${v} ಕಿ.ಮೀ`), windCalm: "ಬಹುತೇಕ ಗಾಳಿ ಇಲ್ಲ",
  sunset: (at) => `ಸೂರ್ಯಾಸ್ತ ${at}`, sunrise: (at) => `ಕತ್ತಲಾಗಿದೆ. ಸೂರ್ಯೋದಯ ${at}`, dusk: (at) => `ಕತ್ತಲಾಗುತ್ತಿದೆ. ಸೂರ್ಯಾಸ್ತ ${at}`, dawn: (at) => `ಬೆಳಕಾಗುತ್ತಿದೆ. ಸೂರ್ಯೋದಯ ${at}`, left: (h, m) => (h ? `ಇನ್ನು ${h} ಗಂಟೆ ${m} ನಿಮಿಷ` : `ಇನ್ನು ${m} ನಿಮಿಷ`),
  up: "ಏರುತ್ತಿದೆ", down: "ಇಳಿಯುತ್ತಿದೆ", level: (v, way) => `${v} ಮೀ, ${way}`, high: (at) => `ಉಬ್ಬರ ಸುಮಾರು ${at}`, low: (at) => `ಇಳಿತ ಸುಮಾರು ${at}`,
  seaNote: "ಮಂಗಳೂರು, ಮಾದರಿಯ ಅಂದಾಜು. ದೋಣಿ ಅಥವಾ ಈಜಿಗೆ ಬಳಸಬೇಡಿ.",
  accepted: (n, p) => (p ? `${n} ಮಂದಿ ಒಪ್ಪಿದ್ದಾರೆ, ${p} ಬಾಕಿ` : `${n} ಮಂದಿ ಒಪ್ಪಿದ್ದಾರೆ`), noContacts: "ಇನ್ನೂ ಯಾರೂ ಇಲ್ಲ",
  online: "ಆನ್‌ಲೈನ್", offline: "ಆಫ್‌ಲೈನ್", offlineNote: "ಇಂಟರ್ನೆಟ್ ಇಲ್ಲದಿದ್ದರೂ 112 ಗೆ ಕರೆ ಮಾಡಬಹುದು.",
  updated: (at) => `${at} ಕ್ಕೆ ನವೀಕರಿಸಲಾಗಿದೆ`, stale: (at) => `${at} ಸಮಯದ ಮಾಹಿತಿ. ಹೊಸ ಮಾಹಿತಿ ಬಂದಿಲ್ಲ.`,
  sayWeather: (t, w) => `ಬೆಂಗಳೂರಿನಲ್ಲಿ ಈಗ ${t} ಡಿಗ್ರಿ, ${w}.`,
  sayRain: (text) => `ಮಳೆ: ${text}.`, sayWind: (text) => `ಗಾಳಿ: ${text}.`,
  saySea: (v, above, way) => `ಮಂಗಳೂರಿನ ಬಳಿ ಸಮುದ್ರ ಸರಾಸರಿ ಮಟ್ಟಕ್ಕಿಂತ ${v} ಮೀಟರ್ ${above ? "ಮೇಲಿದೆ" : "ಕೆಳಗಿದೆ"}, ${way}.`,
  saySeaNote: "ಇದು ಮಾದರಿಯ ಅಂದಾಜು. ದೋಣಿ ಅಥವಾ ಈಜಿಗೆ ಬಳಸಬೇಡಿ.",
  sayOld: (at) => `ಇದು ${at} ಸಮಯದ ಮಾಹಿತಿ.`,
  winds: ["ಉತ್ತರ", "ಈಶಾನ್ಯ", "ಪೂರ್ವ", "ಆಗ್ನೇಯ", "ದಕ್ಷಿಣ", "ನೈಋತ್ಯ", "ಪಶ್ಚಿಮ", "ವಾಯುವ್ಯ"],
  sky: { "Clear": "ನಿರ್ಮಲ ಆಕಾಶ", "Mostly clear": "ಬಹುತೇಕ ನಿರ್ಮಲ ಆಕಾಶ", "Partly cloudy": "ಅಲ್ಲಲ್ಲಿ ಮೋಡ", "Cloudy": "ಮೋಡ ಕವಿದಿದೆ", "Fog": "ಮಂಜು", "Drizzle": "ತುಂತುರು ಮಳೆ", "Light rain": "ಹಗುರ ಮಳೆ", "Rain": "ಮಳೆ", "Heavy rain": "ಭಾರೀ ಮಳೆ", "Snow": "ಹಿಮ", "Thunderstorm": "ಗುಡುಗು ಸಹಿತ ಮಳೆ" },
  advice: {
    thunder: "ಈಗ ಗುಡುಗು ಮಿಂಚು ಇದೆ. ನಿಲ್ಲುವವರೆಗೆ ಒಳಗೇ ಇರಿ.",
    thunderSoon: "3 ಗಂಟೆಯೊಳಗೆ ಗುಡುಗು ಸಹಿತ ಮಳೆ ಬರಬಹುದು. ಅದಕ್ಕೂ ಮೊದಲು ಮನೆ ತಲುಪಿ.",
    heavyRain: "ಈಗ ಭಾರೀ ಮಳೆ ಇದೆ. ಸಾಧ್ಯವಾದರೆ ಕಾಯಿರಿ. ನೀರು ನಿಂತ ರಸ್ತೆ ಮತ್ತು ಚರಂಡಿಗಳಿಂದ ದೂರವಿರಿ.",
    rain: "ಮಳೆ ಬರುತ್ತಿದೆ. ಛತ್ರಿ ತೆಗೆದುಕೊಳ್ಳಿ, ಚಾಲಕರಿಗೆ ಕಾಣುವಂತೆ ನಡೆಯಿರಿ.",
    rainSoon: "3 ಗಂಟೆಯೊಳಗೆ ಮಳೆ ಬರುವ ಸಾಧ್ಯತೆ ಇದೆ. ಛತ್ರಿ ತೆಗೆದುಕೊಳ್ಳಿ.",
    fog: "ದಟ್ಟ ಮಂಜು ಇದೆ. ಚಾಲಕರಿಗೆ ನೀವು ಕಾಣದಿರಬಹುದು, ಪಾದಚಾರಿ ಮಾರ್ಗದಲ್ಲೇ ನಡೆಯಿರಿ.",
    heat: "ತುಂಬಾ ಬಿಸಿಲು ಇದೆ. ನೀರು ಒಯ್ಯಿರಿ, ನೆರಳಿನಲ್ಲಿ ವಿಶ್ರಾಂತಿ ಪಡೆಯಿರಿ.",
    wind: "ಜೋರು ಗಾಳಿ ಇದೆ. ಮರಗಳು ಮತ್ತು ಸಡಿಲ ಫಲಕಗಳಿಂದ ದೂರವಿರಿ.",
    dark: "ಕತ್ತಲಾಗಿದೆ. ಬೆಳಕಿರುವ ರಸ್ತೆಗಳನ್ನು ಆರಿಸಿ, ಫೋನ್ ಚಾರ್ಜ್ ಇರಲಿ.",
    darkSoon: "ಒಂದು ಗಂಟೆಯೊಳಗೆ ಕತ್ತಲಾಗುತ್ತದೆ. ಮನೆಗೆ ಹೋಗುವ ದಾರಿ ಯೋಜಿಸಿ.",
    fair: "ನಡೆಯಲು ಒಳ್ಳೆಯ ಹವಾಮಾನ.",
  },
};
const words = (lang) => (lang === "kn" ? KN : EN);

/** A clock time in India: "6:01 pm", "ಸಂಜೆ 6:01". */
export function clock(ms, lang = "en") {
  const minutes = Math.floor((+ms + INDIA) / MINUTE) % 1440, h = Math.floor(minutes / 60), text = `${h % 12 || 12}:${String(minutes % 60).padStart(2, "0")}`;
  if (lang !== "kn") return `${text} ${h < 12 ? "am" : "pm"}`;
  return `${h < 4 || h >= 20 ? "ರಾತ್ರಿ" : h < 12 ? "ಬೆಳಿಗ್ಗೆ" : h < 16 ? "ಮಧ್ಯಾಹ್ನ" : "ಸಂಜೆ"} ${text}`;
}
const signed = (value) => `${value < -0.005 ? "−" : "+"}${Math.abs(value).toFixed(2)}`;
export const skyWords = (code, lang) => {
  const text = weatherWords(code);
  return lang === "kn" ? (KN.sky[text] ?? text) : text;
};

/** How much care the advice asks for: "fine", "care" or "wait". */
const WAIT = new Set(["thunder", "heavyRain"]), FINE = new Set(["fair", "dark", "darkSoon"]);
const care = (id) => (WAIT.has(id) ? "wait" : FINE.has(id) ? "fine" : "care");

function rainLine(sky, now, w, lang) {
  if (sky.rain > 0.1 || (sky.code >= 51 && sky.code < 80) || (sky.code >= 80 && sky.code !== 85 && sky.code !== 86)) return w.rainNow;
  const soon = sky.next.filter((h) => h.at > now - 10 * MINUTE && h.at - now < 3.2 * HOUR && h.chance !== null);
  if (!soon.length) return w.rainUnknown;
  const most = soon.reduce((a, b) => (b.chance > a.chance ? b : a));
  return most.chance < 20 ? w.rainNo : w.rainChance(most.chance, clock(most.at + HOUR, lang));
}
function windLine(sky, w) {
  if (sky.wind === null) return w.none;
  const speed = Math.round(sky.wind * 3.6);
  return speed < 2 ? w.windCalm : w.windIs(speed, sky.windFrom === null ? null : w.winds[Math.round(sky.windFrom / 45) % 8]);
}
/** Daylight is worked out on the device, so it is always there. */
function lightLine(now, w, lang) {
  const { altitude } = sunAt(now), { sunrise, sunset } = sunTimes(now);
  if (altitude > -0.833) {
    const left = Math.max(0, Math.round((sunset - now) / MINUTE));
    return { value: w.sunset(clock(sunset, lang)), note: w.left(Math.floor(left / 60), left % 60) };
  }
  const next = now < +sunrise ? sunrise : sunTimes(new Date(+now + 24 * HOUR)).sunrise;
  if (altitude > -6) return { value: now > +sunset ? w.dusk(clock(sunset, lang)) : w.dawn(clock(sunrise, lang)), note: "" };
  return { value: w.sunrise(clock(next, lang)), note: "" };
}

/**
 * The rows of "Right now": [{ id, label, value, note, sign?, care? }].
 * @param live what loadWeather() gave, null when there is none, or undefined while it is being asked for
 * @param allowed false when the weather is switched off
 * @param contacts { accepted, pending }, null when they could not be read, or undefined while they are being read
 * @param online whether there is a connection
 */
export function factRows({ live, allowed = true, contacts, online = true, now = Date.now() }, lang = "en") {
  const w = words(lang), sky = live?.sky ?? null, tide = live?.tide ?? null, missing = !allowed ? w.off : live === undefined ? w.waiting : w.none;
  const row = (id, value, note = "", more = {}) => ({ id, label: w[id], value, note, ...more });
  const light = lightLine(now, w, lang);
  return [
    row("weather", sky ? `${Math.round(sky.temperature)} °C, ${lang === "kn" ? skyWords(sky.code, lang) : skyWords(sky.code, lang).toLowerCase()}` : missing, sky ? [sky.feels !== null && Math.abs(sky.feels - sky.temperature) >= 1.5 && w.feels(Math.round(sky.feels)), sky.humidity !== null && w.wet(Math.round(sky.humidity))].filter(Boolean).join(". ") : "", { sign: sky ? weatherSign(sky.code, sky.day) : null }),
    row("rain", sky ? rainLine(sky, now, w, lang) : missing),
    row("wind", sky ? windLine(sky, w) : missing),
    row("light", light.value, light.note),
    row("sea", tide ? w.level(signed(tide.now), tide.rising ? w.up : w.down) : missing, tide ? [tide.turn && w[tide.turn.kind](clock(tide.turn.at, lang)), w.seaNote].filter(Boolean).join(". ") : ""),
    row("contacts", contacts ? (contacts.accepted + contacts.pending ? w.accepted(contacts.accepted, contacts.pending) : w.noContacts) : contacts === undefined ? w.waiting : w.none),
    row("connection", online ? w.online : w.offline, online ? "" : w.offlineNote),
  ];
}

/** Advice for a walk: { care: "fine" | "care" | "wait" | null, lines: [text] }. Null when there is no weather. */
export function walkingAdvice(live, now = Date.now(), lang = "en") {
  const ids = weatherAdvice(live?.sky ?? null, now), order = ["fine", "care", "wait"];
  const { altitude } = sunAt(now);
  if (!ids.length) return { care: null, lines: altitude < -0.833 ? [words(lang).advice.dark] : [] };
  return { care: ids.map(care).reduce((a, b) => (order.indexOf(b) > order.indexOf(a) ? b : a), "fine"), lines: ids.map((id) => words(lang).advice[id]) };
}

/** When the reading was taken: "Updated 6:15 am", or that nothing newer came. */
export const readingAge = (live, lang = "en") => (live?.sky ? words(lang)[live.stale ? "stale" : "updated"](clock(live.sky.at, lang)) : "");

/** What the companion may be asked about. */
export const TOPICS = Object.freeze(["weather", "sea", "light", "now"]);

/** An answer in whole sentences, only from the readings. `topic` is one of TOPICS. */
export function answer(topic, { live = null, allowed = true, contacts = null, online = true, alerts = 0, now = Date.now() } = {}, lang = "en") {
  const w = words(lang), sky = live?.sky ?? null, tide = live?.tide ?? null;
  const weather = () => (sky
    ? [w.sayWeather(Math.round(sky.temperature), skyWords(sky.code, lang)), w.sayRain(rainLine(sky, now, w, lang)), ...walkingAdvice(live, now, lang).lines.slice(0, 2), live.stale && w.sayOld(clock(sky.at, lang))]
    : [allowed ? w.noneSaid : w.offSaid]);
  const light = () => {
    const { value, note } = lightLine(now, w, lang);
    return [`${value}${note ? `, ${note}` : ""}.`];
  };
  const parts = {
    weather,
    light,
    sea: () => (tide ? [w.saySea(Math.abs(tide.now).toFixed(2), tide.now >= 0, tide.rising ? w.up : w.down), tide.turn && `${w[tide.turn.kind](clock(tide.turn.at, lang))}.`, w.saySeaNote] : [allowed ? w.seaNone : w.offSaid]),
    now: () => [
      !online && `${w.offline}. ${w.offlineNote}`,
      alerts > 0 && (lang === "kn" ? `${alerts} ಸಹಾಯ ವಿನಂತಿ ಕಾಯುತ್ತಿದೆ. ಸಂಪರ್ಕಗಳ ಪುಟ ತೆರೆಯಿರಿ.` : `${alerts === 1 ? "One help request is" : `${alerts} help requests are`} waiting. Open Contacts.`),
      ...weather(),
      ...light(),
      contacts && `${w.contacts}: ${contacts.accepted + contacts.pending ? w.accepted(contacts.accepted, contacts.pending) : w.noContacts}.`,
    ],
  }[topic];
  return parts ? parts().filter(Boolean).join(" ") : "";
}
