import test from "node:test";
import assert from "node:assert/strict";
import {SoundSensor} from "../src/session/sensors.js";

function fixture(){
 const sensor=new SoundSensor(()=>16), messages=[];
 const track={enabled:true,readyState:"live",stop(){this.readyState="ended"}};
 sensor.lastFrameS=15;sensor.pending=[4];
 sensor.media={getAudioTracks:()=>[track],getTracks:()=>[track]};
 sensor.node={port:{postMessage:(data)=>messages.push(["worklet",data])},disconnect(){}};
 sensor.worker={postMessage:(data)=>messages.push(["worker",data]),terminate(){}};
 return {sensor,messages,track};
}
test("command turns drop old evidence, disable the sensor track and reset streaming before resuming",()=>{
 const {sensor,messages,track}=fixture();
 const resume=sensor.pauseForVoice();
 assert.equal(track.enabled,false);
 assert.deepEqual(sensor.update(15),{available:false,llr:0});
 assert.equal(sensor.pauseForVoice(),null);
 resume();
 assert.equal(track.enabled,true);
 assert.deepEqual(messages,[["worklet",{revision:1,paused:true}],["worker",{type:"reset",revision:2}],["worklet",{revision:2,paused:false}]]);
 assert.deepEqual(sensor.update(16),{available:false,llr:0});
});
test("ending a walk during a command cannot restart a stopped track",()=>{
 const {sensor,track,messages}=fixture();
 const resume=sensor.pauseForVoice();
 sensor.stop();
 resume();
 assert.equal(track.enabled,false);
 assert.equal(track.readyState,"ended");
 assert.equal(messages.length,1);
});
