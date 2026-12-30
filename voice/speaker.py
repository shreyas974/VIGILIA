"""Speech made on this computer: the Windows voice, Kokoro (kokoro.py) when chosen, or Flite through FFmpeg.

The Windows voice runs in one small process that stays open, so a sentence takes tens of
milliseconds instead of a program start. Text goes to it through a pipe: never on a command line,
never in a file.
"""

from __future__ import annotations

import asyncio
import base64
import logging
import os
import re
import shutil
import sys
import tempfile
import wave
from contextlib import suppress
from pathlib import Path
from typing import Any

import numpy as np

_SCRIPT = """
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voice.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::Female)
$bits = [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen
$mono = [System.Speech.AudioFormat.AudioChannel]::Mono
$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(24000, $bits, $mono)
[Console]::Out.WriteLine('ready')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $out = New-Object System.IO.MemoryStream
  $voice.SetOutputToAudioStream($out, $format)
  $voice.Speak([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)))
  $voice.SetOutputToNull()
  [Console]::Out.WriteLine([Convert]::ToBase64String($out.ToArray()))
}
"""
RATE = 24000
# Kannada is spoken by espeak-ng: robotic, but it reads Kannada script with the right sounds. Switched on 29 Dec 2026
# at the user's request after they listened to it. Found on PATH, or at VIGILIA_ESPEAK.
KANNADA = re.compile(r"[\u0c80-\u0cff]")
log = logging.getLogger("vigilia.voice")


def spoken(text: str) -> str:
    """The words as they are said: 112 digit by digit, no markup."""
    return re.sub(r"[*_`#<>|]", "", text).replace("112", "one one two").strip()[:400]


class Speaker:
    """``say(text)`` returns 16-bit mono samples at ``RATE``."""

    def __init__(self) -> None:
        self.process: asyncio.subprocess.Process | None = None
        self.lock = asyncio.Lock()
        self.name = "none"
        self.kokoro: Any = None
        self.espeak = os.environ.get("VIGILIA_ESPEAK") or shutil.which("espeak-ng")
        self.mms: Any = None  # the clearer Kannada voice, only with VIGILIA_KN_VOICE=mms (see start)

    async def start(self) -> None:
        """Load Kokoro when it was chosen (it is prettier but slower); otherwise open the Windows voice, at most three tries; keep Flite in reserve."""
        if os.environ.get("VIGILIA_KN_VOICE", "espeak") == "mms":
            try:
                from kannada_voice import MmsKannada

                self.mms = await asyncio.to_thread(MmsKannada)
            except Exception as error:  # missing file or library: espeak-ng speaks Kannada
                log.warning("the MMS Kannada voice did not start, so espeak-ng speaks Kannada: %r", error)
        if os.environ.get("VIGILIA_VOICE", "windows") == "kokoro" and await self._load():
            return
        await self._plain()

    async def _load(self) -> bool:
        try:
            self.kokoro = await asyncio.to_thread(self._made)
        except Exception as error:  # any missing file or library means: use the plain voice
            log.warning("Kokoro did not start, so the plain voice speaks: %r", error)
            return False
        self.name = "kokoro"
        return True

    @staticmethod
    def _made() -> Any:
        import kokoro

        made = kokoro.Kokoro()
        made.say("Hello.")
        return made

    async def _plain(self) -> None:
        shell = shutil.which("powershell") if sys.platform == "win32" else None
        for attempt in range(1, 4 if shell else 1):
            problem = await self._open(str(shell))
            if problem is None:
                self.name = "windows"
                return
            log.warning("the Windows voice did not start (try %d of 3): %s", attempt, problem)
            await self.stop()
        self._reserve()

    async def _open(self, shell: str) -> str | None:
        """Start the voice process. Returns what went wrong, or None."""
        code = base64.b64encode(_SCRIPT.encode("utf-16-le")).decode()
        try:
            self.process = await asyncio.create_subprocess_exec(
                shell,
                "-NoProfile",
                "-NonInteractive",
                "-EncodedCommand",
                code,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL,
                limit=1 << 24,
            )
            assert self.process.stdout is not None
            line = await asyncio.wait_for(self.process.stdout.readline(), 10)
        except (OSError, TimeoutError, asyncio.TimeoutError) as error:
            return repr(error)
        return None if line.strip() == b"ready" else f"it said {line[:80]!r}"

    def _reserve(self) -> None:
        self.name = "flite" if shutil.which("ffmpeg") else "none"

    async def stop(self) -> None:
        """End the voice process."""
        if self.process and self.process.returncode is None:
            with suppress(ProcessLookupError):
                self.process.kill()
            await self.process.wait()
        self.process = None

    @property
    def kannada(self) -> bool:
        """Whether Kannada can be spoken here."""
        return bool(self.mms or self.espeak)

    @property
    def kannada_name(self) -> str:
        return "mms-tts-kan" if self.mms else "espeak-ng" if self.espeak else "none"

    async def say_kannada(self, text: str) -> bytes:
        """One Kannada sentence as sound at RATE, from espeak-ng. The text goes through a pipe, never a command line."""
        words = spoken(text).replace("one one two", "ಒಂದು ಒಂದು ಎರಡು")
        if not words:
            return b""
        if self.mms is not None:
            try:
                async with self.lock:
                    sound = await asyncio.wait_for(asyncio.shield(asyncio.to_thread(self.mms.say, words)), 15)
                return from_float(sound, 16000)
            except Exception as error:
                log.warning("the MMS Kannada voice failed, so espeak-ng speaks: %r", error)
                self.mms = None
        if not self.espeak:
            return b""
        process = await asyncio.create_subprocess_exec(
            self.espeak, "-v", "kn", "-s", "150", "--stdin", "--stdout",
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        )
        try:
            made, _ = await asyncio.wait_for(process.communicate(words.encode("utf-8")), 10)
        finally:
            if process.returncode is None:
                with suppress(ProcessLookupError):
                    process.kill()
                await process.wait()
        return at_rate(made)

    async def say(self, text: str) -> bytes:
        """One sentence as sound. A cancelled turn lets the voice finish, so answers never mix."""
        words = spoken(text)
        if not words:
            return b""
        if self.name == "kokoro":
            try:
                async with self.lock:
                    return await asyncio.wait_for(asyncio.shield(asyncio.to_thread(self.kokoro.say, words)), 15)
            except Exception as error:
                log.warning("Kokoro failed, so the plain voice speaks: %r", error)
                await self._plain()
        if self.name == "windows":
            try:
                return await asyncio.shield(asyncio.create_task(self._windows(words)))
            except (OSError, RuntimeError, TimeoutError, asyncio.TimeoutError):
                await self.stop()
                self._reserve()
        if self.name == "flite":
            return await self._flite(words)
        raise RuntimeError("no local voice")

    async def _windows(self, words: str) -> bytes:
        async with self.lock:
            if not self.process or self.process.stdin is None or self.process.stdout is None:
                raise RuntimeError("the voice process ended")
            self.process.stdin.write(base64.b64encode(words.encode("utf-8")) + b"\n")
            await self.process.stdin.drain()
            line = await asyncio.wait_for(self.process.stdout.readline(), 15)
            if not line:
                raise RuntimeError("the voice process ended")
            return base64.b64decode(line)

    async def _flite(self, words: str) -> bytes:
        with tempfile.TemporaryDirectory(prefix="vigilia-speech-") as folder:
            Path(folder, "speech.txt").write_text(words, encoding="utf-8")
            source = "flite=textfile=speech.txt:voice=slt"
            process = await asyncio.create_subprocess_exec(
                *("ffmpeg", "-v", "error", "-f", "lavfi", "-i", source),
                *("-f", "s16le", "-ar", str(RATE), "-ac", "1", "pipe:1"),
                cwd=folder,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL,
            )
            try:
                sound, _ = await asyncio.wait_for(process.communicate(), 8)
            finally:
                if process.returncode is None:
                    with suppress(ProcessLookupError):
                        process.kill()
                    await process.wait()
            if process.returncode or not sound:
                raise RuntimeError("Flite failed")
            return sound


def from_float(sound: np.ndarray, rate: int) -> bytes:
    """Float samples (-1..1) at ``rate`` as 16-bit mono samples at RATE."""
    if not len(sound):
        return b""
    places = np.arange(0, len(sound) - 1, rate / RATE)
    return (np.clip(np.interp(places, np.arange(len(sound)), sound), -1, 1) * 32767).astype("<i2").tobytes()


def at_rate(made: bytes) -> bytes:
    """A WAV file as 16-bit mono samples at RATE."""
    import io

    with wave.open(io.BytesIO(made)) as w:
        rate, samples = w.getframerate(), np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float64)
    if not len(samples):
        return b""
    places = np.arange(0, len(samples) - 1, rate / RATE)
    return np.interp(places, np.arange(len(samples)), samples).astype("<i2").tobytes()
