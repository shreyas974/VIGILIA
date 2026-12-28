/**
 * The small voice control under the top bar, on every page. It is there whenever the microphone is on, with one button
 * that switches it off, and it shows what VIGILIA says when the conversation is not open. It sits in the
 * page's own flow (../ui/connection-banner.js), so it never covers "I need help" or "Call 112". The ring follows the real
 * loudness of the microphone or of the voice.
 */

import { showIn, statusStack } from "../ui/connection-banner.js";
import { stillness } from "../ui/graphics.js";
import { icon } from "../ui/icons.js";
import { STATES, entryView } from "./view.js";

/** @param open () => true while the conversation itself is on the screen */
export function mountStrip(companion, open) {
  const { client } = companion, stack = statusStack(), still = stillness();
  const strip = document.createElement("section");
  strip.className = "voice-strip";
  strip.setAttribute("aria-label", "Voice");
  strip.innerHTML = `<span class="voice-ring" aria-hidden="true"></span>
    <div class="voice-words"><p class="voice-state" role="status"><b></b> <span></span></p><ol aria-live="polite"></ol></div>
    <div class="voice-actions"><button type="button" class="sm" data-hush>${icon("stop")}<span>Stop speaking</span></button>
      <button type="button" class="sm" data-off>${icon("mic")}<span>Switch microphone off</span></button>
      <button type="button" class="icon-button ghost" data-close aria-label="Hide">${icon("x")}</button></div>`;
  strip.hidden = true;
  stack.append(strip);
  const $ = (s) => strip.querySelector(s), said = $("ol");
  let shown = false; // something was said here that has not been put away

  function draw() {
    const now = companion.doing, on = client.listening;
    strip.dataset.state = document.documentElement.dataset.voice = now;
    $("b").textContent = STATES[now];
    $(".voice-state span").textContent = client.live ? "Live with Gemini: your voice goes to Google." : on ? (now === "waiting" ? "Microphone on. Sounds are still noticed during a journey." : "Microphone on. Sounds are not judged while we talk.") : "";
    $("[data-off]").hidden = !on || companion.holding;
    $("[data-hush]").hidden = now !== "speaking";
    $("[data-close]").hidden = on || !shown;
    if (open()) shown = false;
    said.hidden = !shown;
    showIn(stack, strip, on || shown);
  }
  const say = (view) => {
    if (open()) return;
    shown = true;
    said.replaceChildren(view);
    draw();
  };
  companion.addEventListener("entry", ({ detail }) => detail.who === "it" && say(entryView(detail, (action) => {
    shown = false;
    companion.press(action);
  })));
  companion.addEventListener("working", ({ detail }) => say(entryView({ who: "it", text: [detail.text] })));

  let moving = 0;
  function ring() {
    const level = still.matches ? 0 : client.level();
    document.documentElement.style.setProperty("--voice-level", level.toFixed(2));
    moving = client.listening || client.playing.size ? setTimeout(() => requestAnimationFrame(ring), 50) : 0;
  }
  companion.addEventListener("state", () => {
    draw();
    moving ||= requestAnimationFrame(ring);
  });
  companion.addEventListener("handsfree", draw);
  $("[data-off]").onclick = () => (client.live ? companion.talkLive(false) : companion.handsfree(false));
  $("[data-hush]").onclick = () => companion.quiet();
  $("[data-close]").onclick = () => {
    shown = false;
    companion.talk.set({ held: false });
    draw();
  };
  return { draw };
}
