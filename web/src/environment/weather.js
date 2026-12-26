/**
 * The weather in Bengaluru and the sea level off Mangaluru, from Open-Meteo (free, no key, CC BY 4.0).
 *
 * Privacy: the two addresses below are always the same. They name the city, never the person's position,
 * and nothing about the person is sent. Open-Meteo sees the device's internet address, as every website
 * does. Signed-in pages ask by default; Settings → Privacy has a switch. The public page asks only after
 * a tap.
 *
 * Honesty: every number is checked before it is used. What is missing, impossible or old is null, and the
 * pages then say so. The sea level is a model value for scenery, not for boats, and never affects a walk.
 */

const SKY = "https://api.open-meteo.com/v1/forecast?latitude=12.97&longitude=77.59&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,visibility,is_day&hourly=precipitation_probability,precipitation,weather_code,temperature_2m&daily=sunrise,sunset&wind_speed_unit=ms&timezone=Asia%2FKolkata&forecast_days=2&forecast_hours=7";
const SEA = "https://marine-api.open-meteo.com/v1/marine?latitude=12.85&longitude=74.75&hourly=sea_level_height_msl&current=wave_height,sea_level_height_msl&timezone=Asia%2FKolkata&forecast_days=2";
export const SOURCE = Object.freeze({ name: "Open-Meteo", url: "https://open-meteo.com/", licence: "CC BY 4.0", licenceUrl: "https://open-meteo.com/en/licence" });
const KEPT = "vigiliaWeatherNow", SWITCH = "vigiliaWeather";
const MINUTE = 60000;
/** Ask again after this long. */
const FRESH = 15 * MINUTE;
/** Past this age a reading is no longer today's weather and is not shown. */
export const TOO_OLD = 3 * 60 * MINUTE;

const number = (value, low, high) => (typeof value === "number" && Number.isFinite(value) && value >= low && value <= high ? value : null);
/** Open-Meteo writes local time without a zone. */
const time = (value) => {
  const ms = typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) ? Date.parse(`${value}:00+05:30`) : NaN;
  return Number.isFinite(ms) ? ms : null;
};

/** WMO weather codes in plain words (the pages translate them). */
const WORDS = [
  [[0], "Clear"], [[1], "Mostly clear"], [[2], "Partly cloudy"], [[3], "Cloudy"], [[45, 48], "Fog"], [[51, 53, 55, 56, 57], "Drizzle"],
  [[61, 80], "Light rain"], [[63, 66, 81], "Rain"], [[65, 67, 82], "Heavy rain"], [[71, 73, 75, 77, 85, 86], "Snow"], [[95, 96, 99], "Thunderstorm"],
];
export const weatherWords = (code) => WORDS.find(([codes]) => codes.includes(code))?.[1] ?? null;
/** Which modelled weather object fits: sun, moon, cloud, drop, bolt or mist. */
export const weatherSign = (code, day = true) => (code >= 95 ? "Bolt" : code >= 51 ? "Drop" : code >= 45 ? "Mist" : code === 3 ? "Cloud" : day ? "Sun" : "Moon");

/** The part of the answer the app uses, checked. Null when the main numbers are not there. */
export function readSky(json) {
  const c = json?.current;
  const at = time(c?.time), temperature = number(c?.temperature_2m, -5, 55), code = number(c?.weather_code, 0, 99);
  if (at === null || temperature === null || code === null || weatherWords(code) === null) return null;
  const hours = json.hourly ?? {};
  const next = (Array.isArray(hours.time) ? hours.time : []).map((value, i) => ({
    at: time(value), chance: number(hours.precipitation_probability?.[i], 0, 100), rain: number(hours.precipitation?.[i], 0, 200), code: number(hours.weather_code?.[i], 0, 99), temperature: number(hours.temperature_2m?.[i], -5, 55),
  })).filter((h) => h.at !== null && h.at > at && h.code !== null).slice(0, 6);
  const sunsets = (json.daily?.sunset ?? []).map(time).filter(Boolean), sunrises = (json.daily?.sunrise ?? []).map(time).filter(Boolean);
  return {
    at, temperature, code,
    feels: number(c.apparent_temperature, -10, 65), humidity: number(c.relative_humidity_2m, 0, 100), rain: number(c.precipitation, 0, 200) ?? 0,
    cloud: (number(c.cloud_cover, 0, 100) ?? 30) / 100, wind: number(c.wind_speed_10m, 0, 90), windFrom: number(c.wind_direction_10m, 0, 360),
    visibility: number(c.visibility, 0, 200000) === null ? null : c.visibility / 1000, day: c.is_day === 1,
    next, sunset: sunsets.find((s) => s > at) ?? null, sunrise: sunrises.find((s) => s > at) ?? null,
  };
}

/** The water at one moment, whether it is rising, and the next turn. Null when the series has holes. */
export function readTide(json, now) {
  const times = (json?.hourly?.time ?? []).map(time), levels = json?.hourly?.sea_level_height_msl ?? [];
  const points = times.map((at, i) => ({ at, level: number(levels[i], -5, 5) }));
  const i = points.findIndex((p, k) => p.at !== null && points[k + 1]?.at > now && p.at <= now);
  if (i < 0 || points.slice(i, i + 9).some((p) => p.at === null || p.level === null)) return null;
  const a = points[i], b = points[i + 1], share = (now - a.at) / (b.at - a.at);
  const rising = b.level >= a.level;
  let turn = null;
  for (let k = i + 1; k < points.length - 1; k += 1) {
    const [before, here, after] = [points[k - 1].level, points[k].level, points[k + 1].level];
    if (before === null || here === null || after === null) break;
    if ((here >= before && here > after) || (here <= before && here < after)) {
      // the top of the curve through the three hours
      const bend = before - 2 * here + after, off = bend ? (0.5 * (before - after)) / bend : 0;
      turn = { kind: here > after ? "high" : "low", at: points[k].at + off * 60 * MINUTE, level: here - 0.25 * (before - after) * off };
      break;
    }
  }
  return { now: a.level + (b.level - a.level) * share, rising, turn, wave: number(json.current?.wave_height, 0, 20), place: "Mangaluru", at: now };
}

const store = () => {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
};

/** Whether signed-in pages may ask for the weather. On unless switched off in Settings. */
export function weatherAllowed() {
  try {
    return localStorage.getItem(SWITCH) !== "off";
  } catch {
    return true;
  }
}
export function allowWeather(on) {
  try {
    localStorage.setItem(SWITCH, on ? "on" : "off");
    if (!on) store()?.removeItem(KEPT);
  } catch {
    /* storage blocked: asks again on the next page */
  }
  globalThis.dispatchEvent?.(new CustomEvent("vigilia:weather", { detail: on }));
}

const good = (kept, now) => kept && typeof kept.got === "number" && kept.sky && now - kept.sky.at < TOO_OLD;

/**
 * { got, sky, tide } or null when there is nothing trustworthy to show. A failed request falls back to
 * the last good answer while that is less than three hours old; `stale` is then true.
 */
export async function loadWeather({ request = (url, options) => fetch(url, options), now = Date.now(), wait = 8000 } = {}) {
  let kept = null;
  try {
    kept = JSON.parse(store()?.getItem(KEPT) ?? "null");
  } catch {
    /* unreadable: ask again */
  }
  if (good(kept, now) && now - kept.got < FRESH && now >= kept.got) return { ...kept, stale: false };
  const ask = async (url) => {
    const response = await request(url, { signal: AbortSignal.timeout(wait), credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
    if (!response.ok) throw new Error(`weather: ${response.status}`);
    return response.json();
  };
  const [sky, sea] = await Promise.allSettled([ask(SKY), ask(SEA)]);
  const checked = sky.status === "fulfilled" ? readSky(sky.value) : null;
  if (!checked || now - checked.at > TOO_OLD) return good(kept, now) ? { ...kept, stale: true } : null;
  const next = { got: now, sky: checked, tide: sea.status === "fulfilled" ? readTide(sea.value, now) : null };
  try {
    store()?.setItem(KEPT, JSON.stringify(next));
  } catch {
    /* storage blocked: asks again on the next page */
  }
  return { ...next, stale: false };
}

/**
 * Plain advice that follows from the readings, most important first. Ids; the pages hold the words.
 * These are weather notes, not a forecast of danger: VIGILIA has none for Bengaluru.
 */
export function weatherAdvice(sky, now = Date.now()) {
  if (!sky) return [];
  const soon = sky.next.filter((h) => h.at - now < 3 * 60 * MINUTE);
  const list = [];
  if (sky.code >= 95) list.push("thunder");
  else if (soon.some((h) => h.code >= 95)) list.push("thunderSoon");
  if (sky.rain >= 4 || [65, 67, 82].includes(sky.code)) list.push("heavyRain");
  else if (sky.rain > 0.1 || (sky.code >= 51 && sky.code < 95)) list.push("rain");
  else if (soon.some((h) => (h.chance ?? 0) >= 50)) list.push("rainSoon");
  if (sky.visibility !== null && sky.visibility < 1) list.push("fog");
  if (sky.feels !== null && sky.feels >= 38) list.push("heat");
  if (sky.wind !== null && sky.wind >= 10) list.push("wind");
  if (!sky.day) list.push("dark");
  else if (sky.sunset && sky.sunset - now > 0 && sky.sunset - now < 60 * MINUTE) list.push("darkSoon");
  return list.length ? list : ["fair"];
}
