// Research results: the recorded confirmatory tests.

import { resultsTable } from "../research.js";
import { appShell, icon } from "../ui/shell.js";

await appShell("research");
for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon);
document.querySelector("#results").innerHTML = resultsTable(true);
