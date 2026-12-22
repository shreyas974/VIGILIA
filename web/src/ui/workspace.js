// Presentation for signed-in pages only. Never touches permissions, storage or the engine.
const META = {
 en: {
  eyebrow:"YOUR WORKSPACE", companion:"AI Companion", guideHint:"Speak or use pictures.", talk:"Talk or tap", choosePet:"Choose your pet", customisePet:"Name and collar",
 },
 kn: {
  eyebrow:"ನಿಮ್ಮ ಕಾರ್ಯಕ್ಷೇತ್ರ", companion:"ಎಐ ಸಹಚರ", guideHint:"ಮಾತಾಡಿ ಅಥವಾ ಚಿತ್ರಗಳನ್ನು ಬಳಸಿ.", talk:"ಮಾತಾಡಿ ಅಥವಾ ಒತ್ತಿ", choosePet:"ನಿಮ್ಮ ಪ್ರಾಣಿಯನ್ನು ಆರಿಸಿ", customisePet:"ಹೆಸರು ಮತ್ತು ಕಾಲರ್",
 },
};
const PAGES = {
 en: {
  home:["Overview","Your starting point","home"], sessions:["Walk","Your walk companion","walk"],
  contacts:["Trusted circle","People you choose","contacts"], activity:["Activity","Your session records","activity"],
  nearby:["Nearby help","Bengaluru help directory","nearby"], settings:["Settings","Your preferences","settings"],
  help:["Help","How VIGILIA works","help"], research:["Research","Evidence and limits","research"],
  setup:["Getting ready","Before your first walk","shield"], invite:["Invitation","Trusted circle","mail"],
  companion:["AI Companion","On-device voice guide","pet"],
 },
 kn: {
  home:["ಅವಲೋಕನ","ನಿಮ್ಮ ಆರಂಭದ ಸ್ಥಳ"], sessions:["ನಡಿಗೆ","ನಡಿಗೆಯ ಸಂಗಾತಿ"],
  contacts:["ನಂಬಿಕೆಯ ವಲಯ","ನೀವು ಆಯ್ಕೆ ಮಾಡಿದ ಜನರು"], activity:["ಚಟುವಟಿಕೆ","ನಿಮ್ಮ ಸೆಷನ್ ದಾಖಲೆಗಳು"],
  nearby:["ಹತ್ತಿರದ ಸಹಾಯ","ಬೆಂಗಳೂರು ಸಹಾಯ ಪಟ್ಟಿ"], settings:["ಸೆಟ್ಟಿಂಗ್‌ಗಳು","ನಿಮ್ಮ ಆಯ್ಕೆಗಳು"],
  help:["ಸಹಾಯ","VIGILIA ಹೇಗೆ ಕೆಲಸ ಮಾಡುತ್ತದೆ"], research:["ಸಂಶೋಧನೆ","ಸಾಕ್ಷ್ಯ ಮತ್ತು ಮಿತಿಗಳು"],
  setup:["ಸಿದ್ಧತೆ","ಮೊದಲ ನಡಿಗೆಗೆ ಮೊದಲು"], invite:["ಆಹ್ವಾನ","ನಂಬಿಕೆಯ ವಲಯ"],
  companion:["ಎಐ ಸಹಚರ","ಸಾಧನದಲ್ಲೇ ಧ್ವನಿ ಮಾರ್ಗದರ್ಶಿ"],
 },
};

export function workspaceLinks(routes,page,icon,badge) {
 return routes.map(([id,href,label,glyph])=>`<a href="${href}" data-nav="${id}"${page===id?' aria-current="page"':''}>${icon(glyph)}<span>${label}</span>${id==="contacts"?badge:""}</a>`).join("");
}
export function mountWorkspace(page,icon) {
 const main=document.querySelector("main.content");
 const mainIcon=(PAGES.en[page] ?? PAGES.en.home)[2];
 document.body.dataset.workspace=page;
 // Keep existing heading and component IDs. Each session state gets the same visual system.
 const selector=page==="sessions"||page==="settings"?"main > [data-view]":"main > section[aria-labelledby]";
 for(const section of document.querySelectorAll(selector)) {
  const heading=section.querySelector("h1");
  if(!heading) continue;
  if(page==="home") continue;
  const head=heading.closest(".page-head, .spread, .session-bar") ?? heading.parentElement;
  head.classList.add("workspace-heading");
  const label=document.createElement("span");
  label.className="work-topic";label.dataset.workspaceWord="topic";label.translate=false;
  heading.before(label);
  const emblem=document.createElement("span");
  emblem.className="work-emblem";emblem.setAttribute("aria-hidden","true");
  emblem.innerHTML=icon(mainIcon);
  head.append(emblem);
 }
 const menu=document.querySelector(".workspace-menu");
 if(menu) {
   document.addEventListener("click", (e)=>{ if(menu.open&&!menu.contains(e.target)) menu.open=false; });
   menu.addEventListener("keydown", (e)=>{ if(e.key==="Escape"&&menu.open) {menu.open=false;menu.querySelector("summary").focus();} });
 }
 function translate() {
   const lang=document.documentElement.lang==="kn"?"kn":"en";
   const m=META[lang];
   const [pageName,topic]=PAGES[lang][page]??PAGES[lang].home;
   const labels={...m,page:pageName,topic};
   for(const node of document.querySelectorAll("[data-workspace-word]")) {
     node.textContent=labels[node.dataset.workspaceWord]??"";
   }
 }
 translate();
 addEventListener("vigilia:language",translate);
 if(main) main.dataset.layout=page;
}
