"""Export the .blend files as GLB for the website.

    blender --background --factory-startup --python scripts/blender/export_glb.py [-- harbour otter ...]

Reads assets/blender/<group>/<name>.blend and writes assets/exports/models/<name>.glb. These are the full
files; optimize_assets.mjs makes the small ones that are served.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy
from characters import SPECIES
from common import SOURCES, export_glb

GROUPS = {
    "harbour": "environments",
    "dashboard": "dashboard",
    "mark": "branding",
    "motion": "companion",
} | dict.fromkeys(SPECIES, "companion")


def export(name: str) -> None:
    bpy.ops.wm.open_mainfile(filepath=str(SOURCES / GROUPS[name] / f"{name}.blend"))
    if name == "motion":
        rig = bpy.data.objects["Keeper"]
        for o in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
            bpy.data.objects.remove(o)
        export_glb(
            name,
            [rig],
            export_animations=True,
            export_animation_mode="NLA_TRACKS",
            export_force_sampling=True,
            export_optimize_animation_size=False,
            export_apply=False,
        )
    elif name in SPECIES:
        export_glb(
            name,
            [bpy.data.objects["Keeper"]],
            export_skins=True,
            export_morph=True,
            export_morph_normal=False,
            export_apply=False,
            export_all_influences=False,
            export_influence_nb=4,
        )
    else:
        roots = [o for o in bpy.context.scene.objects if o.parent is None]
        export_glb(name, roots)


if __name__ == "__main__":
    wanted = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else list(GROUPS)
    for item in wanted:
        export(item)
