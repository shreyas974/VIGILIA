"""Letters for the city map, made on this computer from a local font (no font service).

MapLibre draws text from "glyph" files: for each block of 256 characters, one protobuf file that holds a
signed-distance picture of every letter at 24 px. This module writes those files from an installed OpenType font
with FreeType. The distance pictures are made the way MapLibre's own TinySDF makes them (radius 8, cutoff 0.25,
3 px border), so the letters look the same as MapLibre's. Only Latin blocks are written: MapLibre cannot join
Kannada letters, so Kannada names stay in search and in the boxes that open on a tap.

Run on its own:  PYTHONPATH=src .venv-map/bin/python -m vigilia.data.mapfont OUT_DIR
"""

from __future__ import annotations

import math
import os
import sys
from pathlib import Path

SIZE = 24
BUFFER = 3
RADIUS = 8
CUTOFF = 0.25
INF = 1e20
BLOCKS = (0, 256, 512, 8192)  # Basic Latin and Latin-1, Latin Extended-A and -B, general punctuation (– — ’ “ ” …)
FONT_DIR = Path(os.environ.get("VIGILIA_MAP_FONT_DIR", "/usr/share/fonts/opentype/inter"))
STACKS = {"inter-regular": "Inter-Regular.otf", "inter-semibold": "Inter-SemiBold.otf"}


# ------------------------------------------------------------------------------------------------ distance pictures


def _edt_1d(grid: list[float], offset: int, stride: int, length: int, f: list[float], v: list[int], z: list[float]) -> None:
    """One line of the squared distance transform (Felzenszwalb and Huttenlocher), as in TinySDF."""
    v[0] = 0
    z[0] = -INF
    z[1] = INF
    f[0] = grid[offset]
    k = 0
    for q in range(1, length):
        f[q] = grid[offset + q * stride]
        q2 = q * q
        while True:  # TinySDF's do { ... } while (s <= z[k] && --k > -1)
            r = v[k]
            s = (f[q] - f[r] + q2 - r * r) / (q - r) / 2
            if s <= z[k]:
                k -= 1
                if k > -1:
                    continue
            break
        k += 1
        v[k] = q
        z[k] = s
        z[k + 1] = INF
    k = 0
    for q in range(length):
        while z[k + 1] < q:
            k += 1
        r = v[k]
        grid[offset + q * stride] = f[r] + (q - r) * (q - r)


def _edt(grid: list[float], width: int, height: int) -> None:
    size = max(width, height)
    f, v, z = [0.0] * size, [0] * size, [0.0] * (size + 1)
    for x in range(width):
        _edt_1d(grid, x, width, height, f, v, z)
    for y in range(height):
        _edt_1d(grid, y * width, 1, width, f, v, z)


def sdf(alpha: list[int], width: int, height: int) -> bytes:
    """A (width + 6) x (height + 6) distance picture from a width x height coverage bitmap (0..255)."""
    w, h = width + 2 * BUFFER, height + 2 * BUFFER
    outer = [INF] * (w * h)
    inner = [0.0] * (w * h)
    for y in range(height):
        for x in range(width):
            a = alpha[y * width + x] / 255
            if a == 0:
                continue
            j = (y + BUFFER) * w + x + BUFFER
            if a == 1:
                outer[j], inner[j] = 0.0, INF
            else:
                d = 0.5 - a
                outer[j] = d * d if d > 0 else 0.0
                inner[j] = d * d if d < 0 else 0.0
    _edt(outer, w, h)
    _edt(inner, w, h)
    out = bytearray(w * h)
    for i in range(w * h):
        d = math.sqrt(outer[i]) - math.sqrt(inner[i])
        out[i] = max(0, min(255, round(255 - 255 * (d / RADIUS + CUTOFF))))
    return bytes(out)


# ------------------------------------------------------------------------------------------------ protobuf


def _varint(n: int) -> bytes:
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def _field(number: int, wire: int) -> bytes:
    return _varint((number << 3) | wire)


def _uint(number: int, value: int) -> bytes:
    return _field(number, 0) + _varint(value)


def _sint(number: int, value: int) -> bytes:
    return _field(number, 0) + _varint((value << 1) ^ (value >> 63))


def _bytes(number: int, value: bytes) -> bytes:
    return _field(number, 2) + _varint(len(value)) + value


def glyph_message(code: int, bitmap: bytes, width: int, height: int, left: int, top: int, advance: int) -> bytes:
    body = _uint(1, code)
    if width and height:
        body += _bytes(2, bitmap)
    body += _uint(3, width) + _uint(4, height) + _sint(5, left) + _sint(6, top) + _uint(7, advance)
    return body


def block_file(stack: str, start: int, glyphs: list[bytes]) -> bytes:
    stack_body = _bytes(1, stack.encode()) + _bytes(2, f"{start}-{start + 255}".encode())
    for g in glyphs:
        stack_body += _bytes(3, g)
    return _bytes(1, stack_body)


# ------------------------------------------------------------------------------------------------ writing


def write_stack(font: Path, stack: str, out: Path) -> int:
    """Write every Latin block of ``font`` as ``out/stack/{start}-{end}.pbf``; returns how many letters."""
    import freetype

    face = freetype.Face(str(font))
    face.set_pixel_sizes(0, SIZE)
    ascender = round(face.size.ascender / 64)
    folder = out / stack
    folder.mkdir(parents=True, exist_ok=True)
    total = 0
    for start in BLOCKS:
        glyphs = []
        for code in range(start, start + 256):
            if not face.get_char_index(code):
                continue
            face.load_char(code, freetype.FT_LOAD_RENDER | freetype.FT_LOAD_TARGET_NORMAL)
            slot = face.glyph
            bmp = slot.bitmap
            width, height = bmp.width, bmp.rows
            alpha = [bmp.buffer[y * bmp.pitch + x] for y in range(height) for x in range(width)]
            picture = sdf(alpha, width, height) if width and height else b""
            glyphs.append(glyph_message(code, picture, width, height, slot.bitmap_left, slot.bitmap_top - ascender, round(slot.advance.x / 64)))
        (folder / f"{start}-{start + 255}.pbf").write_bytes(block_file(stack, start, glyphs))
        total += len(glyphs)
    return total


def write_all(out: Path) -> dict[str, int]:
    """Every stack in STACKS whose font is installed; an empty answer means the map draws no names."""
    made = {}
    for stack, name in STACKS.items():
        font = FONT_DIR / name
        if font.exists():
            made[stack] = write_stack(font, stack, out)
    return made


if __name__ == "__main__":
    print(write_all(Path(sys.argv[1])))
