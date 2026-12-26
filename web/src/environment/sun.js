/**
 * Where the sun and the moon stand over Bengaluru, worked out on the device from its clock. Low-precision
 * formulas (Astronomical Almanac): good to about a third of a degree, which is a minute or two at sunset.
 * Nothing here needs the network or the person's position.
 */

const RAD = Math.PI / 180;
export const CITY = Object.freeze({ name: "Bengaluru", lat: 12.97, lon: 77.59 });

const wrap = (degrees) => ((degrees % 360) + 360) % 360;
/** Days since 1 January 2000, 12:00 UTC. */
const daysSince2000 = (date) => +date / 86400000 - 10957.5;

function horizontal(ra, dec, days, { lat, lon }) {
  const hour = wrap((18.697374558 + 24.06570982441908 * days) * 15 + lon) * RAD - ra;
  const phi = lat * RAD;
  const altitude = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(hour));
  const azimuth = Math.atan2(Math.sin(hour), Math.cos(hour) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  return { altitude: altitude / RAD, azimuth: wrap(azimuth / RAD + 180) };
}

function sunLongitude(days) {
  const g = (357.529 + 0.98560028 * days) * RAD;
  return 280.459 + 0.98564736 * days + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g);
}

/** Altitude above the horizon and compass direction of the sun, in degrees. */
export function sunAt(date, place = CITY) {
  const days = daysSince2000(date);
  const longitude = sunLongitude(days) * RAD;
  const tilt = 23.439 * RAD;
  return horizontal(Math.atan2(Math.cos(tilt) * Math.sin(longitude), Math.cos(longitude)), Math.asin(Math.sin(tilt) * Math.sin(longitude)), days, place);
}

/** The same for the moon, with the lit part (0 new, 1 full) and whether it is growing. */
export function moonAt(date, place = CITY) {
  const days = daysSince2000(date);
  const tilt = 23.439 * RAD;
  const anomaly = (134.963 + 13.064993 * days) * RAD;
  const longitude = 218.316 + 13.176396 * days + 6.289 * Math.sin(anomaly);
  const latitude = 5.128 * Math.sin((93.272 + 13.22935 * days) * RAD) * RAD;
  const l = longitude * RAD;
  const ra = Math.atan2(Math.sin(l) * Math.cos(tilt) - Math.tan(latitude) * Math.sin(tilt), Math.cos(l));
  const dec = Math.asin(Math.sin(latitude) * Math.cos(tilt) + Math.cos(latitude) * Math.sin(tilt) * Math.sin(l));
  const ahead = wrap(longitude - sunLongitude(days));
  return { ...horizontal(ra, dec, days, place), lit: (1 - Math.cos(ahead * RAD)) / 2, growing: ahead < 180 };
}

/** Which of the three pictures of the harbour fits: "day", "gold" (low sun and dusk) or "night". */
export const skyPhase = (altitude) => (altitude > 9 ? "day" : altitude > -5 ? "gold" : "night");

/** Sunrise and sunset of the day that `date` falls on in India, as Dates. */
export function sunTimes(date, place = CITY) {
  const day = 86400000, india = 19800000; // UTC+5:30
  const midnight = Math.floor((+date + india) / day) * day - india;
  const height = (ms) => sunAt(ms, place).altitude + 0.833; // refraction and the size of the sun
  const cross = (from, to) => {
    let a = from, b = to;
    const rising = height(b) > height(a);
    for (let i = 0; i < 24; i += 1) {
      const middle = (a + b) / 2;
      if (height(middle) > 0 === rising) b = middle;
      else a = middle;
    }
    return new Date(Math.round((a + b) / 2));
  };
  return { sunrise: cross(midnight + day * 0.1, midnight + day * 0.5), sunset: cross(midnight + day * 0.5, midnight + day * 0.9) };
}

/** `date`'s day in India at a clock time there, for example at(now, 21) for nine in the evening. */
export function at(date, hour) {
  const day = 86400000, india = 19800000;
  return new Date(Math.floor((+date + india) / day) * day - india + hour * 3600000);
}
