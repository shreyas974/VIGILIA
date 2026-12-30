"""VIGILIA's voice assistant, entirely on this computer.

Microphone -> Silero (is somebody speaking) -> Faster-Whisper (what was said) -> a fixed request, or
Qwen3 4B in Ollama for conversation -> the local voice. Nothing leaves the computer, nothing is
stored, and there is no other model or service to fall back to: what is missing is reported.

Hands-free, the start of each sentence is checked for "Hey Vigilia" (wake.py). A sentence that does not begin
with it is dropped at once: it is not sent to the page, not kept and not logged.

The service cannot send, share, call, start or stop anything. It tells the page what was said, and which
tools from a closed list the language model proposes (planning.py); the page checks them, and whatever
has an effect waits for the person's own press.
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
from typing import Any, NamedTuple

import hearing
import httpx
import intents
import numpy as np
import onnxruntime
import planning
import uvicorn
import wake
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, Response
from faster_whisper.tokenizer import Tokenizer
from faster_whisper.utils import get_assets_path
from speaker import KANNADA, RATE, Speaker

import dictation

HOST = "127.0.0.1"
PORT = int(os.environ.get("VIGILIA_VOICE_PORT", "5160"))
OLLAMA = "http://127.0.0.1:11434"
MODEL = os.environ.get("VIGILIA_VOICE_LLM", "qwen3:4b")  # never replaced by another one silently
# Only VIGILIA's own pages on this computer may talk to the service.
ORIGINS = frozenset(
    os.environ.get("VIGILIA_VOICE_ORIGINS", "http://127.0.0.1:5050,http://localhost:5050").split(",")
)
HOSTS = {f"{HOST}:{PORT}", f"localhost:{PORT}"}
WINDOW = 512  # 32 ms at 16 kHz
HELD_S = 60  # the longest turn while a button is held
HELD_WINDOWS = HELD_S * 16000 // WINDOW
# Windows of 32 ms between provisional texts in dictation: about 0.3 s with tiny.en (about 0.2 s to recognise),
# about a second with the main recogniser (about 1 s to recognise; Kannada, or tiny.en missing).
PARTIAL_EVERY = 31
QUICK_EVERY = 9
LANGUAGES = {"en": "English", "kn": "Kannada", "hi": "Hindi"}
SESSION_S = 4 * 3600  # longer than the longest journey, which hands-free may accompany
FOLLOW_S = 8  # after an answer, no phrase is needed for this long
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
NOISE = {"thank you for watching", "thanks for watching", "you", "bye", ""}  # what Whisper makes of a noise
UNSURE, GUESS = -0.75, -1.1  # mean log probability of the words: below the first it may be wrong, below the second it is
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
        self.active = self.dropped = False
        self.count = 0  # sentences begun
        self.need = 3  # windows of speech in a row that begin a sentence
        self.hold = False  # a button is held: pauses do not end the sentence, only the release or the limit does
        self.limited = False  # the last sentence ended at the limit, not by itself

    def drop(self) -> None:
        """This sentence is not for VIGILIA: forget it and keep nothing more of it."""
        self.dropped = True
        self.windows = []

    def feed(self, chunk: np.ndarray) -> tuple[bool, np.ndarray | None]:
        """(speech began, the finished sentence or None) for 32 ms of sound."""
        window = np.concatenate((self.context, chunk))
        p, self.h, self.c = self.engine.run(None, {"input": window[None, :], "h": self.h, "c": self.c})
        self.context = window[-64:].copy()
        score = float(p.reshape(-1)[0])
        if not self.active:
            self.pre.append(chunk)
            self.high = self.high + 1 if score >= 0.58 else 0
            if self.high < self.need:
                return False, None
            self.active = True
            self.count += 1
            self.windows = list(self.pre)
            self.pre.clear()
            self.low = 0
            return True, None
        if not self.dropped:
            self.windows.append(chunk)
        self.low = self.low + 1 if score < 0.38 else 0
        limit = HELD_WINDOWS if self.hold else 470
        if (self.hold or self.low < 18) and len(self.windows) < limit:
            return False, None
        self.limited = len(self.windows) >= limit
        return False, self.finish()

    def finish(self) -> np.ndarray | None:
        """The sentence so far (also when a push-to-talk button is let go)."""
        heard = self.windows[: -(self.low - 3)] if self.low > 3 else self.windows
        self.windows, self.active, self.dropped, self.high, self.low = [], False, False, 0, 0
        return np.concatenate(heard) if len(heard) >= 7 else None


class Words(NamedTuple):
    """What was said, and whether the recogniser is sure of it."""

    text: str
    sure: bool = True
    guess: bool = False  # most likely no words at all


def write_down(model: Any, sound: np.ndarray, language: str | None, *, command: bool = False, names: tuple[str, ...] = ()) -> Words:
    """The words in the sound. In a sentence meant for VIGILIA its own name may well occur; so may the names the person
    listed (places, contacts). language None: the recogniser decides (multilingual models only)."""
    hot = " ".join((["Vigilia"] if command and language == "en" else []) + list(names))
    parts, _ = model.transcribe(
        sound,
        language=language,
        beam_size=5 if command or names else 1,
        hotwords=hot or None,
        temperature=0,
        condition_on_previous_text=False,
        without_timestamps=True,
    )
    found = list(parts)
    text = " ".join(p.text.strip() for p in found).strip()[:350]
    if not re.search(r"\w", text):
        return Words("", False, True)
    score = min(p.avg_logprob for p in found)
    circling = max(p.compression_ratio for p in found) > 2.4  # the same words again and again
    guess = circling or score < GUESS or (score < -0.6 and max(p.no_speech_prob for p in found) > 0.6)
    return Words(text, score >= UNSURE and not guess, guess)


GLANCE = 500  # 10 ms steps: five seconds instead of Whisper's thirty, so a look takes 25 ms, not 180


def glance(model: Any, sound: np.ndarray) -> str:
    """A quick look at the start of a sentence, a little less exact than ``write_down``."""
    words = Tokenizer(model.hf_tokenizer, model.model.is_multilingual, task="transcribe", language="en")
    seen = model.feature_extractor(sound[: GLANCE * 160], padding=GLANCE * 160)[:, :GLANCE]
    prompt = [*words.sot_sequence, words.no_timestamps]
    found = model.model.generate(model.encode(seen), [prompt], beam_size=1, max_length=len(prompt) + 20)
    return str(words.decode(found[0].sequences_ids[0])).strip()


def hear(work: Callable[[Any], Any]) -> Any:
    """``work(recogniser)``. When the graphics card fails in the middle, the small recogniser takes over for good."""
    try:
        return work(app.state.whisper)
    except RuntimeError:
        if app.state.hears != "large-v3-turbo" and "graphics card" not in app.state.hears:
            raise
        log.warning("the graphics card stopped listening, so the recogniser on the processor takes over")
        app.state.whisper, app.state.hears = hearing.small(cpu=True)
        return work(app.state.whisper)


def said_so_far(raw: str) -> tuple[str, bool]:
    """The words of {"say": "..."} written so far, and whether the closing quote has come. Never raises."""
    found = re.search(r'"say"\s*:\s*"', raw)
    if not found:
        return "", False
    tail, out, at = raw[found.end():], [], 0
    while at < len(tail):
        char = tail[at]
        if char == '"':
            return clean_said("".join(out)), True
        if char == "\\":
            piece = tail[at:at + 6] if tail[at + 1:at + 2] == "u" else tail[at:at + 2]
            if len(piece) < (6 if piece[1:2] == "u" else 2):
                break  # an escape not finished yet
            try:
                out.append(json.loads(f'"{piece}"'))
            except ValueError:
                pass
            at += len(piece)
            continue
        out.append(char)
        at += 1
    return clean_said("".join(out)), False


def clean_said(text: str) -> str:
    text = re.sub(r"[\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F]", "", text)
    return re.sub(r"\b1[ .,-]?1[ .,-]?2\b", "112", text)  # it once said "1.12"


def sentences(text: str) -> list[str]:
    return [part.strip() for part in re.split(r"(?<=[.!?\u0964])\s+", text) if part.strip()]


class Qwen:
    """The local language model, through Ollama on this computer only."""

    window = 4096  # tokens; grows to 8,192 for good when a conversation needs it (_body)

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
            first = planning.messages("Hi", {}, [], language="English", plain=False, name="")
            await self._ask(first, planning.SCHEMA, num_predict=1)  # read once, so that the first answer is quick
        except (httpx.HTTPError, ValueError, KeyError):
            self.problem = "model-failed"
            return
        self.load_ms = round((time.monotonic() - started) * 1000)
        self.problem = None

    @staticmethod
    def _body(messages: list[dict[str, str]], **options: Any) -> dict[str, Any]:
        # A 4,096-token window: on the 4 GB card the plan call takes 2.3 s instead of 3.4 s with 8,192 (30 Dec 2026,
        # results/evidence/2026-12-30/voice_profile.json). The plan prompt is about 2,200 tokens and up to ~2,900 with
        # 14 turns of history, so it fits with room for the answer. A longer one gets 8,192 rather than being cut off
        # (Ollama would drop the start: the rules). Every call uses the same size, since a change reloads the model.
        text = "".join(m.get("content", "") for m in messages)
        other = sum(1 for c in text if ord(c) > 0x2FF)  # Kannada and other scripts: up to two tokens a letter
        size = (len(text) - other) // 3 + other * 2  # a generous guess of the tokens
        # Once a call needed 8,192 the window stays there, so calls never alternate (each change reloads the model).
        Qwen.window = max(Qwen.window, 4096 if size + 400 < 4096 else 8192)
        settings = {"temperature": 0.4, "num_ctx": Qwen.window, **options}
        return {
            "model": MODEL,
            "think": False,
            "keep_alive": -1,  # loaded while this service runs; freed when it stops (lifespan)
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

    async def plan(self, text: str, messages: list[dict[str, str]], known: str) -> dict[str, Any]:
        """Tools from the closed list, or words; both checked (planning.py)."""
        asked = await self._ask(planning.danger_in(text), planning.DANGER, temperature=0.0, num_predict=12)
        if '"danger": true' in asked.replace('":true', '": true'):
            return {"steps": [{"tool": "prepare_help", "value": ""}], "refused": 0, "say": ""}
        # Temperature 0: the same sentence always gets the same choice of tool (29 Dec 2026; at 0.3 one or two in a
        # hundred choices changed from run to run). Words that would repeat an earlier answer are asked again below.
        raw = await self._ask(messages, planning.SCHEMA, temperature=0.0, num_predict=240)
        plan = planning.read(raw, known)
        if plan["say"] in (intents.INSTEAD, planning.NOT_DONE, planning.UNKNOWN) or not (plan["steps"] or plan["say"]):
            # It claimed something it may not: once more, told so. What it says then is checked just the same.
            again = [*messages, {"role": "assistant", "content": raw[:600]}, {"role": "user", "content": planning.AGAIN.format(text=text)}]
            second = planning.read(await self._ask(again, planning.SCHEMA, temperature=0.3, num_predict=200), known)
            if second["say"] in ("", intents.INSTEAD) and not second["steps"]:
                second["say"] = planning.NO_WORDS
            return second
        if planning.repeats(plan["say"], messages[1:]):
            again = [*messages, {"role": "assistant", "content": raw[:600]}, {"role": "user", "content": planning.SAID.format(text=text)}]
            second = planning.read(await self._ask(again, planning.SCHEMA, temperature=0.8, num_predict=240), known)
            return second if second["steps"] or second["say"] not in ("", intents.INSTEAD, planning.NOT_DONE, planning.UNKNOWN) else plan
        return plan

    async def pick(self, text: str) -> str:
        """The request in a sentence that no fixed pattern knew: a name from the list, or chat."""
        messages = [{"role": "system", "content": intents.CLASSIFY}, {"role": "user", "content": text}]
        return intents.validated(await self._ask(messages, intents.SCHEMA, temperature=0, num_predict=16))

    async def talk_stream(self, messages: list[dict[str, str]]) -> AsyncIterator[str]:
        """The answer one sentence at a time, each as soon as Qwen has written it, at most three.

        The same request as ``talk`` with streaming: the first sentence can be spoken while the rest is written.
        Measured on 30 Dec 2026: the first token comes after about 60 ms, the whole answer after about 1 s.
        """
        system, *rest = messages
        shown = [{"role": role, "content": text} for pair in EXAMPLES for role, text in pair]
        body = [{**system, "content": system["content"] + FORM}, *shown]
        body += [m if m["role"] == "user" else {**m, "content": json.dumps({"say": m["content"]}, ensure_ascii=False)} for m in rest]
        request = self._body(body, num_predict=160) | {"stream": True, "format": SAY}
        raw, given = "", 0
        async with self.http.stream("POST", "/api/chat", json=request) as answer:
            answer.raise_for_status()
            async for line in answer.aiter_lines():
                if not line:
                    continue
                part = json.loads(line)
                raw += part.get("message", {}).get("content", "")
                done = bool(part.get("done"))
                text, closed = said_so_far(raw)
                found = sentences(text)
                ready = found if (done or closed) else found[:-1]  # the last may still be growing
                for sentence in ready[given:3]:
                    given += 1
                    yield sentence
                if given >= 3 or done:
                    break
        if given == 0:
            yield "I did not find an answer to that. You can ask it another way."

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
        self.hearing = ""  # the language of speech, when the person chose one: "en", "kn" or "auto"
        self.dictate = False  # dictation mode: speech is only written down for review
        self.partial: asyncio.Task[None] | None = None
        self.names: tuple[str, ...] = ()  # the person's own list of place and contact names, for the recogniser
        self.facts = "The person is not on a journey."
        self.history: deque[dict[str, str]] = deque(maxlen=6)  # in memory, gone with the page
        self.lock = asyncio.Lock()
        self.speaking = False
        self.checkin = False  # the page decides what a sentence means; it is only written down here
        self.handsfree = False
        self.unasked_for = False  # it speaks first: people near it are not talking to it
        self.command_open = False  # the phrase was said, or the talk button is held
        self.follow_until = 0.0
        self.follow: asyncio.Task[None] | None = None
        self.looking: asyncio.Task[None] | None = None  # is the phrase at the start of this sentence?
        self.own = wake.OwnVoice()
        self.aside = False  # somebody speaks while an answer is worked out: words may replace it, a noise may not
        self.loose = False  # this sentence began without the phrase or the button: only sure words count
        self.last = False  # "thank you": nothing more is expected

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

    async def rest(self) -> None:
        """Nothing to do: ready for the button, or hands-free waiting for the phrase or a follow-up."""
        if not self.handsfree:
            await self.emit("state", state="ready")
            return
        self.command_open = False
        await self.emit("state", state="following" if time.monotonic() < self.follow_until else "waiting")

    def go_on_listening(self) -> None:
        """For a few seconds the next sentence needs no phrase."""
        self.follow_until = time.monotonic() + FOLLOW_S
        if self.follow:
            self.follow.cancel()

        async def over() -> None:
            await asyncio.sleep(FOLLOW_S)
            self.follow_until = 0.0
            if self.handsfree and not self.gate.active and not (self.turn and not self.turn.done()):
                await self.rest()

        self.follow = asyncio.create_task(over())

    async def write_down(self, sound: np.ndarray, *, quick: bool = False, command: bool = False) -> Words:
        """Speech to words, one sentence at a time."""

        def work() -> Words:
            if quick:
                return Words(hear(lambda model: glance(model, sound)))
            spoken = self.hearing or self.language
            if spoken == "kn" and app.state.kannada is not None:  # only when the person chose Kannada
                return write_down(app.state.kannada, sound, "kn", command=command, names=self.names)
            if spoken not in hearing_languages():
                spoken = "en"  # never handed to a model that does not know the language
            return hear(lambda model: write_down(model, sound, None if spoken == "auto" else spoken, command=command, names=self.names))

        async with app.state.recognising:
            return await asyncio.get_running_loop().run_in_executor(app.state.pool, work)

    async def look_for_phrase(self, start: np.ndarray, last: bool) -> None:
        """The start of a sentence that nobody asked for: is it "Hey Vigilia"? If not, drop it."""
        number = self.gate.count
        text = (await self.write_down(start, quick=not last)).text
        if self.command_open or not self.gate.active or self.gate.count != number:
            return
        if wake.after_phrase(text) is not None:
            self.command_open = True
            await self.emit("state", state="listening")
        elif last:
            self.gate.drop()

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
                await self.rest()

    async def sound(self, chunk: np.ndarray) -> None:
        """32 ms from the microphone."""
        before = self.gate.active
        self.gate.need = 4 if self.speaking and self.handsfree else 3  # a cough does not end an answer
        self.gate.hold = not self.handsfree  # without hands-free, the microphone is open only while the button is held
        began, sentence = self.gate.feed(chunk)
        if sentence is not None and self.gate.limited:
            self.gate.limited = False
            await self.emit("limit", seconds=HELD_S)
        every = QUICK_EVERY if self.quick_words() else PARTIAL_EVERY
        if self.dictate and self.gate.hold and self.gate.active and len(self.gate.windows) % every == 0:
            if not self.partial or self.partial.done():
                self.partial = asyncio.create_task(self.provisional(np.concatenate(self.gate.windows), self.stamp))
        if before and not self.gate.active and sentence is None and self.command_open:
            await self.rest()  # too short to be a word
        if began and self.speaking and self.own.made(np.concatenate(self.gate.windows), time.monotonic()):
            self.gate.high, self.gate.active, self.gate.windows = 0, False, []  # its own voice
            return
        thinking = bool(self.turn and not self.turn.done()) and not self.speaking
        if began and self.handsfree and thinking and not self.command_open:
            self.aside = True
        elif began:
            busy = self.speaking or bool(self.turn and not self.turn.done())
            if self.handsfree and self.unasked_for and self.speaking and not self.command_open:
                await self.interrupt()  # silent at once, but only the phrase makes this a request
                await self.rest()
            elif not self.handsfree or self.command_open or busy or time.monotonic() < self.follow_until:
                self.loose = self.handsfree and not self.command_open
                self.command_open = True
                await self.interrupt()
                await self.emit("state", state="listening")
        if self.handsfree and self.gate.active and not self.command_open and not self.gate.dropped and not self.aside:
            length = len(self.gate.windows)
            due = wake.FIRST_LOOK <= length <= wake.LAST_LOOK and (length - wake.FIRST_LOOK) % wake.EVERY == 0
            if length > wake.LAST_LOOK or (due and (not self.looking or self.looking.done())):
                last = length >= wake.LAST_LOOK
                if not last or not self.looking or self.looking.done():
                    start = np.concatenate(self.gate.windows)
                    self.looking = asyncio.create_task(self.look_for_phrase(start, last))
        if self.aside and not self.gate.active:
            self.aside = False
            if sentence is not None:
                self.meanwhile = asyncio.create_task(self._guarded(self.overheard(sentence)))
        elif sentence is not None:
            if self.handsfree and not self.command_open:
                self.begin(lambda stamp: self.unasked(sentence, stamp))
            elif self.dictate and not self.handsfree:
                self.begin(lambda stamp: self.dictated(sentence, stamp))
            else:
                self.begin(lambda stamp: self.heard(sentence, stamp))

    async def unasked(self, sentence: np.ndarray, stamp: int) -> None:
        """A whole sentence while waiting. Without the phrase it ends here and leaves no trace."""
        text = (await self.write_down(sentence)).text
        words = wake.after_phrase(text)
        if words is not None and stamp == self.stamp:
            await self.told(words)

    async def overheard(self, sentence: np.ndarray) -> None:
        """Something said while an answer was worked out: only the phrase, or words of danger, replace the answer."""
        text, sure, _ = await self.write_down(sentence)
        words = wake.after_phrase(text)
        if words is None and not (sure and intents.recognise(text) == "help"):
            return
        await self.interrupt()
        self.begin(lambda _: self.told(text if words is None else words))

    def ends(self, words: str) -> None:
        """After "thank you" the next sentence needs the phrase again."""
        self.last = bool(wake.THANKS.match(words))
        if self.last:
            self.follow_until = 0.0

    async def told(self, words: str) -> None:
        """What was said after the phrase, or an open ear when nothing was."""
        self.command_open = False
        self.ends(words)
        if re.search(r"\w{2}", words):
            await self.emit("state", state="thinking")
            await self.emit("heard", text=words)
            return
        self.go_on_listening()
        await self.emit("state", state="listening")

    async def heard(self, sentence: np.ndarray, stamp: int) -> None:
        """Speech to words, then on to the answer."""
        started = time.monotonic()
        await self.emit("state", state="thinking")
        written, sure, guess = await self.write_down(sentence, command=True)
        if stamp != self.stamp:
            return
        text = wake.without_name(written) if self.language == "en" else written
        if self.handsfree and text != written and not re.search(r"\w{2}", text):
            await self.told("")  # only the name: go on
            return
        noise = re.sub(r"[^\w ]", "", text.lower()).strip() in NOISE or self.own.said(text)
        help_now = intents.recognise(text) == "help"  # never dropped, however badly it was heard
        if not help_now and (noise or (self.handsfree and (guess or (self.loose and not sure)))):
            await self.rest()
            return
        self.command_open = False
        self.ends(text)
        if self.checkin and not sure and not help_now:
            await self.emit("heard", text=text, sure=False)
            if not self.handsfree:
                await self.emit("state", state="ready")
            return
        if self.checkin:  # only written down: the page matches it, with its fixed patterns first
            await self.emit("heard", text=text)
            if not self.handsfree:
                await self.emit("state", state="ready")
            return
        await self.answer(text, stamp, started, round((time.monotonic() - started) * 1000))

    async def dictated(self, sentence: np.ndarray, stamp: int) -> None:
        """Dictation: only written down, for the person to review. Nothing is planned, answered or carried out."""
        await self.emit("state", state="thinking")
        text, sure, guess = await self.write_down(sentence)
        if stamp != self.stamp:
            return  # cancelled, or a newer turn: this one may change nothing
        await self.emit("dictated", id=stamp, raw="" if guess else text, sure=sure and not guess)
        await self.emit("state", state="ready")

    def quick_words(self) -> bool:
        """Whether tiny.en writes the provisional words: English only, and only when it is loaded."""
        return getattr(app.state, "quick", None) is not None and (self.hearing or self.language) not in ("kn", "auto")

    async def provisional(self, sound: np.ndarray, stamp: int) -> None:
        """Words so far while dictating, marked provisional; the final text comes from the whole recording.
        With tiny.en they run in their own thread, so they never hold up the final text."""
        with suppress(RuntimeError, ValueError, OSError):
            if self.quick_words():
                clip = sound[-30 * 16000:]
                text, _, guess = await asyncio.get_running_loop().run_in_executor(
                    app.state.quick_pool, lambda: write_down(app.state.quick, clip, "en", names=self.names)
                )
            else:
                text, _, guess = await self.write_down(sound[-30 * 16000:])
            if stamp == self.stamp and self.gate.active and not guess:
                await self.emit("partial", text=text, provisional=True)

    async def clean(self, raw: str, asked: int, stamp: int) -> None:
        """A tidy copy of dictated words, kept only if it adds nothing and keeps every number and negation."""
        qwen: Qwen = app.state.qwen
        if qwen.problem is not None:
            await self.emit("cleaned", id=asked, raw=raw, clean=raw, kept_raw=True, reason="model-off")
            return
        await self.emit("state", state="thinking")
        reply = await qwen._ask(
            dictation.asked(raw),
            dictation.CLEAN_SCHEMA, temperature=0.0, num_predict=300,
        )
        if stamp != self.stamp:
            return
        try:
            clean = str(json.loads(reply)["clean"]).strip()
        except (ValueError, KeyError, TypeError):
            clean = ""
        good, reason = dictation.faithful(raw, clean)
        await self.emit("cleaned", id=asked, raw=raw, clean=clean if good else raw, kept_raw=not good, reason=reason)
        await self.emit("state", state="ready")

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
        # Qwen keeps writing while a sentence is voiced: the sentences wait in a queue, spoken in order.
        waiting: asyncio.Queue[str | None] = asyncio.Queue()

        async def write() -> None:
            try:
                async for raw in qwen.talk_stream(messages):
                    await waiting.put(raw)
            finally:
                await waiting.put(None)

        writer = asyncio.create_task(write())
        try:
            while (raw := await waiting.get()) is not None:
                if stamp != self.stamp:
                    break  # interrupted: the rest is not spoken
                sentence = intents.honest(raw)
                said.append(sentence)
                await self.speak(sentence, stamp, started, heard_ms, first=len(said) == 1)
                if sentence is not raw:
                    break
        finally:
            writer.cancel()  # a stale answer stops being written at once
        self.history.append({"role": "user", "content": text})
        self.history.append({"role": "assistant", "content": " ".join(said)})
        await self.emit("done")

    async def plan(self, message: dict[str, Any], words: str, stamp: int) -> None:
        """A sentence no fixed rule on the page knew: tools from the list, or conversation."""
        qwen: Qwen = app.state.qwen
        number = str(message.get("id", ""))[:20]
        if intents.recognise(words) == "help":  # never left to the model, whatever the page thought
            await self.emit("plan", id=number, steps=[{"tool": "prepare_help", "value": ""}], refused=0, say="")
            return
        if qwen.problem is not None:
            await self.emit("error", code=qwen.problem)
            await self.rest()
            return
        await self.emit("state", state="thinking")
        asked = planning.messages(
            words,
            message.get("context"),
            message.get("turns"),
            language=LANGUAGES[self.language],
            plain=message.get("plain") is not False,
            name=str(message.get("name", "")),
            person=str(message.get("person", "")),
        )
        said = [m["content"] for m in asked[1:]]
        data = asked[0]["content"].rpartition("DATA ")[2]
        plan = await qwen.plan(words, asked, data + " ".join(said))
        plan["say"] = planning.right_name(plan["say"], str(message.get("person", "")), data)
        if stamp == self.stamp:
            await self.emit("plan", id=number, **plan)

    async def say(self, text: str, stamp: int) -> None:
        """Words the page made from its own state."""
        self.own.clear()  # what an interrupted answer still had to say is never played
        started = time.monotonic()
        for i, part in enumerate(p for p in re.split(r"(?<=[.!?])\s+", text) if p):
            await self.speak(part, stamp, started, None, first=i == 0)
        await self.emit("done")

    async def speak(
        self, text: str, stamp: int, started: float, heard_ms: int | None, *, first: bool
    ) -> None:
        """One sentence, written and spoken. Kannada by espeak-ng when it is there; Hindi is written only."""
        if stamp != self.stamp:
            return
        await self.emit("answer", text=text)
        speaker: Speaker = app.state.speaker
        kannada = bool(KANNADA.search(text))
        if re.search(r"[\u0900-\u097f]", text) or (kannada and not speaker.kannada) or (not kannada and speaker.name == "none"):
            return
        say = speaker.say_kannada if kannada else speaker.say
        # A long sentence is voiced in parts, so the first sound comes after one part, not the whole sentence.
        for number, part in enumerate(parts(text)):
            sound = await say(part)
            if not sound or stamp != self.stamp:
                return
            self.speaking = True
            if first and number == 0:
                took = round((time.monotonic() - started) * 1000)
                await self.emit("timing", heardMs=heard_ms, firstSoundMs=took)
                await self.emit("state", state="speaking")
            self.own.add(sound, RATE, part, time.monotonic())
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
            await self.rest()
        elif kind == "played":  # everything was heard: a follow-up needs no phrase for a while
            self.speaking = False
            if self.handsfree:
                if not self.unasked_for and not self.last:
                    self.go_on_listening()
                if not self.gate.active:
                    await self.rest()
        elif kind == "handsfree" and isinstance(message.get("on"), bool):
            self.handsfree = message["on"]
            self.follow_until, self.command_open = 0.0, False
            self.gate.reset()
            await self.rest()
        elif kind == "attend":  # the talk button is held while hands-free is on
            await self.interrupt()
            self.gate.reset()
            self.command_open = True
            await self.emit("state", state="listening")
        elif kind == "plan" and words:
            self.begin(lambda stamp: self.plan(message, words[:350], stamp))
        elif kind == "release":  # a push-to-talk button was let go
            sentence = self.gate.finish() if self.gate.active else None
            if sentence is not None and (message.get("dictate") is True or self.dictate):
                self.begin(lambda stamp: self.dictated(sentence, stamp))
            elif sentence is not None:
                self.begin(lambda stamp: self.heard(sentence, stamp))
            elif not self.turn or self.turn.done():
                await self.rest()
        elif kind == "text" and words:
            await self.interrupt()
            self.begin(lambda stamp: self.answer(words[:350], stamp, time.monotonic()))
        elif kind == "say" and words:
            await self.interrupt()
            self.unasked_for = message.get("unasked") is True
            self.begin(lambda stamp: self.say(words[:600], stamp))
        elif kind == "facts" and words:
            self.facts = re.sub(r"[^\w\s.,:;%()'/-]", " ", words)[:900]
        elif kind == "language" and message.get("language") in LANGUAGES:
            self.language = message["language"]
        elif kind == "checkin" and isinstance(message.get("on"), bool):
            self.checkin = message["on"]
        elif kind == "clean" and words and isinstance(message.get("id"), int):
            await self.interrupt()
            self.begin(lambda stamp: self.clean(words[:600], message["id"], stamp))
        elif kind == "mode" and isinstance(message.get("dictate"), bool):
            self.dictate = message["dictate"]
        elif kind == "vocabulary":
            self.names = tuple(dictation.vocabulary(message.get("names")))
        elif kind == "hearing" and message.get("language") in hearing_languages():
            self.hearing = message["language"]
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
    app.state.whisper, app.state.hears = await asyncio.to_thread(hearing.load)
    glance(app.state.whisper, np.zeros(16000, dtype=np.float32))  # the first look is slow
    app.state.quick = await asyncio.to_thread(hearing.quick)  # provisional English words only; None when missing
    app.state.quick_pool = ThreadPoolExecutor(1, thread_name_prefix="vigilia-quick")
    app.state.kannada = await asyncio.to_thread(hearing.kannada)  # None when it is missing or switched off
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
    with suppress(httpx.HTTPError):  # free the graphics card: the model was kept loaded only for this service
        await app.state.qwen.http.post("/api/generate", json={"model": MODEL, "keep_alive": 0}, timeout=5)
    await app.state.qwen.http.aclose()
    app.state.pool.shutdown(wait=False, cancel_futures=True)
    app.state.quick_pool.shutdown(wait=False, cancel_futures=True)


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
        "speech": f"faster-whisper {app.state.hears}",
        "kannadaSpeech": "vasista22/whisper-kannada-small, int8, experimental" if app.state.kannada is not None else None,
        "voice": app.state.speaker.name,
        "spoken": ["en", *(["kn"] if app.state.speaker.kannada else [])],
        "kannadaVoice": app.state.speaker.kannada_name,  # espeak-ng (robotic) unless VIGILIA_KN_VOICE=mms
        "sampleRate": RATE,
        "dictate": True,  # speech written down for review only
        "hearing": hearing_languages(),  # what the speech recogniser can take: an .en model knows English only
        "checkIn": True,  # it can write down the answer to a check-in without judging it
        "handsFree": True,  # it can wait for "Hey Vigilia", and propose tools from the list
        "loadMs": qwen.load_ms,
        "local": True,
    }


PART_CHARACTERS = 70


def parts(text: str, most: int = PART_CHARACTERS) -> list[str]:
    """A sentence in the pieces it is voiced in: cut after a comma, semicolon or colon once a piece is long
    enough, never inside a number or a word, so each piece still sounds natural. Short sentences stay whole."""
    text = text.strip()
    if len(text) <= most:
        return [text] if text else []
    pieces, now = [], ""
    for chunk in re.split(r"(?<=[,;:])\s+", text):
        if now and len(now) + 1 + len(chunk) > most:
            pieces.append(now)
            now = chunk
        else:
            now = f"{now} {chunk}".strip()
    if now:
        pieces.append(now)
    return pieces


def hearing_languages() -> list[str]:
    """Only languages that were measured to work.

    - English: the main recogniser.
    - Kannada (experimental, 30 Dec 2026): the separate Kannada recogniser, 18% character error on FLEURS.
    - Auto stays off: the Kannada model cannot detect a language, and faster-whisper small, which can, writes
      Kannada as nonsense (95% character error) and on 29 Dec heard "ನನಗೆ ಸಹಾಯ ಬೇಕು" as English nobody said.
    """
    return ["en", "kn"] if getattr(app.state, "kannada", None) is not None else ["en"]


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
        for task in (talk.turn, talk.follow, talk.looking):
            if task:
                task.cancel()
        with suppress(RuntimeError, WebSocketDisconnect):
            await socket.close()


@app.get("/")
async def about() -> dict[str, str]:
    """For a person who opens the address in a browser."""
    return {"vigilia": "The voice assistant is running. Open http://127.0.0.1:5050/assistant"}


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT, access_log=False, ws_max_size=16384, ws_max_queue=32)
