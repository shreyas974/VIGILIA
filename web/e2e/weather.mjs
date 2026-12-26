// Stands in for Open-Meteo in the browser tests: known answers for the hour the page believes it is.
// weather: readings to change, or null when the service cannot be reached.

export function weatherService(weather = {}, hour = null) {
  const INDIA = 198e5, DAY = 864e5, stamp = (ms) => new Date(ms + INDIA).toISOString().slice(0, 16);
  const service = {
    asked: 0,
    async answer(route) {
      service.asked += 1;
      if (weather === null) return route.abort();
      const real = Date.now(), now = hour === null ? real : real + hour * 36e5 - ((real + INDIA) % DAY);
      const midnight = Math.floor((now + INDIA) / DAY) * DAY - INDIA, hour0 = midnight + Math.floor((now - midnight) / 36e5) * 36e5;
      if (/marine/.test(route.request().url())) {
        return route.fulfill({ json: { hourly: { time: [...Array(48)].map((_, i) => stamp(midnight + i * 36e5)), sea_level_height_msl: [...Array(48)].map((_, i) => +(0.55 * Math.sin((i / 12.4) * 2 * Math.PI)).toFixed(3)) }, current: { wave_height: 0.6 } } });
      }
      const current = { time: stamp(now - 6e5), temperature_2m: 24.3, apparent_temperature: 25.9, relative_humidity_2m: 68, precipitation: 0, weather_code: 1, cloud_cover: 25, wind_speed_10m: 3.1, wind_direction_10m: 95, visibility: 20000, is_day: now > midnight + 6.65 * 36e5 && now < midnight + 18.02 * 36e5 ? 1 : 0, ...weather };
      return route.fulfill({ json: {
        current,
        hourly: { time: [...Array(7)].map((_, i) => stamp(hour0 + i * 36e5)), precipitation_probability: [...Array(7)].map((_, i) => 10 + i * 3), precipitation: Array(7).fill(0), weather_code: Array(7).fill(current.weather_code), temperature_2m: Array(7).fill(24) },
        daily: { sunrise: [stamp(midnight + 6.65 * 36e5), stamp(midnight + 30.65 * 36e5)], sunset: [stamp(midnight + 18.02 * 36e5), stamp(midnight + 42.02 * 36e5)] },
      } });
    },
  };
  return service;
}
