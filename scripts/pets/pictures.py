"""Makes the small pictures of a pet that the website loads: python scripts/pets/pictures.py dog"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]


def main(kind):
    here = ROOT / "assets" / "textures" / "pets" / kind
    out = ROOT / "assets" / "exports" / "pets"
    out.mkdir(parents=True, exist_ok=True)
    done = []
    for path in [*sorted(here.glob("*-color.png")), here / "detail.png"]:
        name = path.stem
        im = np.asarray(Image.open(path).convert("RGB"), np.float32) / 255
        if name.endswith("color"):
            im = np.where(im <= 0.04045, im / 12.92, ((im + 0.055) / 1.055) ** 2.4)
        for suffix, size in (("", 2048), ("-half", 1024)):
            a = im
            while a.shape[0] > size:
                a = (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
            if name.endswith("color"):
                a = np.where(a <= 0.0031308, a * 12.92, 1.055 * np.maximum(a, 1e-6) ** (1 / 2.4) - 0.055)
            file = out / f"{kind}-{name}{suffix}.webp"
            Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(file, quality=80 if "color" in name else 78, method=6)
            done.append(f"{file.name} {file.stat().st_size // 1024}")
    print("KB:", ", ".join(done))


if __name__ == "__main__":
    for k in sys.argv[1:] or ["dog"]:
        main(k)
