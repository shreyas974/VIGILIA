"""Real WebRTC/Whisper/Silero/Ollama/FFmpeg smoke test using synthesized English."""
import asyncio
import json
import sys
import time
from fractions import Fraction

import av
import httpx
import numpy as np
from aiortc import RTCBundlePolicy, MediaStreamTrack, RTCPeerConnection, RTCConfiguration, RTCSessionDescription
from server import ORIGIN, tts

RATE=48000
BLOCK=960

async def fixture(text):
    mp3=await tts(text)
    proc=await asyncio.create_subprocess_exec("ffmpeg","-v","error","-i","pipe:0","-f","s16le","-ar","48000","-ac","1","pipe:1",
                                             stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE)
    raw,_=await proc.communicate(mp3)
    return np.frombuffer(raw,dtype=np.int16)

class TestMic(MediaStreamTrack):
    kind="audio"
    def __init__(self):
        super().__init__()
        self.offset=0
        self.start=None
        self.audio=np.empty(0,dtype=np.int16)
        self.last_end=0.

    def speak(self, samples):
        self.audio=np.concatenate((np.zeros(4800,dtype=np.int16),samples))
        self.last_end=time.monotonic()+(len(self.audio)/RATE)

    async def recv(self):
        self.start=self.start or time.monotonic()
        await asyncio.sleep(max(0,self.start+self.offset/RATE-time.monotonic()))
        out=np.zeros(BLOCK,dtype=np.int16)
        if self.audio.size:
            part=self.audio[:BLOCK]
            self.audio=self.audio[BLOCK:]
            out[:len(part)]=part
        frame=av.AudioFrame.from_ndarray(out[None,:],format="s16",layout="mono")
        frame.sample_rate=RATE
        frame.pts=self.offset
        frame.time_base=Fraction(1,RATE)
        self.offset+=BLOCK
        return frame

async def main():
    mic=TestMic()
    pc=RTCPeerConnection(RTCConfiguration(iceServers=[],bundlePolicy=RTCBundlePolicy.MAX_BUNDLE))
    pc.addTrack(mic)
    channel=pc.createDataChannel("vigilia")
    inbox=asyncio.Queue()
    observed={"timings":[],"events":[]}
    @channel.on("message")
    def event(raw):
        item=json.loads(raw)
        inbox.put_nowait((time.monotonic(),item))
    async def until(predicate,timeout=30):
        async def next_event():
            while True:
                at,data=await inbox.get()
                assert data.get("type")!="error",data
                if data.get("type")=="timing":
                    observed["timings"].append({k:data[k] for k in ["firstAudio","stt","tts"]})
                if data.get("type") in {"heard","answer","interrupt","choice"}:
                    observed["events"].append({k:v for k,v in data.items() if k!="part"})
                if predicate(data):
                    return at,data
        return await asyncio.wait_for(next_event(),timeout)
    try:
        phrases=await asyncio.gather(fixture("What can you do?"),fixture("I need help."),fixture("Tell me a short joke about cats."))
        await pc.setLocalDescription(await pc.createOffer())
        async with httpx.AsyncClient(trust_env=False,timeout=15) as client:
            denied=await client.post(ORIGIN+"/offer",headers={"Origin":"http://unrelated.test"},json={})
            assert denied.status_code==403
            response=await client.post(ORIGIN+"/offer",headers={"Origin":ORIGIN},
                json={"type":pc.localDescription.type,"sdp":pc.localDescription.sdp})
            response.raise_for_status()
        await pc.setRemoteDescription(RTCSessionDescription(**response.json()))
        await until(lambda e:e.get("state")=="ready")
        mic.speak(phrases[0])
        at,first=await until(lambda e:e["type"]=="audio" and e["last"])
        observed["first_audio_after_phrase_ms"]=round((at-mic.last_end)*1000)
        await asyncio.sleep(.18)
        begin=time.monotonic()
        mic.speak(phrases[1])
        at,interruption=await until(lambda e:e["type"]=="interrupt",10)
        observed["barge_in_after_fixture_play_ms"]=round((at-begin)*1000)
        assert interruption["turn"]>first["turn"]
        _,choice=await until(lambda e:e["type"]=="choice")
        assert choice["value"]=="help"
        await until(lambda e:e["type"]=="audio" and e["last"])
        await until(lambda e:e["type"]=="replyDone")
        channel.send("played")
        mic.speak(phrases[2])
        await until(lambda e:e["type"]=="heard" and "cat" in e["text"].lower(),25)
        _,answer=await until(lambda e:e["type"]=="answer",35)
        assert "could not" not in answer["text"].lower()
        await until(lambda e:e["type"]=="audio" and e["last"],20)
        channel.send("close")
        print(json.dumps(observed,indent=2))
    finally:
        await pc.close()

if __name__=="__main__":
    asyncio.run(main())
