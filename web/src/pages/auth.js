// Log in, create account, reset password and "check your inbox", chosen by <body data-page>.

import "../i18n.js";
import { LOCAL, account, auth, authMessage, firstUser, profile } from "../firebase.js";
import { toast } from "../ui/shell.js";
import { startCursorEffects } from "../ui/cursor.js";

startCursorEffects();

const $ = (s) => document.querySelector(s);
const page = document.body.dataset.page;
const params = new URLSearchParams(location.search);
const next = params.get("next");
const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : null;

for (const id of ["#to-signup", "#to-login"]) {
  if ($(id) && safeNext) $(id).href += `?next=${encodeURIComponent(safeNext)}`;
}

// Show or hide a password.
for (const button of document.querySelectorAll(".reveal")) {
  button.onclick = () => {
    const input = button.parentElement.querySelector("input");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.setAttribute("aria-pressed", String(show));
    button.setAttribute("aria-label", show ? "Hide password" : "Show password");
  };
}

function fail(error) {
  const box = $("#error");
  box.textContent = typeof error === "string" ? error : authMessage(error);
  box.hidden = false;
}

/** Where to go after signing in: verify the email, get ready, or carry on. */
async function onward(user) {
  if (!user.emailVerified && user.providerData.some((p) => p.providerId === "password")) {
    location.replace(`/verify${safeNext ? `?next=${encodeURIComponent(safeNext)}` : ""}`);
    return;
  }
  const me = await profile(user.uid).catch(() => null);
  location.replace(me?.demoAcknowledged ? safeNext ?? "/app" : `/setup${safeNext ? `?next=${encodeURIComponent(safeNext)}` : ""}`);
}

async function busy(form, work) {
  const button = form.querySelector('button[type="submit"]');
  $("#error") && ($("#error").hidden = true);
  button.disabled = true;
  try {
    await work();
  } catch (error) {
    fail(error);
  } finally {
    button.disabled = false;
  }
}

if (page === "login") loginArt();

/** The 3D V on the log-in page, with the sound, movement and route icons riding its ribbons. */
async function loginArt() {
  const art = document.querySelector(".art-login");
  if (!art) return;
  const pin = (selector, ribbon, at) => {
    const el = art.querySelector(selector);
    return { ribbon, at, onMove: (x, y) => { el.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`; } };
  };
  try {
    const { mountV } = await import("../three/vglass.js");
    art.classList.add(mountV(art, { anchors: [pin(".g-sound", "blue", 0.5), pin(".g-move", "coral", 0.5), pin(".g-route", "clear", 0.56)] }) ? "is-3d" : "is-flat");
  } catch {
    art.classList.add("is-flat"); // the flat V stays
  }
}

if (page === "login") {
  const user = await firstUser;
  if (user) await onward(user);
  const form = $("#form");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    busy(form, async () => {
      const email = form.email.value.trim();
      if (!email || !form.password.value) throw "Enter your email and password.";
      const { user } = await account.signIn(email, form.password.value, form.remember.checked);
      await onward(user);
    });
  });
}

if (page === "signup") {
  const form = $("#form");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    busy(form, async () => {
      const name = form.name.value.trim();
      const email = form.email.value.trim();
      if (!name) throw "Tell us your name, so your trusted contacts know who you are.";
      if (!email) throw "Enter your email address.";
      if (form.password.value.length < 8) throw "Use a password of at least 8 characters.";
      if (form.password.value !== form.confirm.value) throw "The two passwords do not match.";
      if (!form.understand.checked) throw "Please confirm you understand VIGILIA never contacts emergency services by itself.";
      await account.signUp(name, email, form.password.value);
      location.replace(`/verify${safeNext ? `?next=${encodeURIComponent(safeNext)}` : ""}`);
    });
  });
}

if (page === "reset") {
  const form = $("#form");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    busy(form, async () => {
      const email = form.email.value.trim();
      if (!email) throw "Enter the email you signed up with.";
      try {
        await account.reset(email);
      } catch (error) {
        if (error?.code !== "auth/user-not-found") throw error; // never reveal whether an account exists
      }
      $("#sent").hidden = false;
    });
  });
}

if (page === "verify") {
  const user = await firstUser;
  if (!user) location.replace("/login");
  else {
    $("#email").textContent = user.email;
    const check = async () => {
      if (await account.verified().catch(() => false)) await onward(auth.currentUser);
    };
    await check();
    const timer = setInterval(check, 4000);
    addEventListener("pagehide", () => clearInterval(timer));
    $("#resend").onclick = async () => {
      try {
        await account.resendVerification();
        toast(`Sent again to ${user.email}.`);
      } catch (error) {
        toast(authMessage(error));
      }
    };
    $("#change").onclick = async () => {
      await account.signOut();
      location.replace("/signup");
    };
    // On this computer the Auth emulator sends no email; its test endpoint has the link instead.
    if (LOCAL) {
      $("#local").hidden = false;
      $("#local-verify").onclick = async () => {
        try {
          const codes = await fetch("http://127.0.0.1:9099/emulator/v1/projects/demo-vigilia/oobCodes").then((r) => r.json());
          const link = codes.oobCodes?.filter((c) => c.email === user.email && c.requestType === "VERIFY_EMAIL").at(-1)?.oobLink;
          if (!link) {
            await account.resendVerification();
            toast("Prepared a new verification link. Press the button again.");
            return;
          }
          await fetch(link);
          await check();
        } catch (error) {
          toast(`Local verification failed: ${error.message}`);
        }
      };
    }
    $("#continue").onclick = async () => {
      if (await account.verified().catch(() => false)) await onward(auth.currentUser);
      else toast("Not verified yet. Open the link in the email first.");
    };
  }
}
