import assert from "node:assert/strict";
import test from "node:test";
import {makeVoiceStartup,setVoiceOnOpen,voiceOnOpen} from "../src/guide/voice-startup.js";
function fixture(state="granted") {
 const store=new Map();
 const env={sessionStorage:{getItem:(k)=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:(k)=>store.delete(k)},
 navigator:{permissions:{query:async()=>({state})}}};
 let n=0,visible=true,allowed=true;
 const tool=makeVoiceStartup({env,visible:()=>visible,allowed:()=>allowed,start:()=>{n++;return true;}});
 return {env,tool,calls:()=>n,hide:()=>{visible=false;},block:()=>{allowed=false;}};
}
test("first visit is silent; opt-in plus granted mic starts only once",async()=>{
 const a=fixture();
 assert.equal(voiceOnOpen(a.env),false);
 assert.equal(await a.tool.start(),false);
 assert.equal(setVoiceOnOpen(true,a.env),true);
 assert.equal(await a.tool.start(),true);
 assert.equal(await a.tool.start(),false);
 assert.equal(a.calls(),1);
});
test("prompt/denied or missing mic permission never attempts to open the microphone",async()=>{
 for(const state of ["prompt","denied","unknown"]) {
  const a=fixture(state);setVoiceOnOpen(true,a.env);
  assert.equal(await a.tool.start(),false);assert.equal(a.calls(),0);
 }
});
test("hiding, turning off, cancelling or blocking while permission is checked prevents start",async()=>{
 for(const cancel of [a=>a.hide(),a=>setVoiceOnOpen(false,a.env),a=>a.tool.cancel(),a=>a.block()]) {
  const a=fixture();setVoiceOnOpen(true,a.env);
  const p=a.tool.start();cancel(a);assert.equal(await p,false);assert.equal(a.calls(),0);
 }
});
