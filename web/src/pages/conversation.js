import { companion, petSvg, saveCompanion } from "/src/ui/pets.js";

// The companion customised in the dashboard (pet, name, collar) arrives in the link: this page has
// its own origin and storage. saveCompanion() checks every value.
{
  const asked = new URLSearchParams(location.search);
  if (asked.has("pet")) saveCompanion({ pet: asked.get("pet"), collar: asked.get("collar"), name: asked.get("name") ?? "" });
  const { pet, name, collar } = companion();
  const scene = document.querySelector(".pet-scene");
  if (scene) {
    scene.dataset.petArt = "scene";
    scene.innerHTML = petSvg(pet, { scene: true, collar });
  }
  if (name) document.getElementById("title").textContent = `Hi, I’m ${name}.`; // textContent: a name is never markup
}
const $ = (id) => document.getElementById(id);
const stateText = {
 idle:"Microphone is off", practice:"Practice only · Microphone is off", setup:"Connecting on this computer…", ready:"Listening · Your turn",
 listening:"I hear you", thinking:"Preparing a reply…", speaking:"Speaking · You can interrupt",
 interrupted:"Interrupted · Listening", stopped:"Reply stopped · Microphone on", error:"Voice is unavailable",
};
let skipTurn=-1, manualStop=false, rehearsal=false, practiceAudio, closing=false;
const preference="vigiliaCompanionOnOpen";
function remembersVoice() { try { return sessionStorage.getItem(preference)==="yes"; } catch { return false; } }
function voicePreference(on) { try { sessionStorage.setItem(preference,on?"yes":"no"); } catch {} }
const practiceSteps={
 depart:["Let’s try a practice walk. Nothing will be sent.",[["Check in","check"]]],
 check:["How’s your walk going?",[["I’m okay","okay"],["Practice asking for help","help"]]],
 okay:["Thanks for checking in. Let me know when you arrive.",[["I’ve arrived","arrive"],["Check in again","check"]]],
 help:["In a real emergency, you can call 112. This is practice. Nobody was notified.",[["Back to check-in","check"],["I’ve arrived","arrive"]]],
 arrive:["You’ve finished the practice walk. Your microphone and location stayed off.",[["Practice again","depart"]]],
};
function stopPracticeAudio(){
 if(practiceAudio){practiceAudio.pause();practiceAudio=null;}
}
function practiceStep(key){
 if(!rehearsal||!Object.hasOwn(practiceSteps,key))return;
 stopPracticeAudio();
 const [message,actions]=practiceSteps[key];
 $("practice-step").textContent=message;
 $("practice-actions").replaceChildren(...actions.map(([label,next])=>{
  const button=document.createElement("button");
  button.type="button";button.textContent=label;
  button.onclick=()=>{practiceStep(next);$("practice-actions").firstElementChild?.focus({preventScroll:true});};
  return button;
 }));
 if(!document.hidden){
  practiceAudio=new Audio("/audio/companion/"+key+".mp3");
  practiceAudio.play().catch(()=>{});
 }
}
function endPractice(){
 stopPracticeAudio();
 rehearsal=false;
 $("practice").hidden=true;
 state("idle","I’ll say hello first. You can speak over me at any time.");
}
function startPractice(){
 if(ctx||closing||document.hidden)return;
 rehearsal=true;
 $("practice").hidden=false;
 state("practice","This exercise uses no microphone, location or alerts.");
 practiceStep("depart");
 $("practice-title").focus();
}
let pc, stream, channel, ctx, analyser, raf, epoch=0, turn=0, parts=[], clipQueue=Promise.resolve(),
    active=new Set(), cursor=0, done=false, abortOffer, wire, worklet, workletSink;
const bytes=new Uint8Array(256);
const app="http://127.0.0.1:5050";
const links={ walk:[app+"/session","Open walk setup"], nearby:[app+"/nearby","Open Nearby Help"], help:["tel:112","Call 112"] };
function state(name, hint="") {
 $("stage").dataset.state=name;
 $("state").textContent=stateText[name]??stateText.idle;
 $("stop-confirmation").hidden=name!=="stopped";
 $("hint").textContent=hint || (name==="ready"?"Speak normally. The microphone stays on until you end or leave.":"");
 $("interrupt").hidden=!["speaking","thinking"].includes(name);
}
function add(who,text) {
 const item=document.createElement("div"), label=document.createElement("b"), words=document.createElement("p");
 item.className="line";label.textContent=who;words.textContent=text;
 item.append(label,words);$("lines").append(item);
 while($("lines").children.length>8) $("lines").firstChild.remove();
}
function mute() {
 parts=[];done=false;clipQueue=Promise.resolve();
 for(const item of active) { try {item.stop();} catch{} }
 active.clear();
 cursor=0;
}
function finished(stamp) {
 if(stamp!==turn || manualStop || !done || active.size) return;
 if(channel?.readyState==="open") channel.send("played");
 state("ready");
}
function animate() {
 if(!analyser || document.hidden) return;
 analyser.getByteTimeDomainData(bytes);
 let sum=0;
 for(const value of bytes)sum+=((value-128)/128)**2;
 $("stage").style.setProperty("--signal",String(Math.min(.85,Math.sqrt(sum/bytes.length)*3)));
 raf=requestAnimationFrame(animate);
}
function receive(event) {
 let msg;
 try { msg=JSON.parse(event.data); } catch {return;}
 if (!Number.isInteger(msg.turn) || msg.turn<turn) return;
 if (msg.turn>turn) { turn=msg.turn; mute(); }
 if (msg.turn===skipTurn && ["answer","audio","timing","replyDone","choice","error"].includes(msg.type)) return;
 // The server acknowledges Stop with interrupt/ready. Don't erase the user's
 // confirmation just because the ack changed generation. New speech resumes normal UI.
 if(manualStop){
   if(msg.type==="heard" || (msg.type==="state" && ["listening","thinking"].includes(msg.state))) manualStop=false;
   else if(msg.type==="interrupt" || (msg.type==="state" && msg.state==="ready")) return;
 }
 if(msg.type==="interrupt"){ mute(); state("interrupted"); }
 if(msg.type==="state" && (msg.state!=="speaking" || active.size)) state(msg.state);
 if(msg.type==="heard"){ $("choices").replaceChildren();add("You",msg.text); }
 if(msg.type==="answer") add("VIGILIA",msg.text);
 if(msg.type==="error"){ add("VIGILIA",msg.text); state("ready"); }
 if(msg.type==="timing") {
   $("timing").hidden=false;
   $("timing").textContent="First audio (server) "+msg.firstAudio+" ms · speech to text "+msg.stt+" ms · speech synthesis "+msg.tts+" ms";
 }
 if(msg.type==="choice" && Object.hasOwn(links,msg.value)){
   const [href,label]=links[msg.value],link=document.createElement("a");link.href=href;link.className="choice";link.textContent=label;
   $("choices").replaceChildren(link);
 }
 if(msg.type==="audio"){
   if(typeof msg.part!=="string"||msg.part.length>11000) return;
   const data=Uint8Array.from(atob(msg.part), c=>c.charCodeAt(0));
   parts.push(data);
   if(msg.last && ctx){
     const pieces=parts;parts=[];
     const wav=new Uint8Array(pieces.reduce((n,p)=>n+p.length,0));
     let offset=0;for(const bytes of pieces){wav.set(bytes,offset);offset+=bytes.length;}
     const stamp=turn, current=epoch;
     clipQueue=clipQueue.then(async()=>{
       if(stamp!==turn || stamp===skipTurn || current!==epoch || !ctx) return;
       const duration=await ctx.decodeAudioData(wav.buffer);
       if(stamp!==turn || stamp===skipTurn || current!==epoch || !ctx) return;
       const item=ctx.createBufferSource();
       item.buffer=duration;item.connect(ctx.destination);active.add(item);
       cursor=Math.max(cursor,ctx.currentTime+.035);
       item.start(cursor);cursor+=duration.duration;
       state("speaking");
       item.onended=()=>{active.delete(item);finished(stamp);};
     }).catch(()=>{if(stamp===turn&&current===epoch) state("ready","Audio couldn't play. Read the reply below.");});
   }
 }
 if(msg.type==="replyDone"){
   const stamp=turn;
   clipQueue.then(()=>{if(stamp===turn){done=true;finished(stamp);}});
 }
}
async function close({clear=true}={}) {
 if(closing)return;
 closing=true;
 ++epoch;
 abortOffer?.abort();abortOffer=null;
 mute();
 cancelAnimationFrame(raf);analyser=null;
 if(channel?.readyState==="open"){try{channel.send("close");}catch{}}
 if(wire){wire.onclose=null;wire.close();wire=null;}
 if(worklet){worklet.port.onmessage=null;worklet.disconnect();worklet=null;}
 if(workletSink){workletSink.disconnect();workletSink=null;}
 if(pc){pc.onconnectionstatechange=null;pc.close();pc=null;}
 if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}
 if(ctx){await ctx.close().catch(()=>{});ctx=null;}
 if(clear) {$("lines").replaceChildren();$("choices").replaceChildren();$("timing").hidden=true;}
 turn=0;skipTurn=-1;manualStop=false;state("idle","I’ll say hello first. You can speak over me at any time.");$("start").disabled=false;$("start").hidden=false;$("stop").hidden=true;$("practice-start").disabled=false;closing=false;
}
async function run({automatic=false}={}){
 if(ctx||closing||document.hidden)return;
 if(rehearsal)endPractice();
 const current=++epoch;
 let media;
 $("start").disabled=true;$("stop").hidden=false;$("practice-start").disabled=true;
 state("setup","Your browser may ask to use the microphone.");
 try{
   ctx=new AudioContext({sampleRate:16000});
   const openedContext=ctx;
   let audioTimeout;
   try {
     await Promise.race([openedContext.resume(),new Promise((_,reject)=>{
       audioTimeout=setTimeout(()=>reject(new Error("Audio needs a tap.")),1800);
     })]);
   } finally {clearTimeout(audioTimeout);}
   if(current!==epoch||document.hidden)return;
   if(automatic){
     const permission=await navigator.permissions?.query({name:"microphone"});
     if (current!==epoch) return;
     if (document.hidden||!remembersVoice()||permission?.state!=="granted"){await close();return;}
   }
   media=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
   if(current!==epoch||document.hidden){media.getTracks().forEach(t=>t.stop());return;}
   stream=media;
   analyser=ctx.createAnalyser();analyser.fftSize=256;ctx.createMediaStreamSource(stream).connect(analyser);animate();
   // The default local path uses a browser-trusted loopback context and a binary
   // localhost socket. WebRTC remains opt-in while its platform handshake is being validated.
   if(new URLSearchParams(location.search).get("transport")!=="webrtc") {
     if(ctx.sampleRate!==16000) throw new Error("This audio context doesn't support 16 kHz.");
     await ctx.audioWorklet.addModule("/src/pages/conversation-capture.js");
     if(current!==epoch) return;
     worklet=new AudioWorkletNode(ctx,"vigilia-local-voice-capture");
     workletSink=ctx.createGain();workletSink.gain.value=0;
     ctx.createMediaStreamSource(stream).connect(worklet).connect(workletSink).connect(ctx.destination);
     const connection=new WebSocket("ws://"+location.host+"/wire");
     wire=connection;
     channel={
       get readyState(){return connection.readyState===WebSocket.OPEN ? "open" : "closed";},
       send(value){connection.send(value);},
     };
     connection.onmessage=receive;
     connection.onopen=()=>{if(current===epoch){$("start").hidden=true;connection.send(companion().name ? `hello:${companion().name}` : "hello");}};
     connection.onclose=()=>{if(current===epoch) close({clear:false}).then(()=>state("error","Local connection ended. Try again."));};
     worklet.port.onmessage=({data})=>{
       if(current===epoch && connection.readyState===WebSocket.OPEN && connection.bufferedAmount<32768) connection.send(data);
     };
     return;
   }
   pc=new RTCPeerConnection({iceServers:[],bundlePolicy:"max-bundle"});
   for(const track of stream.getAudioTracks()) pc.addTrack(track,stream);
   channel=pc.createDataChannel("vigilia");
   channel.onmessage=receive;
   channel.onopen=()=>{ if(current===epoch){$("start").hidden=true;state("ready");channel.send(companion().name ? `hello:${companion().name}` : "hello");} };
   pc.onconnectionstatechange=()=>{
     if(current===epoch&&["closed","failed","disconnected"].includes(pc?.connectionState)){
       close({clear:false}).then(()=>state("error","Local connection ended. You can try again."));
     }
   };
   await pc.setLocalDescription(await pc.createOffer());
   const connection=pc;
   await new Promise((resolve,reject)=>{
     if(connection.iceGatheringState==="complete") return resolve();
     function changed(){
       if(connection.iceGatheringState==="complete"){clearTimeout(timer);connection.removeEventListener("icegatheringstatechange",changed);resolve();}
     }
     const timer=setTimeout(()=>{connection.removeEventListener("icegatheringstatechange",changed);reject(new Error("Local ICE timed out."));},6000);
     connection.addEventListener("icegatheringstatechange",changed);
   });
   if(current!==epoch) return;
   abortOffer=new AbortController();
   const timer=setTimeout(()=>abortOffer?.abort(),12000);
   let res;
   try {
      res=await fetch("/offer",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(connection.localDescription),signal:abortOffer.signal});
   } finally {clearTimeout(timer);}
   if(current!==epoch) return;
   if(!res.ok) throw new Error("The local voice server could not connect.");
   await connection.setRemoteDescription(await res.json());
 } catch(e){
   if(current!==epoch)return;
   if(media&&!stream) media.getTracks().forEach(t=>t.stop());
   await close();
   state("error",automatic?"Tap Talk with me to start voice.":e.name==="NotAllowedError"?"Allow the microphone in your browser to try voice.":"Couldn't start the local voice engine. Try again.");
 }
}
$("start").onclick=()=>run();
$("practice-start").onclick=startPractice;
$("practice-stop").onclick=()=>{endPractice();$("practice-start").focus();};
$("voice-on-open").checked=remembersVoice();
$("voice-on-open").onchange=()=>{
 voicePreference($("voice-on-open").checked);
 if(!$("voice-on-open").checked && (ctx||wire||pc))close();
 $("voice-on-open").checked=remembersVoice();
};
async function startOnEntry(){
 if(!remembersVoice()||document.hidden||rehearsal)return;
 try {
  const permission=await navigator.permissions?.query({name:"microphone"});
  if (permission?.state==="granted" && remembersVoice() && !document.hidden && !rehearsal) await run({automatic:true});
 } catch {}
}
const menu=document.querySelector(".companion-menu");
const narrowLayout=matchMedia("(max-width: 870px)");
const fitMenu=()=>{menu.open=!narrowLayout.matches;};
fitMenu();
narrowLayout.addEventListener("change",fitMenu);
startOnEntry();
$("stop").onclick=()=>close();
$("interrupt").onclick=()=>{
 if($("interrupt").hidden)return;
 skipTurn=turn;
 manualStop=true;
 mute();
 state("stopped","Speak again when you’re ready, or end the conversation to turn off the microphone.");
 $("stop-confirmation").focus({preventScroll:true});
 if(channel?.readyState==="open"){try{channel.send("stop");}catch{}}

};
addEventListener("pagehide",()=>{stopPracticeAudio();if(ctx||wire||pc)close();});
document.addEventListener("visibilitychange",()=>{
 if(document.hidden){stopPracticeAudio();if(pc||ctx)close();}
});
