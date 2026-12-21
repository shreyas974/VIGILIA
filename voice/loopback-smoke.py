"""Measure the tested localhost PCM route with synthetic, non-personal inputs."""
import asyncio
import json
import time

import numpy as np
from websockets.asyncio.client import connect
from websockets.exceptions import InvalidStatus
from smoke import fixture
from server import ORIGIN

async def main():
    url=ORIGIN.replace("http:","ws:")+"/wire"
    try:
        async with connect(url,origin="http://unrelated.test",proxy=None):
            raise AssertionError("Cross-origin connection accepted")
    except InvalidStatus as e:
        assert e.response.status_code==403
    phrases=await asyncio.gather(fixture("What can you do?"),fixture("I need help."),fixture("Tell me a short joke about cats."))
    buffer=np.empty(0,dtype="<i2")
    last_end=0.
    stats={"server_stages":[],"transcripts":[],"answers":[]}
    def speak(recording):
        nonlocal buffer,last_end
        buffer=np.concatenate((np.zeros(1536,dtype="<i2"),recording[::3]))
        last_end=time.monotonic()+len(buffer)/16000.
    async with connect(url,origin=ORIGIN,proxy=None) as socket:
        async def send():
            nonlocal buffer
            next_at=time.monotonic()
            while True:
                out=np.zeros(512,dtype="<i2")
                part=buffer[:512];buffer=buffer[512:]
                out[:len(part)]=part
                await socket.send(out.tobytes())
                next_at+=.032
                await asyncio.sleep(max(0,next_at-time.monotonic()))
        async def until(pred,timeout=25):
            async def event():
                while True:
                    item=json.loads(await socket.recv())
                    at=time.monotonic()
                    if item["type"]=="error": raise RuntimeError(str({"error":item["text"],"completed":stats}))
                    if item["type"]=="timing":stats["server_stages"].append({k:item[k] for k in ("stt","tts","firstAudio")})
                    if item["type"]=="heard":stats["transcripts"].append(item["text"])
                    if item["type"]=="answer":stats["answers"].append(item["text"])
                    if pred(item):return at,item
            return await asyncio.wait_for(event(),timeout)
        runner=asyncio.create_task(send())
        try:
            await until(lambda m:m.get("state")=="ready")
            speak(phrases[0])
            at,first=await until(lambda m:m["type"]=="audio" and m["last"])
            stats["first_audio_from_fixture_end_ms"]=round((at-last_end)*1000)
            await asyncio.sleep(.18)
            start=time.monotonic()
            speak(phrases[1])
            at,barge=await until(lambda m:m["type"]=="interrupt",7)
            stats["interruption_from_fixture_start_ms"]=round((at-start)*1000)
            assert barge["turn"]>first["turn"]
            _,link=await until(lambda m:m["type"]=="choice")
            assert link["value"]=="help"
            await until(lambda m:m["type"]=="replyDone")
            await socket.send("played")
            speak(phrases[2])
            await until(lambda m:m["type"]=="heard" and "cat" in m["text"].lower())
            at,_=await until(lambda m:m["type"]=="audio" and m["last"],60)
            stats["generated_audio_from_fixture_end_ms"]=round((at-last_end)*1000)
            await until(lambda m:m["type"]=="replyDone",20)
            await socket.send("close")
        finally:
            runner.cancel()
    print(json.dumps(stats,indent=2))

if __name__=="__main__":
    asyncio.run(main())
