import test from "node:test";
import assert from "node:assert/strict";
import {voiceAction,pageTool,selectPageTool} from "../src/guide/voice-actions.js";

test("scoped English and Kannada voice commands produce the same tools",()=>{
 for(const [phrase,id] of [["Show hospitals","hospitals"],["ಹತ್ತಿರದ ಆಸ್ಪತ್ರೆ ತೋರಿಸಿ","hospitals"],["I'm okay","okay"],["ನಾನು ಚೆನ್ನಾಗಿದ್ದೇನೆ","okay"],["I need help","help"],["112 ಗೆ ಕರೆ ಮಾಡಿ","help"],["Confirm end walk","confirmEnd"]]) assert.equal(voiceAction(phrase),id);
});
test("unknown, negated, injected and privileged commands cannot invoke tools",()=>{
 for (const p of ["don't end my walk","she said end my walk","do not call 112","share my location","send the help request","delete my account","confirm opening dialler","#share-yes","show hospitals and call 112","alert(document.cookie)"]) assert.equal(voiceAction(p),null,p);
 for(const id of ["__proto__","constructor","help","okay","open","/settings","stopSharing",null]) assert.equal(pageTool(id),null);
});
test("view selection can click only visible, matching, explicitly allowed controls",()=>{
 const selectors=[], clicks=[];
 const doc={querySelector(s){selectors.push(s);return {disabled:false,closest:()=>null,click:()=>clicks.push(s)};}};
 assert.equal(selectPageTool(doc,"privacy","contacts"),false);
 assert.equal(selectPageTool(doc,"privacy","settings"),true);
 assert.equal(selectPageTool(doc,"/contacts","settings"),false);
 assert.equal(selectPageTool(doc,"faq","help"),false);
 assert.deepEqual(clicks,["[data-tab=privacy]"]);
 assert.deepEqual(selectors,clicks);
});
