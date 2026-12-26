"""Build every VIGILIA model from code and save the editable Blender files.

    blender --background --factory-startup --python scripts/blender/generate_assets.py [-- harbour otter ...]

Writes assets/blender/<group>/<name>.blend. Then run export_glb.py (Blender) and optimize_assets.mjs
(Node). `npm run assets` in web/ does all three. A .blend can also be edited by hand; export_glb.py takes
whatever the file holds, but running this script again replaces it.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy
import characters
import coast
import motion
import objects
from common import empty, material, report, reset, rgb, save


def harbour() -> None:
    scene = coast.build_harbour()
    kit = empty("Kit", (0, -40, 0))
    for o in scene["kit"]:
        o.parent = kit
    report("harbour")
    save("environments", "harbour")


def dashboard() -> None:
    x = -4.0
    for name, parts in objects.build_dashboard().items():
        group = empty(f"Obj_{name}")
        for i, o in enumerate(parts):
            o.parent = group
            if name == "Weather":
                o.location.x += i * 1.2
        group.location = (x, 0, 3) if name == "Weather" else (x, 0, 0)
        x += 0 if name == "Weather" else 2.0
    report("dashboard")
    save("dashboard", "dashboard")


def brand() -> None:
    group = empty("Obj_Mark")
    for o in objects.build_brand()["Mark"]:
        o.parent = group
    report("brand")
    save("branding", "mark")


def animal(kind: str) -> None:
    characters.character(kind)
    scarf = material("Scarf")
    for (
        node
    ) in scarf.node_tree.nodes:  # a green scarf in Blender; the website sets the chosen colour
        if node.type == "MIX":
            [s for s in node.inputs if s.type == "RGBA"][1].default_value = (*rgb("#306b59"), 1)
    report(kind)
    save("companion", kind)


def movement() -> None:
    """The clips on the bare skeleton, plus the otter as a stand-in to watch them in Blender."""
    parts = characters.character("otter")
    motion.bake(parts["rig"])
    bpy.context.scene.frame_end = 120
    save("companion", "motion")


JOBS = {"harbour": harbour, "dashboard": dashboard, "mark": brand, "motion": movement} | {
    k: (lambda k=k: animal(k)) for k in characters.SPECIES
}

if __name__ == "__main__":
    wanted = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else list(JOBS)
    for job in wanted:
        reset(7)
        JOBS[job]()
