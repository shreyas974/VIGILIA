// How loud each spoken clip of the Guide is, 25 times a second, so that the companion's mouth can follow it without
// decoding audio in the browser. Run again when a clip in audio/guide/ changes: node scripts/loudness.mjs
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CLIP_KEYS } from "../src/guide/spoken-clips.js";

const RATE = 8000, FPS = 25, STEP = RATE / FPS;
const web = fileURLToPath(new URL("..", import.meta.url));
const lines = CLIP_KEYS.map((key) => {
  const { stdout, status, stderr } = spawnSync("ffmpeg", ["-v", "error", "-i", `audio/guide/${key}.mp3`, "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"], { cwd: web, maxBuffer: 1 << 26 });
  if (status !== 0) throw new Error(`${key}: ${stderr}`);
  const samples = new Int16Array(stdout.buffer, stdout.byteOffset, stdout.length >> 1), levels = [];
  for (let i = 0; i < samples.length; i += STEP) {
    const part = samples.subarray(i, i + STEP);
    levels.push(Math.sqrt(part.reduce((sum, s) => sum + s * s, 0) / part.length));
  }
  const top = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.95)] || 1;
  return `  ${JSON.stringify(key)}: "${levels.map((l) => Math.min(15, Math.round((l / top) * 13)).toString(16)).join("")}",`;
});
writeFileSync(new URL("../src/guide/clip-loudness.js", import.meta.url), `// Written by web/scripts/loudness.mjs: how loud each clip is, ${FPS} times a second, 0 to f.\nexport const FPS = ${FPS};\nexport const LOUDNESS = Object.freeze({\n${lines.join("\n")}\n});\n`);
console.log(`${CLIP_KEYS.length} clips`);
