/**
 * The band of street at the top of a signed-in page: the stop that page stands for, at the real hour and
 * in the real weather, with the companion in it. When the band is out of sight, the same picture becomes
 * the companion's round window in the corner. Without 3D a still picture and the drawn pet take over.
 */
import { t } from "../i18n.js";
import { mountStreet } from "./living.js";

/** Which stop of the street each page is (STOPS in three/places.js). */
const PLACE = { sessions: "walk", setup: "walk", contacts: "contacts", invite: "contacts", activity: "activity", nearby: "nearby", research: "research", help: "talk", settings: "settings" };
/** The way along the street through the pages: after each one the next feature, and its name there. */
const NEXT = {
  nearby: ["/companion", "Talk to me"], companion: ["/research", "How sure I am"], research: ["/session", "Your walk"], sessions: ["/contacts", "Your people"],
  contacts: ["/activity", "Past walks"], activity: ["/settings", "Privacy"], settings: ["/app#stop-home", "Your door"], help: ["/app", "Back to the start of the street"],
};
const TALK = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 1 0 14 0M12 18v4m-3 0h6"/></svg>';

/** A line under the heading that leads on to the next page of the street. */
export function nextStop(page) {
  const line = document.createElement("p"), [href, name] = NEXT[page];
  line.className = "next-stop";
  line.innerHTML = `<span>Next stop</span> <a href="${href}">${name}</a>`;
  return line;
}

/**
 * @param dock what mountCompanionDock() returned
 * @returns { begin() } to call once somebody is signed in, or null when the page has no band
 */
export function mountPlace(page, dock) {
  const band = document.querySelector(".scene.band");
  if (!band || !PLACE[page]) return null;
  const slot = document.createElement("div"), head = document.createElement("div");
  slot.className = "scene-slot band-slot";
  head.className = "band-head"; // as tall as the band, so that what follows begins below it
  const heading = document.querySelector("main .workspace-heading");
  heading.replaceWith(head);
  head.append(heading, slot);
  if (NEXT[page]) heading.append(nextStop(page));
  let street = null, away = false;

  const talk = document.createElement("button");
  talk.type = "button";
  talk.innerHTML = TALK;
  talk.onclick = () => dock?.setOpen(true, talk);
  const label = () => {
    talk.title = t("Talk to the companion");
    talk.setAttribute("aria-label", talk.title);
  };

  /** The part of the band that nothing covers: beside the heading, or above it where the window is narrow. */
  function room() {
    const all = band.getBoundingClientRect(), box = heading.getBoundingClientRect(), beside = all.right - box.right;
    if (beside > all.width * 0.3) return { x: box.right - all.left + 24, y: 84, w: Math.min(beside, 1100) - 56, h: all.height - 84 - 20 };
    return { x: 16, y: 72, w: all.width - 32, h: Math.max(90, box.top - all.top - 72 - 8) };
  }
  /** The band, or the round window once less than a third of the band can be seen. */
  function show() {
    const scene = street?.scene ?? null, art = dock?.art;
    dock?.dock.classList.toggle("is-beside", Boolean(scene) && !away);
    talk.hidden = !scene; // otherwise the drawn pet is there to be touched
    art?.classList.toggle("is-live", Boolean(scene) && away);
    if (!scene || !art) return;
    scene.look(away ? "face" : PLACE[page], away ? art : band);
  }
  new IntersectionObserver((entries) => {
    const next = entries.at(-1).intersectionRatio < 0.3;
    if (next === away) return;
    away = next;
    show();
  }, { rootMargin: "-80px 0px 0px", threshold: [0.3] }).observe(band);

  return {
    begin() {
      street = mountStreet(band, {
        page: PLACE[page],
        band: true,
        room,
        touched(kind) {
          if (kind === "pet") dock?.setOpen(true, talk);
        },
        opened: show,
        closed: show,
      });
      slot.querySelector(".scene-tools")?.prepend(talk);
      label();
      show();
      addEventListener("vigilia:language", label);
      addEventListener("vigilia:walk-state", ({ detail }) => {
        document.body.classList.toggle("no-band", detail.active);
        street.hold(detail.active); // nothing moves while VIGILIA is listening on a walk
      });
    },
  };
}
