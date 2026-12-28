// The trusted circle: invite by a one-time link, see who accepted, remove people, the list of people
// you look out for, and their help requests (delivered from their live sessions). Every change goes
// through ../backend.js, checked by the Firestore rules.

import { readings } from "../environment/readings.js";
import { call, watchContacts, watchGuarding, watchInbox } from "../firebase.js";
import { t } from "../i18n.js";
import { formatDistance, mapsLinkAttrs } from "../nearby.js";
import { onSubmit } from "../ui/forms.js";
import { nothingYet } from "../ui/pets.js";
import { appShell, esc, icon, initials, toast } from "../ui/shell.js";

const { user } = await appShell("contacts");
call("cleanupExpired").catch(() => {}); // invitations that expired unused disappear
const $ = (s) => document.querySelector(s);
for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon);

// Help requests from people you look out for.
const HOW = {
  MANUAL_SOS: "pressed \u201cI need help\u201d",
  HELP_REPLY: "asked for help at a check-in",
  HUMAN_CONFIRMED: "confirmed an emergency",
  COUNTDOWN: "did not answer a check-in, and their countdown ran out",
};
function ago(date) {
  if (!date) return "just now";
  const s = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return date.toLocaleString();
}
let latest = [];
function drawInbox() {
  $("#inbox-panel").hidden = !latest.length;
  const count = $("#inbox-count");
  if (count) count.textContent = String(latest.length);
  const clearAll = $("#clear-inbox");
  if (clearAll) clearAll.hidden = latest.length < 2;
  $("#inbox").innerHTML = latest
    .map((a) => {
      const l = a.location;
      const trailCount = Array.isArray(a.locationTrail) ? a.locationTrail.length : 0;
      const trailNote = trailCount > 1 ? ` (${trailCount} updates)` : "";
      const where = l
        ? `<span class="meta">Location shared ${ago(a.locationAt?.toDate?.())}${trailNote}, accurate to about ${formatDistance(l.accuracy)}. <a ${mapsLinkAttrs({ lat: l.lat, lon: l.lon, n: a.fromName })}>Open in maps app</a></span>`
        : '<span class="meta">No location shared yet. It appears here if they approve sharing.</span>';
      const openLocation = l
        ? `<a class="btn primary" href="https://www.openstreetmap.org/?mlat=${l.lat}&amp;mlon=${l.lon}#map=17/${l.lat}/${l.lon}" target="_blank" rel="noopener">${icon("pin")}Open location</a>`
        : "";
      return `<li class="inbox-item">
        <div class="inbox-item-head">
          <div class="inbox-item-who"><b>${esc(a.fromName)}</b><span>${HOW[a.reason] ?? "asked for help"}</span></div>
          <span class="chip tiny">${ago(a.createdAt?.toDate?.())}</span>
        </div>
        ${where}
        <div class="inbox-actions">
          <a class="btn danger" href="tel:112">${icon("phone")}Call 112</a>
          ${openLocation}
          <button type="button" class="sm" data-seen="${esc(a.id)}">Mark as seen</button>
        </div>
      </li>`;
    })
    .join("");
  for (const button of document.querySelectorAll("[data-seen]")) {
    button.onclick = async () => {
      button.disabled = true;
      try {
        await call("dismissAlert", { alertId: button.dataset.seen });
        toast("Marked as seen.");
      } catch (error) {
        toast(error.message);
        button.disabled = false;
      }
    };
  }
}
$("#clear-inbox").onclick = async () => {
  if (!confirm(t("Clear all help requests from your inbox?"))) return;
  const btn = $("#clear-inbox");
  btn.disabled = true;
  try {
    await call("dismissAllAlerts");
    toast("Inbox cleared.");
  } catch (error) {
    toast(error.message);
  } finally {
    btn.disabled = false;
  }
};
watchInbox(user.uid, (items) => {
  latest = items;
  drawInbox();
}, () => {});
setInterval(drawInbox, 30_000); // keep "2 min ago" current
if ("Notification" in globalThis && Notification.permission === "default") {
  $("#notify-me").hidden = false;
  $("#notify-me").onclick = async () => {
    const answer = await Notification.requestPermission().catch(() => "denied");
    $("#notify-me").hidden = true;
    toast(answer === "granted" ? "While VIGILIA is open, help requests will also show as a notification." : "Notifications stay off. Help requests still appear here.");
  };
}

const NOT_LOADED = '<li class="muted">Your contacts could not be loaded right now. They will appear here when you are back online.</li>';
watchContacts(user.uid, (list, { known }) => {
  readings.set({ contacts: known ? list : null });
  if (!known) {
    $("#list").innerHTML = NOT_LOADED;
    return;
  }
  list.sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === "accepted" ? -1 : 1));
  $("#list").innerHTML = list.length
    ? list
        .map((c, i) => {
          const status = c.status === "accepted"
            ? '<span class="status ok">Accepted</span>'
            : '<span class="status pending">Invitation pending</span>';
          return `<li><span class="person"><span class="avatar${i % 2 ? " coral" : ""}">${esc(initials(c.name))}</span><b>${esc(c.name)}</b></span>${status}<button type="button" class="sm" data-remove="${esc(c.id)}" aria-label="Remove ${esc(c.name)}">Remove</button></li>`;
        })
        .join("")
    : `<li class="empty">${nothingYet("No contacts yet. Add someone you trust.")}</li>`;
  $("#add").hidden = false;
  $("#add").classList.toggle("primary", !list.length);
  for (const button of document.querySelectorAll("[data-remove]")) {
    button.onclick = async () => {
      if (!confirm(t("Remove this person from your trusted circle?"))) return;
      button.disabled = true;
      try {
        await call("removeContact", { contactId: button.dataset.remove });
        toast("Removed from your trusted circle.");
      } catch (error) {
        toast(error.message);
        button.disabled = false;
      }
    };
  }
}, () => {
  $("#list").innerHTML = NOT_LOADED;
});

const NOBODY = $("#guarding").innerHTML;
watchGuarding(user.uid, (list, { known }) => {
  if (!known) return;
  if (!list.length) {
    $("#guarding").innerHTML = NOBODY; // also after the last person ended the link
    return;
  }
  $("#guarding").innerHTML = list
    .map((g) => `<li><span class="person"><span class="avatar">${esc(initials(g.ownerName))}</span><b>${esc(g.ownerName)}</b></span><span class="status ok">You are their contact</span><button type="button" class="sm" data-leave="${esc(g.id)}" data-contact="${esc(g.contactId)}">Leave</button></li>`)
    .join("");
  for (const button of document.querySelectorAll("[data-leave]")) {
    button.onclick = async () => {
      button.disabled = true;
      try {
        await call("removeContact", { ownerUid: button.dataset.leave, contactId: button.dataset.contact });
        toast("You are no longer their trusted contact.");
        button.closest("li").remove();
      } catch (error) {
        toast(error.message);
        button.disabled = false;
      }
    };
  }
});

$("#add").onclick = () => {
  $("#invite").name.focus();
  $("#invite-panel").scrollIntoView({ behavior: "smooth", block: "center" });
};

onSubmit($("#invite"), async (event) => {
  const form = event.target;
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const made = await call("createInvite", { name: form.name.value.trim() });
    const link = `${location.origin}/invite?code=${made.code}`;
    $("#link").textContent = link;
    $("#made").hidden = false;
    form.reset();
    $("#share").onclick = async () => {
      const text = t(`Would you be my trusted contact on VIGILIA? Open this link: ${link} — it works once, within 7 days.`);
      if (navigator.share) {
        await navigator.share({ title: t("VIGILIA invitation"), text }).catch(() => {});
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
        toast("Invitation copied. Paste it into a message to them.");
      } catch {
        toast("Copying is blocked here. Select the link and copy it.");
      }
    };
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
});
