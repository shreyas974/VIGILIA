// One optional local listening turn on public entry and signed-in Home. This preference is
// scoped to the browser tab. We never request microphone access automatically.
const KEY = "vigiliaVoiceOnOpen";
export function voiceOnOpen(env = globalThis) {
  try { return env.sessionStorage.getItem(KEY) === "yes"; } catch { return false; }
}
export function setVoiceOnOpen(on, env = globalThis) {
  try {
    if (on) env.sessionStorage.setItem(KEY,"yes");
    else env.sessionStorage.removeItem(KEY);
  } catch { /* private storage may be unavailable */ }
  return voiceOnOpen(env);
}
export function makeVoiceStartup({ env = globalThis, visible = () => !document.hidden, allowed = () => true, start }) {
  let attempted = false, ticket = 0;
  return {
    cancel() { attempted = true; ticket++; },
    async start() {
      if (attempted || !voiceOnOpen(env) || !visible() || !allowed()) return false;
      attempted = true;
      const own = ++ticket;
      try {
        const permission = await env.navigator?.permissions?.query?.({ name:"microphone" });
        if (permission?.state !== "granted" || ticket !== own || !voiceOnOpen(env) || !visible() || !allowed()) return false;
        return await start();
      } catch { return false; }
    },
  };
}
