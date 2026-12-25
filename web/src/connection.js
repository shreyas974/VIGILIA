/**
 * Whether VIGILIA's backend can be reached right now, in one place, so every page can say so.
 *
 * Firestore keeps working offline: a list simply comes back empty and a write waits. Pages that
 * read "empty" as "none" then tell people something false ("No contacts yet"). `connection` holds
 * what is really known:
 *
 * - "unknown": nothing heard from the server yet (just opened, or the signal just came back);
 * - "online": the server answered;
 * - "offline": the browser has no network, or the server did not answer.
 *
 * The browser's own word is only a hint. `navigator.onLine` is true behind a dead router and false
 * on a laptop running the demo without Wi-Fi, so an answer from the server always wins.
 *
 * No Firebase and no DOM here: ./firebase.js reports to it, the pages listen.
 */

export class Connection {
  #state = "unknown";
  #listeners = new Set();

  get state() {
    return this.#state;
  }

  #set(next) {
    if (next === this.#state) return;
    this.#state = next;
    for (const listener of [...this.#listeners]) listener(next);
  }

  /** The browser says it has a network (true) or none (false). */
  browser(onLine) {
    if (!onLine) this.#set("offline");
    else if (this.#state === "offline") this.#set("unknown"); // a network again: the server is not proven yet
  }

  /** The server answered (true) or could not be reached (false). */
  server(ok) {
    this.#set(ok ? "online" : "offline");
  }

  /** Call `listener(state)` on every change; returns a function that stops it. */
  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Resolves the next time the server is reached (a change to "online", not the present state). */
  nextOnline() {
    return new Promise((resolve) => {
      const stop = this.subscribe((state) => {
        if (state !== "online") return;
        stop();
        resolve();
      });
    });
  }
}

export const connection = new Connection();

/** Follow the browser's own online and offline events. */
export function watchBrowser(target = globalThis, watched = connection) {
  target.addEventListener("offline", () => watched.browser(false));
  target.addEventListener("online", () => watched.browser(true));
  if (target.navigator?.onLine === false) watched.browser(false);
}

/**
 * What a Firestore snapshot says about the connection, for the one listener that always runs.
 * `synced` is whether this listener had been in step with the server before. Returns true
 * (reached), false (lost) or null (says nothing: documents shown from memory while still loading).
 */
export function heartbeat(metadata, empty, synced) {
  if (!metadata.fromCache) return metadata.hasPendingWrites ? null : true;
  return synced || empty ? false : null;
}

/** Whether a snapshot really tells what the server has. An empty one from memory means "not known". */
export const isKnown = (metadata, empty) => !(metadata.fromCache && empty);

/**
 * Read something, and if the server cannot be reached, call `onFail` once and read again when it
 * answers. Resolves with the answer, however long that takes; a page draws it when it comes.
 */
export async function readWhenReachable(read, onFail = () => {}, watched = connection) {
  for (let told = false; ; told = true) {
    try {
      return await read();
    } catch (error) {
      if (!told) onFail(error);
      await watched.nextOnline();
    }
  }
}

/** Run `ask` again until something answers: after 5 s, then 10, 20 and every 30 s while offline. */
export function askAgain(ask, watched = connection, { wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let running = false;
  return watched.subscribe(async (state) => {
    if (state !== "offline" || running) return;
    running = true;
    for (let ms = 5000; watched.state === "offline"; ms = Math.min(ms * 2, 30_000)) {
      await wait(ms);
      if (watched.state === "offline") await ask().catch(() => {});
    }
    running = false;
  });
}

const BLINK_MS = 1000; // a gap this short is not worth a warning
const SLOW_MS = 4000;
const BACK_MS = 3000;

/** When a page says something about the connection: `show("offline" | "connecting" | "back" | null)`. */
export class BannerClock {
  constructor(show, { setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id) } = {}) {
    Object.assign(this, { show, setTimer, clearTimer, shown: null, timer: null });
  }

  put(what) {
    this.shown = what;
    this.show(what);
  }

  change(state) {
    this.clearTimer(this.timer);
    const later = (ms, what) => (this.timer = this.setTimer(() => this.put(what), ms));
    if (state === "offline") {
      if (this.shown !== "offline") later(BLINK_MS, "offline");
    } else if (state === "unknown") {
      if (this.shown) this.put("connecting");
      else later(SLOW_MS, "connecting");
    } else if (this.shown) {
      this.put("back");
      later(BACK_MS, null);
    }
  }
}
