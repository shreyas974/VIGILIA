// Landing page: the interactive practice street, the Guide anyone can try without an
// account (picture cards, push-to-talk on the device, optional read-aloud; nothing is saved or
// sent), the check-in moment (its two answers explain themselves), the research table, and
// "Open your app" for people already signed in.

import "../i18n.js";
import { resultsTable } from "../research.js";
import { toast } from "../ui/toast.js";
import { mountThemeSwitch } from "../ui/theme.js";
import { mountGuide } from "../guide/panel.js";
import { say } from "../guide/strings.js";

const $ = (s) => document.querySelector(s);

// The experimental conversation stays on this computer; hosted pages don't advertise it.
if (location.hostname === "127.0.0.1") {
  const local = document.createElement("a");
  local.className = "primary btn lg local-live-voice";
  local.href = "http://127.0.0.1:5160/conversation";
  local.setAttribute("translate","no");
  const labelLive = () => { local.textContent = document.documentElement.lang === "kn" ? "ಸ್ಥಳೀಯ ಧ್ವನಿ ಸಂಭಾಷಣೆ (ಇಂಗ್ಲಿಷ್)" : "Meet your AI companion (local)"; };
  labelLive();
  addEventListener("vigilia:language",labelLive);
  $("#hero-actions")?.prepend(local);
}

mountThemeSwitch();

// The Guide keeps its own localized labels. The practice scene has no service or sensor access.
const lang = () => document.documentElement.lang === "kn" ? "kn" : "en";
const section = $("#guide");
section.setAttribute("translate", "no");
section.innerHTML = '<h2 id="guide-title" class="visually-hidden" tabindex="-1"></h2><p class="sub" data-guide-intro></p><div class="guide-root"></div>';
const guide = mountGuide(section.querySelector(".guide-root"), { mode: "public", page: "landing", voiceFirst:true });
const heroEmergency = $("#hero-actions .street-emergency");
const secondarySlot = section.querySelector(".guide-secondary-slot");
if (heroEmergency && secondarySlot) {
  secondarySlot.append(heroEmergency);
  if (!$("#hero-actions .local-live-voice")) $("#hero-actions").hidden = true;
}
const stage = $(".street-stage");
let scene = null, selected = "depart", user = null;
const words = {
  en: {
    overline:"The walk companion",title:"A light on",accent:"the way home",
    intro:"Tell me what you need, or tap a picture. I can help you plan a walk, check in at a time you choose, or find nearby help.",
    talk:"Talk or tap",emergency:"Call 112",limit:"A student research prototype, not an emergency service.",
    signup:"Create your account to start a real walk ↗",open:"Open your app ↗",preview:"A practice walk",fictional:"Illustration · Not a real route",
    depart:"Start",check:"Check in",arrive:"Arrive",stages:"Practice walk stages",
    departReply:"Ready when you are. Set a time for me to check in.",
    checkReply:"How are you doing? In a real walk, choose ‘I’m okay’ or ask for help.",
    arriveReply:"You’ve arrived. End your walk to stop the session.",
  },
  kn: {
    overline:"ನಡಿಗೆಯ ಸಂಗಾತಿ",title:"ಮನೆಯ ದಾರಿಯಲ್ಲಿ",accent:"ಒಂದು ಬೆಳಕು",
    intro:"ಏನು ಬೇಕು ಎಂದು ಹೇಳಿ ಅಥವಾ ಚಿತ್ರವನ್ನು ಒತ್ತಿ. ನಡಿಗೆ ಆರಂಭಿಸಲು, ನಿಮ್ಮನ್ನು ವಿಚಾರಿಸುವ ಸಮಯವನ್ನು ನಿಗದಿಪಡಿಸಲು ಅಥವಾ ಹತ್ತಿರದ ಸಹಾಯ ಹುಡುಕಲು ನೆರವಾಗುತ್ತೇನೆ.",
    talk:"ಮಾತಾಡಿ ಅಥವಾ ಒತ್ತಿ",emergency:"112 ಗೆ ಕರೆ ಮಾಡಿ",limit:"ಇದು ವಿದ್ಯಾರ್ಥಿಗಳ ಸಂಶೋಧನಾ ಮಾದರಿ, ತುರ್ತು ಸೇವೆಯಲ್ಲ.",
    signup:"ನಡಿಗೆ ಆರಂಭಿಸಲು ಖಾತೆ ರಚಿಸಿ ↗",open:"ನಿಮ್ಮ ಆ್ಯಪ್ ತೆರೆಯಿರಿ ↗",preview:"ಅಭ್ಯಾಸದ ನಡಿಗೆ",fictional:"ಚಿತ್ರಣ · ನಿಜವಾದ ಮಾರ್ಗವಲ್ಲ",
    depart:"ಆರಂಭಿಸಿ",check:"ವಿಚಾರಣೆ",arrive:"ತಲುಪಿ",stages:"ಅಭ್ಯಾಸದ ನಡಿಗೆಯ ಹಂತಗಳು",
    departReply:"ನೀವು ಸಿದ್ಧರಾದಾಗ ಆರಂಭಿಸಿ. ನಿಮ್ಮನ್ನು ವಿಚಾರಿಸಲು ಸಮಯ ಆರಿಸಿ.",
    checkReply:"ನೀವು ಹೇಗಿದ್ದೀರಿ? ನಿಜವಾದ ನಡಿಗೆಯಲ್ಲಿ ‘ನಾನು ಚೆನ್ನಾಗಿದ್ದೇನೆ’ ಎಂದು ಆಯ್ಕೆ ಮಾಡಿ ಅಥವಾ ಸಹಾಯ ಕೇಳಿ.",
    arriveReply:"ನೀವು ತಲುಪಿದ್ದೀರಿ. ಸೆಷನ್ ನಿಲ್ಲಿಸಲು ನಡಿಗೆಯನ್ನು ಮುಗಿಸಿ.",
  },
};
function label() {
  const copy = words[lang()];
  section.querySelector("#guide-title").textContent = say(lang(), "guide.title");
  section.querySelector("[data-guide-intro]").textContent = say(lang(), "guide.intro");
  $("#street-status").dataset.streetCopy = `${selected}Reply`;
  $("#hero-start").dataset.streetCopy = user ? "open" : "signup";
  $(".street-steps").setAttribute("aria-label", copy.stages);
  for (const node of document.querySelectorAll("[data-street-copy]")) {
    const value = copy[node.dataset.streetCopy];
    if (node.textContent !== value) node.textContent = value;
  }
}
label();
addEventListener("vigilia:language", label);
$("#try-guide").addEventListener("click", () => {
  section.querySelector("#guide-title").focus({ preventScroll:true });
});
for (const button of document.querySelectorAll("[data-street-step]")) {
  button.addEventListener("click", () => {
    selected=button.dataset.streetStep;
    for(const b of document.querySelectorAll("[data-street-step]")) b.setAttribute("aria-pressed", String(b===button));
    scene?.step(selected);
    label();
  });
}
const observer = new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return;
  observer.disconnect();
  import("../three/street-scene.js").then(({ createStreet }) => { scene=createStreet(stage); scene?.step(selected); }).catch(() => {});
});
if (!matchMedia("(prefers-reduced-motion: reduce)").matches && !navigator.connection?.saveData) observer.observe(stage);
guide.startOnEntry(); // only one turn and only after prior opt-in and existing browser permission

for (const button of document.querySelectorAll("[data-check]")) {
  button.onclick = () => toast(button.dataset.check === "ok"
    ? "In a session, this tells VIGILIA you are fine, and it calms down."
    : "In a session, this sends a help request to your accepted contacts in their VIGILIA app, then offers to share your location.");
}

$("#research-table").innerHTML = resultsTable();

// Firebase only to swap the sign-up buttons for signed-in people: loaded after the page is drawn,
// so nothing above waits for it.
const { firstUser } = await import("../firebase.js");
user = await firstUser;
if (user) {
  for (const id of ["#nav-start", "#hero-start", "#close-start"]) {
    $(id).href = "/app";
    if (id !== "#hero-start") $(id).textContent = "Open your app";
  }
  $("#nav-login").hidden = true;
  label();
}
