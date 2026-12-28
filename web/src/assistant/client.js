/**
 * The page's side of the local voice service (voice/server.py), which runs only on this computer.
 *
 * - The microphone opens on the person's own press and closes with `rest()`; the sound goes to
 *   127.0.0.1 and nowhere else. Only in a live talk, which the person switches on, does the service pass it on to
 *   Google (voice/gemini.py).
 * - What the service recognised arrives as a request from a closed list. This module carries nothing
 *   out: the panel shows it, and anything with an effect waits for a press.
 * - `level()` is the real loudness of the microphone or of the voice that is speaking.
 */

export const SERVICE = "http://127.0.0.1:5160";
const LOCAL = new Set(["127.0.0.1", "localhost"]);

/** Whether this page may talk to a service on the same computer: only the local copy of VIGILIA. */
export const mayUseLocal = (host = globalThis.location?.hostname) => LOCAL.has(host);

/** What the service says about itself, or { problem: "hosted" | "service-off" }. */
export async function serviceStatus(host) {
  if (!mayUseLocal(host)) return { ready: false, problem: "hosted" };
  try {
    const answer = await fetch(`${SERVICE}/health`, { signal: AbortSignal.timeout(2500) });
    if (!answer.ok) throw new Error(String(answer.status));
    return await answer.json();
  } catch {
    return { ready: false, problem: "service-off" };
  }
}

export class VoiceClient extends EventTarget {
  constructor() {
    super();
    this.state = "off"; // off, ready, listening, thinking, speaking; hands-free also waiting, following
    this.open = false; // hands-free: the microphone stays on and the service waits for "Hey Vigilia"
    this.live = false; // the line is a live talk with Gemini
    this.hushed = false; // in a live talk: the rest of this answer is not played
    this.playing = new Set();
    this.playUntil = 0;
    this.finished = true;
    this.samples = new Uint8Array(256);
  }

  tell(type, detail = {}) {
    this.dispatchEvent(Object.assign(new Event(type), { detail }));
  }

  to(state) {
    if (state === this.state) return;
    this.state = state;
    this.tell("state", { state });
  }

  /** Open the connection (once). `rate` is the voice's sample rate from the service's status. */
  connect(rate = 24000) {
    this.rate = rate;
    this.opening ??= new Promise((resolve, reject) => {
      const socket = new WebSocket(`${SERVICE.replace("http", "ws")}/ws/${this.live ? "live" : "voice"}`);
      this.current = socket;
      socket.binaryType = "arraybuffer";
      socket.onopen = () => {
        this.socket = socket;
        resolve();
      };
      socket.onerror = () => reject(new Error("The voice service on this computer did not answer."));
      socket.onclose = () => {
        if (this.current !== socket) return; // closed on purpose, and another line may be open by now
        const lost = this.open, live = this.live;
        this.live = false;
        this.open = false;
        this.socket = this.opening = null;
        this.closeMicrophone();
        this.silence();
        this.to("off");
        if (live) this.tell("live-over", { reason: "service" });
        if (lost) this.tell("lost"); // nobody closed it here: the service stopped while it was listening
      };
      socket.onmessage = ({ data }) => this.current === socket && (typeof data === "string" ? this.hear(JSON.parse(data)) : this.play(data));
    });
    this.opening.catch(() => (this.opening = null));
    return this.opening;
  }

  hear(message) {
    const { type, ...detail } = message;
    if (type === "interrupt") {
      this.silence();
      this.finished = true;
      this.tell("interrupt");
    } else if (type === "state") {
      if (detail.state === "speaking" || !this.playing.size) this.to(detail.state);
    } else if (type === "done") {
      this.finished = true;
      this.hushed = false;
      this.rested();
    } else {
      if (type === "answer") this.finished = false;
      this.tell(type, detail);
      if (type === "intent" || type === "error") {
        this.finished = true;
        this.rested();
      }
    }
  }

  send(type, more = {}) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type, ...more }));
  }

  get audio() {
    this.context ??= new AudioContext();
    return this.context;
  }

  /** Whether the browser lets this page make a sound: not before the person has touched it. */
  async mayPlay() {
    if (this.audio.state === "suspended") await Promise.race([this.audio.resume(), new Promise((resolve) => setTimeout(resolve, 250))]).catch(() => {});
    return this.audio.state === "running";
  }

  /** Nothing is said after all: stop thinking, and tell the service that a follow-up may come. */
  settle() {
    this.finished = true;
    if (this.playing.size) return;
    this.send("played");
    if (this.state === "thinking") this.to(this.socket ? "ready" : "off");
  }

  /** One sentence of speech, after the ones before it. */
  play(buffer) {
    if (this.hushed) return;
    if (this.live) this.finished = false;
    const { audio } = this, sound = new Int16Array(buffer);
    if (!sound.length) return;
    const piece = audio.createBuffer(1, sound.length, this.rate), channel = piece.getChannelData(0);
    for (let i = 0; i < sound.length; i += 1) channel[i] = sound[i] / 32768;
    this.outMeter ??= audio.createAnalyser();
    this.outMeter.connect(audio.destination);
    const source = audio.createBufferSource();
    source.buffer = piece;
    source.connect(this.outMeter);
    this.playUntil = Math.max(this.playUntil, audio.currentTime + 0.03);
    source.start(this.playUntil);
    this.playUntil += piece.duration;
    this.playing.add(source);
    source.onended = () => {
      this.playing.delete(source);
      this.rested();
    };
    this.to("speaking");
  }

  /** Everything said: ready again. */
  rested() {
    if (!this.finished || this.playing.size) return;
    this.send("played");
    if (this.state !== "listening") this.to(this.live ? "following" : this.socket ? "ready" : "off");
  }

  silence() {
    for (const source of this.playing) {
      source.onended = null;
      source.stop();
    }
    this.playing.clear();
    this.playUntil = 0;
  }

  /** Open the microphone. Call it from a press, so that the browser may ask. */
  async listen() {
    if (this.stream) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (this.stream || !this.socket) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    this.stream = stream;
    this.input = new AudioContext({ sampleRate: 16000, sinkId: { type: "none" } }); // it plays nothing, so no loudspeaker is needed
    await this.input.audioWorklet.addModule("/src/assistant/capture.js");
    if (this.stream !== stream) return; // let go meanwhile
    const source = this.input.createMediaStreamSource(stream), node = new AudioWorkletNode(this.input, "vigilia-voice-capture");
    this.inMeter = this.input.createAnalyser();
    source.connect(this.inMeter);
    source.connect(node);
    node.port.onmessage = ({ data }) => this.socket?.readyState === WebSocket.OPEN && this.socket.send(data);
    this.tell("microphone", { on: true });
  }

  get listening() {
    return Boolean(this.stream);
  }

  closeMicrophone() {
    if (!this.stream) return;
    for (const track of this.stream.getTracks()) track.stop();
    this.stream = null;
    this.input?.close().catch(() => {});
    this.input = this.inMeter = null;
    this.tell("microphone", { on: false });
  }

  /** "Hey Vigilia": the microphone stays on until it is switched off. Call it from a press the first time. */
  async handsfree(on) {
    if (on) {
      await this.listen();
      if (!this.socket || !this.stream) throw new Error("The voice service on this computer did not answer.");
      this.open = true;
      this.send("handsfree", { on: true });
      return;
    }
    this.open = false;
    this.closeMicrophone();
    this.send("handsfree", { on: false });
  }

  /** Close the microphone; a sentence in progress is still answered. */
  rest() {
    if (!this.stream) return;
    this.closeMicrophone();
    this.send("release");
  }

  /** Stop speaking and thinking at once. */
  stop() {
    this.silence();
    this.finished = true;
    this.hushed = this.live;
    this.send("stop");
    if (this.socket) this.to(this.live ? "following" : "ready");
  }

  /** Loudness now, 0 to 1: of the voice while it speaks, otherwise of the microphone. */
  level() {
    const meter = this.playing.size ? this.outMeter : this.inMeter;
    if (!meter) return 0;
    meter.fftSize = 256;
    meter.getByteTimeDomainData(this.samples);
    let sum = 0;
    for (const v of this.samples) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / this.samples.length) * 3.2);
  }

  close() {
    this.open = false; // on purpose: not "lost"
    this.closeMicrophone();
    this.silence();
    this.current = null;
    this.live = this.hushed = false;
    this.socket?.close();
    this.socket = this.opening = null;
    this.to("off");
    this.context?.close().catch(() => {});
    this.context = this.outMeter = null;
  }
}
