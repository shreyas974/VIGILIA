"""Export what the phone needs, checked against the desktop pipeline.

- ``sound.tflite``: YAMNet on 0.96 s log-mel patches with the frozen sound head attached, giving a
  logit per patch; the phone smooths over 3 frames and applies the frozen calibration (in
  ``phone_config.json``). The log-mel front end stays in app code (YAMNet's ``features.py``).
- ``phone_config.json``: the tuned engine configuration with its level thresholds, the sound
  calibration and threshold, and the SHA-256 of every artefact.

Usage::

    python -m vigilia.phone.export
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np

from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.sound import fsd50k
from vigilia.sound.embed import Yamnet
from vigilia.sound.head import HeadWeights


def export(root: Path, repo: Path) -> dict[str, Any]:
    """Write the TensorFlow Lite model and the configuration; return the configuration."""
    import tensorflow as tf

    sound_card = json.loads((repo / "docs/models/sound_v1.json").read_text(encoding="utf-8"))
    engine_card = json.loads((repo / "docs/models/engine_v1.json").read_text(encoding="utf-8"))
    folder = dataset_dir("processed", fsd50k.DATASET_ID, root=root)
    head = HeadWeights.load(folder / sound_card["head"]["file"], sound_card["head"]["sha256"])
    yamnet = Yamnet(root)
    patches = tf.keras.Input(shape=(yamnet.params.patch_frames, yamnet.params.patch_bands))
    _, embeddings = yamnet.model(patches)
    hidden = tf.keras.layers.Dense(head.w1.shape[1], activation="relu", name="head_hidden")
    logit = tf.keras.layers.Dense(1, name="head_logit")
    model = tf.keras.Model(patches, logit(hidden(embeddings)))
    hidden.set_weights([head.w1, head.b1])
    logit.set_weights([head.w2, head.b2])
    tflite = tf.lite.TFLiteConverter.from_keras_model(model).convert()
    out = dataset_dir("processed", "phone", root=root)
    out.mkdir(parents=True, exist_ok=True)
    (out / "sound.tflite").write_bytes(tflite)

    # Check: the TensorFlow Lite logits match the desktop head on random log-mel patches.
    rng = np.random.default_rng(0)
    x = rng.normal(-4, 2, (8, yamnet.params.patch_frames, yamnet.params.patch_bands))
    x = x.astype(np.float32)
    _, emb = yamnet.model(x, training=False)
    desktop = head.frame_logits(np.asarray(emb).astype(np.float16))
    interpreter = tf.lite.Interpreter(model_content=tflite)
    interpreter.resize_tensor_input(interpreter.get_input_details()[0]["index"], x.shape)
    interpreter.allocate_tensors()
    interpreter.set_tensor(interpreter.get_input_details()[0]["index"], x)
    interpreter.invoke()
    phone = interpreter.get_tensor(interpreter.get_output_details()[0]["index"])[:, 0]
    largest = float(np.max(np.abs(phone - desktop)))

    config = {
        "version": 1,
        "engine": engine_card["config"],
        "sound": {
            "model": "sound.tflite",
            "model_sha256": hashlib.sha256(tflite).hexdigest(),
            "smooth_frames": 3,
            "platt": sound_card["calibration"]["platt"],
            "prior": sound_card["calibration"]["prior"],
            "frame_llr_threshold": sound_card["operating_point"]["frame_llr_threshold"],
            "patch_seconds": yamnet.params.patch_window_seconds,
            "hop_seconds": yamnet.params.patch_hop_seconds,
            "sample_rate": yamnet.params.sample_rate,
            "largest_logit_difference_vs_desktop": largest,
        },
        "place_tiles": "GET /v1/place/tiles/latest (server); relative risk capped at 3x",
    }
    (out / "phone_config.json").write_text(json.dumps(config, indent=2) + "\n", encoding="utf-8")
    return config


def main() -> int:
    """Command-line entry point."""
    config = export(data_root(), repo_root())
    print(json.dumps(config["sound"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
