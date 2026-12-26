// Says what is ready on this computer and what is missing (CHECK_VIGILIA.cmd). It changes nothing.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PORTS, SITE, VOICE, VOICE_MODEL, busy, missing, missingForVoice, output, running } from "./start.mjs";

const web = join(dirname(fileURLToPath(import.meta.url)), ".."), repo = join(web, "..");
const line = (ok, what, more = "") => console.log(`  ${ok ? "ready  " : "MISSING"}  ${what}${more ? `: ${more}` : ""}`);

console.log("\nPrograms");
const problems = missing({ node: process.version, java: output("java -version"), firebase: output("firebase --version") });
line(!problems.length, "Node.js, Java and the Firebase command line", problems.join(" "));

console.log("\nModels and maps in the browser");
for (const file of ["yamnet_web.bin", "movement_v1.json", "short_forecast_v1.json", "concern_rules_v1.json", "bengaluru_places.json", "bengaluru_walk.bin.gz", "bengaluru_transport.json"]) line(existsSync(join(web, "models", file)), file);

console.log("\nVoice assistant (optional)");
const python = join(repo, ".venv-voice", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const voice = missingForVoice({ python: existsSync(python), models: output("ollama list") });
line(!voice.length, `Python environment, Ollama and ${VOICE_MODEL}`, voice.join(", "));

console.log("\nRunning now");
const on = await running();
console.log(`  ${on ? "yes" : "no "}  the app, ${SITE}`);
const health = await fetch(`${VOICE}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json(), () => null);
console.log(`  ${health ? "yes" : "no "}  the voice assistant${health ? ` (${health.ready ? `${health.model} answers` : health.problem})` : ""}`);
if (!on) for (const [port, what] of Object.entries(PORTS)) if (await busy(port)) line(false, `port ${port} for ${what} is used by another program`);
console.log("");
if (problems.length) process.exitCode = 1;
