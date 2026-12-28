"""Hands-free: does a sentence begin with "Hey Vigilia", and is a sound VIGILIA's own voice?

Both questions are answered from sound and words that are already in memory. Nothing here stores or logs.
"""

from __future__ import annotations

import re

import numpy as np

GREETINGS = {"hey", "hay", "hei", "hi", "he", "ey", "ay", "okay", "ok", "hello", "a", "hiya", "hej"}
NAME = "vijilia"
# Ordinary words that come near the name once spelling is evened out.
NOT_THE_NAME = {
    "village",
    "villages",
    "vigil",
    "vigils",
    "vigilant",
    "video",
    "videos",
    "visual",
    "facility",
    "familiar",
    "william",
    "billion",
    "million",
}
FIRST_LOOK, EVERY, LAST_LOOK = 18, 4, 76  # windows of 32 ms: from 0.6 s, every 0.13 s, up to 2.4 s


def _even(word: str) -> str:
    """Spelling evened out, so that "Vidgelia", "Vigilio" and "Vijiliya" come close to one another."""
    said = re.sub(r"[^a-z]", "", word.lower())
    for old, new in (
        ("dg", "j"),
        ("dj", "j"),
        ("ge", "ji"),
        ("gi", "ji"),
        ("gy", "ji"),
        ("g", "j"),
        ("z", "j"),
        ("ph", "v"),
        ("f", "v"),
        ("w", "v"),
        ("b", "v"),
        ("y", "i"),
        ("e", "i"),
    ):
        said = said.replace(old, new)
    return re.sub(r"(.)\1+", r"\1", said)


def _distance(a: str, b: str) -> int:
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        last, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (x != y))
    return row[-1]


def is_name(word: str) -> bool:
    """Whether one word (or two run together) is a spelling of "Vigilia"."""
    if re.sub(r"[^a-z]", "", word.lower()) in NOT_THE_NAME:
        return False
    said = _even(word)
    if _even(word) == "virjinia":  # how Whisper tiny often writes it, and a rare name in Bengaluru
        return True
    # The "l" tells it from Vijaya and Vidya.
    return said[:1] == "v" and "l" in said and len(said) >= 5 and _distance(said, NAME) <= 2


# What small recognisers write for the name. As a wake phrase they would be too common; at the start of a sentence
# that is already meant for VIGILIA they are its name, never the name of the person.
SOUNDS_LIKE = {"julia", "virginia", "vigilant", "vigil", "vanilla", "villia", "julian", "juliet"}


def without_name(text: str) -> str:
    """A sentence that is meant for VIGILIA, without a "Hey Vigilia" at its start, however it was written down."""
    after = after_phrase(text)
    if after is not None:
        return after
    words = text.split()
    clean = [re.sub(r"[^a-z]", "", w.lower()) for w in words]
    at = 1 if clean and clean[0] in GREETINGS | {"but", "the"} - {"a", "he"} else 0
    if at and clean[at : at + 1] == ["the"]:
        at += 1
    if at < len(words) and (is_name(clean[at]) or clean[at] in SOUNDS_LIKE):
        return " ".join(words[at + 1 :]).lstrip(" ,.!?-").strip()
    return text


THANKS = re.compile(r"^(?:ok(?:ay)?[ ,]+)?(?:thanks|thank you)(?: (?:so much|very much|a lot|vigilia))?[ .!]*$", re.I)


def after_phrase(text: str) -> str | None:
    """What follows "Hey Vigilia" at the start of a sentence ("" when nothing does), or None without it."""
    words = text.split()
    clean = [re.sub(r"[^a-z]", "", w.lower()) for w in words]
    if len(words) < 2 or clean[0] not in GREETINGS:
        return None
    for used in (1, 2, 3):  # "Vigilia", "Vigi lia", "Vi ji lia"
        if len(words) > used and is_name("".join(clean[1 : 1 + used])):
            return " ".join(words[1 + used :]).lstrip(" ,.!?-").strip()
    return None


class OwnVoice:
    """What VIGILIA is saying, at the microphone's rate, to tell its echo from a person.

    The browser already removes the echo; this is a second guard for what gets through. A piece of the
    microphone's sound that is mostly explained by what is being played (over any delay up to half a second,
    through a short echo path) is VIGILIA itself.
    """

    TAPS = 48
    EXPLAINED = 0.55

    def __init__(self) -> None:
        self.sound = np.zeros(0, dtype=np.float32)
        self.begun = 0.0
        self.words = ""

    def add(self, samples: bytes, rate: int, text: str, now: float) -> None:
        """One more sentence; it plays after the ones before it."""
        played = (now - self.begun) * 16000
        if not len(self.sound) or played > len(self.sound) + 16000:
            self.sound, self.begun = np.zeros(0, dtype=np.float32), now
        raw = np.frombuffer(samples, dtype="<i2").astype(np.float32) / 32768.0
        places = np.arange(0, max(0, len(raw) - 1), rate / 16000)
        piece = np.interp(places, np.arange(len(raw)), raw).astype(np.float32)
        gap = np.zeros(
            max(0, int(played) - len(self.sound)) if len(self.sound) else 0, dtype=np.float32
        )
        self.sound = np.concatenate((self.sound, gap, piece))[-16000 * 60 :]
        self.words = f"{self.words} {text}"[-600:]

    def clear(self) -> None:
        """A new turn."""
        self.sound, self.words = np.zeros(0, dtype=np.float32), ""

    def made(self, heard: np.ndarray, now: float) -> bool:
        """Whether `heard`, which ended now, is an echo of this voice."""
        n = len(heard)
        if not len(self.sound) or n < 1024 or float(np.abs(heard).max()) < 1e-4:
            return False
        end = int((now - self.begun) * 16000)
        start = end - n - 11200  # up to 0.7 s of delay (sending, playing, the room)
        played = self.sound[max(0, start) : max(0, end + 800)]
        if start < 0:  # it had not begun to speak yet
            played = np.concatenate((np.zeros(-start, dtype=np.float32), played))
        if len(played) < n + self.TAPS or float(np.abs(played).max()) < 1e-3:
            return False
        size = 1 << int(np.ceil(np.log2(len(played) + n)))
        match = np.fft.irfft(np.fft.rfft(played, size) * np.conj(np.fft.rfft(heard, size)), size)[
            : len(played) - n
        ]
        power = np.convolve(played**2, np.ones(n, dtype=np.float32), "valid")[: len(match)] + 1e-6
        at = int(np.argmax(np.abs(match) / np.sqrt(power)))
        first = max(0, at - self.TAPS // 2)
        first = min(first, len(played) - n - self.TAPS)
        paths = np.lib.stride_tricks.sliding_window_view(
            played[first : first + n + self.TAPS - 1], self.TAPS
        )[:n]
        fit, *_ = np.linalg.lstsq(paths, heard, rcond=1e-3)
        left = heard - paths @ fit
        return bool(1 - float(np.sum(left**2)) / float(np.sum(heard**2)) >= self.EXPLAINED)

    def said(self, text: str) -> bool:
        """Whether a sentence that was written down repeats what this voice has just said."""
        heard = re.findall(r"[a-z0-9]+", text.lower())
        spoken = re.findall(r"[a-z0-9]+", self.words.lower())
        if len(heard) < 3 or not spoken:
            return False
        pairs = set(zip(spoken, spoken[1:], strict=False))
        return sum(p in pairs for p in zip(heard, heard[1:], strict=False)) >= 0.7 * (
            len(heard) - 1
        )
