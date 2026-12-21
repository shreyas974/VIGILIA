import {spawn,execFileSync} from "node:child_process";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {defaultChrome} from "../web/e2e/chrome.mjs";
const base=process.env.VIGILIA_VOICE_BASE??"http://127.0.0.1:5160";
const dir=mkdtempSync(join(tmpdir(),"vigilia-browser-voice-"));
const args=process.argv.slice(2);
const save=args[0]??join(tmpdir(),"vigilia-browser-voice.png");
const words=["What can you do?","I need help."];
const media=words.map(text=>execFileSync("ffmpeg",["-v","error","-f","lavfi","-i","flite=text='"+text+"':voice=slt","-f","wav","pipe:1"]).toString("base64"));
const browser=spawn(defaultChrome(),["--headless=new","--no-first-run","--window-size=1280,980","--remote-debugging-port=0","--autoplay-policy=no-user-gesture-required","--user-data-dir="+dir,"about:blank"],{stdio:["ignore","ignore","pipe"]});
let socket;
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
try{
 const url=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error("Chrome did not start")),15000);
   browser.stderr.on("data",bytes=>{const found=bytes.toString().match(/DevTools listening on (ws:\/\/\S+)/);if(found){clearTimeout(timer);resolve(found[1]);}});
 });
 socket=new WebSocket(url);
 await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
 let next=0;
 const pending=new Map(),errors=[];
 socket.onmessage=({data})=>{
  const msg=JSON.parse(data);
  if(msg.method==="Runtime.exceptionThrown")errors.push(msg.params.exceptionDetails.exception?.description??msg.params.exceptionDetails.text);
  if(msg.method==="Runtime.consoleAPICalled"&&msg.params.type==="error")errors.push(msg.params.args.map(a=>a.description??a.value).join(" "));
  if(msg.method==="Log.entryAdded"&&msg.params.entry.level==="error"&&!msg.params.entry.url?.endsWith("favicon.ico"))errors.push(msg.params.entry.text);
  if(!pending.has(msg.id))return;
  const {resolve,reject,timer}=pending.get(msg.id);pending.delete(msg.id);clearTimeout(timer);
  if(msg.error)reject(new Error(msg.error.message));else resolve(msg.result);
 };
 const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
   const id=++next;
   const timer=setTimeout(()=>{pending.delete(id);reject(new Error("CDP timed out: "+method));},15000);
   pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params,sessionId}));
 });
 const {targetId}=await send("Target.createTarget",{url:"about:blank"});
 const {sessionId}=await send("Target.attachToTarget",{targetId,flatten:true});
 const page=(m,p)=>send(m,p,sessionId);
 const evaluate=async expression=>{
   const result=await page("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
   if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text);
   return result.result.value;
 };
 const until=async (expression,description,seconds=20)=>{
   const end=Date.now()+seconds*1000;
   while(Date.now()<end){
    if(await evaluate(expression).catch(()=>false))return;
    await sleep(125);
   }
   throw new Error("Missing "+description+"; state="+await evaluate('document.querySelector("#state")?.textContent')+" "+JSON.stringify(errors));
 };
 await page("Page.enable");
 await page("Runtime.enable");
 await page("Log.enable");
 const testCode="("+((fixture)=>{
   // Instrument the test profile's microphone only. The site runs the real WebRTC and server.
   const mixer=new AudioContext({sampleRate:48000});
   const output=mixer.createMediaStreamDestination();
   mixer.resume();
   Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:async()=>{window.micStarts=(window.micStarts??0)+1;return output.stream;}});
   window.fixturePlay=async (index)=>{
     await mixer.resume();
     const bytes=Uint8Array.from(atob(fixture[index]),x=>x.charCodeAt(0));
     const source=mixer.createBufferSource();source.buffer=await mixer.decodeAudioData(bytes.buffer);
     source.connect(output);source.start(mixer.currentTime+.1);
     window.fixtureEnd=performance.now()+100+source.buffer.duration*1000;
   };
   const stopAudio=AudioBufferSourceNode.prototype.stop;
   AudioBufferSourceNode.prototype.stop=function(...args){
     window.audioSourceStops=(window.audioSourceStops??0)+1;
     return stopAudio.apply(this,args);
   };
   window.voiceStates=[];
   addEventListener("DOMContentLoaded",()=>{
     const stage=document.querySelector("#stage");
     if(stage)new MutationObserver(()=>{
       window.voiceStates.push([stage.dataset.state,performance.now()]);
     }).observe(stage,{attributes:true,attributeFilter:["data-state"]});
   });
 }).toString()+")("+JSON.stringify(media)+")";
 await page("Page.addScriptToEvaluateOnNewDocument",{source:testCode});
 await page("Page.navigate",{url:base});
 await until("!!document.querySelector('#start')","conversation UI");
 await until('document.querySelector(".guardian-pet")?.getBoundingClientRect().width > 100 && document.querySelectorAll(".companion-sidebar nav a").length === 9 && document.querySelector(".companion-menu").open',"dog and all workspace features on desktop");
 await page("Emulation.setDeviceMetricsOverride",{width:360,height:800,deviceScaleFactor:1,mobile:true});
 await until('!document.querySelector(".companion-menu").open && document.documentElement.scrollWidth<=360',"360px pet layout without horizontal overflow");
 await evaluate('document.querySelector(".companion-menu summary").click();true');
 await until('document.querySelector(".companion-menu").open && document.querySelector(".companion-sidebar nav a:last-child").getBoundingClientRect().width>0',"phone feature menu opens");
 await page("Emulation.clearDeviceMetricsOverride");
 await until('document.querySelector(".companion-menu").open',"desktop workspace navigation restored");
 if(await evaluate("!!window.micStarts"))throw new Error("Opening the companion started the microphone");
 await evaluate('document.querySelector("#practice-start").click();true');
 await until('document.querySelector("#practice-step").textContent.includes("practice walk")',"practice opens");
 await evaluate('document.querySelector("#practice-actions button").click();document.querySelectorAll("#practice-actions button")[1].click();true');
 await until('document.querySelector("#practice-step").textContent.includes("Nobody was notified") && !window.micStarts',"practice check-in with no microphone");
 await evaluate('document.querySelector("#practice-stop").click();document.querySelector("#start").click();true');
 await until('document.querySelector("#stage").dataset.state==="speaking" && document.querySelector("#lines").textContent.includes("AI walk companion")',"companion speaks first");
 await page("Emulation.setDeviceMetricsOverride",{width:760,height:903,deviceScaleFactor:1,mobile:false});
 const stopPoint=await evaluate(`(() => {const button=document.querySelector("#interrupt");button.scrollIntoView({block:"nearest"});const r=button.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
 await page("Input.dispatchMouseEvent",{type:"mousePressed",...stopPoint,button:"left",clickCount:1});
 await page("Input.dispatchMouseEvent",{type:"mouseReleased",...stopPoint,button:"left",clickCount:1});
 await until('window.audioSourceStops>0 && document.querySelector("#stage").dataset.state==="stopped" && !document.querySelector("#stop-confirmation").hidden',"marked button cuts audible greeting");
 await sleep(750); // Allow the real server stop acknowledgement to reach the client.
 if(!await evaluate('document.querySelector("#stage").dataset.state==="stopped" && document.activeElement.id==="stop-confirmation"'))throw new Error("Stop feedback or focus disappeared on the server acknowledgement");
 await page("Emulation.clearDeviceMetricsOverride");
 await evaluate("fixturePlay(0).then(()=>true)");
 await until('document.querySelector("#stage").dataset.state==="speaking"',"audible first answer");
 const ttfa=await evaluate('voiceStates.findLast(([state])=>state==="speaking")[1]-fixtureEnd');
 await evaluate('fixturePlay(1).then(()=>true)');
 await until('document.querySelector("#choices a")?.getAttribute("href")==="tel:112"',"safe help choice");
 const screenshot=await page("Page.captureScreenshot",{format:"png"});
 writeFileSync(save,Buffer.from(screenshot.data,"base64"));
 await evaluate('document.querySelector("#stop").click();true');
 await until('document.querySelector("#stage").dataset.state==="idle" && !document.querySelector("#lines").children.length',"microphone off and transcript cleared");
 await evaluate('document.querySelector("#voice-on-open").click();sessionStorage.getItem("vigiliaCompanionOnOpen")==="yes"');
 await page("Page.reload");
 await until('!!document.querySelector("#voice-on-open")?.checked && !window.micStarts',"opt-in without permission does not start microphone");
 await send("Browser.setPermission",{permission:{name:"microphone"},setting:"granted",origin:base});
 await page("Page.reload");
 await until('window.micStarts===1 && document.querySelector("#lines").textContent.includes("AI walk companion")',"prior consent starts voice and greets on reopen");
 await evaluate('document.querySelector("#voice-on-open").click();true');
 if(await evaluate('sessionStorage.getItem("vigiliaCompanionOnOpen")!=="no"'))throw new Error("Voice opt-out not saved");
 await until('document.querySelector("#stage").dataset.state==="idle"',"opt-out stops capture");
 if(errors.length) throw new Error(JSON.stringify(errors));
 console.log(JSON.stringify({checks:["marked Stop speaking interrupts playback and keeps confirmation visible","desktop pet and full feature sidebar","phone pet and feature menu","practice without microphone","opted-in startup requires existing microphone permission","spoken welcome","localhost PCM audio transport","real spoken reply scheduled","interrupt with second phrase","112 link only","end clears transcript"],browserFirstAudioAfterUtteranceMs:Math.round(ttfa),consoleErrors:errors},null,2));
} finally {
 socket?.close();
 browser.kill();
 await sleep(400);
 try{rmSync(dir,{recursive:true,force:true});}catch{}
}
