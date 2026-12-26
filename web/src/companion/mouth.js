/**
 * What is being said aloud right now, for whoever has a mouth to move: the voice puts it here, the companion in
 * the street takes it from here. Only the shapes of the lips and their timing, never what was heard.
 */
const listeners = new Set();
let said = null;
export const mouth = {
  /** { timeline, at(), loud() or null } of visemes.js, or null while nobody speaks */
  get now() {
    return said;
  },
  set(next) {
    if (next === said) return;
    said = next;
    for (const listener of listeners) listener(said);
  },
  on(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
