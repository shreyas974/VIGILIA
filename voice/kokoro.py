"""The voice of VIGILIA: Kokoro 82M, on the processor of this computer. Weights: Apache 2.0, onnx-community/Kokoro-82M-v1.0-ONNX.

Kokoro reads sounds, not letters. eSpeak NG writes the sounds down (its library comes with ``espeakng-loader``); the
changes in ``_KOKORO`` turn its notation into the one Kokoro was trained on. Nothing is downloaded here: when a file is missing,
``Kokoro()`` raises and the Windows voice speaks instead.
"""

from __future__ import annotations

import ctypes
import json
import re
from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import NDArray

REPO, REVISION = "onnx-community/Kokoro-82M-v1.0-ONNX", "1939ad2a8e416c0acfeecc08a694d14ef25f2231"
FILES = ["tokenizer.json", "config.json", "onnx/model_quantized.onnx", "voices/af_heart.bin"]
# The full-precision file of the same model (325 MB), when it is on this computer: on this laptop's processor it speaks
# 4 words in 0.32 s instead of 1.74 s (results/evidence/2026-12-30/voice_profile.json). The int8 file stays as fallback.
FULL = "onnx/model.onnx"
RATE = 24000
LONGEST = 500  # sounds in one piece; Kokoro knows 510
_TIE = "^"  # joins the two letters of one sound, so that they can be found
_KOKORO = (
    ("a^ɪ", "I"), ("a^ʊ", "W"), ("e^ɪ", "A"), ("ɔ^ɪ", "Y"), ("o^ʊ", "O"), ("ə^ʊ", "O"), ("d^ʒ", "ʤ"), ("t^ʃ", "ʧ"),
    ("ə^l", "ᵊl"), ("ɜːɹ", "ɜɹ"), ("ɜː", "ɜɹ"), ("ɪə", "iə"), ("ɚ", "əɹ"), ("ɐ", "ə"), ("ɾ", "T"), ("ʔ", "t"),
    ("r", "ɹ"), ("x", "k"), ("ç", "k"), ("ɬ", "l"), ("ʲ", ""), ("ː", ""), (_TIE, ""), ("ɹɹ", "ɹ"),
)  # fmt: skip
_NAMES = {  # words eSpeak's English reads wrongly, written as an English reader would say them
    "vigilia": "vijilia", "shreyas": "shray us", "jayanagar": "jaya nugger", "nagar": "nugger", "indiranagar": "indira nugger",
    "rajajinagar": "raja jee nugger", "malleshwaram": "mullaysh wurrum", "koramangala": "kora mungula",
    "namaskara": "nuh muskara",
}  # fmt: skip


class Sounds:
    """English letters to sounds, with eSpeak NG."""

    def __init__(self) -> None:
        import espeakng_loader

        self.library = ctypes.CDLL(espeakng_loader.get_library_path())
        if self.library.espeak_Initialize(1, 0, str(espeakng_loader.get_data_path()).encode(), 0) < 0:
            raise RuntimeError("eSpeak did not start")
        if self.library.espeak_SetVoiceByName(b"en-us") != 0:
            raise RuntimeError("eSpeak has no English")
        self.library.espeak_TextToPhonemes.restype = ctypes.c_char_p
        self.mode = 0x02 | 0x80 | ord(_TIE) << 8

    def _clause(self, words: str) -> str:
        at, made = ctypes.c_char_p(words.encode("utf-8")), []
        while at.value:
            made.append((self.library.espeak_TextToPhonemes(ctypes.byref(at), 1, self.mode) or b"").decode("utf-8"))
        return " ".join(made)

    def __call__(self, text: str) -> str:
        """The sounds, with the punctuation, which gives the melody, kept."""
        text = re.sub(r"[A-Za-z]+", lambda m: _NAMES.get(m[0].lower(), m[0]), text)
        parts = re.split(r"([.!?,;:…—]+(?=\s|$))", text)
        out = "".join(part if i % 2 else (" " if part[:1] == " " else "") + self._clause(part.strip()) for i, part in enumerate(parts) if part)
        for old, new in _KOKORO:
            out = out.replace(old, new)
        return re.sub(r"\s+", " ", out).strip()


class Kokoro:
    """``say(words)`` returns 16-bit mono samples at ``RATE``."""

    def __init__(self, voice: str = "af_heart", threads: int = 6) -> None:
        import onnxruntime
        from huggingface_hub import snapshot_download

        folder = Path(snapshot_download(REPO, revision=REVISION, allow_patterns=FILES, local_files_only=True))
        self.letters: dict[str, int] = json.loads((folder / "tokenizer.json").read_text("utf-8"))["model"]["vocab"]
        self.style: NDArray[np.float32] = np.fromfile(folder / "voices" / f"{voice}.bin", dtype=np.float32).reshape(-1, 1, 256)
        options: Any = onnxruntime.SessionOptions()
        options.intra_op_num_threads = threads
        chosen = folder / FULL if (folder / FULL).is_file() else folder / "onnx" / "model_quantized.onnx"
        self.model: Any = onnxruntime.InferenceSession(str(chosen), options, providers=["CPUExecutionProvider"])
        self.file = chosen.name
        self.sounds = Sounds()

    def say(self, words: str, speed: float = 1.0) -> bytes:
        """One sentence as sound."""
        ids = [self.letters[c] for c in self.sounds(words) if c in self.letters][:LONGEST]
        if not ids:
            return b""
        given = {
            "input_ids": np.array([[0, *ids, 0]], dtype=np.int64),
            "style": self.style[min(len(ids), len(self.style) - 1)],
            "speed": np.array([speed], dtype=np.float32),
        }
        wave = self.model.run(None, given)[0].reshape(-1)
        return (np.clip(wave, -1, 1) * 32767).astype("<i2").tobytes()
