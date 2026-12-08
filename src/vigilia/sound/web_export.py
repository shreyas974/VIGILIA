"""The frozen sound expert for the browser (software plan W3): weights, settings, reference cases.

The browser runs the whole sound pipeline itself (log-mel front end, YAMNet up to its 1,024-value
embedding, the frozen head, 3-frame smoothing and calibration), so no audio, features or embeddings
leave the page. This module writes what it needs:

- ``yamnet_web.bin``: little-endian float32 arrays. TensorFlow's own mel weight matrix (so the
  browser does not recompute it), every convolution of YAMNet with its batch normalisation folded
  in (YAMNet's batch norm has no scale: y = (x - mean) / sqrt(var + eps) + beta), and the frozen
  head's two dense layers. The 521-class output layer is left out: VIGILIA does not use it.
- ``yamnet_web.json``: the layer list with offsets into the binary file, the YAMNet parameters, the
  calibration and operating threshold from ``docs/models/sound_v1.json``, and SHA-256 digests of
  the source weights, the frozen head and the binary file.
- ``tests/reference_cases/sound_web.json.gz``: deterministic test signals (both languages generate
  them from the same integer recipe) with TensorFlow's log-mel patches, embeddings and NumPy's frame
  log-likelihood ratios, so the browser port is checked against the frozen Python pipeline.

The weights stay under the data folder (they are not part of the repository); the reference cases
are small and are committed.

Usage::

    python -m vigilia.sound.web_export
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt

from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.evaluation.binary import Platt
from vigilia.sound.embed import WEIGHTS
from vigilia.sound.head import HeadWeights, SoundCalibration, smooth
from vigilia.sound.run import CARD

FOLDER = "web_models"
BINARY = "yamnet_web.bin"
MANIFEST = "yamnet_web.json"
REFERENCE = Path("tests") / "reference_cases" / "sound_web.json.gz"
RATE = 16_000

# (seconds, recipe) for each reference signal; see ``signal``.
SIGNALS: tuple[tuple[str, float], ...] = (
    ("tones", 2.4),
    ("noise_burst", 1.9),
    ("chirp", 3.1),
    ("near_silence", 0.7),  # shorter than one patch: exercises the padding
)


def signal(kind: str, seconds: float) -> npt.NDArray[np.float32]:
    """A test waveform built only from integer arithmetic and sines, so JavaScript can rebuild it.

    The noise is a 32-bit linear congruential generator (Numerical Recipes constants). The browser
    port uses the same formulas (``web/test/sound.conformance.test.js``).
    """
    n = round(seconds * RATE)
    state = 20_261_113
    noise = np.empty(n)
    for i in range(n):
        state = (state * 1_664_525 + 1_013_904_223) & 0xFFFFFFFF
        noise[i] = state / 4_294_967_296.0 - 0.5
    t = np.arange(n) / RATE
    if kind == "tones":
        x = (
            0.3 * np.sin(2 * math.pi * 440 * t)
            + 0.2 * np.sin(2 * math.pi * 1250 * t)
            + 0.05 * noise
        )
    elif kind == "noise_burst":
        envelope = np.where((t > 0.5) & (t < 1.2), 1.0, 0.05)
        x = 0.8 * envelope * noise
    elif kind == "chirp":
        x = 0.4 * np.sin(2 * math.pi * (200 * t + 600 * t * t)) + 0.02 * noise
    elif kind == "near_silence":
        x = 0.001 * noise
    else:
        raise ValueError(kind)
    return x.astype(np.float32)


def _fold(
    conv: npt.NDArray[np.float32],
    bn: list[npt.NDArray[np.float32]],
    eps: float,
    *,
    depthwise: bool = False,
) -> tuple[npt.NDArray[np.float32], npt.NDArray[np.float32]]:
    """Fold scale-free batch norm into the preceding convolution (per output channel)."""
    beta, mean, var = (np.asarray(a, dtype=np.float64) for a in bn)
    inv = 1.0 / np.sqrt(var + eps)
    if depthwise:  # kernel (height, width, channels, 1)
        weights = conv.astype(np.float64) * inv[None, None, :, None]
    else:  # kernel (height, width, in, out)
        weights = conv.astype(np.float64) * inv
    return weights.astype(np.float32), (beta - mean * inv).astype(np.float32)


class _Writer:
    def __init__(self) -> None:
        self.parts: list[bytes] = []
        self.offset = 0

    def add(self, array: npt.NDArray[Any]) -> dict[str, Any]:
        data = np.ascontiguousarray(array, dtype="<f4").tobytes()
        entry = {"offset": self.offset // 4, "length": len(data) // 4, "shape": list(array.shape)}
        self.parts.append(data)
        self.offset += len(data)
        return entry

    def bytes(self) -> bytes:
        return b"".join(self.parts)


def export(root: Path, repo: Path) -> tuple[Path, Path]:
    """Write the browser model files and the reference cases; return the two model paths."""
    import tensorflow as tf

    from vigilia.sound.embed import Yamnet
    from vigilia.third_party.yamnet import features as yfeatures
    from vigilia.third_party.yamnet.yamnet import _YAMNET_LAYER_DEFS

    card = json.loads((repo / CARD).read_text(encoding="utf-8"))
    head_path = root / "processed" / "fsd50k" / card["head"]["file"]
    head = HeadWeights.load(head_path, card["head"]["sha256"])
    calibration = card["calibration"]
    yam = Yamnet(root)
    params = yam.params
    model = yam.model

    writer = _Writer()
    window = round(params.sample_rate * params.stft_window_seconds)
    fft = 2 ** math.ceil(math.log2(window))
    mel = tf.signal.linear_to_mel_weight_matrix(
        num_mel_bins=params.mel_bands,
        num_spectrogram_bins=fft // 2 + 1,
        sample_rate=params.sample_rate,
        lower_edge_hertz=params.mel_min_hz,
        upper_edge_hertz=params.mel_max_hz,
    ).numpy()
    layers: list[dict[str, Any]] = []
    for i, (fun, kernel, stride, filters) in enumerate(_YAMNET_LAYER_DEFS):
        name = f"layer{i + 1}"
        if fun.__name__ == "_conv":
            w, b = _fold(
                model.get_layer(f"{name}_conv").get_weights()[0],
                model.get_layer(f"{name}_conv_bn").get_weights(),
                params.batchnorm_epsilon,
            )
            layers.append(
                {
                    "kind": "conv",
                    "kernel": kernel,
                    "stride": stride,
                    "filters": filters,
                    "weights": writer.add(w),
                    "bias": writer.add(b),
                }
            )
            continue
        dw, db = _fold(
            model.get_layer(f"{name}_depthwise_conv").get_weights()[0],
            model.get_layer(f"{name}_depthwise_conv_bn").get_weights(),
            params.batchnorm_epsilon,
            depthwise=True,
        )
        pw, pb = _fold(
            model.get_layer(f"{name}_pointwise_conv").get_weights()[0],
            model.get_layer(f"{name}_pointwise_conv_bn").get_weights(),
            params.batchnorm_epsilon,
        )
        layers.append(
            {
                "kind": "separable",
                "kernel": kernel,
                "stride": stride,
                "filters": filters,
                "depthwise": writer.add(dw[:, :, :, 0]),
                "depthwise_bias": writer.add(db),
                "pointwise": writer.add(pw[0, 0]),
                "pointwise_bias": writer.add(pb),
            }
        )
    manifest: dict[str, Any] = {
        "version": 1,
        "note": "YAMNet (Apache 2.0, see src/vigilia/third_party/yamnet/NOTICE.md) with batch "
        "norm folded in, plus the frozen VIGILIA sound head; written by vigilia.sound.web_export",
        "params": {
            "sample_rate": params.sample_rate,
            "window_samples": window,
            "hop_samples": round(params.sample_rate * params.stft_hop_seconds),
            "fft_length": fft,
            "mel_bands": params.mel_bands,
            "log_offset": params.log_offset,
            "patch_frames": params.patch_frames,
            "patch_hop_frames": round(params.patch_hop_seconds / params.stft_hop_seconds),
            "patch_hop_samples": round(params.patch_hop_seconds * params.sample_rate),
        },
        "mel_matrix": writer.add(mel),
        "layers": layers,
        "head": {
            "w1": writer.add(head.w1),
            "b1": writer.add(head.b1),
            "w2": writer.add(head.w2),
            "b2": writer.add(head.b2),
            "smooth_frames": 3,
        },
        "calibration": {
            "a": calibration["platt"]["a"],
            "b": calibration["platt"]["b"],
            "prior": calibration["prior"],
        },
        "frame_llr_threshold": card["operating_point"]["frame_llr_threshold"],
        "sources": {
            "yamnet_h5_sha256": hashlib.sha256((root / WEIGHTS).read_bytes()).hexdigest(),
            "head_sha256": card["head"]["sha256"],
            "sound_card": str(CARD),
        },
    }
    blob = writer.bytes()
    manifest["binary"] = {
        "file": BINARY,
        "bytes": len(blob),
        "sha256": hashlib.sha256(blob).hexdigest(),
    }
    folder = dataset_dir("processed", FOLDER, root=root)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / BINARY).write_bytes(blob)
    (folder / MANIFEST).write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf-8")

    sound = SoundCalibration(platt=Platt(**calibration["platt"]), prior=calibration["prior"])
    cases = []
    for kind, seconds in SIGNALS:
        wave = signal(kind, seconds)
        padded = yfeatures.pad_waveform(tf.constant(wave), params)
        _, patches = yfeatures.waveform_to_log_mel_spectrogram_patches(padded, params)
        _, embeddings = model(patches, training=False)
        emb = np.asarray(embeddings, dtype=np.float32)
        logits = head.frame_logits(emb.astype(np.float16))
        smoothed = smooth(logits, np.array([0, logits.size]))
        cases.append(
            {
                "kind": kind,
                "seconds": seconds,
                "patches": int(emb.shape[0]),
                "first_patch_log_mel": np.round(patches.numpy()[0], 6).tolist(),
                "embeddings": np.round(emb, 6).tolist(),
                "frame_logits": logits.tolist(),
                "frame_llr": sound.frame_llr(smoothed).tolist(),
            }
        )
    reference = {
        "note": "Expected outputs of the frozen sound pipeline on deterministic test signals; "
        "see vigilia.sound.web_export. The head reads float16 embeddings, as in training.",
        "binary_sha256": manifest["binary"]["sha256"],
        "cases": cases,
    }
    out = repo / REFERENCE
    out.write_bytes(gzip.compress((json.dumps(reference) + "\n").encode(), mtime=0))
    return folder / BINARY, folder / MANIFEST


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.parse_args(argv)
    binary, manifest = export(data_root(), repo_root())
    print(f"wrote {binary} ({binary.stat().st_size:,} bytes) and {manifest}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
