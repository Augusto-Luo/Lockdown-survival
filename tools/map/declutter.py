"""Step 2c — no lamp posts and no trees in the play area. Runs at the end of stylize_play.py (after
ground_level.py), and by itself on the styled blend:

    Blender -b ../lockdown-source/lockdown-marathon.blend --python tools/map/declutter.py
    ... -- --out <other.blend>     write somewhere else (scratch runs)
    ... -- --dry                   change nothing, print what would go

What goes: every tree (a shared tree mesh with a leaf / bark material, the same test export_runtime.py
uses) and every path lamp (LAMPS below) that stands inside the play ring or on the level ground sheet
around it (ground_level.py lays the sheet EDGE_END metres past the ring). Trees and lamps further out
are backdrop and stay. Flush tree pits (VT_大道树池_*_齐地) are paving and stay; light strips on
buildings, the relay obelisk's lamp and the boundary stakes are not path lamps and stay.

Nothing in the game reads these objects by name: no light, shelter, cover list or spawn point hangs
on them (lamp shades only glowed). What they owned in the runtime leaves with them in
export_runtime.py: their triangles, the lamp shades' floor triangles, the legacy tree instances
(removed_tree_bases) and the trunk colliders (<tree>_trunk, dropped there once the tree is gone).
Tree meshes that had a tree in the play ring are marked lockdown_tree_detail: the trees of that kind
left outside are still drawn with the full mesh, not the 30 % one export_runtime.py gives to meshes
that only ever stood in the backdrop.

A second run finds nothing left and changes nothing.
"""
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import OFFSET_X, OFFSET_Y, STYLED_BLEND, load_boundary, point_in_polygon, script_args  # noqa: E402

LAMPS = ("AV04_步道灯杆_", "AV04_步道灯罩_", "V34_步道灯柱")   # 3.7 m path lamps (pole + shade), 0.8 m bollards (+ ring)
TREE_WORDS = ("Leaf", "Leaves", "Needles", "Bark", "Branch")
SHEET_REACH = 4.0    # ground_level.py EDGE_END: the sheet ends this far outside the ring
POLY = load_boundary()


def log(*a):
    print("[declutter]", *a, flush=True)


def is_tree(o):
    if o.type != "MESH" or o.data is None or o.data.users < 2:
        return False
    return any(w in s.material.name for s in o.material_slots if s.material for w in TREE_WORDS)


def is_lamp(o):
    return o.name.startswith(LAMPS)


def _ring_distance(x, z):
    best = 1e9
    for i in range(len(POLY)):
        (x1, z1), (x2, z2) = POLY[i], POLY[(i + 1) % len(POLY)]
        dx, dz = x2 - x1, z2 - z1
        t = max(0.0, min(1.0, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz or 1.0)))
        best = min(best, float(np.hypot(x - (x1 + t * dx), z - (z1 + t * dz))))
    return best


def _foot(o):
    """Game (x, z) of where the object stands: a tree's origin is its trunk base, a lamp part's box centre."""
    if is_tree(o):
        t = o.matrix_world.translation
        return t.x - OFFSET_X, -(t.y + OFFSET_Y)
    pts = np.array([o.matrix_world @ __import__("mathutils").Vector(c) for c in o.bound_box])
    c = (pts.min(0) + pts.max(0)) / 2
    return float(c[0] - OFFSET_X), float(-(c[1] + OFFSET_Y))


def on_play_ground(x, z):
    return point_in_polygon(x, z, POLY) or _ring_distance(x, z) <= SHEET_REACH


def run(say=log, apply=True):
    report = {"trees": {"removed": 0, "left": 0, "hidden": 0}, "lamps": {"removed": 0, "left": 0, "hidden": 0},
              "names": []}
    gone = []
    for o in list(bpy.data.objects):
        kind = "trees" if is_tree(o) else "lamps" if is_lamp(o) else None
        if kind is None:
            continue
        if on_play_ground(*_foot(o)):
            if kind == "trees" and point_in_polygon(*_foot(o), POLY):
                # export_runtime.py draws a tree mesh in full detail while one of its trees stands in the
                # play ring; the ones left outside keep that detail
                o.data["lockdown_tree_detail"] = 1
            report[kind]["removed"] += 1
            report[kind]["hidden"] += bool(o.hide_render or not o.visible_get())   # already out of the export
            gone.append(o)
        else:
            report[kind]["left"] += 1
    report["names"] = sorted(o.name for o in gone)
    if apply:
        for o in gone:
            for child in list(o.children):      # none today; a child would keep its place
                m = child.matrix_world.copy()
                child.parent = None
                child.matrix_world = m
            bpy.data.objects.remove(o)
    say(f"declutter: trees removed {report['trees']['removed']} ({report['trees']['hidden']} of them were hidden; "
        f"left outside {report['trees']['left']}), "
        f"lamp parts removed {report['lamps']['removed']} (left outside {report['lamps']['left']})"
        + ("" if apply else " [dry run]"))
    return report


if __name__ == "__main__":
    args = script_args()
    out = args[args.index("--out") + 1] if "--out" in args else None
    dry = "--dry" in args
    run(apply=not dry)
    if not dry:
        bpy.ops.wm.save_as_mainfile(filepath=out or str(STYLED_BLEND), compress=True)
        log("saved", out or STYLED_BLEND)
