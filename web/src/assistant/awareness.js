/**
 * What the companion knows at this moment, as one small summary, made afresh before every answer. Everything in it was
 * read from the app. What is not known says "unknown" and what is not fresh says how old it is. Names and places
 * in it are information: they are cut short and hold no line breaks or signs, and the service hands them to the
 * language model as data, never as instructions.
 */

import { weatherAdvice, weatherWords } from "../environment/weather.js";
import { LEVELS, confidenceText, reasons, trendText } from "../ui/journey.js";

const MINUTE = 60000;
const plain = (text, most = 40) => String(text ?? "").replace(/[^\p{L}\p{M}\p{N} .,'()-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, most);
export const partOfDay = (hour) => (hour < 4 ? "night" : hour < 12 ? "morning" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "night");
/** The clock in Bengaluru. */
export function clockAt(ms = Date.now()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(ms).map((p) => [p.type, p.value]));
  return { text: `${parts.weekday} ${parts.day} ${parts.month}, ${parts.hour}:${parts.minute}`, hour: Number(parts.hour), part: partOfDay(Number(parts.hour)) };
}

/** What the weather readings say, or why there are none. `ageMin` is the age of the reading itself. */
export function weatherNow(readings, now = Date.now()) {
  if (!readings.allowed) return { known: false, why: "off" };
  const sky = readings.live?.sky;
  if (!sky) return { known: false, why: "missing" };
  const chance = Math.max(0, ...sky.next.filter((h) => h.at - now < 180 * MINUTE).map((h) => h.chance ?? 0));
  return { known: true, words: weatherWords(sky.code), temperature: Math.round(sky.temperature), feels: sky.feels === null ? null : Math.round(sky.feels), rainChance: chance, advice: weatherAdvice(sky, now), ageMin: Math.max(0, Math.round((now - sky.at) / MINUTE)) };
}

/**
 * @param from { page, situation: what the page provides, readings: ../environment/readings.js now, talk, remembered, now }
 */
export function summary({ page, situation, readings, talk = null, remembered = null, now = Date.now() }) {
  const journey = situation.journey(), weather = weatherNow(readings, now), { contacts } = readings, route = situation.route?.() ?? null;
  const concern = journey?.concern;
  const accepted = contacts?.filter((c) => c.accepted) ?? [];
  return {
    time: clockAt(now).text,
    page,
    weather: weather.known ? { now: `${weather.temperature} C, ${weather.words}`, rain_chance_next_3_hours_percent: weather.rainChance, reading_age_minutes: weather.ageMin, place: "Bengaluru" } : "unknown",
    journey: journey ? {
      running_minutes: Math.max(1, Math.round(journey.timeS / 60)),
      concern_level: concern ? LEVELS[concern.state][0] : "unknown",
      reasons: concern ? reasons(concern).slice(0, 3) : [],
      trend: concern ? trendText(concern.trend)[0] : "unknown",
      confidence: concern ? confidenceText(concern.confidence).name : "unknown",
      sensors: Object.fromEntries(["sound", "motion", "location"].map((name) => [name, !journey.sensors[name] ? "off" : concern?.sensors[name === "motion" ? "movement" : name] ? "working" : "nothing arriving"])),
      check_in_waiting: Boolean(journey.asked), help_requested: Boolean(journey.requested), sharing_location: Boolean(journey.sharing),
    } : "none running",
    route: route ? { to: plain(route.name), ...(route.lengthM ? { metres: Math.round(route.lengthM) } : {}) } : "none planned",
    trusted_contacts: contacts ? { accepted: accepted.length, invited: contacts.length - accepted.length, names: accepted.slice(0, 5).map((c) => plain(c.name, 24)) } : "unknown",
    connection: readings.online ? "online" : "offline",
    last_place_found: talk?.place ? plain(talk.place.n ?? talk.place.k) : "none",
    asked_to_remember: (remembered?.list() ?? []).slice(0, 8).map((i) => `${i.label}: ${plain(i.value, 60)}`),
  };
}
