/**
 * Browser sensors for a session (software plan W3-W4). Each returns an expert object with
 * `update(timeS)` -> { available, llr } for the session controller, plus a status for the page.
 * Nothing here sends audio, motion or positions anywhere.
 */

/** Seconds without new data after which a sensor counts as unavailable. */
export const SILENT_S = 3;

/**
 * Listening plays nothing. Without this the sound engine waits on the loudspeaker, and when that goes away (a headset
 * unplugged, a monitor asleep) the microphone stops being read and Chrome can close the whole page.
 */
const NO_SPEAKER = { sinkId: { type: "none" } };

/** Friendly, translatable message for microphone start failures (denied, missing, busy, unsupported). */
export function microphoneErrorMessage(error) {
  const name = String(error?.name ?? "");
  const message = String(error?.message ?? "");
  if (name === "NotSupportedError" || /mediaDevices|getUserMedia|not supported/i.test(message)) {
    return "This browser cannot access the microphone.";
  }
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || /denied|not allowed|permission/i.test(message)) {
    return "The microphone is blocked. Allow it for this site in your browser settings, then try again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || /not found|no .*microphone|no .*audio|no .*device/i.test(message)) {
    return "No microphone was found on this device. Connect a microphone and try again.";
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return "The microphone is busy or could not be opened. Close other apps using it and try again.";
  }
  if (name === "OverconstrainedError") {
    return "Your microphone does not support the settings needed for a journey.";
  }
  return "The journey could not start. Check your microphone and try again.";
}

/**
 * Sound: the microphone through an audio worklet into the sound worker. Browser audio processing
 * (echo cancellation, noise suppression, automatic gain) is turned off: it would suppress the very
 * sounds the expert listens for.
 */
export class SoundSensor {
  constructor(clock) {
    this.clock = clock; // () => seconds since the session start
    this.pending = [];
    this.frames = []; // { index, startS, llr } of this session, for the summary and diagnostics
    this.lastFrameS = null;
    this.computeMs = [];
    this.lastLlr = null;
    this.error = null;
    this.ready = false;
    this.voicePaused = false;
    this.voiceRevision = 0;
    this.frameOffset = 0;
    this.frameIndex = 0;
  }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      const err = new Error("This browser cannot access the microphone.");
      err.name = "NotSupportedError";
      throw err;
    }
    this.media = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    try {
      this.context = new AudioContext({ sampleRate: 16000, ...NO_SPEAKER });
      this.source = this.context.createMediaStreamSource(this.media);
    } catch {
      // Some browsers cannot connect a microphone to a context at another rate: use the
      // device's rate and resample in the worker.
      this.context?.close?.().catch?.(() => {});
      this.context = new AudioContext(NO_SPEAKER);
      this.source = this.context.createMediaStreamSource(this.media);
    }
    this.worker = new Worker("/src/sound/worker.js", { type: "module" });
    const ready = new Promise((resolve, reject) => {
      this.worker.onerror = (event) => {
        this.error = event?.message || "The sound model could not load.";
        reject(new Error(this.error));
      };
      this.worker.onmessage = ({ data }) => {
        if (data.type === "ready") {
          this.ready = true;
          this.threshold = data.threshold;
          resolve();
        } else if (data.type === "frames" && !this.voicePaused && data.revision === this.voiceRevision) {
          for (const f of data.frames) this.pending.push(f.llr);
          this.frames.push(...data.frames.map((f)=>({ ...f, index: this.frameIndex++, startS:f.startS+this.frameOffset })));
          if (data.frames.length) {
            this.lastFrameS = this.clock();
            this.lastLlr = data.frames.at(-1).llr;
          }
          this.computeMs.push(...data.computeMs);
        } else if (data.type === "error") {
          this.error = data.message;
          reject(new Error(data.message));
        }
      };
    });
    this.worker.postMessage({ type: "start", sampleRate: this.context.sampleRate });
    await ready;
    if (this.context.state === "suspended") await this.context.resume().catch(() => {}); // started after the permission prompt
    await this.context.audioWorklet.addModule("/src/sound/capture-worklet.js");
    this.node = new AudioWorkletNode(this.context, "vigilia-capture");
    this.node.port.onmessage = ({ data }) => {
      if (!this.voicePaused && data.revision === this.voiceRevision) {
        this.worker?.postMessage({ type:"audio", ...data }, [data.samples.buffer]);
      }
    };
    this.source.connect(this.node);
    for (const track of this.media.getAudioTracks()) {
      track.addEventListener("ended", () => {
        this.error = "the microphone stopped";
      });
    }
  }

  update(timeS) {
    const flowing = !this.voicePaused && this.lastFrameS !== null && timeS - this.lastFrameS <= SILENT_S && !this.error;
    // A working microphone with no new frame yet (an update right after the previous one) is
    // available with no new evidence.
    const llr = flowing && this.pending.length ? Math.max(...this.pending) : 0;
    this.pending = [];
    return { available: flowing, llr };
  }

  /** Isolate command audio from the sound expert; prior queued samples are discarded. */
  pauseForVoice() {
    if (!this.node || this.voicePaused || this.stopped) return null;
    this.voicePaused = true;
    this.voiceRevision++;
    this.pending = [];
    this.lastFrameS = null;
    const tracks = this.media.getAudioTracks().map((track)=>[track,track.enabled]);
    for (const [track] of tracks) track.enabled = false;
    this.node.port.postMessage({ revision:this.voiceRevision, paused:true });
    return () => {
      if (!this.voicePaused || this.stopped) return;
      this.voiceRevision++;
      this.worker.postMessage({ type:"reset", revision:this.voiceRevision });
      this.node.port.postMessage({ revision:this.voiceRevision, paused:false });
      this.frameOffset = this.clock();
      for (const [track,enabled] of tracks) if (track.readyState === "live") track.enabled = enabled;
      this.voicePaused = false;
    };
  }

  stop() {
    this.stopped = true;
    this.media?.getTracks().forEach((t) => t.stop());
    this.node?.disconnect();
    this.context?.close?.().catch?.(() => {});
    this.worker?.terminate();
  }
}

/** Why there is no position, by the browser's error code (its own text is for developers). */
const NO_POSITION = { 1: "permission was not given", 2: "your position could not be found", 3: "it took too long" };

/** Location: fixes go to the route tracker (and to contacts only when the person approves sharing). */
export class LocationSensor {
  constructor(clock, onFix) {
    this.clock = clock;
    this.onFix = onFix;
    this.last = null;
    this.error = null;
  }

  start() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error("this browser has no location service"));
        return;
      }
      let first = true;
      this.watch = navigator.geolocation.watchPosition(
        (position) => {
          const { latitude, longitude, accuracy } = position.coords;
          this.last = { timeS: this.clock(), lat: latitude, lon: longitude, accuracy };
          this.error = null;
          this.onFix(this.last);
          if (first) {
            first = false;
            resolve();
          }
        },
        (error) => {
          this.error = NO_POSITION[error.code] ?? NO_POSITION[2];
          if (first) {
            first = false;
            reject(new Error(this.error));
          }
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 },
      );
    });
  }

  stop() {
    if (this.watch !== undefined) navigator.geolocation.clearWatch(this.watch);
  }
}
