// A local, opt-in companion reminder. No permission, storage, or network side effects.
import { WALK_MINUTES as MINUTES, readCheckIn } from "./check-in-plan.js";

export function makeCheckIn({ now = () => Date.now() } = {}) {
  let minutes = 0;
  let deadline = 0;
  return {
    start(choice) {
      minutes = MINUTES.includes(choice) ? choice : 0;
      deadline = minutes ? now() + minutes * 60_000 : 0;
      return this.state();
    },
    state() {
      const ms = deadline ? deadline - now() : 0;
      return { phase: !deadline ? "off" : ms > 0 ? "waiting" : "due", minutes };
    },
    repeat() { return this.start(minutes); },
    clear() { return this.start(0); },
  };
}

const COPY = {
  en: {
    title: "Want a check-in on your walk?",
    intro: "Choose when I should ask how you’re doing. Keep this page open and visible. I won’t notify anyone if you don’t answer.",
    label: "Check in after", off: "No timed check-in", min: "minutes",
    companion: "Walk companion", pending: "I’ll check in after", idle: "No timed check-in is set.",
    ask: "It’s time to check in. How are you doing?",
    okay: "I’m okay", arrived: "I’ve arrived · End walk", stop: "Stop reminder",
    repeat: "Check in again after", dismissed: "Reminder off. Your walk is still running.",
    contacts: "Help goes to accepted contacts in VIGILIA only. It does not call or send an SMS.",
    none: "You have no accepted contacts for in-app help.",
    missing: "I couldn’t check your contacts. In-app help may be unavailable.",
    call: "Call 112",
  },
  kn: {
    title: "ನಡಿಗೆಯ ಮಧ್ಯೆ ನಿಮ್ಮನ್ನು ವಿಚಾರಿಸಲೇ?",
    intro: "ನೀವು ಹೇಗಿದ್ದೀರಿ ಎಂದು ಯಾವಾಗ ಕೇಳಬೇಕು ಎಂಬುದನ್ನು ಆರಿಸಿ. ಈ ಪುಟ ತೆರೆದಿರಲಿ. ನೀವು ಉತ್ತರಿಸದಿದ್ದರೆ ಯಾರಿಗೂ ತಿಳಿಸುವುದಿಲ್ಲ.",
    label: "ಇಷ್ಟು ಸಮಯದ ನಂತರ ವಿಚಾರಿಸಿ", off: "ಸಮಯ ನಿಗದಿಪಡಿಸಬೇಡಿ", min: "ನಿಮಿಷ",
    companion: "ನಡಿಗೆಯ ಸಂಗಾತಿ", pending: "ಇಷ್ಟು ಸಮಯದ ನಂತರ ಕೇಳುತ್ತೇನೆ:", idle: "ವಿಚಾರಿಸಲು ಸಮಯ ನಿಗದಿಪಡಿಸಿಲ್ಲ.",
    ask: "ವಿಚಾರಿಸುವ ಸಮಯ ಬಂದಿದೆ. ನೀವು ಹೇಗಿದ್ದೀರಿ?",
    okay: "ನಾನು ಚೆನ್ನಾಗಿದ್ದೇನೆ", arrived: "ತಲುಪಿದೆ · ನಡಿಗೆ ಮುಗಿಸಿ", stop: "ಜ್ಞಾಪನೆ ನಿಲ್ಲಿಸಿ",
    repeat: "ಮತ್ತೆ ವಿಚಾರಿಸಿ:", dismissed: "ಜ್ಞಾಪನೆ ನಿಂತಿದೆ. ನಿಮ್ಮ ನಡಿಗೆ ಮುಂದುವರಿದಿದೆ.",
    contacts: "ಸಹಾಯ ವಿನಂತಿ ಒಪ್ಪಿದ ಸಂಪರ್ಕಗಳಿಗೆ VIGILIA ಆ್ಯಪ್‌ನಲ್ಲಿ ಮಾತ್ರ ತಲುಪುತ್ತದೆ. ಕರೆ ಅಥವಾ SMS ಹೋಗುವುದಿಲ್ಲ.",
    none: "ಸಹಾಯಕ್ಕಾಗಿ ಒಪ್ಪಿದ ಸಂಪರ್ಕಗಳು ಇನ್ನೂ ಇಲ್ಲ.",
    missing: "ಸಂಪರ್ಕಗಳನ್ನು ಪರಿಶೀಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಆ್ಯಪ್‌ನಲ್ಲಿ ಸಹಾಯ ಲಭ್ಯವಿಲ್ಲದಿರಬಹುದು.",
    call: "112 ಗೆ ಕರೆ ಮಾಡಿ",
  },
};

/**
 * Render only this companion's reminder, separate from sensor-triggered check-ins.
 * No answer or status ever triggers an alert. Arriving ends the walk only on the person's tap.
 */
export function mountWalkCompanion({ options, panel, onArrive, clock = makeCheckIn() }) {
  const t = () => COPY[document.documentElement.lang === "kn" ? "kn" : "en"];
  function label(root) {
    for (const el of root.querySelectorAll("[data-companion-copy]")) {
      el.textContent = t()[el.dataset.companionCopy];
    }
  }
  options.innerHTML = `<div><h2 data-companion-copy="title"></h2><p data-companion-copy="intro"></p></div>
    <label class="field"><span data-companion-copy="label"></span><span class="input"><select data-interval><option value="0"></option>${MINUTES.map((m) => `<option value="${m}"></option>`).join("")}</select></span></label>`;
  const suggested = readCheckIn(location.search);
  if (suggested) options.querySelector("[data-interval]").value = String(suggested);
  panel.innerHTML = `<div class="walk-orb" aria-hidden="true"><i></i></div><div class="walk-live-content">
    <h2 data-companion-copy="companion"></h2>
    <p class="walk-status" role="status" aria-live="polite" aria-atomic="true"></p>
    <p class="walk-contacts"></p>
    <div class="walk-actions">
      <button type="button" class="primary" data-companion-ok data-companion-copy="okay" hidden></button>
      <button type="button" data-companion-stop data-companion-copy="stop" hidden></button>
      <button type="button" data-companion-arrive data-companion-copy="arrived"></button>
      <a class="btn danger" href="tel:112" data-companion-copy="call"></a>
    </div></div>`;
  let contacts = null;
  let note = "";
  function draw() {
    if (document.hidden) return;
    const { phase, minutes } = clock.state();
    const words = phase === "due" ? t().ask : phase === "waiting" ? `${t()[note === "repeat" ? "repeat" : "pending"]} ${minutes} ${t().min}.` : t()[note === "dismissed" ? "dismissed" : "idle"];
    const status = panel.querySelector(".walk-status");
    if (status.textContent !== words) status.textContent = words;
    panel.dataset.phase = phase;
    panel.querySelector("[data-companion-ok]").hidden = phase !== "due";
    panel.querySelector("[data-companion-stop]").hidden = phase === "off";
    panel.querySelector(".walk-contacts").textContent = t()[contacts === null ? "missing" : contacts > 0 ? "contacts" : "none"];
  }
  function labels() {
    label(options);
    label(panel);
    for (const option of options.querySelectorAll("option")) option.textContent = option.value === "0" ? t().off : `${option.value} ${t().min}`;
    draw();
  }
  function acknowledge() {
    if (clock.state().phase !== "due") return false;
    clock.repeat();
    note = "repeat";
    draw();
    return true;
  }
  panel.querySelector("[data-companion-ok]").onclick = () => {
    if(acknowledge()) panel.querySelector("[data-companion-stop]").focus();
  };
  panel.querySelector("[data-companion-stop]").onclick = () => {
    clock.clear();
    note = "dismissed";
    draw();
    panel.querySelector("[data-companion-arrive]").focus();
  };
  panel.querySelector("[data-companion-arrive]").onclick = () => onArrive();
  addEventListener("vigilia:language", labels);
  labels();
  return {
    start(count) {
      contacts = count;
      note = "";
      clock.start(Number(options.querySelector("[data-interval]").value));
      draw();
    },
    /** How many accepted contacts there are, once known. */
    setContacts(count) {
      contacts = count;
      draw();
    },
    draw,
    acknowledge,
    /** Whether the check-in the person set is due. */
    due: () => clock.state().phase === "due",
    /** Set it for them: before the walk in the list, during the walk at once. Returns the minutes that are set. */
    set(minutes, walking) {
      const choice = options.querySelector("[data-interval]");
      choice.value = String(minutes);
      note = "";
      if (walking) clock.start(minutes);
      draw();
      return walking ? clock.state().minutes : Number(choice.value);
    },
    end() {
      clock.clear();
      note = "";
      options.querySelector("[data-interval]").value = "0";
    },
  };
}
