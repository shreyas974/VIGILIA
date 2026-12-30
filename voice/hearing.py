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


CUDA12 = Path("/usr/lib/ollama/cuda_v12")  # Ollama's own copy of NVIDIA's CUDA 12 libraries, on Linux
SPARE_MB = 600  # the card must keep this much free after loading, so Qwen is never pushed off it


def _free_mb() -> int:
    import subprocess

    out = subprocess.run(["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=5, check=True)
    return int(out.stdout.split()[0])


def _qwen_on_card() -> bool:
    """Whether Ollama already holds a model on the card (then its memory is already counted as used)."""
    import json
    import urllib.request

    try:
        with urllib.request.urlopen("http://127.0.0.1:11434/api/ps", timeout=3) as answer:  # noqa: S310 (this computer)
            return any(m.get("size_vram", 0) > 0 for m in json.load(answer).get("models", []))
    except OSError:
        return False


QWEN_MB = 2800  # qwen3:4b with a 4,096-8,192 token window, measured 2,645-2,770 MB


def small(cpu: bool = False) -> tuple[Any, str]:
    """The small recogniser: on the graphics card when there is room (about 0.13 s a sentence instead of about 1 s on the
    processor, 330 MB; results/evidence/2026-12-30/voice_profile.json) with VIGILIA_VOICE_STT_DEVICE=cuda, otherwise on
    the processor, which needs nothing else."""
    name = "tiny" if CHOICE == "turbo" else CHOICE
    # Opt-in only: on this 4 GB card Ollama then keeps fewer of Qwen's layers on the card, and Qwen's answers took
    # +0.35 s (talk) and +1.05 s (plan), cancelling most of the ~0.9 s gained in recognition (30 Dec 2026).
    if not cpu and os.environ.get("VIGILIA_VOICE_STT_DEVICE", "cpu") == "cuda":
        try:
            if os.name != "nt" and (CUDA12 / "libcublas.so.12").exists():
                for lib in ("libcudart.so.12", "libcublasLt.so.12", "libcublas.so.12"):
                    if (CUDA12 / lib).exists():
                        ctypes.CDLL(str(CUDA12 / lib), mode=ctypes.RTLD_GLOBAL)
            else:
                _graphics()
            model = WhisperModel(name, device="cuda", compute_type="int8_float16", local_files_only=True)
            list(model.transcribe(np.zeros(16000, dtype=np.float32), language="en", beam_size=1)[0])
            if _free_mb() < SPARE_MB + (0 if _qwen_on_card() else QWEN_MB):
                raise MemoryError("too little room left on the card for Qwen")
            return model, f"{name} (graphics card)"
        except Exception as error:  # no card, no library, no room: the processor always works
            log.warning("%s did not start on the graphics card, so it runs on the processor: %r", name, error)
    return WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True), name


KANNADA = Path(__file__).parents[1] / "data" / "models" / "whisper-kannada-small-ct2"


def kannada() -> Any | None:
    """Kannada speech, experimental: vasista22/whisper-kannada-small (Apache-2.0), converted to int8 on this computer.

    On the processor, so the graphics card stays free for Qwen (about 3 s for a 12 s sentence). Measured on FLEURS
    Kannada (results/evidence/2026-12-30/kannada_asr.json): 18% character error, 78 of 106 negation words kept (kannada_negations_words.json). It cannot
    tell languages apart and it invents sentences from silence, so it only ever gets speech that the voice gate let
    through, and only when the person chose Kannada. VIGILIA_VOICE_KN=off leaves it out.
    """
    if os.environ.get("VIGILIA_VOICE_KN", "on") == "off" or not (KANNADA / "model.bin").is_file():
        return None
    try:
        model = WhisperModel(str(KANNADA), device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True)
        list(model.transcribe(np.zeros(16000, dtype=np.float32), language="kn", beam_size=1)[0])
        return model
    except Exception as error:  # a broken copy must never stop English
        log.warning("the Kannada recogniser did not start: %r", error)
        return None


def quick() -> Any | None:
    """tiny.en on the processor, only for the provisional words shown while dictating in English; the final text is
    always written by the main recogniser. About 0.18-0.24 s for up to 4 s of speech, against about 1.2 s for small.en
    (30 Dec 2026). None when it is missing or VIGILIA_VOICE_QUICK=off."""
    if os.environ.get("VIGILIA_VOICE_QUICK", "on") == "off":
        return None
    try:
        model = WhisperModel("tiny.en", device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True)
        list(model.transcribe(np.zeros(16000, dtype=np.float32), language="en", beam_size=1)[0])
        return model
    except Exception as error:  # missing: the main recogniser writes the provisional words, more slowly
        log.warning("tiny.en is not here, so provisional words come from the main recogniser: %r", error)
        return None
