/**
 * English and Kannada. The pages are written in English; in Kannada, every text the page shows
 * (including text the scripts add later) is looked up in a dictionary of exact English strings
 * (./i18n-kn.js), with patterns for text that carries numbers ("3 check-ins"). Text without an
 * entry stays in English. Names, addresses and what people type are never translated.
 *
 * The choice is kept on the device (localStorage) and in the person's profile, and set with the
 * language switch in the top bar or in Settings. `<html lang>` follows it, so screen readers and
 * the Kannada font (design.css) apply.
 */

import { KN, KN_PATTERNS } from "./i18n-kn.js";

const KEY = "vigiliaLang";
export const LANGUAGES = Object.freeze({ en: "English", kn: "ಕನ್ನಡ" });
const ATTRIBUTES = ["placeholder", "aria-label", "title"];
const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "INPUT"]);
const FIELDS = new Set(["INPUT", "TEXTAREA"]); // their placeholders are translated, never their values

/** The choice stored on this device, or null if none was made here. */
export function chosenHere() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function language() {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored in LANGUAGES) return stored;
  } catch {
    /* storage blocked: English */
  }
  return "en";
}

let current = language();
const sources = new WeakMap(); // text node -> { src, out }

/** The Kannada for an English text, or null. */
function lookup(english) {
  const key = english.replace(/\s+/g, " ").trim();
  if (!key) return null;
  if (key in KN) return KN[key];
  for (const [pattern, replace] of KN_PATTERNS) {
    const m = key.match(pattern);
    if (m) return replace(...m.slice(1));
  }
  return null;
}

/** Whether somebody wrote in Kannada letters. */
export const writtenInKannada = (text) => /[\u0C80-\u0CFF]/.test(text ?? "");

/** The Kannada for an English text whatever the page shows (English when there is no entry): a reply to a question
 * written in Kannada is in Kannada too (../assistant/view.js). */
export function kannada(english) {
  return lookup(english) ?? english;
}

/** Translate a string for code that builds text itself (English when there is no entry). */
export function t(english) {
  return current === "kn" ? (lookup(english) ?? english) : english;
}

function render(src) {
  if (current !== "kn") return src;
  const key = src.trim();
  const kn = key ? lookup(key) : null;
  return kn ? src.replace(key, kn) : src;
}

function translateText(node) {
  const value = node.nodeValue;
  const record = sources.get(node);
  const src = record && value === record.out ? record.src : value;
  const out = render(src);
  if (out !== value) node.nodeValue = out;
  sources.set(node, { src, out });
}

function translateElement(el) {
  for (const name of ATTRIBUTES) {
    if (!el.hasAttribute(name)) continue;
    const store = `i18n${name.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase())}`;
    const value = el.getAttribute(name);
    const src = el.dataset[store] !== undefined && value === el.dataset[`${store}Out`] ? el.dataset[store] : value;
    const out = render(src);
    el.dataset[store] = src;
    el.dataset[`${store}Out`] = out;
    if (out !== value) el.setAttribute(name, out);
  }
}

/**
 * A headline split into one element per word for its animation (`data-i18n-whole` holds the
 * English sentence): translated as a whole, then split again the same way.
 */
function translateWhole(el) {
  const whole = el.dataset.i18nWhole;
  const text = current === "kn" ? (lookup(whole) ?? whole) : whole;
  if (el.getAttribute("aria-label") === text && el.dataset.i18nShown === current) return;
  el.dataset.i18nShown = current;
  el.setAttribute("aria-label", text);
  const words = el.querySelectorAll(".word").length ? text.split(/\s+/) : null;
  if (!words) {
    el.textContent = text;
    return;
  }
  el.replaceChildren(...words.flatMap((word, i) => {
    const span = document.createElement("span");
    span.className = "word";
    span.setAttribute("aria-hidden", "true");
    span.dataset.i = String(i);
    span.style.setProperty("--i", String(i));
    span.textContent = word;
    return i ? [document.createTextNode(" "), span] : [span];
  }));
}

/** Translate everything under `root` (and keep doing so as the page changes). */
export function translate(root = document.body) {
  if (!root) return;
  if (root.nodeType === Node.ELEMENT_NODE && root.dataset?.i18nWhole) {
    translateWhole(root);
    return;
  }
  if (root.nodeType === Node.TEXT_NODE) {
    if (!SKIP.has(root.parentElement?.tagName) && !root.parentElement?.closest("[translate=no]")) translateText(root);
    return;
  }
  if (root.nodeType === Node.ELEMENT_NODE && FIELDS.has(root.tagName)) {
    if (!root.closest("[translate=no]")) translateElement(root);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE || SKIP.has(root.tagName) || root.closest?.("[translate=no]")) return;
  translateElement(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => {
      if (n.nodeType !== Node.ELEMENT_NODE) return NodeFilter.FILTER_ACCEPT;
      if (n.getAttribute("translate") === "no") return NodeFilter.FILTER_REJECT;
      if (FIELDS.has(n.tagName)) {
        translateElement(n);
        return NodeFilter.FILTER_REJECT;
      }
      if (SKIP.has(n.tagName)) return NodeFilter.FILTER_REJECT;
      if (n.dataset.i18nWhole) {
        translateWhole(n);
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) translateText(n);
    else translateElement(n);
  }
}

// The tab title ("Log in · VIGILIA"): each part but the name is translated.
let titleSource = null;
function translateTitle() {
  titleSource ??= document.title;
  document.title = current === "kn"
    ? titleSource.split(" · ").map((part) => (part === "VIGILIA" ? part : (lookup(part) ?? part))).join(" · ")
    : titleSource;
}

/** Another title, for a page that changes without loading again. */
export function setTitle(title) {
  titleSource = document.title = title;
  translateTitle();
}

let observer = null;
function watch() {
  if (observer) return;
  observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "characterData") translate(r.target);
      else if (r.type === "attributes") translateElement(r.target);
      else for (const n of r.addedNodes) translate(n);
    }
  });
  observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
}

/** Switch the page (and remember the choice on this device). */
export function setLanguage(next) {
  if (!(next in LANGUAGES)) return;
  current = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* storage blocked: this page only */
  }
  document.documentElement.lang = next;
  translateTitle();
  translate(document.body);
  if (next === "kn") watch();
  dispatchEvent(new CustomEvent("vigilia:language", { detail: next }));
}

/** A button that switches between English and Kannada, placed in each `.lang-slot`. */
export function mountLanguageSwitch(root = document) {
  for (const slot of root.querySelectorAll(".lang-slot")) {
    if (slot.firstChild) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sm lang-switch";
    button.setAttribute("translate", "no");
    const label = () => {
      button.textContent = current === "kn" ? "English" : "ಕನ್ನಡ";
      button.setAttribute("aria-label", current === "kn" ? "Switch to English" : "ಕನ್ನಡಕ್ಕೆ ಬದಲಿಸಿ (Switch to Kannada)");
      button.lang = current === "kn" ? "en" : "kn";
    };
    label();
    button.onclick = () => setLanguage(current === "kn" ? "en" : "kn");
    addEventListener("vigilia:language", label);
    slot.append(button);
  }
}

// On load: apply the saved choice at once (the page was hidden meanwhile; see transitions.js).
document.documentElement.lang = current;
if (current === "kn") {
  translateTitle();
  translate(document.body);
  watch();
}
document.documentElement.classList.remove("i18n-pending");
mountLanguageSwitch();
