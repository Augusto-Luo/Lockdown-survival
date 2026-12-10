"""Top-down plates for the art book (docs/artbook). Workbench, orthographic, game-space extents.

    Blender -b ../lockdown-source/lockdown-marathon.blend --python tools/map/artbook_render.py -- <out_dir>

Writes overview.png, play.png, stadium.png and plates.json (per plate: game-space origin and
size, pixel size), so the art book can place labels with game coordinates.
"""
import json
import math
import os
import sys
from pathlib import Path

import bpy

sys.path.insert(0, os.path.dirname(__file__))
from common import OFFSET_X, OFFSET_Y, load_boundary, script_args  # noqa: E402
import palette  # noqa: E402

OUT = Path(script_args()[0] if script_args() else "docs/artbook/img")
OUT.mkdir(parents=True, exist_ok=True)
POLY = load_boundary()
sc = bpy.context.scene

# Workbench shows material.diffuse_color: push the exported colours (palette overrides included)
for mat in bpy.data.materials:
    p = palette.material_params(mat)
    col = p["color"]
    if p["image"] is not None and mat.get("lockdown_tint") is None:
        continue  # textured, untinted: TEXTURE mode shows the image
    if p["emissive_strength"] > 0:
        col = tuple(min(1.0, c * 1.4 + 0.15) for c in p["emissive"]) + (1.0,)
    mat.diffuse_color = (col[0], col[1], col[2], 1.0)
for o in sc.objects:
    if o.name.startswith("展示地面") or o.name.startswith("TopCam"):
        o.hide_render = True

cam_data = bpy.data.cameras.new("TopCam")
cam_data.type = "ORTHO"
cam = bpy.data.objects.new("TopCam", cam_data)
sc.collection.objects.link(cam)
sc.camera = cam
sc.render.engine = "BLENDER_WORKBENCH"
sh = sc.display.shading
sh.light = "STUDIO"
sh.color_type = "TEXTURE"
sh.show_cavity = True
sh.cavity_type = "WORLD"
sc.display.light_direction = (0.35, -0.45, 0.82)
sc.render.image_settings.file_format = "PNG"
sc.render.resolution_percentage = 100
plates = {}


def render(name, gx0, gx1, gz0, gz1, res, cam_y=400.0, clip=1000.0, shadows=True, rot=0.0, center=None,
           hide=()):
    """Unrotated plates map game (x, z) to pixels as ((x-x0)/w, (z-z0)/h). A rotated plate
    (rot = camera roll in degrees) maps with right = (cos, -sin), down = (sin, cos) about center."""
    w, h = gx1 - gx0, gz1 - gz0
    cx, cz = center if center else ((gx0 + gx1) / 2, (gz0 + gz1) / 2)
    cam_data.ortho_scale = max(w, h)
    cam_data.clip_start = 0.05
    cam_data.clip_end = clip
    cam.location = (cx + OFFSET_X, -cz - OFFSET_Y, cam_y)
    cam.rotation_euler = (0, 0, math.radians(rot))
    sh.show_shadows = shadows
    hidden = [o for o in sc.objects if o.name.startswith(hide) and not o.hide_render] if hide else []
    for o in hidden:
        o.hide_render = True
    sc.render.resolution_x = res if w >= h else round(res * w / h)
    sc.render.resolution_y = res if h >= w else round(res * h / w)
    sc.render.filepath = str(OUT / f"{name}.png")
    bpy.ops.render.render(write_still=True)
    for o in hidden:
        o.hide_render = False
    plates[name] = {"x0": gx0, "z0": gz0, "w": w, "h": h, "rot": rot, "center": [cx, cz],
                    "px": [sc.render.resolution_x, sc.render.resolution_y]}
    print("RENDERED", name, plates[name], flush=True)


xs = [p[0] for p in POLY]
zs = [p[1] for p in POLY]
render("overview", -380, 170, -310, 145, 2000)
render("play", min(xs) - 8, max(xs) + 8, min(zs) - 8, max(zs) + 8, 2800)
# underground hall: camera below the roof (y -4), clip everything above it, no sun shadows
# the hall's long axis runs 13.7 deg off game +z; roll the camera so it lies horizontal, the east shafts
# (UG01-04) on top and the west shafts (WG01-04) below.
# The campus ground slab keeps its (unrepaired) stadium boolean only in the runtime GLB, so hide it.
render("stadium", -58, 58, -42, 42, 2200, cam_y=-4.0, clip=20.0, shadows=False, rot=-76.3,
       center=(-72.2, -32.6), hide=("校园用地", "展示地面"))
(OUT / "plates.json").write_text(json.dumps({"boundary": [[round(x, 2), round(z, 2)] for x, z in POLY],
                                             "plates": plates}, indent=1), encoding="utf-8")
