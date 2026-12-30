"""A clearer Kannada voice: MMS-TTS Kannada (facebook/mms-tts-kan, CC-BY-NC-4.0, so not for commercial use), converted
to ONNX on this computer by scripts/export_mms_kannada.py and run with onnxruntime on the processor.

Measured on 30 Dec 2026 (results/evidence/2026-12-30/kannada_tts.json): about 0.9 s to make a 4 s sentence; the
Kannada recogniser wrote down its speech with 5.6% character error, against 72% for espeak-ng. That is a machine's
judgement, not a listener's. Nothing is downloaded here: when a file is missing, MmsKannada() raises and espeak-ng speaks.
"""

from __future__ import annotations

import json
import unicodedata
from pathlib import Path
from typing import Any

import numpy as np

FOLDER = Path(__file__).parents[1] / "data" / "models" / "mms-tts-kan-onnx"
RATE = 16000


class Letters:
    """The MMS tokenizer (VitsTokenizer, add_blank), without the transformers library: letters to numbers."""

    def __init__(self, folder: Path = FOLDER) -> None:
        self.ids: dict[str, int] = json.loads((folder / "vocab.json").read_text("utf-8"))
        settings = json.loads((folder / "tokenizer_config.json").read_text("utf-8"))
        self.blank = self.ids[settings["pad_token"]]
        self.add_blank = bool(settings.get("add_blank", True))

    def __call__(self, text: str) -> list[int]:
        text = unicodedata.normalize("NFC", text).lower()
        kept_text = "".join(c for c in text if c in self.ids).strip()
        kept = [self.ids[c] for c in kept_text]
        if not self.add_blank:
            return kept
        out = [self.blank] * (2 * len(kept) + 1)
        out[1::2] = kept
        return out


class MmsKannada:
    """``say(text)`` returns float samples at 16 kHz."""

    def __init__(self, threads: int = 4) -> None:
        import onnxruntime

        options: Any = onnxruntime.SessionOptions()
        options.intra_op_num_threads = threads
        self.model: Any = onnxruntime.InferenceSession(str(FOLDER / "model.onnx"), options, providers=["CPUExecutionProvider"])
        self.letters = Letters()
        self.say("ನಮಸ್ಕಾರ")

    def say(self, text: str) -> np.ndarray:
        ids = self.letters(text)
        if len(ids) < 3:
            return np.zeros(0, dtype=np.float32)
        (sound,) = self.model.run(None, {"input_ids": np.array([ids], dtype=np.int64)})
        return sound[0].astype(np.float32)
