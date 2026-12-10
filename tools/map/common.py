"""Shared helpers for the Blender-side map pipeline (runs inside Blender's Python).

Coordinate contract with the game (see public/campus/map.json "coordinateSystem"):
    game.x = blender.x - 95
    game.y = blender.z
    game.z = -(blender.y + 75)
"""
from pathlib import Path
import json
import os
import sys

REPO = Path(__file__).resolve().parents[2]
WORKSPACE = REPO.parent
CAMPUS_PARTY = WORKSPACE / "campus-party"
LOWRISE_BLEND = CAMPUS_PARTY / "campus-lowrise-upperdeck/campus-lowrise-upperdeck.blend"
CAMPUS_BLEND = CAMPUS_PARTY / "campus-current/campus.blend"
SOURCE_DIR = WORKSPACE / "lockdown-source"
FULL_BLEND = SOURCE_DIR / "lockdown-full.blend"
STYLED_BLEND = SOURCE_DIR / "lockdown-marathon.blend"
LEGACY_DIR = SOURCE_DIR / "legacy-runtime"     # frozen copy of the pre-expansion runtime export (origin c5707b7..d9619dd)
MAIN_RUNTIME_DIR = REPO / "public/campus"
# LOCKDOWN_RUNTIME_DIR (absolute, or relative to the repo) redirects an export to a scratch folder
RUNTIME_DIR = (REPO / os.environ["LOCKDOWN_RUNTIME_DIR"]).resolve() if os.environ.get("LOCKDOWN_RUNTIME_DIR") \
    else MAIN_RUNTIME_DIR

OFFSET_X = 95.0
OFFSET_Y = 75.0


def to_game(x, y, z):
    return (x - OFFSET_X, z, -(y + OFFSET_Y))


def to_blender(gx, gy, gz):
    return (gx + OFFSET_X, -gz - OFFSET_Y, gy)


def script_args():
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def load_boundary():
    """Play-area polygon in game XZ. The legacy map.json is the authority."""
    data = json.loads((LEGACY_DIR / "map.json").read_text(encoding="utf-8"))
    return [(p["x"], p["z"]) for p in data["boundary"]]


def point_in_polygon(x, z, poly):
    inside = False
    n = len(poly)
    for i in range(n):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % n]
        if (z1 > z) != (z2 > z) and x < (x2 - x1) * (z - z1) / (z2 - z1) + x1:
            inside = not inside
    return inside


def world_matrix(obj):
    """World matrix from the parent chain. Objects that sat in a hidden collection are
    never evaluated, so their stored matrix_world is stale (identity) until re-evaluated."""
    if obj.parent is None:
        return obj.matrix_basis.copy()
    return world_matrix(obj.parent) @ obj.matrix_parent_inverse @ obj.matrix_basis


def world_bounds_game(obj):
    """World AABB of an object in game coordinates: (min, max) tuples."""
    from mathutils import Vector
    mw = world_matrix(obj)
    corners = [mw @ Vector(c) for c in obj.bound_box]
    pts = [to_game(c.x, c.y, c.z) for c in corners]
    lo = tuple(min(p[i] for p in pts) for i in range(3))
    hi = tuple(max(p[i] for p in pts) for i in range(3))
    return lo, hi


def iter_collection_objects(coll):
    seen = set()
    stack = [coll]
    while stack:
        c = stack.pop()
        for o in c.objects:
            if o.name not in seen:
                seen.add(o.name)
                yield o
        stack.extend(c.children)


def remove_collection_tree(coll):
    import bpy
    for child in list(coll.children):
        remove_collection_tree(child)
    for o in list(coll.objects):
        if len(o.users_collection) <= 1:
            bpy.data.objects.remove(o, do_unlink=True)
        else:
            coll.objects.unlink(o)
    bpy.data.collections.remove(coll)


def repair_stadium_booleans():
    """Appending V10 from campus.blend drops boolean operands that point at cutters owned by
    the Lockdown blend (same names). Without them the widened shaft slabs seal the UG01-04
    stairs at -0.14 m. Operand names come from a dump of campus.blend's modifiers."""
    import bpy
    table = json.loads((SOURCE_DIR / "campus-current.booleans.json").read_text(encoding="utf-8"))
    fixed = []
    for obj in bpy.data.objects:
        if not obj.name.startswith("H10_"):
            continue
        for mod in obj.modifiers:
            if mod.type != "BOOLEAN" or mod.operand_type != "OBJECT" or mod.object is not None:
                continue
            want = table.get(obj.name, {}).get(mod.name, {}).get("object")
            if want and bpy.data.objects.get(want) is not None:
                mod.object = bpy.data.objects[want]
                fixed.append(f"{obj.name}:{mod.name}->{want}")
    return fixed
