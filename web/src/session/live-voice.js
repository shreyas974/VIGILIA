// One explicitly activated command at a time. Walk sensing is paused while the command is heard.
import { createListener, recognitionSupport, installLanguage, localeFor } from "../guide/speech.js";
import { glyph } from "../guide/icons.js";
import { voiceAction } from "../guide/voice-actions.js";

export const WORDS = {
 en:{ title:"Talk during your walk", hint:"Say “I’m okay”, “I need help”, or “End my walk”.", talk:"Talk", cancel:"Stop listening", read:"Download voice", paused:"Listening for one command. Sound sensing is paused.", denied:"Voice is unavailable here. You can still use the buttons.", idle:"No command heard. Nothing changed.", okay:"Check-in answered. Your walk is still running.", stop:"Reminder stopped.", help:"Choose how to get help below. Nothing has been sent.", end:"To end the walk, tap Talk and say “Confirm end walk”.", stale:"No end request is pending. Say “End my walk” first.", no:"I didn't understand that command. Use the buttons if you need help now.", notNow:"That action isn’t available here right now.", stoppedSharing:"Stopping location sharing…", send:"Ask trusted contacts for help", call:"Call 112" },
 kn:{ title:"ನಡಿಗೆಯಲ್ಲಿ ಮಾತಾಡಿ", hint:"“ನಾನು ಚೆನ್ನಾಗಿದ್ದೇನೆ”, “ಸಹಾಯ ಬೇಕು” ಅಥವಾ “ನಡಿಗೆ ಮುಗಿಸಿ” ಎಂದು ಹೇಳಿ.", talk:"ಮಾತಾಡಿ", cancel:"ಕೇಳುವುದನ್ನು ನಿಲ್ಲಿಸಿ", read:"ಧ್ವನಿ ಡೌನ್‌ಲೋಡ್", paused:"ಒಂದು ಮಾತನ್ನು ಕೇಳುತ್ತಿದೆ. ಸುತ್ತಲಿನ ಧ್ವನಿ ಪರಿಶೀಲನೆ ವಿರಾಮದಲ್ಲಿದೆ.", denied:"ಇಲ್ಲಿ ಧ್ವನಿ ಲಭ್ಯವಿಲ್ಲ. ಗುಂಡಿಗಳನ್ನು ಬಳಸಬಹುದು.", idle:"ಏನೂ ಕೇಳಿಸಲಿಲ್ಲ. ಏನೂ ಬದಲಾಗಿಲ್ಲ.", okay:"ಉತ್ತರ ದಾಖಲಾಯಿತು. ನಡಿಗೆ ಮುಂದುವರಿಯುತ್ತಿದೆ.", stop:"ಜ್ಞಾಪನೆ ನಿಂತಿದೆ.", help:"ಕೆಳಗೆ ಸಹಾಯದ ಆಯ್ಕೆ ಇದೆ. ಏನನ್ನೂ ಕಳುಹಿಸಿಲ್ಲ.", end:"ಮುಗಿಸಲು ಮಾತಾಡಿ ಒತ್ತಿ “ನಡಿಗೆ ಮುಗಿಸಲು ಖಚಿತಪಡಿಸಿ” ಎಂದು ಹೇಳಿ.", stale:"ಮೊದಲು “ನಡಿಗೆ ಮುಗಿಸಿ” ಎಂದು ಹೇಳಿ.", no:"ಅರ್ಥವಾಗಲಿಲ್ಲ. ಸಹಾಯ ಬೇಕಿದ್ದರೆ ಗುಂಡಿಗಳನ್ನು ಬಳಸಿ.", notNow:"ಈ ಕೆಲಸ ಈಗ ಲಭ್ಯವಿಲ್ಲ.", stoppedSharing:"ಸ್ಥಳ ಹಂಚಿಕೆ ನಿಲ್ಲಿಸುತ್ತಿದೆ…", send:"ನಂಬಿಕೆಯ ಸಂಪರ್ಕಗಳಿಗೆ ಸಹಾಯ ಕೇಳಿ", call:"112 ಗೆ ಕರೆ ಮಾಡಿ" },
};

export function mountLiveVoice(root,{ getSession, onCommand, sendHelp }) {
 let release, listener, pendingEnd, message="hint", help=false, busy=false;
 const lang=()=>document.documentElement.lang==="kn"?"kn":"en";
 const t=()=>WORDS[lang()];
 root.innerHTML='<div><h2></h2><p role="status" aria-live="polite"></p></div><div class="row-actions"><button type="button" class="primary" data-live-talk></button><button type="button" data-live-install hidden></button></div><div class="row-actions" data-live-help hidden><button type="button" class="danger" data-live-send></button><a class="btn danger" href="tel:112"></a></div>';
 const $=(s)=>root.querySelector(s);
 let status=null, attempt=0;
 function paint() {
   const w=t();
   $("h2").textContent=w.title;
   const p=$("p"), next=w[message]??w.hint;
   if(p.textContent!==next) p.textContent=next;
   const talk=$("[data-live-talk]");
   talk.textContent=busy?w.cancel:w.talk;
   talk.setAttribute("aria-pressed",String(busy));
   talk.disabled=!busy && status!=="available";
   $("[data-live-install]").textContent=w.read;
   $("[data-live-install]").hidden=status!=="downloadable";
   $("[data-live-help]").hidden=!help;
   $("[data-live-send]").textContent=w.send;
   $("a").textContent=w.call;
   root.dataset.listening=String(busy);
 }
 function done() {
   busy=false;
   const own=listener;
   listener=null;
   attempt++;
   own?.cancel();
   const resume=release;
   release=null;
   resume?.();
 }
 async function refresh() {
   const at=localeFor(lang()); const own=++attempt;
   status=null;paint();
   const result=await recognitionSupport(globalThis,at);
   if(own!==attempt) return;
   status=result;
   message = result==="available" || result==="downloadable" ? "hint" : "denied";
   paint();
 }
 function close() { done(); pendingEnd=null; message="hint"; help=false;paint(); }
 function handle(text, session) {
   if(session!==getSession()||session.controller?.ended||document.hidden) return;
   const cmd=voiceAction(text);
   if(cmd==="end") { pendingEnd={session,at:performance.now()}; message="end"; }
   else if (cmd==="confirmEnd") {
     const valid=pendingEnd?.session===session&&(performance.now()-pendingEnd.at)<=18000;
     pendingEnd=null;
     if(valid) { onCommand("end"); return; }
     message="stale";
   } else {
     pendingEnd=null;
     if(cmd==="help") { help=true;message="help"; }
     else if(cmd==="keep") {help=false;message="hint";}
     else if(["okay","stopReminder","stopSharing"].includes(cmd)) message=onCommand(cmd)?({okay:"okay",stopReminder:"stop",stopSharing:"stoppedSharing"})[cmd]:"notNow";
     else message="no";
   }
   paint();
 }
 $("[data-live-talk]").onclick=()=>{
   if(busy) {close();return;}
   const session=getSession();
   if(!session?.controller||session.controller.ended||document.hidden||status!=="available") return;
   release=session.sound.pauseForVoice();
   if(!release) {message="notNow";paint();return;}
   busy=true;message="paused";paint();
   const own=createListener(globalThis,{locale:localeFor(lang()),timeoutMs:7000,
     onState(name) {
       if(own!==listener) return;
       if(["denied","nomatch","unavailable","idle"].includes(name)) { done();message=name==="nomatch"||name==="idle"?"idle":"denied";paint(); }
     },
     onResult(text) {
       if(own!==listener) return;
       done();handle(text,session);
     },
   });
   listener=own;
   own.start().catch(()=>{ if(own===listener) {done();message="denied";paint();} });
 };
 $("[data-live-install]").onclick=async()=>{await installLanguage(globalThis,localeFor(lang()));refresh();};
 $("[data-live-send]").onclick=(event)=>{ if(!event.isTrusted) return; close();sendHelp(); };
 document.addEventListener("visibilitychange",()=>{if(document.hidden)close();else if(!busy)refresh();});
 addEventListener("pagehide",close);
 addEventListener("vigilia:language",()=>{close();refresh();});
 paint();refresh();
 return { close, refresh, get listening(){return busy;} };
}
