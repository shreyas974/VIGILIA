// VIGILIA's own handler for Firebase email links: verify an email address, reset a password, or
// undo an email change. The emails point here (the project's action URL), so the links use the
// app's own Firebase settings.

import "../i18n.js";
import { emailLinks, firstUser } from "../firebase.js";
import { returnUrl } from "../return-url.js";
import { onSubmit } from "../ui/forms.js";
import { mountGate } from "../ui/gate.js";

const $ = (s) => document.querySelector(s);
const gate = mountGate("verify");
const params = new URLSearchParams(location.search);
const mode = params.get("mode");
const code = params.get("oobCode") ?? "";
/** The page on the site the person came from, which need not be this copy of VIGILIA. */
const back = returnUrl(params.get("continueUrl"), location.origin);

const MESSAGES = {
  "auth/expired-action-code": "This link has expired. Ask for a new one from VIGILIA.",
  "auth/invalid-action-code": "This link was already used or is not valid. If your email is verified, just log in.",
  "auth/user-disabled": "This account has been disabled.",
  "auth/user-not-found": "There is no account for this link any more.",
  "auth/weak-password": "Use a password of at least 8 characters.",
  "auth/network-request-failed": "No connection. Check your internet and try again.",
};
const say = (title, text) => {
  $("#title").textContent = title;
  $("#sub").textContent = text;
};
const failed = (error) => {
  say("That link didn't work", MESSAGES[error?.code] ?? (error?.message || "Something went wrong."));
  gate.mood("reassuring");
};

async function done(href, label) {
  $("#next").href = href;
  $("#next").textContent = label;
  $("#next").hidden = false;
}

try {
  if (!code) throw { code: "auth/invalid-action-code" };
  if (mode === "verifyEmail") {
    await emailLinks.verify(code);
    say("Email verified", "Thanks. Your VIGILIA account is ready.");
    gate.mood("celebrating");
    if (back) {
      await done(back, "Continue");
    } else {
      const user = await firstUser;
      await user?.reload().catch(() => {}); // the address is verified either way
      await done(user ? "/setup" : "/login", user ? "Set up VIGILIA" : "Log in");
    }
  } else if (mode === "resetPassword") {
    const email = await emailLinks.resetEmailFor(code);
    say("Choose a new password", `For ${email}.`);
    $("#reset").hidden = false;
    onSubmit($("#reset"), async (event) => {
      const form = event.target;
      const box = $("#error");
      box.hidden = true;
      if (form.password.value.length < 8) return Object.assign(box, { hidden: false, textContent: MESSAGES["auth/weak-password"] });
      if (form.password.value !== form.confirm.value) return Object.assign(box, { hidden: false, textContent: "The two passwords do not match." });
      try {
        await emailLinks.setPassword(code, form.password.value);
        $("#reset").hidden = true;
        say("Password changed", "You can log in with your new password now.");
        gate.mood("celebrating");
        await done(back ?? "/login", "Log in");
      } catch (error) {
        Object.assign(box, { hidden: false, textContent: MESSAGES[error?.code] ?? error.message });
      }
    });
  } else if (mode === "recoverEmail") {
    const info = await emailLinks.check(code);
    await emailLinks.verify(code);
    say("Email change undone", `Your sign-in email is ${info.data.email} again. If you didn't change it, reset your password.`);
    await done("/reset", "Reset password");
  } else {
    throw { code: "auth/invalid-action-code" };
  }
} catch (error) {
  failed(error);
  if (error?.code === "auth/network-request-failed") {
    await done(location.href, "Try again"); // the link was not used, so it still works
  } else {
    await done(new URL("/login", back ?? location.origin).href, "Go to log in");
  }
}

