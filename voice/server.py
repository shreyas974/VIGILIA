"""VIGILIA's voice assistant, entirely on this computer.

Microphone -> Silero (is somebody speaking) -> Faster-Whisper (what was said) -> a fixed request, or
Qwen3 4B in Ollama for conversation -> the local voice. Nothing leaves the computer, nothing is
stored, and there is no other model or service to fall back to: what is missing is reported.

The service cannot send, share, call, start or stop anything. It tells the page which request it
recognised (intents.py); the page shows it and waits for the person's own press.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import time
from collections import deque
from collections.abc import AsyncIterator, Callable, Coroutine
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from typing import Any

import httpx
import intents
import numpy as np
import onnxruntime
import uvicorn
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, Response
from faster_whisper import WhisperModel
from faster_whisper.utils import get_assets_path
from speaker import RATE, Speaker

HOST = "127.0.0.1"
PORT = int(os.environ.get("VIGILIA_VOICE_PORT", "5160"))
OLLAMA = "http://127.0.0.1:11434"
MODEL = os.environ.get("VIGILIA_VOICE_LLM", "qwen3:4b")  # never replaced by another one silently
WHISPER = os.environ.get("VIGILIA_VOICE_STT", "tiny")
# Only VIGILIA's own pages on this computer may talk to the service.
ORIGINS = frozenset(
    os.environ.get("VIGILIA_VOICE_ORIGINS", "http://127.0.0.1:5050,http://localhost:5050").split(",")
)
HOSTS = {f"{HOST}:{PORT}", f"localhost:{PORT}"}
WINDOW = 512  # 32 ms at 16 kHz
LANGUAGES = {"en": "English", "kn": "Kannada", "hi": "Hindi"}
SESSION_S = 1800
SYSTEM = (
    "You are VIGILIA, a calm and professional voice assistant in a personal-safety app for Bengaluru. "
    "Answer in at most two short spoken sentences, in {language}. Be warm, never alarming, never "
    "judging. You only talk. You cannot call, send, share, monitor, see or hear the surroundings, and "
    "you never say that you did or will. Never say that somebody is safe or in danger. If they may be "
    "in danger, tell them to press I need help or call 112. Use only these facts about the app, and "
    "say you do not know when they do not answer the question. Pressing I need help sends a request to the VIGILIA app of accepted contacts; nobody can promise that it is seen:\n{facts}"
)
FORM = '\nReply with JSON: {"say": the words to speak to the person}.'
SAY = {
    "type": "object",
    "properties": {"say": {"type": "string", "maxLength": 260}},
    "required": ["say"],
}
EXAMPLES = [
    (
        ("user", "It is getting late and I am tired."),
        ("assistant", '{"say": "That sounds like a long day. If it helps, start a journey here before you set off, so I can check in with you."}'),
    ),
    (
        ("user", "Can you message my brother?"),
        ("assistant", '{"say": "I cannot send messages. You can ask your trusted contacts for help with the I need help button."}'),
    ),
]
NOISE = {"thank you for watching.", "thanks for watching!", "you", "bye.", "thank you.", "."}
log = logging.getLogger("vigilia.voice")


class Gate:
    """Finds where speech begins and ends (streaming Silero, one state for each connection)."""

    def __init__(self, engine: Any) -> None:
        self.engine = engine
        self.reset()

    def reset(self) -> None:
        """Forget what was heard."""
        self.h = np.zeros((1, 1, 128), dtype=np.float32)
        self.c = np.zeros((1, 1, 128), dtype=np.float32)
        self.context = np.zeros(64, dtype=np.float32)
        self.pre: deque[np.ndarray] = deque(maxlen=8)
        self.windows: list[np.ndarray] = []
        self.high = self.low = 0
        self.active = False

    def feed(self, chunk: np.ndarray) -> tuple[bool, np.ndarray | None]:
        """(speech began, the finished sentence or None) for 32 ms of sound."""
        window = np.concatenate((self.context, chunk))
        p, self.h, self.c = self.engine.run(None, {"input": window[None, :], "h": self.h, "c": self.c})
        self.context = window[-64:].copy()
        score = float(p.reshape(-1)[0])
        if not self.active:
            self.pre.append(chunk)
            self.high = self.high + 1 if score >= 0.58 else 0
            if self.high < 3:
                return False, None
            self.active = True
            self.windows = list(self.pre)
            self.pre.clear()
            self.low = 0
            return True, None
        self.windows.append(chunk)
        self.low = self.low + 1 if score < 0.38 else 0
        if self.low < 18 and len(self.windows) < 470:
            return False, None
        return False, self.finish()

    def finish(self) -> np.ndarray | None:
        """The sentence so far (also when a push-to-talk button is let go)."""
        heard = self.windows[: -(self.low - 3)] if self.low > 3 else self.windows
        self.windows, self.active, self.high, self.low = [], False, 0, 0
        return np.concatenate(heard) if len(heard) >= 7 else None


def write_down(model: Any, sound: np.ndarray, language: str) -> str:
    """The words in the sound."""
    parts, _ = model.transcribe(
        sound,
        language=language,
        beam_size=1,
        temperature=0,
        condition_on_previous_text=False,
        without_timestamps=True,
    )
    return " ".join(p.text.strip() for p in parts).strip()[:350]


class Qwen:
    """The local language model, through Ollama on this computer only."""

    def __init__(self) -> None:
        self.http = httpx.AsyncClient(
            base_url=OLLAMA, timeout=httpx.Timeout(60, connect=2), trust_env=False
        )
        self.problem: str | None = "starting"
        self.load_ms: int | None = None

    async def check(self) -> None:
        """Is Ollama there, is the model installed, and does it answer?"""
        try:
            names = {m["name"] for m in (await self.http.get("/api/tags")).json()["models"]}
        except (httpx.HTTPError, KeyError, ValueError):
            self.problem = "ollama-off"
            return
        if MODEL not in names and f"{MODEL}:latest" not in names:
            self.problem = "model-missing"
            return
        started = time.monotonic()
        try:
            await self._ask([{"role": "user", "content": "Hi"}], num_predict=1)
        except (httpx.HTTPError, ValueError, KeyError):
            self.problem = "model-failed"
            return
        self.load_ms = round((time.monotonic() - started) * 1000)
        self.problem = None

    @staticmethod
    def _body(messages: list[dict[str, str]], **options: Any) -> dict[str, Any]:
        settings = {"temperature": 0.4, "num_ctx": 2048, **options}
        return {
            "model": MODEL,
            "think": False,
            "keep_alive": "30m",
            "messages": messages,
            "options": settings,
        }

    async def _ask(self, messages: list[dict[str, str]], schema: Any = None, **options: Any) -> str:
        body = self._body(messages, **options) | {"stream": False}
        if schema:
            body["format"] = schema
        answer = await self.http.post("/api/chat", json=body)
        answer.raise_for_status()
        return str(answer.json()["message"]["content"])

    async def pick(self, text: str) -> str:
        """The request in a sentence that no fixed pattern knew: a name from the list, or chat."""
        messages = [{"role": "system", "content": intents.CLASSIFY}, {"role": "user", "content": text}]
        return intents.validated(await self._ask(messages, intents.SCHEMA, temperature=0, num_predict=16))

    async def talk(self, messages: list[dict[str, str]]) -> list[str]:
        """The answer, in at most three sentences.

        This build of Qwen3 always begins by thinking, and with thinking switched off it writes its
        thoughts into the answer. Held to one field of JSON, after two examples, it only answers; that
        takes about 0.3 s, so the sentences need not be streamed.
        """
        system, *rest = messages
        shown = [{"role": role, "content": text} for pair in EXAMPLES for role, text in pair]
        body = [{**system, "content": system["content"] + FORM}, *shown]
        body += [m if m["role"] == "user" else {**m, "content": json.dumps({"say": m["content"]}, ensure_ascii=False)} for m in rest]
        raw = await self._ask(body, SAY, num_predict=160)
        try:
            text = str(json.loads(raw)["say"])
        except (ValueError, KeyError, TypeError):  # cut off, or not the form
            text = ""
        text = re.sub(r"[\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F]", "", text)
        text = re.sub(r"\b1[ .,-]?1[ .,-]?2\b", "112", text)  # it once said "1.12"
        said = [part.strip() for part in re.split(r"(?<=[.!?\u0964])\s+", text) if part.strip()]
        return said[:3] or ["I did not find an answer to that. You can ask it another way."]


class Talk:
    """One open page."""

    def __init__(self, socket: WebSocket) -> None:
        self.socket = socket
        self.gate = Gate(app.state.vad)
        self.turn: asyncio.Task[None] | None = None
        self.stamp = 0
        self.language = "en"
        self.facts = "The person is not on a journey."
        self.history: deque[dict[str, str]] = deque(maxlen=6)  # in memory, gone with the page
        self.lock = asyncio.Lock()
        self.speaking = False
        self.checkin = False  # the page asked "Are you okay?" and matches the answer itself

    async def emit(self, kind: str, **data: Any) -> None:
        """A message for the page."""
        async with self.lock:
            await self.socket.send_text(json.dumps({"type": kind, "turn": self.stamp, **data}))

    async def interrupt(self) -> None:
        """Somebody speaks or presses Stop: the answer ends at once."""
        running = bool(self.turn and not self.turn.done())
        if self.turn and running:
            self.turn.cancel()
        if self.speaking or running:
            self.stamp += 1
            await self.emit("interrupt")
        self.speaking = False

    def begin(self, work: Callable[[int], Coroutine[Any, Any, None]]) -> None:
        """Start the next turn."""
        self.stamp += 1
        self.turn = asyncio.create_task(self._guarded(work(self.stamp)))

    async def _guarded(self, work: Coroutine[Any, Any, None]) -> None:
        try:
            await work
        except (httpx.HTTPError, RuntimeError, ValueError, OSError) as error:
            log.warning("A turn failed: %s", type(error).__name__)
            with suppress(RuntimeError, WebSocketDisconnect):
                await self.emit("error", code="turn-failed")
                await self.emit("state", state="ready")

    async def sound(self, chunk: np.ndarray) -> None:
        """32 ms from the microphone."""
        began, sentence = self.gate.feed(chunk)
        if began:
            await self.interrupt()
            await self.emit("state", state="listening")
        if sentence is not None:
            self.begin(lambda stamp: self.heard(sentence, stamp))

    async def heard(self, sentence: np.ndarray, stamp: int) -> None:
        """Speech to words, then on to the answer."""
        started = time.monotonic()
        await self.emit("state", state="thinking")
        async with app.state.recognising:
            text = await asyncio.get_running_loop().run_in_executor(
                app.state.pool, write_down, app.state.whisper, sentence, self.language
            )
        if stamp != self.stamp:
            return
        if not text or text.lower() in NOISE:
            await self.emit("state", state="ready")
            return
        if self.checkin:  # only written down: no model may take part in what the answer means
            await self.emit("heard", text=text)
            await self.emit("state", state="ready")
            return
        await self.answer(text, stamp, started, round((time.monotonic() - started) * 1000))

    async def answer(self, text: str, stamp: int, started: float, heard_ms: int | None = None) -> None:
        """A recognised request goes to the page; everything else is conversation."""
        await self.emit("heard", text=text)
        name, source = intents.recognise(text), "rule"
        qwen: Qwen = app.state.qwen
        if name is None and qwen.problem is None:
            await self.emit("state", state="thinking")
            name, source = await qwen.pick(text), "model"
        if name and name != intents.CHAT:
            # The page answers from its real state and sends the words back to be spoken ("say").
            await self.emit("intent", name=name, touch=intents.needs_touch(name), source=source)
            return
        if qwen.problem is not None:
            await self.emit("error", code=qwen.problem)
            await self.emit("state", state="ready")
            return
        system = SYSTEM.format(language=LANGUAGES[self.language], facts=self.facts)
        messages = [{"role": "system", "content": system}, *self.history]
        messages.append({"role": "user", "content": text})
        said: list[str] = []
        for raw in await qwen.talk(messages):
            sentence = intents.honest(raw)
            said.append(sentence)
            await self.speak(sentence, stamp, started, heard_ms, first=len(said) == 1)
            if sentence is not raw:
                break
        self.history.append({"role": "user", "content": text})
        self.history.append({"role": "assistant", "content": " ".join(said)})
        await self.emit("done")

    async def say(self, text: str, stamp: int) -> None:
        """Words the page made from its own state."""
        started = time.monotonic()
        for i, part in enumerate(p for p in re.split(r"(?<=[.!?])\s+", text) if p):
            await self.speak(part, stamp, started, None, first=i == 0)
        await self.emit("done")

    async def speak(
        self, text: str, stamp: int, started: float, heard_ms: int | None, *, first: bool
    ) -> None:
        """One sentence, written and spoken. Kannada and Hindi are written only: no voice here has them."""
        if stamp != self.stamp:
            return
        await self.emit("answer", text=text)
        speaker: Speaker = app.state.speaker
        if speaker.name == "none" or re.search(r"[\u0900-\u097f\u0c80-\u0cff]", text):
            return
        sound = await speaker.say(text)
        if stamp != self.stamp:
            return
        self.speaking = True
        if first:
            took = round((time.monotonic() - started) * 1000)
            await self.emit("timing", heardMs=heard_ms, firstSoundMs=took)
            await self.emit("state", state="speaking")
        async with self.lock:
            await self.socket.send_bytes(sound)

    async def command(self, raw: str) -> bool:
        """A message from the page; False when it is not one of the known ones."""
        try:
            message = json.loads(raw)
            kind = message["type"]
        except (ValueError, KeyError, TypeError):
            return False
        text = message.get("text")
        words = text.strip() if isinstance(text, str) else ""
        if kind == "stop":
            await self.interrupt()
            self.gate.reset()
            await self.emit("state", state="ready")
        elif kind == "played":
            self.speaking = False
        elif kind == "release":  # a push-to-talk button was let go
            sentence = self.gate.finish() if self.gate.active else None
            if sentence is not None:
                self.begin(lambda stamp: self.heard(sentence, stamp))
            elif not self.turn or self.turn.done():
                await self.emit("state", state="ready")
        elif kind == "text" and words:
            await self.interrupt()
            self.begin(lambda stamp: self.answer(words[:350], stamp, time.monotonic()))
        elif kind == "say" and words:
            await self.interrupt()
            self.begin(lambda stamp: self.say(words[:600], stamp))
        elif kind == "facts" and words:
            self.facts = re.sub(r"[^\w\s.,:;%()'/-]", " ", words)[:900]
        elif kind == "language" and message.get("language") in LANGUAGES:
            self.language = message["language"]
        elif kind == "checkin" and isinstance(message.get("on"), bool):
            self.checkin = message["on"]
        elif kind == "forget":
            self.history.clear()
        else:
            return False
        return True


def vad_model() -> Path:
    """The Silero file that comes with Faster-Whisper."""
    found = sorted(Path(get_assets_path()).glob("silero*.onnx"))
    if not found:
        raise RuntimeError("the Silero model is missing")
    return found[-1]


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Load everything that is on this computer; nothing is ever downloaded."""
    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = options.inter_op_num_threads = 1
    app.state.vad = onnxruntime.InferenceSession(
        str(vad_model()), sess_options=options, providers=["CPUExecutionProvider"]
    )
    app.state.whisper = WhisperModel(
        WHISPER, device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True
    )
    app.state.recognising = asyncio.Semaphore(1)
    app.state.pool = ThreadPoolExecutor(1, thread_name_prefix="vigilia-stt")
    app.state.open = 0
    app.state.speaker = Speaker()
    await app.state.speaker.start()
    app.state.qwen = Qwen()
    loading = asyncio.create_task(app.state.qwen.check())
    yield
    loading.cancel()
    await app.state.speaker.stop()
    await app.state.qwen.http.aclose()
    app.state.pool.shutdown(wait=False, cancel_futures=True)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def only_this_computer(request: Request, call_next: Any) -> Response:
    """No other computer, and no other website in this computer's browser."""
    origin = request.headers.get("origin")
    if request.headers.get("host") not in HOSTS or (origin is not None and origin not in ORIGINS):
        return JSONResponse({"detail": "VIGILIA on this computer only"}, status_code=403)
    response: Response = await call_next(request)
    if origin:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Vary"] = "Origin"
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.get("/health")
async def health() -> dict[str, Any]:
    """What is loaded. ``problem`` says what is missing, or null."""
    qwen: Qwen = app.state.qwen
    if qwen.problem in ("ollama-off", "model-missing"):
        await qwen.check()
    return {
        "ready": qwen.problem is None,
        "problem": qwen.problem,
        "model": MODEL,
        "speech": f"faster-whisper {WHISPER}",
        "voice": app.state.speaker.name,
        "sampleRate": RATE,
        "checkIn": True,  # it can write down the answer to a check-in without judging it
        "loadMs": qwen.load_ms,
        "local": True,
    }


@app.websocket("/ws/voice")
async def wire(socket: WebSocket) -> None:
    """The conversation: 32 ms pieces of sound and small messages in, words and sound out."""
    allowed = socket.headers.get("host") in HOSTS and socket.headers.get("origin") in ORIGINS
    if not allowed or app.state.open >= 2:
        await socket.close(code=1008)
        return
    await socket.accept()
    app.state.open += 1
    talk = Talk(socket)
    deadline = time.monotonic() + SESSION_S
    try:
        await talk.emit("state", state="ready")
        while (left := deadline - time.monotonic()) > 0:
            packet = await asyncio.wait_for(socket.receive(), timeout=left)
            if packet.get("type") == "websocket.disconnect":
                break
            if (samples := packet.get("bytes")) is not None:
                if len(samples) != WINDOW * 2:
                    break
                await talk.sound(np.frombuffer(samples, dtype="<i2").astype(np.float32) / 32768.0)
            elif not await talk.command(packet.get("text") or ""):
                break
    except (WebSocketDisconnect, TimeoutError, asyncio.TimeoutError, RuntimeError):
        pass
    finally:
        app.state.open -= 1
        if talk.turn:
            talk.turn.cancel()
        with suppress(RuntimeError, WebSocketDisconnect):
            await socket.close()


@app.get("/")
async def about() -> dict[str, str]:
    """For a person who opens the address in a browser."""
    return {"vigilia": "The voice assistant is running. Open http://127.0.0.1:5050/assistant"}


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT, access_log=False, ws_max_size=4096, ws_max_queue=32)
