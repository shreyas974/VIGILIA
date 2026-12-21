"""Generate web/img/v-glass.svg: a "V" of three twisting glass ribbons (sound, movement, route).

Each ribbon follows a smooth centre line (Catmull-Rom through hand-placed points) and twists along
its length: its visible width is |cos(twist)| of the full width, and the face shown flips when the
twist passes edge-on, so front and back faces get different glass tints. Run with plain Python 3:

    python3 web/scripts/v_art.py
"""

import math
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "img" / "v-glass.svg"


def catmull(points, samples=28):
    """A smooth curve through the points (centripetal-free uniform Catmull-Rom)."""
    pts = [points[0], *points, points[-1]]
    out = []
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
        for k in range(samples):
            t = k / samples
            t2, t3 = t * t, t * t * t
            out.append(
                tuple(
                    0.5
                    * (
                        2 * p1[j]
                        + (-p0[j] + p2[j]) * t
                        + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2
                        + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3
                    )
                    for j in (0, 1)
                )
            )
    out.append(points[-1])
    return out


def ribbon(points, width, twists, phase, min_half=1.6):
    """Runs of (face, left edge, right edge) along a twisting ribbon."""
    line = catmull(points)
    n = len(line)
    runs, current, face = [], None, None
    for i, (x, y) in enumerate(line):
        a = line[max(i - 1, 0)]
        b = line[min(i + 1, n - 1)]
        tx, ty = b[0] - a[0], b[1] - a[1]
        norm = math.hypot(tx, ty) or 1
        nx, ny = -ty / norm, tx / norm
        theta = phase + twists * math.pi * i / (n - 1)
        c = math.cos(theta)
        half = max(abs(c) * width / 2, min_half)
        f = "front" if c >= 0 else "back"
        left = (x + nx * half, y + ny * half)
        right = (x - nx * half, y - ny * half)
        if f != face:
            if current:
                current["left"].append(left)
                current["right"].append(right)
                runs.append(current)
            current = {"face": f, "left": [left], "right": [right]}
            face = f
        else:
            current["left"].append(left)
            current["right"].append(right)
    runs.append(current)
    return runs, line


def poly(points):
    return " ".join(f"{x:.1f},{y:.1f}" for x, y in points)


def path(points):
    return "M" + " L".join(f"{x:.1f} {y:.1f}" for x, y in points)


RIBBONS = [
    # name, points, width, twists, phase, front gradient, back gradient
    ("pink", [(132, 338), (196, 300), (262, 318), (322, 392)], 30, 1.0, 0.3, "coralF", "coralB"),
    (
        "blue",
        [(176, 96), (122, 92), (96, 140), (132, 214), (204, 318), (258, 430), (302, 546)],
        70,
        2.2,
        0.2,
        "blueF",
        "blueB",
    ),
    (
        "clear",
        [
            (184, 236),
            (262, 268),
            (300, 352),
            (298, 432),
            (334, 478),
            (392, 404),
            (452, 300),
            (540, 252),
            (590, 262),
        ],
        44,
        2.6,
        0.9,
        "clearF",
        "clearB",
    ),
    (
        "coral",
        [
            (302, 546),
            (360, 438),
            (418, 330),
            (470, 236),
            (520, 160),
            (572, 112),
            (618, 126),
            (614, 184),
            (566, 190),
        ],
        66,
        2.0,
        -0.4,
        "coralF",
        "coralB",
    ),
]

GRADIENTS = """
 <linearGradient id="blueF" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="#8fb0ff"/><stop offset="0.45" stop-color="#3a6cf4"/><stop offset="1" stop-color="#1a44d1"/></linearGradient>
 <linearGradient id="blueB" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="#a9c1ff" stop-opacity="0.92"/><stop offset="1" stop-color="#4f78ee" stop-opacity="0.88"/></linearGradient>
 <linearGradient id="coralF" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#ff7d69"/><stop offset="0.6" stop-color="#ff9a88"/><stop offset="1" stop-color="#ffc4b8"/></linearGradient>
 <linearGradient id="coralB" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#ffb6a8" stop-opacity="0.92"/><stop offset="1" stop-color="#ff8e7b" stop-opacity="0.85"/></linearGradient>
 <linearGradient id="clearF" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.9"/><stop offset="0.5" stop-color="#cfdcff" stop-opacity="0.55"/><stop offset="1" stop-color="#ffffff" stop-opacity="0.85"/></linearGradient>
 <linearGradient id="clearB" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eef3ff" stop-opacity="0.55"/><stop offset="1" stop-color="#c9d8ff" stop-opacity="0.35"/></linearGradient>
 <radialGradient id="pool" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#5b84ff" stop-opacity="0.5"/><stop offset="0.5" stop-color="#ff9c8c" stop-opacity="0.32"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>
 <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.2"/></filter>
 <filter id="haze" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="14"/></filter>
 <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="10"/></filter>
"""


def main():
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 640" role="img" aria-label="VIGILIA: a glass V of three twisting ribbons for sound, movement and route">',
        f"<defs>{GRADIENTS}</defs>",
        '<ellipse cx="322" cy="580" rx="230" ry="26" fill="url(#pool)" filter="url(#haze)"/>',
        '<ellipse cx="304" cy="570" rx="120" ry="6" fill="#ffffff" opacity="0.75" filter="url(#soft)"/>',
    ]
    for name, points, width, twists, phase, front, back in RIBBONS:
        runs, line = ribbon(points, width, twists, phase)
        group = [f'<g class="ribbon ribbon-{name}">']
        # soft coloured shadow under the ribbon for depth
        group.append(
            f'<path d="{path(line)}" fill="none" stroke="{"#1a44d1" if name == "blue" else "#e0604f" if name in ("coral", "pink") else "#9db4f0"}" stroke-opacity="0.18" stroke-width="{width * 0.5:.0f}" stroke-linecap="round" filter="url(#shadow)" transform="translate(8 12)"/>'
        )
        for run in runs:
            outline = run["left"] + run["right"][::-1]
            fill = front if run["face"] == "front" else back
            group.append(
                f'<polygon points="{poly(outline)}" fill="url(#{fill})" stroke="#ffffff" stroke-opacity="0.85" stroke-width="1.4" stroke-linejoin="round"/>'
            )
            # a bright glass edge along one side, softened
            group.append(
                f'<path d="{path(run["left"])}" fill="none" stroke="#ffffff" stroke-width="3" stroke-opacity="0.85" filter="url(#soft)"/>'
            )
        group.append("</g>")
        parts.extend(group)
    parts.append(
        '<ellipse cx="302" cy="540" rx="26" ry="10" fill="#ffffff" opacity="0.55" filter="url(#soft)"/>'
    )
    parts.append("</svg>")
    OUT.write_text("\n".join(parts) + "\n", encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
