// Email links may only send people back to VIGILIA's own pages (src/return-url.js).

import { test } from "node:test";
import assert from "node:assert/strict";

import { returnUrl } from "../src/return-url.js";

const HERE = "https://vigilia-preview.example";

test("VIGILIA's own pages are accepted, on its own addresses", () => {
  for (const url of [
    "https://vigilia-skit.vercel.app/setup",
    "https://vigilia-skit-2026.web.app/login",
    "https://vigilia-skit-2026.firebaseapp.com/app",
    `${HERE}/setup`,
    "http://localhost:5000/setup",
    "http://127.0.0.1:5050/login",
  ]) assert.equal(returnUrl(url, HERE), url);
});

test("whatever follows the page is dropped", () => {
  assert.equal(returnUrl("https://vigilia-skit.vercel.app/setup?next=//evil.example#x", HERE), "https://vigilia-skit.vercel.app/setup");
});

test("anything else is refused", () => {
  for (const url of [
    null, undefined, "", "not a url", "/setup", "//evil.example/setup",
    "javascript:alert(1)//setup", "data:text/html,/setup",
    "https://evil.example/setup",
    "https://vigilia-skit.vercel.app.evil.example/setup",
    "https://evil-vigilia-skit.vercel.app/setup",
    "https://vigilia-skit.vercel.app@evil.example/setup",
    "https://user:pass@vigilia-skit.vercel.app/setup",
    "http://vigilia-skit.vercel.app/setup",
    "https://localhost/setup",
    "https://vigilia-skit.vercel.app/research",
    "https://vigilia-skit.vercel.app/setup/../research",
    "https://vigilia-skit.vercel.app/action?mode=resetPassword",
  ]) assert.equal(returnUrl(url, HERE), null, String(url));
});
