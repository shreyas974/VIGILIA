// Log in, create account, reset password and "check your inbox", chosen by <body data-page>.
// The first three change into each other without loading again, so the harbour behind them keeps moving.

import { setTitle } from "../i18n.js";
import { LOCAL, account, auth, authMessage, firstUser, profile } from "../firebase.js";
import { onSubmit } from "../ui/forms.js";
import { toast } from "../ui/toast.js";
import { mountGate } from "../ui/gate.js";

const $ = (s) => document.querySelector(s);
let params = new URLSearchParams(location.search);
/** Where the person was going, if that is an address on this site. */
function wanted() {
  const next = params.get("next");
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : null;
}
/** An address on this site that keeps where the person was going. */
const withNext = (path, more = {}) => {
  const next = wanted(), query = new URLSearchParams({ ...more, ...(next && { next }) }).toString();
  return query ? `${path}?${query}` : path;
};

const gate = mountGate(document.body.dataset.page);

/** The test copy keeps its own accounts and starts empty each time: say so, and where the real one is. */
function testCopyNotice() {
  const link = document.createElement("a");
  link.href = `http://localhost:${location.port}/login`; // the same pages with the real project, see firebase-config.js
  link.textContent = "Log in to the real VIGILIA";
  return ["This is the test copy on this computer, and it has no account with that email. Create one below, or use your real account:", " ", link];
}

function fail(error) {
  const box = $("#error");
  if (LOCAL && error?.code === "auth/user-not-found") box.replaceChildren(...testCopyNotice());
  else box.textContent = typeof error === "string" ? error : authMessage(error);
  box.hidden = false;
  gate.mood("error", 2600);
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
  location.replace(me?.demoAcknowledged ? wanted() ?? "/app" : withNext("/setup"));
}

async function busy(form, work) {
  const button = form.querySelector('button[type="submit"]');
  $("#error").hidden = true;
  button.disabled = true;
  try {
    await work();
  } catch (error) {
    fail(error);
  } finally {
    button.disabled = false;
  }
}

const pages = {
  async login() {
    const form = $("#form");
    onSubmit(form, () => {
      busy(form, async () => {
        const email = form.email.value.trim();
        if (!email || !form.password.value) throw "Enter your email and password.";
        const { user } = await account.signIn(email, form.password.value, form.remember.checked);
        gate.mood("celebrating");
        await onward(user);
      });
    });
    const user = await firstUser;
    if (user) await onward(user);
  },

  signup() {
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
        gate.mood("celebrating");
        location.replace(withNext("/verify", account.emailSent ? {} : { unsent: "1" }));
      });
    });
  },

  reset() {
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
        gate.mood("reassuring", 4000);
      });
    });
  },

  async verify() {
    const user = await firstUser;
    if (!user) return location.replace("/login");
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
  },
};

/** Everything a card needs once it is on the page. */
async function enter() {
  for (const link of document.querySelectorAll("a[data-soft]")) link.href = withNext(link.pathname);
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
  await pages[document.body.dataset.page]();
}

const SOFT = new Set(["/login", "/signup", "/reset"]);
let turn = 0;
/** Puts another of the three forms in place of this one; if anything is unusual, opens it the ordinary way. */
async function change(url, { back = false } = {}) {
  const mine = (turn += 1);
  try {
    const response = await fetch(url.pathname, { headers: { accept: "text/html" } });
    if (!response.ok || !SOFT.has(new URL(response.url).pathname.replace(/\.html$/, ""))) throw new Error(`${response.status}`);
    const next = new DOMParser().parseFromString(await response.text(), "text/html");
    const card = next.querySelector(".gate-card"), page = next.body.dataset.page;
    if (!card || !pages[page]) throw new Error("not a form");
    if (mine !== turn) return; // another link was pressed meanwhile
    if (!back) history.pushState(null, "", url);
    params = url.searchParams;
    document.body.dataset.page = page;
    card.classList.add("is-new");
    $(".gate-card").replaceWith(document.adoptNode(card));
    setTitle(next.title);
    gate.go(page);
    scrollTo({ top: 0, behavior: "instant" });
    $("#title").focus({ preventScroll: true }); // read out, like a new page
    await enter();
  } catch {
    if (mine === turn) location.assign(url);
  }
}
document.addEventListener("click", (event) => {
  const link = event.target.closest?.("a[data-soft]");
  if (!link || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  change(new URL(link.href));
});
addEventListener("popstate", () => change(new URL(location.href), { back: true }));

await enter();
