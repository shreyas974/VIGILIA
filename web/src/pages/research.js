// Research results: the recorded confirmatory tests.

import { MEASURES, measuresTable, scriptedTable } from "../measures.js";
import { resultsTable } from "../research.js";
import { appShell, icon } from "../ui/shell.js";

await appShell("research");
for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon);
document.querySelector("#results").innerHTML = resultsTable(true);
MEASURES.forEach((objective, i) => {
  document.querySelector(`#o${i + 1}-title`).textContent = objective.title;
  document.querySelector(`#o${i + 1}`).innerHTML = measuresTable(objective);
});
document.querySelector("#scripted").innerHTML = scriptedTable();
