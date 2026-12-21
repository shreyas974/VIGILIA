/**
 * Timing and structured logs for backend operations and assistant calls, kept on the device.
 *
 * Every timed call leaves a `vigilia:<name>` entry in the browser's performance timeline (visible
 * in DevTools > Performance, or `performance.getEntriesByType("measure")`). With
 * `localStorage.vigiliaDebug = "1"` each one is also written to the console as one JSON line:
 * `{"t": "...", "event": "backend.saveSession", "ms": 182, "ok": true}`. Nothing is sent anywhere,
 * and no personal data is logged: names of operations, durations and error codes only.
 */

const debug = (() => {
  try {
    return localStorage.getItem("vigiliaDebug") === "1";
  } catch {
    return false; // storage blocked: logging stays off
  }
})();

/** One structured log line (only with debugging switched on). */
export function log(event, fields = {}) {
  if (debug) console.debug(JSON.stringify({ t: new Date().toISOString(), event, ...fields }));
}

/** Run `work` and record how long it took and whether it failed. */
export async function timed(event, work, fields = {}) {
  const start = performance.now();
  try {
    const result = await work();
    log(event, { ...fields, ms: Math.round(performance.now() - start), ok: true });
    return result;
  } catch (error) {
    log(event, { ...fields, ms: Math.round(performance.now() - start), ok: false, code: error?.code ?? error?.name ?? "error" });
    throw error;
  } finally {
    try {
      performance.measure(`vigilia:${event}`, { start, end: performance.now() });
    } catch {
      /* older browsers without measure options */
    }
  }
}
