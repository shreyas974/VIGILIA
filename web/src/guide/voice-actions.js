// Closed grammar for operational voice. These IDs are data, never selectors from speech.
const TEXT = {
 open: ["open it","go ahead","open that","ತೆರೆಯಿರಿ"],
 close: ["close the guide","close guide","ಮಾರ್ಗದರ್ಶಿ ಮುಚ್ಚಿ"],
 light: ["light mode","switch to light mode","use light theme","ಬೆಳಕಿನ ಥೀಮ್"],
 dark: ["dark mode","switch to dark mode","use dark theme","ಕತ್ತಲೆ ಥೀಮ್"],
 english: ["switch to english","use english","ಇಂಗ್ಲಿಷ್‌ಗೆ ಬದಲಿಸಿ"],
 kannada: ["switch to kannada","use kannada","ಕನ್ನಡಕ್ಕೆ ಬದಲಿಸಿ"],
 hospitals: ["show hospitals","show me hospitals","ಹತ್ತಿರದ ಆಸ್ಪತ್ರೆ ತೋರಿಸಿ"],
 police: ["show police stations","show police","ಪೊಲೀಸ್ ಠಾಣೆ ತೋರಿಸಿ"],
 pharmacies: ["show pharmacies","show me pharmacies","ಔಷಧ ಅಂಗಡಿ ತೋರಿಸಿ"],
 all: ["show all activity","show all alerts","ಎಲ್ಲಾ ಚಟುವಟಿಕೆ ತೋರಿಸಿ"],
 checks: ["show check ins","show my check ins","ಚೆಕ್ ಇನ್ ತೋರಿಸಿ"],
 profile: ["show my profile","open profile","ಪ್ರೊಫೈಲ್ ತೋರಿಸಿ"],
 privacy: ["show privacy settings","show privacy","ಗೌಪ್ಯತೆ ತೋರಿಸಿ"],
 permissions: ["show permissions","ಅನುಮತಿ ತೋರಿಸಿ"],
 pet: ["change my pet","change the pet","choose a pet","ಪ್ರಾಣಿ ಬದಲಿಸಿ"],
 faq: ["show help","open help","ಸಹಾಯ ಪುಟ ತೆರೆಯಿರಿ"],
 study: ["show the research","open research","ಸಂಶೋಧನೆ ತೆರೆಯಿರಿ"],
 okay: ["i m okay","im okay","i am okay","i am fine","ನಾನು ಚೆನ್ನಾಗಿದ್ದೇನೆ","ನಾನು ಸರಿಯಾಗಿದ್ದೇನೆ"],
 stopReminder: ["stop the reminder","stop reminder","ಜ್ಞಾಪನೆ ನಿಲ್ಲಿಸಿ"],
 end: ["end my walk","end walk","finish my walk","i have arrived","i ve arrived","ನಡಿಗೆ ಮುಗಿಸಿ","ತಲುಪಿದೆ"],
 confirmEnd: ["confirm end walk","confirm end my walk","ನಡಿಗೆ ಮುಗಿಸಲು ಖಚಿತಪಡಿಸಿ"],
 help: ["i need help","help me","show help options","call 112","call emergency services","ಸಹಾಯ ಬೇಕು","ಸಹಾಯ ಮಾಡಿ","112 ಗೆ ಕರೆ ಮಾಡಿ"],
 keep: ["keep walking","cancel","ರದ್ದು ಮಾಡಿ","ನಡಿಗೆ ಮುಂದುವರಿಸಿ"],
 stopSharing: ["stop sharing","stop sharing my location","ಸ್ಥಳ ಹಂಚಿಕೆ ನಿಲ್ಲಿಸಿ"],
};
const lookup = new Map(Object.entries(TEXT).flatMap(([key, values]) => values.map(v=>[v,key])));
export function voiceAction(text) {
 const normalized = String(text ?? "").slice(0,200).normalize("NFKC").toLowerCase()
   .replace(/[^\p{L}\p{N}\p{M}]+/gu," ").trim().replace(/\s+/g," ");
 return lookup.get(normalized) ?? null;
}
export const PAGE_TOOLS = Object.freeze({
 hospitals:["nearby","/nearby","[data-kind=hospital]"], police:["nearby","/nearby","[data-kind=police]"], pharmacies:["nearby","/nearby","[data-kind=pharmacy]"],
 all:["activity","/activity","[data-filter=all]"], checks:["activity","/activity","[data-filter=check]"],
 profile:["settings","/settings","[data-tab=profile]"], privacy:["settings","/settings","[data-tab=privacy]"], permissions:["settings","/settings","[data-tab=permissions]"],
 pet:["settings","/settings","[data-tab=companion]"],
 faq:["help","/help",null], study:["research","/research",null],
});
export function pageTool(id) { return Object.hasOwn(PAGE_TOOLS,id) ? PAGE_TOOLS[id] : null; }
// Deep links can select a harmless view only, never acquire permissions or send or edit anything.
export function selectPageTool(document, id, page) {
 const tool=pageTool(id);
 if(!tool || tool[0]!==page || !tool[2]) return false;
 const control=document.querySelector(tool[2]);
 if (!control || control.disabled || control.closest("[hidden]")) return false;
 control.click();
 return true;
}
