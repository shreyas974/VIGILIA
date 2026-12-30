/**
 * Talk and Dictate, two modes of the same talk button (./panel.js).
 *
 * - Talk: the sentence goes to the companion, which may answer.
 * - Dictate: the sentence is only written down. The person reads it, may edit it, may ask for a tidy copy (checked by
 *   voice/dictation.py, which keeps the raw words whenever a word, number or "not" would change), and may put it in the
 *   text box. Dictated text never runs a command: even "Put in the text box" only fills the box; sending stays a press.
 * - A cancelled or replaced recording changes nothing: its late answers are ignored.
 * The names list and the speech language are kept on this device only.
 */

const NAMES_KEY = "vigiliaVoiceNames";
export const STARTING_NAMES = ["Yelahanka", "Jayanagar", "Whitefield", "Majestic", "KR Puram", "Banashankari"];

/** The names list as kept on this device: one name per line, at most 60, each at most 40 characters. */
export function namesFrom(text) {
  const seen = new Set();
  return String(text ?? "")
    .split(/\n|,/)
    .map((line) => line.replace(/[^\p{L}\p{M}\p{N} .-]/gu, "").trim().slice(0, 40))
    .filter((name) => name && !seen.has(name.toLowerCase()) && seen.add(name.toLowerCase()))
    .slice(0, 60);
}

export function savedNames(store = globalThis.localStorage) {
  const kept = store?.getItem(NAMES_KEY);
  return kept === null || kept === undefined ? [...STARTING_NAMES] : namesFrom(kept);
}

/**
 * Which dictation result may still be shown: only the one of the newest recording, and none after a cancel.
 * `begin()` when recording starts, `cancel()` when it is cancelled, `accept(kind, id)` for each message.
 */
export class Turns {
  constructor() {
    this.waiting = false; // a recording was sent and its text has not come
    this.draft = null; // the id of the text on the screen
  }

  begin() {
    this.waiting = true;
    this.draft = null;
  }

  cancel() {
    this.waiting = false;
    this.draft = null;
  }

  accept(kind, id) {
    if (kind === "dictated") {
      if (!this.waiting) return false;
      this.waiting = false;
      this.draft = id;
      return true;
    }
    return kind === "cleaned" && id === this.draft;
  }
}

/** The extra controls of the panel; `host` is the panel, `companion` ./core.js. */
export function mountDictation(host, companion) {
  const box = document.createElement("div");
  box.className = "va-dictate";
  box.innerHTML = `<fieldset class="va-modes"><legend class="sr-only">Voice mode</legend>
      <label><input type="radio" name="va-mode" value="talk" checked><span><b>Talk</b> <span class="tiny muted">The companion answers.</span></span></label>
      <label><input type="radio" name="va-mode" value="dictate"><span><b>Dictate</b> <span class="tiny muted">Only written down for you to check. Nothing is done.</span></span></label>
    </fieldset>
    <p class="va-partial small muted" aria-live="polite" hidden></p>
    <div class="va-review" hidden>
      <label class="small" for="va-draft"><b>Check the text.</b> Nothing is sent or done.</label>
      <textarea id="va-draft" rows="3" maxlength="600"></textarea>
      <p class="va-compare tiny muted" hidden></p>
      <div class="va-review-row">
        <button type="button" class="sm" data-do="clean">Tidy up</button>
        <button type="button" class="sm" data-do="undo" hidden>Undo tidy-up</button>
        <button type="button" class="sm primary" data-do="use">Put in the text box</button>
        <button type="button" class="sm" data-do="retry">Say it again</button>
        <button type="button" class="sm ghost" data-do="cancel">Cancel</button>
      </div>
    </div>
    <details class="va-words"><summary class="small">Speech language and names</summary>
      <label class="small">Speech language <select class="va-hearing"><option value="auto">Auto</option><option value="en">English</option><option value="kn">Kannada</option></select></label>
      <p class="va-hearing-note tiny muted" hidden>Kannada and Auto need a speech model that knows Kannada. The one on this computer knows English only.</p>
      <p class="va-kn-trial tiny muted" hidden>Kannada is a trial: about one letter in five may be wrong, so check the text. Help, okay and cancel are always asked again before anything happens. Auto is off: it was not reliable in tests.</p>
      <p class="tiny muted va-kn-off">Spoken replies in Kannada are not available. Replies are shown as text.</p>
      <p class="tiny muted va-kn-on" hidden>Kannada replies are spoken by a robotic computer voice (espeak-ng), and also shown as text.</p>
      <label class="small" for="va-names">Place and contact names to listen for, one on each line. Kept on this device only.</label>
      <textarea id="va-names" rows="4"></textarea>
    </details>`;
  host.querySelector(".va-voice").after(box);
  const $ = (s) => box.querySelector(s);
  const { client } = companion, turns = new Turns();
  const review = $(".va-review"), draft = $("#va-draft"), partial = $(".va-partial"), compare = $(".va-compare"), note = host.querySelector(".va-now");
  let raw = "", before = null;

  const say = (text) => {
    note.textContent = text;
    note.hidden = !text;
  };
  const show = (text) => {
    raw = text;
    before = null;
    draft.value = text;
    compare.hidden = $("[data-do=undo]").hidden = true;
    review.hidden = false;
    host.dataset.review = "true";
    draft.focus();
  };
  const close = () => {
    review.hidden = partial.hidden = true;
    delete host.dataset.review;
    turns.cancel();
  };

  const names = $("#va-names");
  names.value = savedNames().join("\n");
  const sendNames = () => client.send("vocabulary", { names: namesFrom(names.value) });
  names.onchange = () => {
    localStorage.setItem(NAMES_KEY, namesFrom(names.value).join("\n"));
    sendNames();
  };
  const hearing = $(".va-hearing");
  hearing.value = localStorage.getItem("vigiliaVoiceHearing") ?? "en";
  hearing.onchange = () => {
    localStorage.setItem("vigiliaVoiceHearing", hearing.value);
    client.send("hearing", { language: hearing.value });
  };

  companion.setup = () => {
    client.send("mode", { dictate: companion.mode === "dictate" });
    sendNames();
    if (!hearing.selectedOptions[0]?.disabled) client.send("hearing", { language: hearing.value });
  };
  for (const radio of box.querySelectorAll("[name=va-mode]")) {
    radio.onchange = () => {
      companion.mode = radio.value;
      host.dataset.mode = radio.value;
      if (radio.value === "dictate" && companion.listensForPhrase) companion.handsfree(false); // dictation is press only
      client.send("mode", { dictate: radio.value === "dictate" });
      close();
    };
  }

  companion.addEventListener("handsfree", ({ detail }) => {
    if (!detail?.on || companion.mode !== "dictate") return;
    box.querySelector("[name=va-mode][value=talk]").click(); // the wake phrase talks; dictation is press only
  });
  companion.addEventListener("recording", () => {
    if (companion.mode !== "dictate") return;
    review.hidden = true;
    partial.textContent = "";
    turns.begin();
  });
  companion.addEventListener("cancelled", () => {
    close();
    say("Cancelled. Nothing was kept.");
  });
  client.addEventListener("partial", ({ detail }) => {
    if (!turns.waiting || companion.mode !== "dictate") return;
    partial.textContent = `${detail.text} …`; // provisional: the final text comes from the whole recording
    partial.hidden = false;
  });
  client.addEventListener("limit", ({ detail }) => say(`Stopped after ${detail.seconds} seconds. Press again to go on.`));
  client.addEventListener("dictated", ({ detail }) => {
    if (!turns.accept("dictated", detail.id)) return;
    partial.hidden = true;
    if (!detail.raw) return say("I did not catch any words. Press and hold to try again.");
    show(detail.raw);
    if (!detail.sure) say("I am not sure of every word. Please check names and numbers.");
  });
  client.addEventListener("cleaned", ({ detail }) => {
    if (!turns.accept("cleaned", detail.id)) return;
    if (detail.kept_raw) return say(detail.reason === "model-off" ? "Tidying needs the language model, which is off." : "The tidy copy changed what you said, so your words are kept as they were.");
    before = draft.value;
    draft.value = detail.clean;
    compare.textContent = `You said: ${detail.raw}`;
    compare.hidden = $("[data-do=undo]").hidden = false;
  });

  review.onclick = ({ target }) => {
    const action = target.closest("[data-do]")?.dataset.do;
    if (action === "clean" && draft.value.trim()) {
      say("Tidying up.");
      client.send("clean", { id: turns.draft, text: draft.value.trim() });
    } else if (action === "undo" && before !== null) {
      draft.value = before;
      before = null;
      compare.hidden = $("[data-do=undo]").hidden = true;
    } else if (action === "use") {
      const field = host.querySelector("#va-text");
      field.value = draft.value.trim().slice(0, 300);
      close();
      field.focus(); // only filled: sending stays the person's own press
    } else if (action === "retry") {
      close();
      host.querySelector(".va-talk").focus();
    } else if (action === "cancel") {
      close();
      draft.value = raw = "";
    }
  };

  return {
    /** What the service can hear; languages it cannot are shown and switched off, never guessed. */
    status(detail) {
      const can = detail.hearing ?? ["en"];
      for (const option of hearing.options) option.disabled = !can.includes(option.value);
      if (hearing.selectedOptions[0]?.disabled) hearing.value = "en";
      $(".va-hearing-note").hidden = can.includes("kn");
      $(".va-kn-trial").hidden = !can.includes("kn");
      const speaks = (detail.spoken ?? ["en"]).includes("kn");
      $(".va-kn-off").hidden = speaks;
      $(".va-kn-on").hidden = !speaks;
      for (const radio of box.querySelectorAll("[name=va-mode]")) radio.disabled = radio.value === "dictate" && !detail.dictate;
    },
  };
}
