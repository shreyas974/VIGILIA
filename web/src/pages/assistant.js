// The AI Companion: the pet at full size beside the conversation, and what exactly is running for it.

import { mountAssistant } from "../assistant/panel.js";
import { attachCompanionReactions } from "../ui/pet-moods.js";
import { companion, petSvg } from "../ui/pets.js";
import { STATES } from "../assistant/view.js";
import { appShell, assistantIsHere, companionOf, esc, icon } from "../ui/shell.js";

await appShell("assistant");
const $ = (s) => document.querySelector(s);
for (const el of document.querySelectorAll("main [data-icon]")) el.innerHTML = icon(el.dataset.icon);

const stage = $("#stage"), art = $("#pet-art");
function drawPet() {
  const { pet, name, collar } = companion();
  art.innerHTML = petSvg(pet, { scene: true, collar });
  $("#pet-name").textContent = name;
}
drawPet();
addEventListener("vigilia:pet", drawPet);
addEventListener("storage", ({ key }) => key === "vigiliaCompanion" && drawPet());
attachCompanionReactions({ host: stage, petContainer: art, liveNode: $("#pet-live"), spotlight: true });
const IDLE = new Set(["off", "ready"]);
document.addEventListener("vigilia:assistant-state", ({ detail }) => {
  stage.dataset.state = IDLE.has(detail.state) ? "idle" : detail.state;
  $("#pet-state").textContent = IDLE.has(detail.state) ? "Here with you" : STATES[detail.state];
});

const panel = mountAssistant($("#assistant"), await companionOf());
assistantIsHere(panel);

const VOICES = { windows: "Windows voice, on this computer", flite: "Flite, on this computer", none: "No voice found: answers are written only" };
const MODEL = { null: "loaded", "ollama-off": "Ollama is not running", "model-missing": "not installed" };
$("#assistant").addEventListener("va-status", ({ detail }) => {
  const rows = detail.voice ? [
    ["Language model", `${detail.model}, ${MODEL[detail.problem] ?? detail.problem}`],
    ["Speech recognition", detail.speech],
    ["Voice", VOICES[detail.voice] ?? detail.voice],
    ["Loading the model took", detail.loadMs ? `${(detail.loadMs / 1000).toFixed(1)} s` : "—"],
  ] : [["Local voice service", { hosted: "Not available on this website", "old-service": "An older version, start it again" }[detail.problem] ?? "Not running"], ["Typed requests", "Available"]];
  $("#engine").innerHTML = rows.map(([name, value]) => `<div><dt>${name}</dt><dd>${esc(value)}</dd></div>`).join("");
});
$("#check-again").onclick = () => panel.check();
await panel.check();
