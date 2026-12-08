// The browser sound expert against the frozen Python pipeline (software plan W3): log-mel patches
// and embeddings against TensorFlow, frame logits and LLRs against NumPy, on the deterministic
// reference signals of `vigilia.sound.web_export`. Also checks that live (streaming) scoring gives
// the same frames as whole-clip scoring.
//
// The weights are not in the repository; they are written by `python -m vigilia.sound.web_export`
// under the data folder (VIGILIA_DATA_DIR, default `data/`). Without them these tests are skipped.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Yamnet } from "../src/sound/yamnet.js";
import { SoundHead, SoundStream, f16round, scoreClip } from "../src/sound/expert.js";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dataRoot = process.env.VIGILIA_DATA_DIR ?? join(repo, "data");
const folder = join(dataRoot, "processed", "web_models");
const reference = JSON.parse(
  gunzipSync(readFileSync(join(repo, "tests", "reference_cases", "sound_web.json.gz"))).toString(),
);
const available = existsSync(join(folder, "yamnet_web.json"));
const skip = available ? false : "run `python -m vigilia.sound.web_export` to write the weights";

// Largest absolute differences allowed. TensorFlow computes in float32, this port in float64 with
// float32 weights; the observed differences are about ten times smaller than these.
const TOLERANCE = { logMel: 1e-3, embedding: 1e-3, logit: 2e-3, llr: 2e-3 };
const RATE = 16000;

/** The reference signals, rebuilt from the same integer recipe as Python's `signal`. */
function signal(kind, seconds) {
  const n = Math.round(seconds * RATE);
  let state = 20261113;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const noise = state / 4294967296 - 0.5;
    const t = i / RATE;
    let v;
    if (kind === "tones") {
      v = 0.3 * Math.sin(2 * Math.PI * 440 * t) + 0.2 * Math.sin(2 * Math.PI * 1250 * t) + 0.05 * noise;
    } else if (kind === "noise_burst") {
      v = 0.8 * (t > 0.5 && t < 1.2 ? 1 : 0.05) * noise;
    } else if (kind === "chirp") {
      v = 0.4 * Math.sin(2 * Math.PI * (200 * t + 600 * t * t)) + 0.02 * noise;
    } else if (kind === "near_silence") {
      v = 0.001 * noise;
    } else throw new Error(kind);
    x[i] = v;
  }
  return x;
}

function load() {
  const manifest = JSON.parse(readFileSync(join(folder, "yamnet_web.json"), "utf8"));
  const bytes = readFileSync(join(folder, manifest.binary.file));
  const digest = createHash("sha256").update(bytes).digest("hex");
  assert.equal(digest, manifest.binary.sha256, "the weights file changed since it was exported");
  assert.equal(digest, reference.binary_sha256, "the reference cases are from other weights");
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return { yamnet: new Yamnet(manifest, buffer), head: new SoundHead(manifest, buffer) };
}

function maxDiff(actual, expected) {
  let worst = 0;
  for (let i = 0; i < expected.length; i++) worst = Math.max(worst, Math.abs(actual[i] - expected[i]));
  return worst;
}

test("f16round matches IEEE half precision rounding", () => {
  assert.equal(f16round(1), 1);
  assert.equal(f16round(1 + 2 ** -11), 1); // tie goes to even
  assert.equal(f16round(1 + 3 * 2 ** -11), 1 + 2 ** -9);
  assert.equal(f16round(65519), 65504);
  assert.equal(f16round(65520), Infinity);
  assert.equal(f16round(2 ** -25), 0); // tie between 0 and the smallest subnormal goes to 0
  assert.equal(f16round(-3.14159), -3.140625);
});

test("sound expert reproduces the Python pipeline", { skip }, () => {
  const { yamnet, head } = load();
  const worst = { logMel: 0, embedding: 0, logit: 0, llr: 0 };
  for (const c of reference.cases) {
    const out = scoreClip(signal(c.kind, c.seconds), yamnet, head);
    assert.equal(out.embeddings.length, c.patches, `${c.kind}: number of frames`);
    worst.logMel = Math.max(worst.logMel, maxDiff(out.patches[0], c.first_patch_log_mel.flat()));
    out.embeddings.forEach((e, i) => {
      worst.embedding = Math.max(worst.embedding, maxDiff(e, c.embeddings[i]));
    });
    worst.logit = Math.max(worst.logit, maxDiff(out.logits, c.frame_logits));
    worst.llr = Math.max(worst.llr, maxDiff(out.llr, c.frame_llr));
  }
  for (const key of Object.keys(TOLERANCE)) {
    assert.ok(worst[key] <= TOLERANCE[key], `${key}: largest difference ${worst[key]}`);
  }
  console.log(`sound conformance, largest differences: ${JSON.stringify(worst)}`);
});

test("live scoring gives the same frames as whole-clip scoring", { skip }, () => {
  const { yamnet, head } = load();
  const wave = signal("chirp", 3.1);
  const whole = scoreClip(wave, yamnet, head);
  const stream = new SoundStream(yamnet, head);
  const frames = [];
  // Uneven chunks, as an audio worklet delivers them; then the padding the clip scoring adds.
  for (let start = 0; start < wave.length; start += 1237) {
    frames.push(...stream.push(wave.subarray(start, Math.min(start + 1237, wave.length))));
  }
  const padding = whole.patches.length * yamnet.params.patch_hop_samples
    + (yamnet.params.patch_frames - 1) * yamnet.params.hop_samples
    + yamnet.params.window_samples - yamnet.params.patch_hop_samples - wave.length;
  frames.push(...stream.push(new Float32Array(Math.max(padding, 0))));
  frames.push(...stream.finish());
  assert.equal(frames.length, whole.llr.length);
  frames.forEach((f, i) => {
    assert.equal(f.index, i);
    assert.ok(Math.abs(f.llr - whole.llr[i]) < 1e-9, `frame ${i}`);
  });
  const reading = stream.update();
  assert.equal(reading.available, true);
  assert.equal(reading.llr, Math.max(...whole.llr));
  assert.deepEqual(stream.update(), { available: false, llr: 0 });
});
