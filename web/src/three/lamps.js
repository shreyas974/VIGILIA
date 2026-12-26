/** The five street lamps as the five steps: up to `goal` they are lit, or all of them when it is −1. */
export function createLamps(light) {
  const lamps = [1, 1, 1, 1, 1];
  let power = 1;
  return {
    /** Call before each picture; true while one of them changes. */
    update(goal, { dt, step }) {
      const soft = dt ? 1 - Math.exp(-step * 7) : 1;
      let changed = false;
      for (let i = 0; i < 5; i += 1) {
        const next = goal < 0 || i <= goal ? 1 : 0.05;
        if (Math.abs(next - lamps[i]) < 0.004) continue;
        lamps[i] += (next - lamps[i]) * soft;
        changed = true;
      }
      const always = goal >= 0 || lamps.some((v) => v < 0.99); // also by day, when the lamps of a street are out
      if (changed || always !== power) light.lamps(lamps, always);
      power = always;
      return changed;
    },
  };
}
