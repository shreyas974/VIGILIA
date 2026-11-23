"""Reading WAV audio and bringing it to YAMNet's input: mono, 16 kHz, floats in [-1, 1].

Only uncompressed PCM WAV is accepted (FSD50K and TAU are distributed that way), read with the
standard library. Channels are averaged. Resampling uses a polyphase filter with the exact rational
ratio (for 44.1 kHz to 16 kHz, 160/441).
"""

from __future__ import annotations

import io
import wave
from fractions import Fraction

import numpy as np
import numpy.typing as npt
from scipy.signal import resample_poly

TARGET_RATE = 16_000
Waveform = npt.NDArray[np.float32]


def _pcm_to_float(raw: bytes, width: int) -> npt.NDArray[np.float64]:
    if width == 1:  # 8-bit WAV is unsigned
        return (np.frombuffer(raw, dtype=np.uint8).astype(np.float64) - 128.0) / 128.0
    if width == 2:
        return np.frombuffer(raw, dtype="<i2").astype(np.float64) / 32768.0
    if width == 3:
        b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3).astype(np.int32)
        value = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
        value = np.where(value >= 1 << 23, value - (1 << 24), value)
        return value.astype(np.float64) / float(1 << 23)
    if width == 4:
        return np.frombuffer(raw, dtype="<i4").astype(np.float64) / float(1 << 31)
    raise ValueError(f"unsupported sample width: {width} bytes")


def read_wav(data: bytes) -> tuple[npt.NDArray[np.float64], int]:
    """Samples (mono, floats in [-1, 1]) and the sample rate of a PCM WAV file's bytes."""
    with wave.open(io.BytesIO(data)) as handle:
        channels = handle.getnchannels()
        width = handle.getsampwidth()
        rate = handle.getframerate()
        raw = handle.readframes(handle.getnframes())
    samples = _pcm_to_float(raw, width)
    if channels > 1:
        samples = (
            samples[: samples.size - samples.size % channels].reshape(-1, channels).mean(axis=1)
        )
    return samples, rate


def to_model_rate(samples: npt.NDArray[np.float64], rate: int) -> Waveform:
    """Resample to 16 kHz as float32."""
    if rate == TARGET_RATE:
        return samples.astype(np.float32)
    ratio = Fraction(TARGET_RATE, rate)
    out = resample_poly(samples, ratio.numerator, ratio.denominator)
    return np.asarray(np.clip(out, -1.0, 1.0), dtype=np.float32)


def load(data: bytes) -> Waveform:
    """WAV bytes to a 16 kHz mono float32 waveform."""
    samples, rate = read_wav(data)
    return to_model_rate(samples, rate)
