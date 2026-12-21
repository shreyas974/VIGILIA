"""Local VIGILIA conversation, not connected to the walk engine or contact system."""
import asyncio
import base64
from collections import deque
from contextlib import asynccontextmanager, suppress
import json
import logging
import os
from pathlib import Path
import re
import shutil
import tempfile
import time
import uuid
from concurrent.futures import ThreadPoolExecutor

import av
import httpx
import numpy as np
import onnxruntime
import uvicorn
from aiortc import RTCBundlePolicy, RTCConfiguration, RTCPeerConnection, RTCSessionDescription
from aiortc.mediastreams import MediaStreamError
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from faster_whisper import WhisperModel
from faster_whisper.utils import get_assets_path

HOST = "127.0.0.1"
PORT = int(os.environ.get("VIGILIA_VOICE_PORT", "5160"))
ORIGIN = f"http://{HOST}:{PORT}"
OLLAMA = "http://127.0.0.1:11434/api/chat"
MODEL = os.environ.get("VIGILIA_VOICE_LLM", "qwen2.5:3b")
WHISPER = os.environ.get("VIGILIA_VOICE_STT", "tiny")
WEB = Path(__file__).resolve().parents[1] / "web"
WINDOW = 512  # 32 ms at 16 kHz
SYSTEM = ("One short, warm English sentence as VIGILIA, an AI walk companion, for casual chat only. No tools, advice, or personal questions. "
          "Never claim to call, notify, monitor or share. For immediate danger in India: call 112 yourself.")
CSP = f"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self' ws://127.0.0.1:{PORT}; media-src 'self' blob:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
DANGER = re.compile(r"\b(emergency|sos|112|unsafe|in danger|being followed|someone.{0,25}following|"
                    r"help me|need help|hurt|bleeding|attack|call (?:the )?police|ambulance|weapon|"
                    r"kill|suicid\w*|overdose|fire|threat\w*|stalk\w*|not safe)\b", re.I)
PRIVATE = re.compile(r"\b(share|send|message|text|call|notify|dial|delete|export|transfer|permission|contacts?)\b", re.I)
SENTENCE = re.compile(r"^(.{10,}?[.!?])(?:\s+|$)", re.S)
DEFAULT_VAD = Path(get_assets_path()) / "silero_vad_v6.onnx"

def guidance(text):
    if DANGER.search(text):
        return "If you are in immediate danger, call one one two. I haven't called anyone.", "help"
    if re.search(r"\b(stay with me|keep me company|feel scared|i am scared|i'm scared|feel nervous|feel alone)\b", text, re.I):
        return "I can keep you company while this is open. If you want a timed check-in, we can open walk setup. I can't see what is around you.", "walk"
    if PRIVATE.search(text):
        return "I can't send alerts, share your location, or make calls. You choose those actions yourself.", None
    if re.search(r"\b(walk|check in|check-in|timer)\b", text, re.I):
        return "You can set a check-in in VIGILIA. This conversation doesn't start or monitor a walk.", "walk"
    if re.search(r"\b(nearby|hospitals?|police station|pharmacies|pharmacy)\b", text, re.I):
        return "Open Nearby Help to look up places. I haven't requested your position.", "nearby"
    if re.search(r"\b(what can you do|who are you|is (?:this|it) private)\b", text, re.I):
        return "I can talk with you on this computer. Nothing is saved, and I can't monitor danger or call for help.", None
    return None, None

class Gate:
    """Streaming, independent Silero recurrent state for each WebRTC peer."""
    def __init__(self, engine):
        self.engine = engine
        self.h = np.zeros((1, 1, 128), dtype=np.float32)
        self.c = np.zeros((1, 1, 128), dtype=np.float32)
        self.context = np.zeros(64, dtype=np.float32)
        self.pre = deque(maxlen=6)
        self.windows = []
        self.high = self.low = 0
        self.active = False

    def feed(self, chunk):
        window = np.concatenate((self.context, chunk))
        prob, self.h, self.c = self.engine.run(None, {"input": window[None, :], "h":self.h, "c":self.c})
        self.context = window[-64:].copy()
        score = float(prob.reshape(-1)[0])
        if not self.active:
            self.pre.append(chunk)
            self.high = self.high + 1 if score >= .58 else 0
            if self.high < 3:
                return False, None
            self.active = True
            self.windows = list(self.pre)
            self.pre.clear()
            self.high = self.low = 0
            return True, None
        self.windows.append(chunk)
        self.low = self.low + 1 if score < .38 else 0
        if self.low < 14 and len(self.windows) < 380:
            return False, None
        heard = self.windows[:-max(0, self.low-3)] if self.low > 3 else self.windows
        self.windows = []
        self.active = False
        self.high = self.low = 0
        return False, np.concatenate(heard) if len(heard) >= 7 else None

def record_text(model, audio):
    started = time.monotonic()
    seg, _ = model.transcribe(audio, language="en", beam_size=1, temperature=0,
                               condition_on_previous_text=False, without_timestamps=True)
    return " ".join(s.text.strip() for s in seg).strip()[:350], round((time.monotonic()-started)*1000)

async def speech_stream(text):
    """The exact text is sent only to the local loopback model. No tools and no persistence."""
    async with httpx.AsyncClient(timeout=httpx.Timeout(48), trust_env=False) as client:
        async with client.stream("POST", OLLAMA, json={"model":MODEL,"stream":True,"keep_alive":"5m",
                    "messages":[{"role":"system","content":SYSTEM},{"role":"user","content":text}],
                    "options":{"num_predict":47,"temperature":.4,"num_ctx":1024,"num_thread":4}}) as response:
            response.raise_for_status()
            pending = ""
            for_count = 0
            async for line in response.aiter_lines():
                if not line:
                    continue
                event=json.loads(line)
                if event.get("error"):
                    raise RuntimeError("Local generator failed")
                pending += event.get("message",{}).get("content","")
                if match := SENTENCE.match(pending.strip()):
                    yield match[1][:280]
                    pending=pending.strip()[match.end():]
                    for_count += 1
                    if for_count >= 2:
                        return
                if len(pending) > 240:
                    yield pending[:240]
                    return
            if pending.strip():
                yield pending.strip()[:240]

async def tts(text):
    """Local sentence synthesis; FFmpeg exits or is killed if interrupted."""
    if not hasattr(os, "memfd_create"):
        return await _tts_tempfile(text)
    # Feed text through a private anonymous memory file, not in arguments or on disk.
    read = os.memfd_create("vigilia-speech", os.MFD_CLOEXEC)
    proc = None
    try:
        os.write(read, text.replace("112","one one two").encode("utf-8"))
        os.lseek(read, 0, os.SEEK_SET)
        proc = await asyncio.create_subprocess_exec("ffmpeg","-v","error","-f","lavfi","-i",
                  f"flite=textfile=/dev/fd/{read}:voice=slt","-c:a","libmp3lame","-b:a","32k","-f","mp3","pipe:1",
                  pass_fds=(read,),stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL)
        output, _ = await asyncio.wait_for(proc.communicate(), 8)
        if proc.returncode or not output:
            raise RuntimeError("Local speech synthesizer failed")
        return output
    finally:
        os.close(read)
        if proc and proc.returncode is None:
            with suppress(ProcessLookupError):
                proc.kill()
            await proc.wait()

async def _tts_tempfile(text):
    """Windows (no memfd or /dev/fd): the sentence goes through a file in a private temporary
    folder that is deleted as soon as FFmpeg finishes. FFmpeg runs inside that folder so the filter
    gets a relative name (a drive colon would break the filter options)."""
    proc = None
    with tempfile.TemporaryDirectory(prefix="vigilia-speech-") as folder:
        Path(folder, "speech.txt").write_text(text.replace("112","one one two"), encoding="utf-8")
        try:
            proc = await asyncio.create_subprocess_exec("ffmpeg","-v","error","-f","lavfi","-i",
                      "flite=textfile=speech.txt:voice=slt","-c:a","libmp3lame","-b:a","32k","-f","mp3","pipe:1",
                      cwd=folder,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL)
            output, _ = await asyncio.wait_for(proc.communicate(), 8)
            if proc.returncode or not output:
                raise RuntimeError("Local speech synthesizer failed")
            return output
        finally:
            if proc and proc.returncode is None:
                with suppress(ProcessLookupError):
                    proc.kill()
                await proc.wait()

class Conversation:
    def __init__(self, pc, whisper, vad):
        self.pc=pc
        self.whisper=whisper
        self.gate=Gate(vad)
        self.channel=None
        self.generation=0
        self.turn=None
        self.background=set()
        self.reply_active=False
        self.audio_next=0.
        self.welcomed=False
        self.closed=False

    def emit(self, kind, **data):
        if not self.closed and self.channel and self.channel.readyState=="open":
            self.channel.send(json.dumps({"type":kind,"turn":self.generation,**data}))

    def track(self, coro):
        task=asyncio.create_task(coro)
        self.background.add(task)
        task.add_done_callback(self.background.discard)
        return task

    def interrupt(self):
        if self.turn and not self.turn.done():
            self.turn.cancel()
        if self.reply_active:
            self.generation += 1
            self.emit("interrupt")
            self.reply_active=False
        self.audio_next=0.

    async def receive(self, track):
        resampler=av.AudioResampler(format="s16",layout="mono",rate=16000)
        buffer=np.empty(0,dtype=np.float32)
        try:
            while not self.closed:
                frame=await track.recv()
                for fixed in resampler.resample(frame):
                    chunk=fixed.to_ndarray().reshape(-1).astype(np.float32)/32768.
                    buffer=np.concatenate((buffer,chunk))
                while len(buffer)>=WINDOW:
                    window,buffer=buffer[:WINDOW],buffer[WINDOW:]
                    self.frame(window)
        except (MediaStreamError, asyncio.CancelledError):
            pass
        except Exception:
            self.emit("error",text="Voice input stopped.")

    def frame(self, window):
        began,audio=self.gate.feed(window)
        if began:
            self.interrupt()
            self.emit("state",state="listening")
        if audio is not None:
            self.interrupt()
            self.generation+=1
            self.turn=self.track(self.respond(audio,self.generation))

    def control(self, value):
        if value=="stop":
            self.interrupt()
            self.emit("state",state="ready")
        elif (value=="hello" or value.startswith("hello:")) and not self.welcomed:
            self.welcomed=True
            self.pet_name=spoken_name(value[6:])
            if self.generation == 0 and not self.gate.active and not self.turn:
                self.generation += 1
                self.reply_active=True
                self.turn=self.track(self.welcome(self.generation))
        elif value=="played":
            if not self.turn or self.turn.done():
                self.reply_active=False

    async def welcome(self, stamp):
        name = getattr(self, "pet_name", "")
        text = (f"Hi, I'm {name}, your VIGILIA walk companion." if name else "Hi, I'm Vigilia, your AI walk companion.") + " Would you like to talk, or set up a walk check-in?"
        try:
            output=await tts(text)
            if self.closed or self.generation != stamp:
                return
            self.emit("answer",text=text)
            for index in range(0,len(output),7500):
                if self.closed or self.generation != stamp:
                    return
                self.emit("audio",part=base64.b64encode(output[index:index+7500]).decode("ascii"),
                          last=index+7500>=len(output))
        except asyncio.CancelledError:
            raise
        except Exception:
            self.emit("answer",text=text)
        finally:
            if not self.closed and self.generation == stamp:
                self.emit("replyDone")

    async def respond(self,audio,stamp):
        start=time.monotonic()
        self.reply_active=True
        self.emit("state",state="thinking")
        first=True
        try:
            # Cancelled CPU inference may finish in its worker but cannot publish stale results.
            async with app.state.recognizing:
                text, stt = await asyncio.get_running_loop().run_in_executor(app.state.executor, record_text,self.whisper,audio)
            if stamp != self.generation or self.closed:
                return
            if not text or text.lower() in {"thank you for watching.","you","bye.","thanks for watching!"}:
                self.emit("state",state="ready")
                return
            self.emit("heard",text=text)
            fixed, action=guidance(text)
            if action:
                self.emit("choice",value=action)
            async def choices():
                if fixed:
                    yield fixed
                else:
                    async for sentence in speech_stream(text):
                        if re.search(r"\b(i(?:'ve| have)? (?:called|sent|alerted|shared|notified|dispatched)|you are safe)\b",
                                     sentence,re.I):
                            yield "I can't verify safety or contact anyone for you."
                            return
                        yield sentence
            async for sentence in choices():
                tts_start=time.monotonic()
                output=await tts(sentence)
                if stamp !=self.generation or self.closed:
                    return
                if first:
                    self.emit("timing",stt=stt,tts=round((time.monotonic()-tts_start)*1000),
                              firstAudio=round((time.monotonic()-start)*1000))
                    first=False
                self.emit("answer",text=sentence)
                for index in range(0,len(output),7500):
                    if stamp !=self.generation or self.closed:
                        return
                    if not self.channel or self.channel.bufferedAmount>256000:
                        await asyncio.sleep(.04)
                    self.emit("audio",part=base64.b64encode(output[index:index+7500]).decode("ascii"),
                              last=index+7500>=len(output))
                self.emit("state",state="speaking")
            self.emit("replyDone")
        except asyncio.CancelledError:
            raise
        except Exception as e:
            logging.getLogger("vigilia.voice").warning("Local reply stage failed: %s",type(e).__name__)
            if stamp==self.generation and not self.closed:
                self.emit("error",text="The local voice engine could not finish that reply.")
                self.emit("replyDone")

    async def close(self):
        if self.closed:
            return
        self.closed=True
        active=asyncio.current_task()
        for task in list(self.background):
            if task is not active:
                task.cancel()
        if self.pc is not None:
            await self.pc.close()

@asynccontextmanager
async def lifespan(app):
    # Fail explicitly if local model is missing; never auto-download and never fall back to cloud.
    if not shutil.which("ffmpeg"):
        raise RuntimeError("FFmpeg with flite is required")
    path=Path(os.environ.get("VIGILIA_VAD_MODEL",DEFAULT_VAD))
    if not path.is_file():
        choices=list(Path(get_assets_path()).glob("silero*.onnx"))
        if len(choices)!=1:
            raise RuntimeError("Streaming Silero model is missing")
        path=choices[0]
    options=onnxruntime.SessionOptions()
    options.intra_op_num_threads=1
    options.inter_op_num_threads=1
    app.state.vad=onnxruntime.InferenceSession(str(path),sess_options=options,providers=["CPUExecutionProvider"])
    if {i.name for i in app.state.vad.get_inputs()} != {"input","h","c"}:
        raise RuntimeError("Silero model has a different input contract")
    app.state.whisper=WhisperModel(WHISPER,device="cpu",compute_type="int8",cpu_threads=4,num_workers=1,
                                 local_files_only=True)
    app.state.peers={}
    app.state.recognizing=asyncio.Semaphore(1)
    app.state.executor=ThreadPoolExecutor(1,thread_name_prefix="vigilia-stt")
    yield
    await asyncio.gather(*(peer.close() for peer in list(app.state.peers.values())),return_exceptions=True)
    app.state.executor.shutdown(wait=False,cancel_futures=True)

app=FastAPI(lifespan=lifespan,docs_url=None,redoc_url=None,openapi_url=None)

@app.middleware("http")
async def localhost_only(request, call_next):
    if request.headers.get("host") != f"{HOST}:{PORT}" or not request.client or request.client.host not in {HOST,"::1"}:
        return JSONResponse({"detail":"Local browser only"},status_code=403)
    response=await call_next(request)
    response.headers["Content-Security-Policy"]=CSP
    response.headers["Cache-Control"]="no-store"
    response.headers["Referrer-Policy"]="no-referrer"
    response.headers["X-Content-Type-Options"]="nosniff"
    return response

class LoopbackChannel:
    readyState="open"
    def __init__(self):
        self.queue=asyncio.Queue(maxsize=60)

    @property
    def bufferedAmount(self):
        return self.queue.qsize()*7500

    def send(self,value):
        if not self.queue.full():
            self.queue.put_nowait(value)

@app.websocket("/wire")
async def wire(socket: WebSocket):
    if (socket.headers.get("host")!=f"{HOST}:{PORT}" or socket.headers.get("origin")!=ORIGIN
        or not socket.client or socket.client.host!=HOST or len(app.state.peers)>=2):
        await socket.close(code=1008)
        return
    key=uuid.uuid4().hex
    session=Conversation(None,app.state.whisper,app.state.vad)
    channel=LoopbackChannel()
    session.channel=channel
    app.state.peers[key]=session
    await socket.accept()
    async def send():
        try:
            while True:
                await socket.send_text(await channel.queue.get())
        except (WebSocketDisconnect,RuntimeError):
            pass
    session.track(send())
    session.emit("state",state="ready")
    deadline=time.monotonic()+900
    try:
        while deadline>time.monotonic():
            packet=await asyncio.wait_for(socket.receive(),timeout=min(30,deadline-time.monotonic()))
            if packet.get("type")=="websocket.disconnect" or packet.get("text")=="close":
                break
            if (samples:=packet.get("bytes")) is not None:
                if len(samples)!=WINDOW*2:
                    break
                session.frame(np.frombuffer(samples,dtype="<i2").astype(np.float32)/32768.)
            elif packet.get("text") in {"stop","played","hello"} or str(packet.get("text") or "").startswith("hello:"):
                session.control(packet["text"][:64])
            else:
                break
    except (WebSocketDisconnect,asyncio.TimeoutError,ConnectionError):
        pass
    finally:
        await session.close()
        app.state.peers.pop(key,None)
        with suppress(RuntimeError,WebSocketDisconnect):
            await socket.close()

def spoken_name(raw):
    """The pet's name for the spoken greeting: plain Latin letters only (the voice is English Flite)."""
    name=re.sub(r"[^A-Za-z .'-]","",str(raw))[:24].strip()
    return name if re.search(r"[A-Za-z]",name) else ""

ASSETS={"/":"conversation.html","/conversation":"conversation.html",
        "/src/pages/conversation.js":"src/pages/conversation.js","/src/pages/conversation-capture.js":"src/pages/conversation-capture.js","/src/ui/conversation.css":"src/ui/conversation.css","/src/ui/pets.js":"src/ui/pets.js",
        **{f"/audio/companion/{name}.mp3":f"audio/companion/{name}.mp3" for name in ("depart","check","okay","help","arrive")},
        "/fonts/inter-regular.woff2":"fonts/inter-regular.woff2","/fonts/inter-black.woff2":"fonts/inter-black.woff2"}

@app.get("/health")
async def health():
    return {"ready":True,"speech":"faster-whisper/"+WHISPER,"generator":MODEL,"local":True}

@app.post("/offer")
async def offer(request: Request):
    if request.headers.get("origin") != ORIGIN:
        raise HTTPException(403,"Voice signaling requires the same local origin")
    if len(app.state.peers)>=2:
        raise HTTPException(429,"Close the other voice session and retry")
    body=bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body)>35000:
            raise HTTPException(413,"Offer too large")
    try:
        spec=json.loads(body)
        if spec["type"]!="offer" or not isinstance(spec["sdp"],str):
            raise ValueError()
        # The browser and server gather local ICE only. Never accept candidates with relay URLs.
        if len(re.findall(r"(?m)^m=audio ",spec["sdp"]))!=1 or re.search(r"(?m)^m=video ",spec["sdp"]):
            raise ValueError()
    except (ValueError,KeyError,TypeError):
        raise HTTPException(400,"Invalid offer")
    pc=RTCPeerConnection(RTCConfiguration(iceServers=[],bundlePolicy=RTCBundlePolicy.MAX_BUNDLE))
    key=uuid.uuid4().hex
    session=Conversation(pc,app.state.whisper,app.state.vad)
    app.state.peers[key]=session

    async def retire():
        await session.close()
        app.state.peers.pop(key,None)

    async def expiry():
        await asyncio.sleep(900)
        await retire()
    session.track(expiry())

    async def handshake_timeout():
        await asyncio.sleep(15)
        if pc.connectionState!="connected":
            await retire()
    session.track(handshake_timeout())

    @pc.on("datachannel")
    def data(channel):
        if channel.label!="vigilia" or session.channel is not None:
            channel.close()
            return
        session.channel=channel
        session.emit("state",state="ready")
        @channel.on("message")
        def message(value):
            if value=="close":
                session.track(retire())
            else:
                session.control(value)
        @channel.on("close")
        def disconnected():
            if not session.closed:
                session.track(retire())

    @pc.on("track")
    def track_received(track):
        if track.kind=="audio":
            session.track(session.receive(track))

    @pc.on("connectionstatechange")
    async def changed():
        if pc.connectionState in {"failed","closed","disconnected"}:
            await retire()

    try:
        await pc.setRemoteDescription(RTCSessionDescription(sdp=spec["sdp"],type="offer"))
        await pc.setLocalDescription(await pc.createAnswer())
        return {"type":pc.localDescription.type,"sdp":pc.localDescription.sdp}
    except Exception:
        await retire()
        raise HTTPException(400,"Could not start the local voice connection")

@app.get("/{asset:path}")
async def static(asset: str):
    path=ASSETS.get("/"+asset)
    if path is None:
        raise HTTPException(404)
    return FileResponse(WEB/path)

if __name__=="__main__":
    uvicorn.run(app,host=HOST,port=PORT,access_log=False,ws_max_size=2048,ws_max_queue=12)
