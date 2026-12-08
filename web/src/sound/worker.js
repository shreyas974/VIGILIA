// Web worker that runs the frozen sound expert on the microphone stream, off the page's main
// thread. Messages in: { type: "start", sampleRate } and { type: "audio", samples }. Messages out:
// { type: "ready" }, { type: "frames", frames, computeMs } and { type: "error", message }. Only
// frame log-likelihood ratios leave the worker; it keeps no audio beyond the current patch.

import { Yamnet } from "./yamnet.js";
import { SoundHead, SoundStream } from "./expert.js";
import { Resampler } from "./resample.js";

let stream = null;
let resampler = null;

async function load() {
  const response = await fetch("/models/yamnet_web.json", { credentials: "same-origin" });
  if (!response.ok) throw new Error(`the sound model is not available (${response.status})`);
  const manifest = await response.json();
  const weights = await fetch(`/models/${manifest.binary.file}`, { credentials: "same-origin" });
  if (!weights.ok) throw new Error(`the sound model weights are not available (${weights.status})`);
  const buffer = await weights.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hex !== manifest.binary.sha256) throw new Error("the sound model weights failed their check");
  return new SoundStream(new Yamnet(manifest, buffer), new SoundHead(manifest, buffer));
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "start") {
      stream = await load();
      resampler = data.sampleRate === stream.params.sample_rate ? null : new Resampler(data.sampleRate, stream.params.sample_rate);
      self.postMessage({ type: "ready", threshold: stream.head.threshold });
    } else if (data.type === "audio" && stream) {
      const samples = resampler ? resampler.push(data.samples) : data.samples;
      const before = stream.computeMs.length;
      const frames = stream.push(samples);
      const computeMs = stream.computeMs.slice(before);
      stream.computeMs.length = 0;
      if (frames.length || computeMs.length) self.postMessage({ type: "frames", frames, computeMs });
    }
  } catch (error) {
    self.postMessage({ type: "error", message: error.message });
  }
};
