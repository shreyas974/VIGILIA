"""Which speech recogniser listens. Whisper large-v3-turbo on the graphics card, or tiny on the processor.

Turbo understands noise and far-away speech much better, but needs about four seconds for a sentence on the processor, too
slow for a talk. So it is used only when the graphics card works. The NVIDIA libraries come with PyTorch in .venv-tts.
Nothing is downloaded here.
"""

from __future__ import annotations

import ctypes
import logging
import os
from pathlib import Path
from typing import Any

import numpy as np
from faster_whisper import WhisperModel

TURBO, TURBO_REVISION = "deepdml/faster-whisper-large-v3-turbo-ct2", "4df90f75321148c3a29a9e2351b7ddf8f5b115a8"
CHOICE = os.environ.get("VIGILIA_VOICE_STT", "turbo")
LIBRARIES = Path(__file__).parents[1] / ".venv-tts" / "Lib" / "site-packages" / "torch" / "lib"
log = logging.getLogger("vigilia.voice")


def _graphics() -> None:
    """Make NVIDIA's libraries findable for CTranslate2."""
    if os.name != "nt" or not LIBRARIES.is_dir():
        return
    os.environ["PATH"] = f"{LIBRARIES}{os.pathsep}{os.environ.get('PATH', '')}"
    for name in ("cublasLt64_12.dll", "cublas64_12.dll", "cudnn64_9.dll"):
        ctypes.WinDLL(str(LIBRARIES / name))


def load() -> tuple[Any, str]:
    """The recogniser and its name for the page. Turbo is tried with a second of silence before it is trusted."""
    if CHOICE == "turbo":
        try:
            _graphics()
            model = WhisperModel(TURBO, device="cuda", compute_type="int8_float16", revision=TURBO_REVISION, local_files_only=True)
            list(model.transcribe(np.zeros(16000, dtype=np.float32), language="en", beam_size=1)[0])
            return model, "large-v3-turbo"
        except Exception as error:  # no card, no library, no memory, no file: the small one always works
            log.warning("Whisper turbo did not start, so the small one listens: %r", error)
    return small()


def small() -> tuple[Any, str]:
    """The one on the processor, which needs nothing else."""
    name = "tiny" if CHOICE == "turbo" else CHOICE
    return WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True), name
