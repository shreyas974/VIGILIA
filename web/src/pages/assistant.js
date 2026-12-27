// The assistant on a page of its own: the conversation, and what exactly is running for it.

import { mountAssistant } from "../assistant/panel.js";
import { appShell, assistantPresses, assistantReads, esc } from "../ui/shell.js";

await appShell("assistant");
const $ = (s) => document.querySelector(s);
const panel = mountAssistant($("#assistant"), { read: assistantReads, press: assistantPresses, dog: true });

const VOICES = { windows: "Windows voice, on this computer", flite: "Flite, on this computer", none: "No voice found: answers are written only" };
const MODEL = { null: "loaded", "ollama-off": "Ollama is not running", "model-missing": "not installed" };
$("#assistant").addEventListener("va-status", ({ detail }) => {
  const rows = detail.voice ? [
    ["Language model", `${detail.model}, ${MODEL[detail.problem] ?? detail.problem}`],
    ["Speech recognition", detail.speech],
    ["Voice", VOICES[detail.voice] ?? detail.voice],
    ["Loading the model took", detail.loadMs ? `${(detail.loadMs / 1000).toFixed(1)} s` : "—"],
  ] : [["Local voice service", detail.problem === "hosted" ? "Not available on this website" : "Not running"], ["Typed requests", "Available"]];
  $("#engine").innerHTML = rows.map(([name, value]) => `<div><dt>${name}</dt><dd>${esc(value)}</dd></div>`).join("");
});
$("#check-again").onclick = () => panel.check();
await panel.check();
