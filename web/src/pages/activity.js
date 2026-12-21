import { selectPageTool } from "../guide/voice-actions.js";
// Alert history: check-ins, replies and help steps from saved sessions, plus the contact
// alerts (delivered only for help asked for in live sessions).

import { rows as unpack } from "../backend.js";
import { recentAlerts, recentSessions } from "../firebase.js";
import { appShell, esc, icon } from "../ui/shell.js";

const { user } = await appShell("activity");
const $ = (s) => document.querySelector(s);
for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon);

const KINDS = {
  check: { group: "check", label: "Check-in", ic: "chat", level: 1, status: ["Recorded only", "neutral"] },
  reply_ok: { group: "check", label: "Reply: I'm okay", ic: "check", level: 0, status: ["Recorded only", "neutral"] },
  reply_help: { group: "assist", label: "Reply: help options", ic: "lifebuoy", level: 3, status: ["Recorded only", "neutral"] },
  sos: { group: "assist", label: "Help requested", ic: "lifebuoy", level: 2, status: ["Recorded only", "neutral"] },
  location_approved: { group: "assist", label: "Sharing approved", ic: "pin", level: 3, status: ["Not shared", "pending"] },
  location_declined: { group: "assist", label: "Sharing declined", ic: "pin", level: 3, status: ["Recorded only", "neutral"] },
  emergency_confirmed: { group: "assist", label: "Emergency confirmed", ic: "phone", level: 4, status: ["Nothing dialled", "pending"] },
  dialler_opened: { group: "assist", label: "Dialler opened", ic: "phone", level: 4, status: ["By you", "neutral"] },
};

const rows = [];
let failed = false;
try {
  const [sessions, alerts] = await Promise.all([recentSessions(user.uid, 20), recentAlerts(user.uid, 50)]);
  for (const s of sessions) {
    const start = (s.startedAt ?? s.savedAt)?.toDate?.();
    if (!start) continue;
    for (const e of unpack(s.events)) {
      const kind = KINDS[e.kind];
      if (kind) rows.push({ when: new Date(start.getTime() + e.time_s * 1000), ...kind });
    }
  }
  for (const a of alerts) {
    const when = a.createdAt?.toDate?.();
    if (when) rows.push({ when, group: "contact", label: "Contact alert", ic: "contacts", level: a.level, status: ["Not delivered", "pending"] });
  }
} catch {
  failed = true;
  $("#table").innerHTML = '<tbody><tr><td colspan="4" class="muted">Activity could not be loaded right now.</td></tr></tbody>';
}
rows.sort((a, b) => b.when - a.when);

function render(filter) {
  const shown = rows.filter((r) => filter === "all" || r.group === filter);
  const head = "<thead><tr><th>Time</th><th>Activity</th><th>Level</th><th>Status</th></tr></thead>";
  const body = shown.length
    ? shown
        .map((r) => {
          const day = r.when.toLocaleDateString([], { day: "numeric", month: "short" });
          const time = r.when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          return `<tr><td>${time}<span class="tiny muted"> · ${day}</span></td><td><span class="person">${icon(r.ic)}${esc(r.label)}</span></td><td><span class="tag${r.level >= 2 ? ` l${r.level}` : ""}">L${r.level}</span></td><td><span class="status ${r.status[1]}">${r.status[0]}</span></td></tr>`;
        })
        .join("")
    : '<tr><td colspan="4" class="muted">Nothing here yet. Run a session and save it.</td></tr>';
  $("#table").innerHTML = `${head}<tbody>${body}</tbody>`;
}

for (const button of document.querySelectorAll("[data-filter]")) {
  button.onclick = () => {
    for (const b of document.querySelectorAll("[data-filter]")) b.setAttribute("aria-pressed", String(b === button));
    render(button.dataset.filter);
  };
}
if (!failed) render("all");

// Select only the harmless view named by a local voice command.
selectPageTool(document, new URLSearchParams(location.search).get("view"), 'activity');
