/**
 * The plan of a journey, one question at a time: where to, who to tell, which sensors, start. It only shows and hides
 * what ./plan.js and the page already have. The numbers at the top lead to any question at once, so nobody in a hurry
 * has to pass them all.
 */

import { esc, initials } from "../ui/shell.js";

const LAST = 4;

/** The contacts as this question shows them. `people` is null while they are not known. */
export function peopleHtml(people) {
  if (!people) return '<li class="muted">Your contacts could not be loaded. VIGILIA looks again when you ask for help.</li>';
  if (!people.some((c) => c.status === "accepted")) return `<li class="muted">You have no accepted contact yet, so a request would reach nobody. You can still walk, and call 112 yourself.</li>${rows(people)}`;
  return rows(people);
}
const rows = (people) => [...people].sort((a, b) => (b.status === "accepted") - (a.status === "accepted")).map((c) => `<li><span class="avatar" aria-hidden="true">${esc(initials(c.name))}</span><b translate="no">${esc(c.name)}</b><span class="muted">${c.status === "accepted" ? "Gets your request" : "Not accepted yet"}</span></li>`).join("");

/**
 * @param read      () => [[question, name, words, own words?]] for the last page
 * @param onPeople  called when the second question opens
 */
export function mountSteps(root, { read, onPeople, onShow }) {
  const $ = (s) => root.querySelector(s);
  let at = 1;
  function draw() {
    root.dataset.at = String(at);
    for (const step of root.querySelectorAll("[data-step]")) step.hidden = step.dataset.step !== root.dataset.at;
    for (const button of root.querySelectorAll("[data-go]")) {
      if (button.dataset.go === root.dataset.at) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    }
    $("#plan-back").hidden = at === 1;
    $("#plan-next").hidden = at === LAST;
    if (at === LAST) {
      $("#plan-sum").innerHTML = read().map(([step, name, words, own]) => `<div><dt>${name}</dt><dd${own ? ' translate="no"' : ""}>${esc(words)}</dd><button type="button" class="link" data-change="${step}" aria-label="Change: ${name}">Change</button></div>`).join("");
    }
  }
  function go(to, { focus = true } = {}) {
    at = Math.min(LAST, Math.max(1, to));
    draw();
    if (at === 2) onPeople();
    onShow();
    if (!focus) return;
    $(`[data-step="${at}"] h2`).focus({ preventScroll: true });
    scrollTo({ top: 0, behavior: "instant" });
  }
  root.addEventListener("click", ({ target }) => {
    const to = target.closest("[data-go], [data-change]");
    if (to) go(Number(to.dataset.go ?? to.dataset.change));
  });
  $("#plan-back").onclick = () => go(at - 1);
  $("#plan-next").onclick = () => go(at + 1);
  draw();
  return { go, at: () => at };
}
