"""Convert facebook/mms-tts-kan (CC-BY-NC-4.0) to ONNX once.

The voice service then runs it with onnxruntime, which it already uses, and needs no PyTorch.
Output: data/models/mms-tts-kan-onnx/ (not in git).

    .venv-train/bin/python scripts/export_mms_kannada.py
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import torch
from huggingface_hub import snapshot_download
from transformers import VitsModel

MMS, REVISION = "facebook/mms-tts-kan", "30e3c5d533e8c559c10bf0d25637fea51b95bd7c"
OUT = Path(__file__).parents[1] / "data" / "models" / "mms-tts-kan-onnx"


class Speak(torch.nn.Module):
    def __init__(self, model: VitsModel) -> None:
        super().__init__()
        self.model = model

    def forward(self, input_ids: torch.Tensor) -> torch.Tensor:
        return self.model(input_ids=input_ids).waveform


def main() -> None:
    wanted = ["*.json", "*.safetensors"]
    folder = Path(
        snapshot_download(MMS, revision=REVISION, allow_patterns=wanted, local_files_only=True)
    )
    model = VitsModel.from_pretrained(folder).eval()
    OUT.mkdir(parents=True, exist_ok=True)
    example = torch.randint(1, 40, (1, 31))
    torch.onnx.export(
        Speak(model),
        (example,),
        str(OUT / "model.onnx"),
        input_names=["input_ids"],
        output_names=["waveform"],
        dynamic_axes={"input_ids": {1: "letters"}, "waveform": {1: "samples"}},
        opset_version=17,
        dynamo=False,
    )
    for name in ("vocab.json", "tokenizer_config.json", "config.json"):
        shutil.copy(folder / name, OUT / name)
    source = {"repo": MMS, "revision": REVISION, "licence": "CC-BY-NC-4.0"}
    (OUT / "SOURCE.json").write_text(json.dumps(source, indent=1) + "\n")
    print("written", OUT)


if __name__ == "__main__":
    main()
