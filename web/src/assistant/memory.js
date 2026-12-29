/**
 * What the companion keeps, and for how long.
 *
 * `Conversation`: this visit only (sessionStorage), so that "take me there" works on the next page. Nothing that is
 * said during a help request is put in it.
 * `Remembered`: lasting things, one by one, only after "remember this". On this device, for this account; Settings
 * shows each one and can change or delete it.
 */

const TALK = "vigiliaTalk2", OLD = "vigiliaTalk", KEEP = "vigiliaRemembered";
const LINES = 40, MOST = 20, LONG = 120;

const box = (name) => {
  try {
    return globalThis[name] ?? null;
  } catch {
    return null; // storage blocked
  }
};
const read = (storage, key) => {
  try {
    return JSON.parse(storage?.getItem(key) ?? "null");
  } catch {
    return null;
  }
};
const write = (storage, key, value) => {
  try {
    storage?.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked or full: this page only */
  }
};

export class Conversation {
  constructor(storage = box("sessionStorage")) {
    this.storage = storage;
    try {
      storage?.removeItem(OLD); // it could hold messages of a part that no longer exists
    } catch {
      /* storage blocked */
    }
    const kept = read(storage, TALK);
    /** lines: what the transcript shows · found: { kind, places, at } · pending: steps for the next page · said: { id: time } */
    this.now = { lines: [], found: null, options: null, pending: null, held: false, greeted: false, handsfree: false, told: {}, replies: 0, ...(kept && typeof kept === "object" ? kept : {}) };
    this.private = false;
  }

  save() {
    write(this.storage, TALK, this.now);
  }

  set(change) {
    Object.assign(this.now, change);
    this.save();
  }

  add(line) {
    if (this.private) return;
    this.now.lines.push(line);
    this.now.lines = this.now.lines.slice(-LINES);
    this.save();
  }

  /** The last turns for the language model. */
  turns(count = 14) {
    return this.now.lines.slice(-count - 1).map(({ who, text }) => ({ role: who === "me" ? "user" : "assistant", content: text.join(" ").slice(0, 240) }));
  }

  /** The place that "it" and "there" mean. */
  get place() {
    const { found } = this.now;
    return found?.places[found.at] ?? null;
  }

  clear() {
    this.now = { ...this.now, lines: [], found: null, options: null, pending: null, held: false };
    this.save();
  }

  static forget(storage = box("sessionStorage")) {
    try {
      storage?.removeItem(TALK);
    } catch {
      /* storage blocked */
    }
  }
}

const clean = (text) => String(text).replace(/[\u0000-\u001f<>{}[\]`]/g, " ").replace(/\s+/g, " ").trim();
const LABELS = "home|house|college|school|office|work|hostel|pg|usual destination|usual place|gym";
const key = (label) => ({ house: "home", work: "office" })[label] ?? label;

/** What "remember …" asks to keep: { do: "keep", item } | { do: "last" } | { do: "list" } | null. */
export function memoryIn(sentence) {
  const said = clean(sentence).replaceAll("’", "'").replace(/[.!]+$/, "");
  if (/^what (?:all )?(?:do|did|have) you (?:all )?(?:remember|remembered|know about me)\b|^what (?:is|'s) in your memory\b/i.test(said)) return { do: "list" };
  if (/^(?:please )?(?:remember|keep) (?:this|that|it)(?: please)?$/i.test(said)) return { do: "last" };
  const m = said.match(/^(?:please )?(?:remember|keep in mind|don't forget|do not forget|note(?: down)?)(?: this| that)?[ ,:-]+(.+)$/i) ?? said.match(/^(.+?)[,.] (?:please )?remember (?:this|that)(?: please)?$/i);
  return m ? { do: "keep", item: itemFrom(m[1]) } : null;
}

/** One thing to keep from plain words: a name to use, a place, or a note. */
export function itemFrom(words) {
  const said = clean(words).replaceAll("’", "'").replace(/^that\s+/i, "");
  let m = said.match(/^(?:to )?(?:call me|my name is|i am called|i'm called)\s+([\p{L}\p{M}][\p{L}\p{M} .'-]{0,29})$/iu);
  if (m) return { kind: "name", label: "name", value: m[1].trim() };
  m = said.match(new RegExp(`^my (${LABELS})(?: address)? is (?:at |in |near |on |called )?(?:the )?(.{2,60})$`, "i"));
  if (m) return { kind: "place", label: key(m[1].toLowerCase()), value: m[2].trim() };
  m = said.match(/^i (?:live|stay) (?:at|in|near) (?:the )?(.{2,60})$/i);
  if (m) return { kind: "place", label: "home", value: m[1].trim() };
  return { kind: "note", label: "note", value: said.slice(0, LONG) };
}

export class Remembered {
  constructor(uid, storage = box("localStorage")) {
    this.storage = storage;
    this.key = `${KEEP}:${uid}`;
  }

  list() {
    const kept = read(this.storage, this.key);
    return Array.isArray(kept) ? kept.filter((i) => typeof i?.value === "string" && typeof i.id === "string") : [];
  }

  /** Keep one thing. A second name or home replaces the first. Returns it, or null when there is no room. */
  add({ kind, label, value }) {
    const list = this.list().filter((i) => kind === "note" || i.label !== label);
    if (list.length >= MOST || !clean(value)) return null;
    const item = { id: `m${Date.now().toString(36)}${list.length}`, kind, label, value: clean(value).slice(0, LONG), at: Date.now() };
    write(this.storage, this.key, [...list, item]);
    return this.list().some((i) => i.id === item.id) ? item : null;
  }

  change(id, value) {
    const words = clean(value).slice(0, LONG);
    if (!words) return this.remove(id);
    write(this.storage, this.key, this.list().map((i) => (i.id === id ? { ...i, value: words } : i)));
  }

  remove(id) {
    write(this.storage, this.key, this.list().filter((i) => i.id !== id));
  }

  get name() {
    return this.list().find((i) => i.kind === "name")?.value ?? null;
  }

  /** The place somebody calls "home", "college" and so on, as they said it. */
  place(label) {
    const asked = key(label.toLowerCase().trim());
    return this.list().find((i) => i.kind === "place" && i.label === asked)?.value ?? null;
  }
}
/** The words that stand for a place somebody told. */
export const isLabel = (words) => new RegExp(`^(?:${LABELS})$`, "i").test(words.trim());
