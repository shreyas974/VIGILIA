/**
 * The check-in spoken aloud and answered by voice, through the voice service on this computer. The words
 * are made by the page from what it noticed (spokenQuestion in ../ui/journey.js); the language model has no
 * part in the question or in understanding the answer (./check-answers.js).
 *
 * The microphone opens after the question has been spoken, for one short answer, and only when the person
 * ticked "Speak check-ins" before the journey. On the website, in discreet mode, in quiet hours, in Kannada, or when the
 * service is missing or fails, the same check-in is text, vibration and buttons.
 */

import { language } from "../i18n.js";
import { quietNow } from "../assistant/manner.js";
import { VoiceClient, serviceStatus } from "../assistant/client.js";
import { meaning } from "./check-answers.js";

const LISTEN_MS = 12000;
const AGAIN = "Sorry, I did not understand. Are you okay, or do you need help?";
const KEY = "vigiliaSpeakCheckIns";
/** The companion lets go of the microphone and the voice while this uses them (../assistant/core.js). */
const mine = (on) => globalThis.dispatchEvent?.(new CustomEvent("vigilia:spoken-check", { detail: { on } }));

/** The person's choice: spoken (the default on the local copy) or discreet. */
export const speaks = {
  read: (storage = globalThis.localStorage) => {
    try {
      return storage.getItem(KEY) !== "no";
    } catch {
      return true;
    }
  },
  set: (on, storage = globalThis.localStorage) => {
    try {
      storage.setItem(KEY, on ? "yes" : "no");
    } catch {
      /* storage blocked: the choice lasts for this page */
    }
  },
};

export class SpokenCheck {
  /**
   * `onAnswer(meaning)` for a clear answer; `onState(state)`: "speaking", "listening", "unclear" or "off";
   * `quiet()` stops judging sound and returns a function that resumes it.
   */
  constructor({ onAnswer, onState = () => {}, quiet = () => null, client = () => new VoiceClient(), status = serviceStatus, hushed = quietNow }) {
    Object.assign(this, { onAnswer, onState, quiet, makeClient: client, status, hushed });
    this.on = false;
    this.service = null;
    this.turn = null;
  }

  /** Whether this copy can speak at all. */
  async available() {
    this.service = await this.status();
    return Boolean(this.service.voice) && this.service.voice !== "none";
  }

  /** Say the question and, where the service can, listen for the answer. Never throws. */
  async ask(words) {
    this.stop();
    if (!this.on || !this.service?.voice || language() !== "en" || this.hushed()) return;
    mine(true);
    const turn = (this.turn = { client: this.makeClient(), again: false, resume: this.quiet() });
    const { client } = turn;
    const own = () => this.turn === turn;
    client.addEventListener("heard", ({ detail }) => own() && this.hear(turn, detail.text));
    client.addEventListener("error", () => own() && this.stop());
    try {
      await client.connect(this.service.sampleRate);
      if (!own()) return client.close();
      client.send("language", { language: "en" });
      if (this.service.checkIn) client.send("checkin", { on: true });
      await this.say(turn, words);
    } catch {
      if (own()) this.stop();
    }
  }

  async say(turn, words) {
    const { client } = turn;
    this.onState("speaking");
    client.rest();
    client.finished = false;
    client.send("say", { text: words });
    await new Promise((resolve) => {
      const over = () => client.finished && !client.playing.size && client.state !== "speaking" && done();
      const done = () => {
        client.removeEventListener("state", over);
        clearTimeout(turn.timer);
        resolve();
      };
      client.addEventListener("state", over);
      turn.timer = setTimeout(done, 15000);
    });
    if (this.turn !== turn) return;
    if (!this.service.checkIn) return this.stop(); // an older service can speak but not listen for this
    await client.listen();
    if (this.turn !== turn) return client.close();
    this.onState("listening");
    turn.timer = setTimeout(() => this.turn === turn && this.stop(), LISTEN_MS); // no answer is not an answer
  }

  hear(turn, text) {
    clearTimeout(turn.timer);
    const meant = meaning(text);
    if (meant) {
      this.stop();
      this.onAnswer(meant);
    } else if (!turn.again) {
      turn.again = true;
      this.say(turn, AGAIN).catch(() => this.turn === turn && this.stop());
    } else {
      this.stop();
      this.onState("unclear");
    }
  }

  stop() {
    const { turn } = this;
    if (!turn) return;
    this.turn = null;
    clearTimeout(turn.timer);
    turn.client.close();
    turn.resume?.();
    mine(false);
    this.onState("off");
  }
}
