// Help: frequently asked questions and the team.
import { appShell, icon } from "../ui/shell.js";

await appShell("help");
for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon);
