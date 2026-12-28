// Accept or decline an invitation to be someone's trusted contact. Signed-out visitors log in
// first and come back here.

import "../i18n.js";
import { call } from "../firebase.js";
import { mountPeek } from "../ui/gate.js";
import { appShell, icon } from "../ui/shell.js";

await appShell("invite");
mountPeek();
const $ = (s) => document.querySelector(s);
for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon);
const code = new URLSearchParams(location.search).get("code") ?? "";

/** Nothing more to do here: one way on. */
function goHome() {
  Object.assign($("#done"), { href: "/app", textContent: "Go to Home", hidden: false });
  $("#means").hidden = true;
}

try {
  if (!code) throw new Error("This link is not complete. Open the whole link you were sent, or ask for a new one.");
  const invite = await call("peekInvite", { code });
  $("#title").textContent = `${invite.ownerName} invited you as a trusted contact.`;
  $("#sub").textContent = `This is a one-time invitation to join their trusted circle on VIGILIA. It expires on ${new Date(invite.expiresAt).toLocaleDateString()}.`;
  $("#choices").hidden = $("#means").hidden = false;
} catch (error) {
  goHome();
  $("#title").textContent = "This invitation can't be used.";
  $("#sub").textContent = error.message;
}
$("#accept").onclick = async () => {
  try {
    const done = await call("acceptInvite", { code });
    $("#title").textContent = `You're now ${done.ownerName}'s trusted contact.`;
    $("#sub").textContent = "You can leave their circle at any time from Contacts.";
    $("#choices").hidden = true;
    $("#done").hidden = false;
  } catch (error) {
    $("#sub").textContent = error.message;
  }
};
$("#decline").onclick = async () => {
  try {
    await call("declineInvite", { code });
    $("#title").textContent = "Invitation declined.";
    $("#sub").textContent = "Nothing was shared. The person who invited you will see the invitation gone.";
    $("#choices").hidden = true;
    goHome();
  } catch (error) {
    $("#sub").textContent = error.message;
  }
};
