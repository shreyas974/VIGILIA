// Log in, create account, reset password and "check your inbox", chosen by <body data-page>.

import "../i18n.js";
import { LOCAL, account, auth, authMessage, firstUser, profile } from "../firebase.js";
import { onSubmit } from "../ui/forms.js";
import { toast } from "../ui/shell.js";
import { mountAmbient } from "../ui/ambient.js";
import { mountLiquidGlass } from "../ui/glass.js";
import { startCursorEffects } from "../ui/cursor.js";

mountAmbient();
mountLiquidGlass();
startCursorEffects();

const $ = (s) => document.querySelector(s);
const page = document.body.dataset.page;
const params = new URLSearchParams(location.search);
const next = params.get("next");
const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : null;
/** An address on this site that keeps where the person was going. */
const withNext = (path, more = {}) => {
  const query = new URLSearchParams({ ...more, ...(safeNext && { next: safeNext }) }).toString();
  return query ? `${path}?${query}` : path;
};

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
    location.replace(withNext("/verify"));
    return;
  }
  // No answer (no connection, or a slow one) does not mean a new person: the app looks again itself.
  const unknown = { demoAcknowledged: true };
  const late = new Promise((resolve) => setTimeout(resolve, 5000, unknown));
  const me = await Promise.race([profile(user.uid), late]).catch(() => unknown);
  location.replace(me?.demoAcknowledged ? safeNext ?? "/app" : withNext("/setup"));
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
if (page === "signup") signupArt();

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
    art.classList.add(mountV(art, { anchors: [pin(".g-sound", "blue", 0.5), pin(".g-move", "coral", 0.3), pin(".g-route", "clear", 0.56)] }) ? "is-3d" : "is-flat");
  } catch {
    art.classList.add("is-flat"); // the flat V stays
  }
}

/** The 3D glass V on the sign-up page, lazily mounted beside the form. */
async function signupArt() {
  const art = document.querySelector(".art-signup");
  if (!art || matchMedia("(max-width: 720px)").matches) return;
  try {
    const { mountV } = await import("../three/vglass.js");
    art.classList.add(mountV(art, { scale: 0.96 }) ? "is-3d" : "is-flat");
  } catch {
    art.classList.add("is-flat");
  }
}

if (page === "login") {
  const form = $("#form");
  onSubmit(form, () => {
    busy(form, async () => {
      const email = form.email.value.trim();
      if (!email || !form.password.value) throw "Enter your email and password.";
      const { user } = await account.signIn(email, form.password.value, form.remember.checked);
      await onward(user);
    });
  });
  const user = await firstUser;
  if (user) await onward(user);
}

if (page === "signup") {
  const form = $("#form");
  onSubmit(form, () => {
    busy(form, async () => {
      const name = form.name.value.trim();
      const email = form.email.value.trim();
      if (!name) throw "Tell us your name, so your trusted contacts know who you are.";
      if (!email) throw "Enter your email address.";
      if (form.password.value.length < 8) throw "Use a password of at least 8 characters.";
      if (form.password.value !== form.confirm.value) throw "The two passwords do not match.";
      if (!form.understand.checked) throw "Please confirm you understand VIGILIA never contacts emergency services by itself.";
      await account.signUp(name, email, form.password.value);
      location.replace(withNext("/verify", account.emailSent ? {} : { unsent: "1" }));
    });
  });
}

if (page === "reset") {
  const form = $("#form");
  onSubmit(form, () => {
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
    /** Say honestly whether an email is on its way; at sign-up it may not have gone out. */
    const showSent = (sent) => {
      $("#title").textContent = sent ? "Check your inbox" : "Verify your email";
      $("#sub").textContent = sent ? "We've sent a verification email to" : "The email could not be sent just now. Press Resend email.";
      $("#hint").hidden = !sent;
    };
    if (params.has("unsent")) showSent(false);
    const check = async () => {
      if (await account.verified().catch(() => false)) await onward(auth.currentUser);
    };
    await check();
    const timer = setInterval(check, 4000);
    addEventListener("pagehide", () => clearInterval(timer));
    $("#resend").onclick = async () => {
      try {
        await account.resendVerification();
        showSent(true);
        toast(`Sent again to ${user.email}.`);
      } catch (error) {
        toast(authMessage(error));
      }
    };
    $("#change").onclick = async () => {
      try {
        await account.signOut();
        location.replace("/signup");
      } catch (error) {
        toast(error.message);
      }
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
      try {
        if (await account.verified()) await onward(auth.currentUser);
        else toast("Not verified yet. Open the link in the email first.");
      } catch (error) {
        toast(authMessage(error)); // could not ask: that is not the same as "not verified"
      }
    };
  }
}
