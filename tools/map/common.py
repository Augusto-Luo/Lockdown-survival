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
# The model as exported, before scripts/diet-map.mjs slims it into RUNTIME_DIR/campus.glb. It is the
# source of the bullet geometry and is never shipped: it stays beside the blends, or beside a scratch
# export. scripts/export-ballistics.py and scripts/diet-map.mjs look for it in the same place.
MODEL_SOURCE = (RUNTIME_DIR if os.environ.get("LOCKDOWN_RUNTIME_DIR") else SOURCE_DIR) / "campus.full.glb"

OFFSET_X = 95.0
OFFSET_Y = 75.0


def to_game(x, y, z):
    return (x - OFFSET_X, z, -(y + OFFSET_Y))


def to_blender(gx, gy, gz):
    return (gx + OFFSET_X, -gz - OFFSET_Y, gy)


def script_args():
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


# The legacy ring runs straight from (-115.5, -37) to (-105, -93) and leaves the WG04 cliff door
# (x -117.7, z -63) and the terrace in front of it outside. The bump takes both in and stops 1.5 m
# short of the west fold hinge (fold.py X_W = -124). Its last point lies on the legacy edge.
WEST_BUMP = [(-122.5, -43.0), (-122.5, -72.0), (-108.19, -76.0)]


def load_boundary(legacy=False):
    """Play-area polygon in game XZ: the legacy map.json ring plus the WG04 bump on its west side.
    legacy=True gives the ring the Lockdown source blend was cut to (build_full.py: what it archived
    inside that ring has a Lockdown replacement, what lies in the bump does not)."""
    data = json.loads((LEGACY_DIR / "map.json").read_text(encoding="utf-8"))
    ring = [(p["x"], p["z"]) for p in data["boundary"]]
    if legacy:
        return ring
    at = next((i for i, p in enumerate(ring) if abs(p[0] + 115.5) < 0.01 and abs(p[1] + 37.0) < 0.01), None)
    assert at is not None, "boundary: the (-115.5, -37) corner the WG04 bump hangs on is gone"
    return ring[:at + 1] + WEST_BUMP + ring[at + 1:]


def point_in_polygon(x, z, poly):
    inside = False
    n = len(poly)
    for i in range(n):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % n]
        if (z1 > z) != (z2 > z) and x < (x2 - x1) * (z - z1) / (z2 - z1) + x1:
            inside = not inside
    return inside


def save_styled(out=None):
    """Saves the blend an art pass worked on: over the styled blend, or to `out` (uncompressed). Not at all
    after in_memory.py, when the pass is only being tried out."""
    import bpy
    if bpy.app.driver_namespace.get("lockdown_in_memory"):
        return "nothing (in memory)"
    bpy.ops.wm.save_as_mainfile(filepath=out or str(STYLED_BLEND), compress=not out)
    return out or STYLED_BLEND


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
    stairs at -0.14 m, the campus ground slab keeps its underside (-5 m) as a false ceiling
    across the hall and through the eight stair shafts, and the west cliff wall and the ground
    behind it stay whole across the four WG doorways. Operand names come from a dump of
    campus.blend's modifiers. Modifiers switched off in the source stay off and are left alone."""
    import bpy
    table = json.loads((SOURCE_DIR / "campus-current.booleans.json").read_text(encoding="utf-8"))
    fixed = []
    for obj in bpy.data.objects:
        wanted = table.get(obj.name)
        if not wanted:
            continue
        for mod in obj.modifiers:
            if mod.type != "BOOLEAN" or mod.operand_type != "OBJECT" or mod.object is not None or not mod.show_viewport:
                continue
            want = wanted.get(mod.name, {}).get("object")
            if want and bpy.data.objects.get(want) is not None:
                mod.object = bpy.data.objects[want]
                fixed.append(f"{obj.name}:{mod.name}->{want}")
    return fixed


def widen_west_hall_doors():
    """The four west shafts stand in a straight row, the hall's west wall runs askew to it, so the
    corridor between a shaft's bottom door and the hall door 3 m further north tapers from 2.0 m
    (WG01) to 1.1 m (WG04): too tight for two players to pass, and the nav grid (0.28 m radius on
    0.75 m cells) loses WG03 and WG04 altogether. Each hall door is opened to the corridor's full
    length instead, which puts it straight across from the shaft door. Safe to run twice."""
    import bpy
    from mathutils import Vector
    done = []
    for n in range(1, 5):
        door = bpy.data.objects.get(f"W13_WG0{n}_主馆西墙门布尔")
        hallway = bpy.data.objects.get(f"W13_WG0{n}_底层错位连接廊布尔")
        if door is None or hallway is None:
            continue
        pts = [hallway.matrix_world @ v.co for v in hallway.data.vertices]
        # the corridor's long horizontal edge gives the direction of the wall
        a = max((pts[e.vertices[1]] - pts[e.vertices[0]] for e in hallway.data.edges),
                key=lambda d: d.length if abs(d.z) < 1e-4 else 0.0).normalized()
        want = sorted(p.dot(a) for p in pts)
        if door.data.users > 1:
            door.data = door.data.copy()
        inv = door.matrix_world.inverted()
        have = [(door.matrix_world @ v.co).dot(a) for v in door.data.vertices]
        mid = (min(have) + max(have)) / 2
        grow = (want[0] - min(have), want[-1] - max(have))
        for v, s in zip(door.data.vertices, have):
            v.co = inv @ (door.matrix_world @ v.co + a * grow[0 if s < mid else 1])
        door.data.update()
        sign = bpy.data.objects.get(f"W13_WG0{n}_馆内出口牌")
        if sign is not None:
            at = [(sign.matrix_world @ v.co).dot(a) for v in sign.data.vertices]
            sign.matrix_world.translation += a * ((want[0] + want[-1]) / 2 - (min(at) + max(at)) / 2)
        done.append({"door": door.name, "widened": [round(g, 2) for g in grow], "width": round(want[-1] - want[0], 2)})
    return done
