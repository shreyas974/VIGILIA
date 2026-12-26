// Runs VIGILIA on this computer: `npm start` in web/, or double-click START_VIGILIA.cmd. With `--voice`
// (START_VIGILIA.cmd) also the local voice assistant, a separate server described in voice/README.md.
//
// The pages come from this folder and the backend is Firebase's own emulators, for a project that
// exists only here (`demo-vigilia`). Nothing reaches the real site, real accounts or real people.
// It checks what it needs first and says, in plain words, what is missing.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const repo = join(web, "..");
const windows = process.platform === "win32";
export const SITE = "http://127.0.0.1:5050";
export const PORTS = { 5050: "the pages", 9099: "sign-in", 8080: "the database" };
/** The process id of a running start, for STOP_VIGILIA.cmd (stop.mjs). */
export const PID_FILE = join(web, "node_modules", ".vigilia-start");
export const VOICE = "http://127.0.0.1:5160";
export const VOICE_MODEL = process.env.VIGILIA_VOICE_LLM ?? "qwen3:4b"; // the same as in voice/server.py

/** The first number in the output of `node --version`, `java -version` or `firebase --version`. */
export const majorVersion = (text) => Number(/(?:version "|^v?)(\d+)/m.exec(text ?? "")?.[1] ?? 0);

/** What is missing on this computer, as sentences to print; nothing when all is ready. */
export function missing({ node, java, firebase }) {
  const again = "Then close this window, open a new one and start again.";
  const run = (command) => `Run this in ${windows ? "PowerShell" : "a terminal"}:\n      ${command}\n    ${again}`;
  const list = [];
  if (majorVersion(node) < 24) list.push(`Node.js 24 or newer is needed (this is ${node}). Get it from https://nodejs.org. ${again}`);
  // The Firebase command line starts the practice database with Java: version 16 and later need Java 25.
  const javaNeeded = !majorVersion(firebase) || majorVersion(firebase) >= 16 ? 25 : 21;
  if (majorVersion(java) < javaNeeded) {
    list.push(`Java ${javaNeeded} or newer is needed for the practice database${java ? "; the one here is older" : ""}. ${windows ? run("winget install -e --id Microsoft.OpenJDK.25") : `Install OpenJDK 25. ${again}`}`);
  }
  if (!majorVersion(firebase)) list.push(`The Firebase command line is needed. ${run("npm install -g firebase-tools")}`);
  return list;
}

/** What the local voice assistant still needs; nothing when all is ready. */
export function missingForVoice({ python, models }) {
  const list = [];
  if (!python) list.push("its Python environment (.venv-voice)");
  if (!models) list.push("Ollama, running on this computer");
  else if (!models.split(/\s+/).includes(VOICE_MODEL)) list.push(`the language model (run: ollama pull ${VOICE_MODEL})`);
  return list;
}

/** A line of the hosting emulator's request log, such as `i  hosting: 127.0.0.1 - - [...] "GET / HTTP/1.1" 200`. */
export const REQUEST_LOG = /hosting: .*"[A-Z]+ \S+ HTTP\/[\d.]+" /;

export const output = (command) => {
  const { stdout, stderr, status } = spawnSync(command, { shell: true, encoding: "utf8", timeout: 60_000 });
  return status === 0 ? `${stdout}${stderr}` : "";
};
export const busy = (port) => new Promise((resolve) => {
  const socket = connect({ host: "127.0.0.1", port: Number(port), timeout: 1500 });
  const end = (answer) => { socket.destroy(); resolve(answer); };
  socket.on("connect", () => end(true)).on("error", () => end(false)).on("timeout", () => end(false));
});
/** Whether VIGILIA's own pages answer at the address. */
export const running = async () => {
  try {
    return (await (await fetch(`${SITE}/src/firebase-config.js`, { signal: AbortSignal.timeout(3000) })).text()).includes("demo-vigilia");
  } catch {
    return false;
  }
};
/** Start the voice server and wait until it answers; null when it cannot start (it says why). */
async function startVoice() {
  const ready = () => fetch(`${VOICE}/health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
  const say = () => console.log(`  Voice assistant (English), on this computer only:  ${SITE}/assistant\n`);
  if (await ready()) {
    say();
    return null;
  }
  const python = join(repo, ".venv-voice", windows ? "Scripts/python.exe" : "bin/python");
  const needs = missingForVoice({ python: existsSync(python), models: output("ollama list") });
  if (needs.length) {
    console.error(`  The voice assistant cannot start. It needs ${needs.join(", ")}.\n  voice/README.md says how to set it up. Everything else works without it.\n`);
    return null;
  }
  const server = spawn(python, [join("voice", "server.py")], { cwd: repo, stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  let last = "", over = false;
  server.stderr.on("data", (part) => (last = (last + part).slice(-1500)));
  server.on("exit", () => (over = true)).on("error", () => (over = true));
  // Loads the language model now: the first answer would wait for it, often longer than it may take.
  fetch("http://127.0.0.1:11434/api/generate", { method: "POST", body: JSON.stringify({ model: VOICE_MODEL, keep_alive: "30m" }) }).catch(() => {});
  while (!over && !(await ready())) await new Promise((resolve) => setTimeout(resolve, 500));
  if (over) {
    console.error(`  The voice assistant stopped while starting:\n${last}`);
    return null;
  }
  say();
  return server;
}

const openBrowser = () => spawn(windows ? `start "" ${SITE}` : process.platform === "darwin" ? `open ${SITE}` : `xdg-open ${SITE}`, { shell: true, stdio: "ignore" }).on("error", () => {});

async function main(options) {
  const show = () => { if (!options.includes("--no-open")) openBrowser(); };
  if (await running()) {
    console.log(`VIGILIA is already running here: ${SITE}`);
    const voice = options.includes("--voice") ? await startVoice() : null;
    show();
    return voice ? new Promise((resolve) => voice.on("exit", (code) => resolve(code ?? 0))) : 0;
  }
  const problems = missing({ node: process.version, java: output("java -version"), firebase: output("firebase --version") });
  for (const [port, what] of Object.entries(PORTS)) {
    if (await busy(port)) problems.push(`Another program is using port ${port}, which VIGILIA needs for ${what}. Close it, or restart the computer, and start again.`);
  }
  if (problems.length) {
    console.error(`VIGILIA cannot start yet:\n${problems.map((line) => `  - ${line}`).join("\n")}`);
    return 1;
  }
  if (!existsSync(join(web, "node_modules", "firebase"))) {
    console.log("First start: fetching the packages the app is built from. This happens once.");
    if (spawnSync("npm ci", { cwd: web, shell: true, stdio: "inherit" }).status !== 0) return 1;
  }
  if (spawnSync(process.execPath, [join(web, "scripts", "build.mjs")], { stdio: "inherit" }).status !== 0) return 1;

  writeFileSync(PID_FILE, String(process.pid));
  process.on("exit", () => rmSync(PID_FILE, { force: true }));
  const emulators = spawn("firebase --project demo-vigilia emulators:start --only auth,firestore,hosting", { cwd: repo, shell: true, stdio: ["inherit", "pipe", "inherit"] });
  // One line for every page and picture asked for would push the message below off the screen.
  createInterface({ input: emulators.stdout }).on("line", (line) => { if (!REQUEST_LOG.test(line)) console.log(line); });
  const ended = new Promise((resolve) => emulators.on("exit", (code) => resolve(code ?? 0)).on("error", () => resolve(1)));
  process.on("SIGINT", () => {}); // Ctrl+C reaches the emulators too: wait while they close
  let open = true;
  ended.then(() => (open = false));
  while (open && !(await running())) await new Promise((resolve) => setTimeout(resolve, 500));
  if (open) {
    console.log(`
  VIGILIA is running on this computer:  ${SITE}

  Everything here is practice. Accounts and help requests stay on this computer and are
  gone when you stop it, and no email is sent: after you sign up, the "Check your inbox"
  page has a button that verifies the practice account.

  To stop it, press Ctrl+C in this window.
`);
    const voice = options.includes("--voice") ? await startVoice() : null;
    ended.then(() => voice?.kill());
    show();
  }
  return ended;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) process.exitCode = await main(process.argv.slice(2));
