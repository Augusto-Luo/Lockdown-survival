"""E2 relay tower district: the upper decks as one walk, joined to the ground by three ways up.

The tower deck (9.21 m), the scaffold decks on the court walls, the cloud ladder (8.5 m) and the
corridor through B08b were built by different steps and did not meet: rails ran across the cloud
ladder's stair mouth and into the corridor door, the stair came up under its own landing slab, the
corridor's court door opened 0.7 m below a scaffold deck, the tower's cross block cut its deck in two,
and the nav graph counted the insides of the tower's hollow rooms as floor.

Runs after heroes.py (which cannot be re-run by itself: it re-imports the tower and re-probes the
ground), from stylize_play.py, and by itself on the styled blend:

    Blender -b ../lockdown-source/lockdown-marathon.blend --python tools/map/e2_paths.py
    ... -- --out <other.blend>

  apply(log)                      blend side; a second run changes nothing
  legacy_drop(colliders, fp)      export side (export_runtime.py): posts that exist upright only in
                                  the legacy runtime leave with the rail they carried

What it opens or bridges (game coordinates, y up):

  1 cloud ladder x B08 ground stair x B08b west door (28-31, 8.5, 52-57)
      - the rail across the deck at x 28.1 and its two posts: removed
      - the bridge's south rail east of x 26.05 (stair mouth and door) and both bridge rails inside
        the building (x > 29.3 north, the two end posts): cut
      - stair handrails stop at the top tread (z 53.47) instead of 0.5 m out on the deck
      - the three slabs over the top two treads are notched (x 26.05-27.95, z > 53.47): the stair
        comes up through an opening, not through the slab
      - new landing 8.5 m south of the bridge in front of the door (x 27.98-30.5, z 54.15-56.7), with
        a rail on its west and south edges: the door is 3.3 m wide but only 0.6 m of it faced the bridge
  2 B07 ground stair top (78-80, 8.5, -21..-19): the same notch and handrail trim
  3 corridor court door -> west scaffold deck (36-38.7, 8.5-9.21, 43.3-46.9): the first deck plate
      becomes a landing at 8.52 and a ramp up to 9.21
      the landing runs on north as a second ramp between B08b's wall and the tower's west leg, up to
      the next scaffold deck (35.1-36.9, 9.21, 39.7): the west run is one walk from end to end
  4 south-east corner (73.7-75.2, 9.21, 50.1-50.9): the east deck's end rail and the south deck's
      rail in front of it are opened, the south rail keeps a stub to the corner standard
  5 new gangway from the east scaffold deck to the tower deck's north half (63.5-67.0, 9.23, 25-26)
  6 tower collision proxy: deck floor only where a body can stand (not inside the hall, the cross
      block, the cabins), the hall plinth top removed, the three ground plant boxes added as boxes
      (the collision audit had filled them with one oversized block at the east stair's foot)
"""
import json
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import LEGACY_DIR, OFFSET_X, OFFSET_Y  # noqa: E402

TAG = "lockdown_e2_paths"
EPS = 0.03
MIN_PIECE = 0.12
RAIL_WORDS = ("扶手", "栏杆", "护栏")

# ------------------------------------------------------------------ 1, 2: cloud-ladder interfaces
DELETE = [
    "V38_云梯地面步梯_B08接口_顶部_外侧扶手",
    "V38_云梯地面步梯_B08接口_顶部_外侧栏杆柱642", "V38_云梯地面步梯_B08接口_顶部_外侧栏杆柱643",
    "V38_云梯_B08至B09_栏杆立柱1_0", "V38_云梯_B08至B09_栏杆立柱-1_0", "V38_云梯_B08至B09_栏杆立柱1_1",
    # the top post of each stair handrail stood on the bridge deck; its rail ends before the deck now
    # (CUTS), and a post alone in the turn from the stair to the door is only something to catch on
    "V38_云梯地面步梯_B08接口_扶手立柱1_25", "V38_云梯地面步梯_B08接口_扶手立柱-1_25",
    "V38_云梯地面步梯_B07接口_扶手立柱1_25", "V38_云梯地面步梯_B07接口_扶手立柱-1_25",
]
# posts that stand upright only in the legacy runtime (their blend copies lie on their side)
LEGACY_POSTS = ["V38_云梯地面步梯_B08接口_顶部_外侧栏杆柱642", "V38_云梯地面步梯_B08接口_顶部_外侧栏杆柱643",
                "V38_云梯地面步梯_B08接口_扶手立柱1_25", "V38_云梯地面步梯_B08接口_扶手立柱-1_25",
                "V38_云梯地面步梯_B07接口_扶手立柱1_25", "V38_云梯地面步梯_B07接口_扶手立柱-1_25"]
# rail curves crossing one of these boxes lose the part inside
CUTS = [
    {"id": "bridge south rail: stair mouth and door", "x": (26.05, 32.0), "y": (8.4, 10.0), "z": (53.3, 54.6)},
    {"id": "bridge north rail inside B08b", "x": (29.3, 32.0), "y": (8.4, 10.0), "z": (51.0, 52.6)},
    {"id": "B08 stair handrails over the deck", "x": (25.9, 28.1), "y": (8.9, 10.0), "z": (52.5, 53.47)},
    {"id": "B07 stair handrails over the deck", "x": (77.9, 80.1), "y": (8.9, 10.0), "z": (-20.6, -19.41)},
]
CUT_NAMES = ("V38_云梯_B08至B09_扶手", "V38_云梯地面步梯_B08接口_连续扶手", "V38_云梯地面步梯_B07接口_连续扶手")
# slabs over the top treads: (object, x0, x1, z0); everything of the slab with z > z0 between x0 and x1 goes
NOTCHES = [
    ("V38_云梯_B08至B09_深色格栅桥面", 26.05, 27.95, 53.47),
    ("V38_云梯地面步梯_B08接口_顶部_平台", 26.05, 27.95, 53.47),
    ("V38_B08接口_步梯至云梯接驳平台", 26.05, 27.95, 53.47),
    ("V38_云梯地面步梯_B07接口_顶部_平台", 78.05, 79.95, -19.41),
    ("V38_B07接口_步梯至云梯接驳平台", 78.05, 79.95, -19.41),
]
# landing in front of the B08b west door
DOOR_LANDING = {
    "name": "V38_B08接口_门洞接驳",
    "deck_like": "V38_云梯_B08至B09_深色格栅桥面",
    "rail_like": "V38_云梯_B08至B09_扶手1_1.1",
    "post_like": "V38_云梯_B08至B09_栏杆立柱1_2",
    "y": 8.5, "thick": 0.18,
    "poly": [(27.98, 54.15), (29.99, 54.15), (30.53, 56.70), (27.98, 56.70)],
    "rail": [(28.02, 54.20), (28.02, 56.66), (30.48, 56.66)],
}

# ------------------------------------------------------------------ 3-6: scaffold kit
KIT = "HERO_E2_"
PROXY = "HERO_E2_中继塔·物理源"
TOWER = "HERO_E2_中继塔"
DECK_Y = 9.208
BAR_R = 0.09

# 3: first plate of the west scaffold's south run (corners inner-N, inner-S, outer-S, outer-N)
RAMP_PLATE = [(36.56, 44.50), (37.16, 46.87), (38.71, 46.48), (38.11, 44.11)]
RAMP_LOW = 8.52                 # corridor floor 8.50, its sill 8.57
RAMP_LANDING = 1.22             # flat run north of the plate, clear of the tower's west leg
RAMP_WALL = 0.34                # the wall face is this far inside the plate's inner edge
RAMP_DROP = {
    "脚手架_平台": [("quad", RAMP_PLATE, 9.10, 9.26)],
    "脚手架_腹杆": [("bar", (36.705, 9.205, 44.46), (37.305, 9.205, 46.83)),      # inner ledger of the bay
                 ("bar", (36.61, 9.205, 44.49), (38.065, 9.205, 44.115)),      # transom at the old deck end
                 ("bar", (36.105, 9.205, 42.09), (36.705, 9.205, 44.46))],     # inner ledger across the door
    "脚手架_护栏": [("bar", (36.605, 9.705, 44.49), (38.065, 9.705, 44.115)),
                 ("bar", (36.605, 10.205, 44.49), (38.065, 10.205, 44.115))],
    "脚手架_挡脚板": [("bar", (38.01, 9.285, 44.13), (38.61, 9.285, 46.50), 0.16)],
    "脚手架_灯带": [("bar", (38.00, 9.33, 44.13), (38.60, 9.33, 46.51), 0.08)],
}
# 3b: the landing's north ramp. Edges from the landing up to the next deck: along the wall, and along the
# tower's west leg (body-high clearance to the leg starts at x 36.83 at z 40.5, 37.23 at z 42)
LINK_WALL = [(35.93, 43.40), (35.80, 42.93), (35.42, 41.20), (35.10, 39.78)]
LINK_LEG = [(37.81, 42.93), (37.22, 42.45), (36.66, 41.20), (36.78, 39.36)]
LINK_RAIL = [(37.66, 42.97), (37.30, 42.50), (37.02, 41.90), (36.81, 41.10), (36.79, 39.38)]   # hugs the leg
LINK_DROP = {
    "脚手架_护栏": [("bar", (35.405, 9.705, 39.745), (36.865, 9.705, 39.375)),
                 ("bar", (35.405, 10.205, 39.745), (36.865, 10.205, 39.375))],
    "脚手架_腹杆": [("bar", (35.505, 9.205, 39.73), (36.105, 9.205, 42.09))],     # shin-high over the ramp
}
# 4: south-east corner
CORNER_DROP = {
    "脚手架_护栏": [("bar", (73.70, 9.705, 50.495), (75.17, 9.705, 50.095)),
                 ("bar", (73.70, 10.205, 50.495), (75.17, 10.205, 50.095)),
                 ("bar", (72.575, 10.205, 50.915), (74.98, 10.205, 50.385))],
    "脚手架_挡脚板": [("bar", (72.565, 9.285, 50.86), (74.965, 9.285, 50.355), 0.16)],
    "脚手架_灯带": [("bar", (72.59, 9.33, 50.89), (74.99, 9.33, 50.38), 0.08)],
}
CORNER_STUB = ((72.59, 10.205, 50.912), (73.78, 10.205, 50.652))
# 5: gangway from the east deck's bay (plate corners inner-N, inner-S, outer-S, outer-N; inner = court side)
GANG_PLATE = [(66.66, 23.98), (67.30, 26.39), (68.84, 25.98), (68.21, 23.57)]
GANG_DROP = {
    "脚手架_护栏": [("bar", (66.78, 10.205, 23.94), (67.47, 10.205, 26.36), 0.12)],
    "脚手架_挡脚板": [("bar", (66.70, 9.285, 23.98), (67.33, 9.285, 26.38), 0.2)],
    "脚手架_灯带": [("bar", (66.72, 9.33, 23.96), (67.36, 9.33, 26.37), 0.14)],
}
# 6: plant boxes on the ground that the tower model shows and its proxy lacked: centre x, z
PLANT = [(70.0, 38.65), (67.2, 29.05), (64.39, 19.45)]
PLANT_HALF = (1.18, 1.03)       # along / across the tower's long axis
PLANT_Y = (0.41, 2.01)
CELL = 0.25
STAND = 1.65                    # nav body height


def _log(*a):
    print("[e2_paths]", *a, flush=True)


def _g2b(p):
    return (p[0] + OFFSET_X, -p[2] - OFFSET_Y, p[1])


def _b2g(p):
    return np.array([p[0] - OFFSET_X, p[2], -(p[1] + OFFSET_Y)])


def _verts_game(o):
    mw = np.array(o.matrix_world)
    co = np.empty(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]
    return np.stack([co[:, 0] - OFFSET_X, co[:, 2], -(co[:, 1] + OFFSET_Y)], 1)


def _clip_segment(a, b, cuts):
    """Parts of segment a->b (game coords) outside every cut box, as [(t0, t1)]."""
    inside = []
    d = b - a
    for c in cuts:
        t0, t1 = 0.0, 1.0
        for i, k in enumerate("xyz"):
            lo, hi = c[k]
            if abs(d[i]) < 1e-9:
                if not lo < a[i] < hi:
                    t0, t1 = 1.0, 0.0
                    break
                continue
            u, v = (lo - a[i]) / d[i], (hi - a[i]) / d[i]
            t0, t1 = max(t0, min(u, v)), min(t1, max(u, v))
        if t1 > t0:
            inside.append((t0, t1))
    inside.sort()
    out, t = [], 0.0
    for t0, t1 in inside:
        if t0 > t:
            out.append((t, t0))
        t = max(t, t1)
    if t < 1.0:
        out.append((t, 1.0))
    return out


def _near(a, b, r=BAR_R):
    a, b = np.array(a, float), np.array(b, float)
    d = b - a
    L2 = float(d @ d)

    def pick(v):
        t = np.clip(((v - a) @ d) / L2, 0.0, 1.0)
        return bool((np.linalg.norm(v - (a + t[:, None] * d), axis=1) <= r).all())
    return pick


def _in_quad(quad, y0, y1, pad=0.04):
    q = np.array(quad, float)
    c = q.mean(0)

    def pick(v):
        if not ((v[:, 1] >= y0) & (v[:, 1] <= y1)).all():
            return False
        for i in range(4):
            e = q[(i + 1) % 4] - q[i]
            n = np.array([-e[1], e[0]])
            n /= np.linalg.norm(n)
            if n @ (c - q[i]) < 0:
                n = -n
            if (((v[:, [0, 2]] - q[i]) @ n) < -pad).any():
                return False
        return True
    return pick


def _picker(rule):
    if rule[0] == "quad":
        return _in_quad(rule[1], rule[2], rule[3])
    return _near(rule[1], rule[2], rule[3] if len(rule) > 3 else BAR_R)


# ------------------------------------------------------------------ blend side
def apply(log=_log):
    import bmesh
    import bpy
    from mathutils import Vector

    import style_kit as K

    fp = json.loads((LEGACY_DIR / "fingerprints.json").read_text(encoding="utf-8"))
    legacy = json.loads((LEGACY_DIR / "map.json").read_text(encoding="utf-8"))
    legacy_ids = {c["id"] for c in legacy["colliders"]}
    report = {"deleted": [], "cut": {}, "notched": [], "dropped": {}, "added": [], "proxy": {}, "warnings": []}

    def warn(msg):
        report["warnings"].append(msg)
        log("e2_paths WARNING:", msg)

    def material(name):
        m = bpy.data.materials.get(name)
        if m is None:
            warn(f"material {name} missing")
        return m

    def replace(name):
        old = bpy.data.objects.get(name)
        if old is not None:
            bpy.data.objects.remove(old)

    def finish(obj, like=None, props=None):
        if like is not None:
            for k in like.keys():
                if k not in ("_RNA_UI", "lockdown_physics", "lockdown_physics_source"):
                    obj[k] = like[k]
        for k, v in (props or {}).items():
            obj[k] = v
        obj[TAG] = 1
        report["added"].append(obj.name)
        return obj

    def drop_faces(o, pick):
        g = _verts_game(o)
        bm = bmesh.new()
        bm.from_mesh(o.data)
        doomed = [f for f in bm.faces if pick(g[[v.index for v in f.verts]])]
        if doomed:
            bmesh.ops.delete(bm, geom=doomed, context="FACES")
            bm.to_mesh(o.data)
            o.data.update()
        bm.free()
        return len(doomed)

    # ---------------------------------------------------------------- 1, 2 rails and posts
    for name in DELETE:
        o = bpy.data.objects.get(name)
        if o is not None:
            bpy.data.objects.remove(o)
            report["deleted"].append(name)

    for o in list(bpy.data.objects):
        if o.type != "CURVE" or not o.name.startswith(CUT_NAMES):
            continue
        mw = o.matrix_world
        if any(s.type != "POLY" for s in o.data.splines):
            warn(f"{o.name}: not a poly spline, left alone")
            continue
        polys = [[_b2g(mw @ p.co.xyz) for p in s.points] for s in o.data.splines]
        pieces = []
        for poly in polys:
            run = []
            for a, b in zip(poly, poly[1:]):
                for t0, t1 in _clip_segment(a, b, CUTS):
                    p0, p1 = a + (b - a) * t0, a + (b - a) * t1
                    if run and np.linalg.norm(run[-1] - p0) < 1e-6:
                        run.append(p1)
                    else:
                        if len(run) > 1:
                            pieces.append(run)
                        run = [p0, p1]
            if len(run) > 1:
                pieces.append(run)
        pieces = [p for p in pieces if sum(np.linalg.norm(b - a) for a, b in zip(p, p[1:])) >= MIN_PIECE]
        before = sum(np.linalg.norm(b - a) for poly in polys for a, b in zip(poly, poly[1:]))
        after = sum(np.linalg.norm(b - a) for p in pieces for a, b in zip(p, p[1:]))
        if after > before - 0.01:
            continue
        report["cut"][o.name] = round(float(before - after), 2)
        if o.name in fp and o.name not in legacy_ids:
            o["lockdown_physics"] = "none"       # drawn only in the legacy runtime: stays that way
        elif "lockdown_physics" in o:
            del o["lockdown_physics"]            # the cut rail gets its own colliders
        inv = mw.inverted()
        radius = o.data.splines[0].points[0].radius
        o.data.splines.clear()
        for p in pieces:
            s = o.data.splines.new("POLY")
            s.points.add(len(p) - 1)
            for sp, q in zip(s.points, p):
                sp.co = (*(inv @ Vector(_g2b(q))), 1.0)
                sp.radius = radius
        o[TAG] = 1

    # ---------------------------------------------------------------- stair-top notches
    def notch(o, x0, x1, z0):
        """A flat slab (any convex footprint) rebuilt without the part x0..x1, z > z0."""
        if o.get(TAG):
            return False
        g = _verts_game(o)
        y0, y1 = float(g[:, 1].min()), float(g[:, 1].max())
        pts = g[:, [0, 2]]
        hull = _hull(pts)
        if hull[:, 1].max() <= z0 + 1e-3 or hull[:, 0].max() <= x0 or hull[:, 0].min() >= x1:
            return False
        bm = bmesh.new()
        face = bm.faces.new([bm.verts.new((x, z, 0.0)) for x, z in hull])
        for co, no in (((x0, 0, 0), (1, 0, 0)), ((x1, 0, 0), (1, 0, 0)), ((0, z0, 0), (0, 1, 0))):
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no)
        gone = [f for f in bm.faces if x0 < f.calc_center_median().x < x1 and f.calc_center_median().y > z0]
        if not gone:
            bm.free()
            return False
        bmesh.ops.delete(bm, geom=gone, context="FACES")
        bmesh.ops.dissolve_limit(bm, angle_limit=0.01, verts=bm.verts, edges=bm.edges)
        m = K.Mesh()
        mat = o.material_slots[0].material if o.material_slots else None
        for f in bm.faces:
            ring = [(v.co.x, v.co.y) for v in f.verts]
            if _area(ring) < 0:
                ring = ring[::-1]
            # game space is right-handed with y up: a ring that turns left in (x, z) faces down
            m.face([(x, y1, z) for x, z in ring[::-1]], mat)
            m.face([(x, y0, z) for x, z in ring], mat)
        for e in bm.edges:
            if len(e.link_faces) == 1:
                (ax, az), (bx, bz) = ((v.co.x, v.co.y) for v in e.verts)
                m.face([(ax, y0, az), (bx, y0, bz), (bx, y1, bz), (ax, y1, az)], mat)
        bm.free()
        tmp = m.build("__e2_notch", o.users_collection[0])
        bm = bmesh.new()
        bm.from_mesh(tmp.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        inv = np.array(o.matrix_world.inverted())
        for v in bm.verts:
            v.co = Vector(inv[:3, :3] @ np.array(v.co) + inv[:3, 3])
        had_uv = bool(o.data.uv_layers)
        bm.to_mesh(o.data)
        bm.free()
        bpy.data.objects.remove(tmp)
        if not had_uv:
            while o.data.uv_layers:
                o.data.uv_layers.remove(o.data.uv_layers[0])
        o.data.update()
        if "lockdown_physics" in o:
            del o["lockdown_physics"]      # the legacy floor was the whole slab
        o[TAG] = 1
        return True

    for name, x0, x1, z0 in NOTCHES:
        o = bpy.data.objects.get(name)
        if o is None:
            warn(f"{name} missing, not notched")
            continue
        if notch(o, x0, x1, z0):
            report["notched"].append(name)

    # ---------------------------------------------------------------- landing in front of the west door
    L = DOOR_LANDING
    deck_like, rail_like, post_like = (bpy.data.objects.get(L[k]) for k in ("deck_like", "rail_like", "post_like"))
    for suffix in ("_平台", "_承托梁", "_栏杆立柱", "_扶手_0.55", "_扶手_1.1"):
        replace(L["name"] + suffix)
    if deck_like is None or rail_like is None:
        warn("cloud ladder deck or rail template missing: no door landing")
    else:
        coll = deck_like.users_collection[0]
        y, poly = L["y"], L["poly"]
        deck_mat = deck_like.material_slots[0].material
        steel = (post_like.material_slots[0].material if post_like and post_like.material_slots else None) or deck_mat
        m = K.Mesh()
        m.face([(x, y, z) for x, z in poly[::-1]], deck_mat)
        m.face([(x, y - L["thick"], z) for x, z in poly], deck_mat)
        for (ax, az), (bx, bz) in zip(poly, poly[1:] + poly[:1]):
            m.face([(ax, y - L["thick"], az), (bx, y - L["thick"], bz), (bx, y, bz), (ax, y, az)], deck_mat)
        finish(_solid(m.build(L["name"] + "_平台", coll)), deck_like)
        m = K.Mesh()      # two beams from the wall to the free edge
        for z in (54.75, 56.25):
            xw = 29.84 + (z - 53.41) * (0.71 / 3.39) + 0.05
            m.box(((27.98 + xw) / 2, y - L["thick"] - 0.10, z), (xw - 27.98, 0.20, 0.12), steel)
        finish(_solid(m.build(L["name"] + "_承托梁", coll)), deck_like, {"lockdown_physics": "none"})
        m = K.Mesh()
        for x, z in L["rail"] + [(28.02, 55.43), (29.25, 56.66)]:
            m.box((x, y + 0.55, z), (0.055, 1.1, 0.055), steel)
        finish(_solid(m.build(L["name"] + "_栏杆立柱", coll)), post_like or deck_like)
        for h in ("0.55", "1.1"):
            cu = rail_like.data.copy()
            cu.name = f"{L['name']}_扶手_{h}"
            cu.splines.clear()
            s = cu.splines.new("POLY")
            s.points.add(len(L["rail"]) - 1)
            for sp, (x, z) in zip(s.points, L["rail"]):
                sp.co = (*_g2b((x, y + float(h), z)), 1.0)
            ob = bpy.data.objects.new(cu.name, cu)
            coll.objects.link(ob)
            finish(ob, rail_like)

    # ---------------------------------------------------------------- 3-5 scaffold kit
    kit = {o.name[len(KIT):]: o for o in bpy.data.objects if o.name.startswith(KIT) and o.type == "MESH"}
    first_run = not any(o.get(TAG) for o in kit.values())
    for group, rules in (("ramp", RAMP_DROP), ("link", LINK_DROP), ("corner", CORNER_DROP), ("gangway", GANG_DROP)):
        for role, picks in rules.items():
            o = kit.get(role)
            if o is None:
                warn(f"{KIT}{role} missing")
                continue
            for rule in picks:
                n = drop_faces(o, _picker(rule))
                report["dropped"][f"{group}:{role}"] = report["dropped"].get(f"{group}:{role}", 0) + n
                if first_run and n == 0 and role not in ("脚手架_灯带",):
                    warn(f"{group}: nothing of {role} matched {rule[1:3]}")
            o[TAG] = 1

    M = {k: material(n) for k, n in (("steel", "RCP_深色钢结构"), ("fluoro", "RCP_荧光绿涂装"), ("yellow", "RCP_警示黄涂装"),
                                      ("black", "RCP_哑光黑涂装"), ("orange", "RCP_信号橙涂装"), ("graphite", "RCP_石墨涂装"))}
    roles = {"deck": "脚手架_坡道_接驳", "rail": "脚手架_护栏_接驳", "post": "脚手架_立杆_接驳", "web": "脚手架_腹杆_接驳",
             "bridge": "栈桥_桥面_接驳", "brail": "栈桥_护栏_接驳", "toe": "脚手架_挡脚板_接驳"}
    like = {"deck": "脚手架_平台", "rail": "脚手架_护栏", "post": "脚手架_立杆", "web": "脚手架_腹杆",
            "bridge": "栈桥_桥面", "brail": "栈桥_护栏", "toe": "脚手架_挡脚板"}
    mesh = {k: K.Mesh() for k in roles}

    def bar(m, a, b, size, mat, caps=True):
        a, b = np.asarray(a, float), np.asarray(b, float)
        u = b - a
        length = float(np.linalg.norm(u))
        u /= length
        ref = np.array([0, 1.0, 0]) if abs(u[1]) < 0.9 else np.array([1.0, 0, 0])
        v = np.cross(u, ref)
        v /= np.linalg.norm(v)
        w = np.cross(u, v)
        h = size / 2
        ring = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        pa = [a + h * (i * v + j * w) for i, j in ring]
        pb = [b + h * (i * v + j * w) for i, j in ring]
        for i in range(4):
            j = (i + 1) % 4
            m.face([pa[i], pa[j], pb[j], pb[i]], mat)
        if caps:
            m.face(pa[::-1], mat)
            m.face(pb, mat)

    def slab(m, corners, thick, mat, skip=()):
        """corners: four (x, y, z) of the top face in order; sides straight down (skip: side indices
        left open where the next slab continues)."""
        top = [np.array(c, float) for c in corners]
        bot = [c - (0, thick, 0) for c in top]
        m.face(top, mat)
        m.face(bot[::-1], mat)
        for i in range(4):
            j = (i + 1) % 4
            if i not in skip:
                m.face([top[j], top[i], bot[i], bot[j]], mat)

    # 3 landing + ramp
    A, B, C, D = (np.array(p) for p in RAMP_PLATE)
    u = (B - A) / np.linalg.norm(B - A)
    w = (D - A) / np.linalg.norm(D - A)
    width = float(np.linalg.norm(D - A))
    length = float(np.linalg.norm(B - A))

    def P(s, t, y):
        q = A + s * u + t * w
        return (float(q[0]), y, float(q[1]))

    slab(mesh["deck"], [P(-RAMP_LANDING, -RAMP_WALL, RAMP_LOW), P(0, -RAMP_WALL, RAMP_LOW),
                        P(0, width, RAMP_LOW), P(-RAMP_LANDING, width, RAMP_LOW)], 0.06, M["graphite"], skip=(1,))
    slab(mesh["deck"], [P(0, -RAMP_WALL, RAMP_LOW), P(length, -RAMP_WALL, DECK_Y),
                        P(length, width, DECK_Y), P(0, width, RAMP_LOW)], 0.06, M["graphite"], skip=(3,))
    rail_t = width - 0.15
    for h in (0.5, 1.0):
        bar(mesh["rail"], P(-RAMP_LANDING, rail_t, RAMP_LOW + h), P(-0.06, rail_t, RAMP_LOW + h), 0.05, M["orange"])
        bar(mesh["rail"], P(0.06, rail_t, RAMP_LOW + h), P(length - 0.06, rail_t, DECK_Y + h), 0.05, M["orange"])
    for t in (rail_t,):
        bar(mesh["post"], P(-RAMP_LANDING, t, RAMP_LOW - 0.06), P(-RAMP_LANDING, t, RAMP_LOW + 1.0), 0.05, M["black"])
    for s in (-RAMP_LANDING + 0.05, -0.04):          # transoms carrying the landing
        bar(mesh["web"], P(s, 0.15, RAMP_LOW - 0.085), P(s, rail_t, RAMP_LOW - 0.085), 0.05, M["steel"])
    for t in (0.15, rail_t):                          # ledgers under the landing and the ramp
        bar(mesh["web"], P(-RAMP_LANDING, t, RAMP_LOW - 0.085), P(0, t, RAMP_LOW - 0.085), 0.05, M["steel"])
        bar(mesh["web"], P(0, t, RAMP_LOW - 0.085), P(length, t, DECK_Y - 0.085), 0.05, M["steel"])

    # 3b north ramp: three quads between the two edges, height by the distance along the walk
    mid = [(np.array(a) + np.array(b)) / 2 for a, b in zip(LINK_WALL, LINK_LEG)]
    run = np.concatenate([[0.0], np.cumsum([np.linalg.norm(b - a) for a, b in zip(mid, mid[1:])])])
    rise = [RAMP_LOW + (DECK_Y - RAMP_LOW) * float(r / run[-1]) for r in run]
    at = lambda p, y: (p[0], y, p[1])
    last = len(mid) - 2
    for i in range(last + 1):
        slab(mesh["deck"], [at(LINK_WALL[i + 1], rise[i + 1]), at(LINK_WALL[i], rise[i]), at(LINK_LEG[i], rise[i]),
                            at(LINK_LEG[i + 1], rise[i + 1])], 0.06, M["graphite"],
             skip=((1,) if i == 0 else (1, 3) if i < last else (1,)))
        for edge, inset in ((LINK_WALL, 0.12), (LINK_LEG, -0.06)):      # ledgers under both edges
            bar(mesh["web"], (edge[i][0] + inset, rise[i] - 0.085, edge[i][1]),
                (edge[i + 1][0] + inset, rise[i + 1] - 0.085, edge[i + 1][1]), 0.05, M["steel"])
    # rail on the leg's side, in short runs: a slanted bar collides as the box round it
    zs = [m[1] for m in mid]
    height = lambda p: float(np.interp(-p[1], [-z for z in zs], rise))
    for a, b in zip(LINK_RAIL, LINK_RAIL[1:]):
        for h in (0.5, 1.0):
            bar(mesh["rail"], at(a, height(a) + h), at(b, height(b) + h), 0.05, M["orange"])
    for p in LINK_RAIL[1:4]:
        bar(mesh["post"], at(p, height(p) - 0.06), at(p, height(p) + 1.0), 0.05, M["black"])

    # 4 south-east corner: the south rail keeps a stub up to the east deck's rail line
    bar(mesh["rail"], CORNER_STUB[0], CORNER_STUB[1], 0.05, M["orange"])
    bar(mesh["post"], (CORNER_STUB[1][0], DECK_Y, CORNER_STUB[1][2]), (CORNER_STUB[1][0], DECK_Y + 1.02, CORNER_STUB[1][2]),
        0.05, M["black"])

    # 5 gangway to the tower deck's north half, and 6 the proxy (both need the deck's frame)
    frame = _proxy(bpy, bmesh, K, report, warn)
    if frame is not None:
        centre, ax_u, ax_w, half_u, half_w = frame
        GA, GB = np.array(GANG_PLATE[0]), np.array(GANG_PLATE[1])
        start = (GA + GB) / 2
        tw = (GB - GA) / np.linalg.norm(GB - GA)
        n = np.array([-tw[1], tw[0]])
        if n @ (centre - start) < 0:
            n = -n
        end = None
        for s in np.arange(0.2, 12.0, 0.05):       # until 0.35 m over the deck
            q = start + s * n - centre
            if abs(q @ ax_u) <= half_u - 0.35 and abs(q @ ax_w) <= half_w - 0.35:
                end = start + s * n
                break
        if end is None:
            warn("gangway: the tower deck is not across from the east scaffold bay")
        else:
            y = DECK_Y + 0.02
            a3 = np.array([start[0] - 0.02 * n[0], y, start[1] - 0.02 * n[1]])
            b3 = np.array([end[0], y, end[1]])
            t3 = np.array([tw[0], 0.0, tw[1]])
            gw = 1.5
            slab(mesh["bridge"], [a3 - t3 * gw / 2, b3 - t3 * gw / 2, b3 + t3 * gw / 2, a3 + t3 * gw / 2], 0.10, M["steel"])
            for sgn in (-1, 1):
                ra, rb = a3 + sgn * t3 * gw / 2 + (0, 1.0, 0), b3 + sgn * t3 * gw / 2 + (0, 1.0, 0)
                bar(mesh["brail"], ra, rb, 0.05, M["fluoro"])
                bar(mesh["toe"], a3 + sgn * t3 * gw / 2 + (0, 0.075, 0), b3 + sgn * t3 * gw / 2 + (0, 0.075, 0), 0.15, M["yellow"])
                count = max(1, int(math.ceil(np.linalg.norm(rb - ra) / 1.6)))
                for k in range(count + 1):
                    q = ra + (rb - ra) * k / count
                    bar(mesh["post"], q - (0, 1.0, 0), q, 0.05, M["black"])
            report["gangway"] = {"from": [round(float(v), 2) for v in a3], "to": [round(float(v), 2) for v in b3]}

    for k, role in roles.items():
        replace(KIT + role)
        template = kit.get(like[k])
        if mesh[k].empty() or template is None:
            continue
        o = _solid(mesh[k].build(KIT + role, template.users_collection[0]))
        finish(o, template, {"lockdown_physics": "none"} if k == "toe" else None)

    log(f"E2 paths: deleted {len(report['deleted'])}, rails cut {len(report['cut'])} "
        f"({sum(report['cut'].values()):.1f} m), slabs notched {len(report['notched'])}, kit faces dropped "
        f"{sum(report['dropped'].values())}, objects built {len(report['added'])}, proxy {report['proxy']}, "
        f"warnings {len(report['warnings'])}")
    return report


def _solid(obj):
    """Outward normals for a mesh made of closed parts."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def _area(ring):
    return 0.5 * sum(ax * bz - bx * az for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]))


def _hull(pts):
    """Convex hull of 2-D points, counter-clockwise."""
    p = sorted({(round(float(x), 5), round(float(z), 5)) for x, z in pts})
    if len(p) < 3:
        return np.array(p)

    def half(seq):
        out = []
        for q in seq:
            while len(out) >= 2 and ((out[-1][0] - out[-2][0]) * (q[1] - out[-2][1])
                                     - (out[-1][1] - out[-2][1]) * (q[0] - out[-2][0])) <= 1e-9:
                out.pop()
            out.append(q)
        return out
    lower, upper = half(p), half(p[::-1])
    return np.array(lower[:-1] + upper[:-1])


def _proxy(bpy, bmesh, K, report, warn):
    """The tower's collision proxy: floor where a body can stand, plant boxes. -> deck frame or None."""
    o = bpy.data.objects.get(PROXY)
    if o is None:
        warn(f"{PROXY} missing")
        return None
    g = _verts_game(o)
    me = o.data
    polys = [list(p.vertices) for p in me.polygons]
    tri_pts = [g[p] for p in polys]
    normal_y = np.array([_normal(t)[1] for t in tri_pts])
    area = np.array([_poly_area(t) for t in tri_pts])
    flat = np.array([float(np.ptp(t[:, 1])) < 1e-3 for t in tri_pts])
    level = np.array([float(t[:, 1].mean()) for t in tri_pts])

    stored = o.get("lockdown_e2_deck")
    if stored is not None:
        cx, cz, ux, uz, half_u, half_w = (float(v) for v in stored)
        centre, ax_u = np.array([cx, cz]), np.array([ux, uz])
    else:
        # the deck slab's top: the largest level face looking up at deck height
        cand = np.flatnonzero(flat & (normal_y > 0.9) & (np.abs(level - DECK_Y) < 0.05))
        if not len(cand):
            warn("proxy: no deck top found")
            return None
        big = cand[np.argmax(area[cand])]
        pts = np.concatenate([tri_pts[i] for i in cand if area[i] > 0.5 * area[big]])[:, [0, 2]]
        hull = _hull(pts)
        edges = [(np.linalg.norm(hull[(i + 1) % len(hull)] - hull[i]), i) for i in range(len(hull))]
        _, i = max(edges)
        ax_u = hull[(i + 1) % len(hull)] - hull[i]
        ax_u /= np.linalg.norm(ax_u)
        if ax_u[1] < 0:
            ax_u = -ax_u
        ax_w0 = np.array([-ax_u[1], ax_u[0]])
        a, b = hull @ ax_u, hull @ ax_w0
        centre = ax_u * (a.min() + a.max()) / 2 + ax_w0 * (b.min() + b.max()) / 2
        half_u, half_w = float(np.ptp(a)) / 2, float(np.ptp(b)) / 2
    ax_w = np.array([-ax_u[1], ax_u[0]])
    frame = (centre, ax_u, ax_w, half_u, half_w)

    def local(p):
        q = np.asarray(p)[..., [0, 2]] - centre
        return np.stack([q @ ax_u, q @ ax_w], -1)

    inside_deck = lambda t: bool((np.abs(local(t)[:, 0]) <= half_u + 0.02).all() and (np.abs(local(t)[:, 1]) <= half_w + 0.02).all())
    deck_top = [fi for fi in range(len(polys)) if flat[fi] and normal_y[fi] > 0.9 and abs(level[fi] - DECK_Y) < 0.02
                and inside_deck(tri_pts[fi])]
    # boxes: faces that share corner positions (the deck top apart: its pieces touch whatever stands on it)
    key = {}
    parent = list(range(len(polys)))
    top_set = set(deck_top)

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for fi, t in enumerate(tri_pts):
        if fi in top_set:
            continue
        for p in t:
            k = tuple(np.round(p, 3))
            if k in key:
                ra, rb = find(fi), find(key[k])
                if ra != rb:
                    parent[ra] = rb
            else:
                key[k] = fi
    groups = {}
    for fi in range(len(polys)):
        if fi not in top_set:
            groups.setdefault(find(fi), []).append(fi)
    nu, nw = int(round(2 * half_u / CELL)), int(round(2 * half_w / CELL))
    cu = (np.arange(nu) + 0.5) * (2 * half_u / nu) - half_u
    cw = (np.arange(nw) + 0.5) * (2 * half_w / nw) - half_w
    cells = np.stack(np.meshgrid(cu, cw, indexing="ij"), -1)
    blocked = np.zeros((nu, nw), bool)
    obstacles = 0
    for root, faces in groups.items():
        pts = np.concatenate([tri_pts[fi] for fi in faces])
        if pts[:, 1].max() <= DECK_Y + 0.05 or pts[:, 1].min() >= DECK_Y + STAND:
            continue
        samples = []
        for fi in faces:
            t = tri_pts[fi]
            if len(t) == 4:
                tris = (t[[0, 1, 2]], t[[0, 2, 3]])
            else:
                tris = (t,)
            for tri in tris:
                n = max(2, int(np.ceil(max(np.linalg.norm(tri[1] - tri[0]), np.linalg.norm(tri[2] - tri[0])) / 0.08)))
                i, j = np.meshgrid(np.arange(n + 1), np.arange(n + 1), indexing="ij")
                keep = (i + j) <= n
                bu, bv = (i[keep] / n)[:, None], (j[keep] / n)[:, None]
                samples.append(tri[0] + bu * (tri[1] - tri[0]) + bv * (tri[2] - tri[0]))
        s = np.concatenate(samples)
        s = s[(s[:, 1] > DECK_Y + 0.02) & (s[:, 1] < DECK_Y + STAND)]
        if len(s) < 3:
            continue
        hull = _hull(local(s))
        if len(hull) < 3:
            continue
        inside = np.ones((nu, nw), bool)
        for i in range(len(hull)):
            e = hull[(i + 1) % len(hull)] - hull[i]
            inside &= (e[0] * (cells[..., 1] - hull[i][1]) - e[1] * (cells[..., 0] - hull[i][0])) >= -1e-9
        if inside.any():
            obstacles += 1
            blocked |= inside
    free = ~blocked
    rects = []
    for i in range(nu):
        for j in range(nw):
            if not free[i, j]:
                continue
            j1 = j + 1
            while j1 < nw and free[i, j1]:
                j1 += 1
            i1 = i + 1
            while i1 < nu and free[i1:i1 + 1, j:j1].all():
                i1 += 1
            free[i:i1, j:j1] = False
            rects.append((i, j, i1, j1))

    # hall plinth: a wide low top just above the deck that the hall covers but for a 0.2 m ring
    plinth = [fi for fi in range(len(polys)) if flat[fi] and normal_y[fi] > 0.9 and DECK_Y + 0.3 < level[fi] < DECK_Y + 1.2
              and area[fi] > 25.0 and inside_deck(tri_pts[fi])]
    # tops the deck slab lies on (column heads at 8.0 and 8.4): no body fits between them and the slab,
    # yet the nav bake stood nodes there, inside the slab
    covered = [fi for fi in range(len(polys)) if flat[fi] and normal_y[fi] > 0.9
               and DECK_Y - 1.65 < level[fi] < DECK_Y - 0.02 and inside_deck(tri_pts[fi])]

    plant_new = []
    for px, pz in PLANT:
        top = np.array([px, PLANT_Y[1], pz])
        have = bool((np.linalg.norm(g - (top + (ax_u[0] * PLANT_HALF[0] + ax_w[0] * PLANT_HALF[1], 0,
                                                ax_u[1] * PLANT_HALF[0] + ax_w[1] * PLANT_HALF[1])), axis=1) < 0.02).any())
        if not have:
            plant_new.append((px, pz))
    # the model must really show a box there
    tower = bpy.data.objects.get(TOWER)
    if tower is not None and plant_new:
        tg = _verts_game(tower)
        low = tg[(tg[:, 1] > PLANT_Y[0] - 0.1) & (tg[:, 1] < PLANT_Y[1] + 0.1)]
        seen = []
        for px, pz in plant_new:
            q = low[:, [0, 2]] - (px, pz)
            a, b = np.abs(q @ ax_u), np.abs(q @ ax_w)
            ring = ((np.abs(a - PLANT_HALF[0]) < 0.12) & (b < PLANT_HALF[1] + 0.12)) | \
                   ((np.abs(b - PLANT_HALF[1]) < 0.12) & (a < PLANT_HALF[0] + 0.12))
            if int(ring.sum()) >= 16:
                seen.append((px, pz))
            else:
                warn(f"proxy: the tower model shows no plant box at {(px, pz)}; none added")
        plant_new = seen

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    doomed = [bm.faces[fi] for fi in set(deck_top) | set(plinth) | set(covered)]
    bmesh.ops.delete(bm, geom=doomed, context="FACES")
    mw_inv = np.array(o.matrix_world.inverted())

    def vert(x, y, z):
        b = np.array(_g2b((x, y, z)))
        return bm.verts.new(tuple(mw_inv[:3, :3] @ b + mw_inv[:3, 3]))

    def world(a, b):
        q = centre + a * ax_u + b * ax_w
        return float(q[0]), float(q[1])
    su, sw = 2 * half_u / nu, 2 * half_w / nw
    for i, j, i1, j1 in rects:
        a0, a1, b0, b1 = -half_u + i * su, -half_u + i1 * su, -half_w + j * sw, -half_w + j1 * sw
        ring = [world(a0, b0), world(a0, b1), world(a1, b1), world(a1, b0)]
        if _area(ring) > 0:
            ring = ring[::-1]            # looking up
        bm.faces.new([vert(x, DECK_Y, z) for x, z in ring])
    for px, pz in plant_new:
        c = np.array([px, pz])
        cs = {(i, j): c + i * PLANT_HALF[0] * ax_u + j * PLANT_HALF[1] * ax_w for i in (-1, 1) for j in (-1, 1)}
        ring = [cs[-1, -1], cs[1, -1], cs[1, 1], cs[-1, 1]]
        if _area([tuple(p) for p in ring]) > 0:
            ring = ring[::-1]
        bm.faces.new([vert(p[0], PLANT_Y[1], p[1]) for p in ring])
        bm.faces.new([vert(p[0], PLANT_Y[0], p[1]) for p in ring[::-1]])
        # The box stands askew to the axes, and physics_gen.py gives a part up to 2 m wide one
        # axis-aligned box: a whole side would collide up to 0.6 m in front of what is drawn, and the
        # E stair's foot is 0.75 m from this box. Sides go in as strips 0.2 m wide, each its own part.
        for a, b in zip(ring, ring[1:] + ring[:1]):
            n = max(1, int(math.ceil(float(np.linalg.norm(b - a)) / 0.2)))
            for k in range(n):
                p, q = a + (b - a) * (k / n), a + (b - a) * ((k + 1) / n)
                bm.faces.new([vert(p[0], PLANT_Y[0], p[1]), vert(q[0], PLANT_Y[0], q[1]),
                              vert(q[0], PLANT_Y[1], q[1]), vert(p[0], PLANT_Y[1], p[1])])
    bm.to_mesh(me)
    bm.free()
    me.update()
    o["lockdown_e2_deck"] = [float(centre[0]), float(centre[1]), float(ax_u[0]), float(ax_u[1]), half_u, half_w]
    o[TAG] = 1
    report["proxy"] = {"boxes": len(groups), "deck_faces_before": len(deck_top), "deck_faces": len(rects),
                       "obstacles": obstacles, "standable_m2": round(float((~blocked).sum() * su * sw), 1),
                       "deck_m2": round(4 * half_u * half_w, 1), "plinth_faces_removed": len(plinth), "covered_faces_removed": len(covered),
                       "plant_boxes_added": len(plant_new)}
    return frame


def _normal(t):
    n = np.cross(t[1] - t[0], t[2] - t[0])
    return n / max(float(np.linalg.norm(n)), 1e-12)


def _poly_area(t):
    return 0.5 * sum(float(np.linalg.norm(np.cross(t[i] - t[0], t[i + 1] - t[0]))) for i in range(1, len(t) - 1))


# ------------------------------------------------------------------ runtime side (export_runtime.py)
def legacy_drop(colliders, fp):
    """-> (ids, boxes[N,2,3]): legacy collider ids to drop and boxes whose wholly-inside legacy
    triangles go with them: the two posts of the rail that crossed the cloud ladder."""
    by_id = {}
    for c in colliders:
        by_id.setdefault(c["id"], []).append(c)
    ids = {n for n in LEGACY_POSTS if n in by_id}
    out = [(np.array([b["minX"], b["minY"], b["minZ"]]) - EPS, np.array([b["maxX"], b["maxY"], b["maxZ"]]) + EPS)
           for name in sorted(ids) for b in by_id[name]]
    return ids, np.array(out).reshape(-1, 2, 3)


if __name__ == "__main__":
    import bpy

    from common import STYLED_BLEND, script_args
    args = script_args()
    out = args[args.index("--out") + 1] if "--out" in args else None
    result = apply()
    if "--report" in args:
        with open(args[args.index("--report") + 1], "w", encoding="utf-8") as fh:
            json.dump(result, fh, ensure_ascii=False, indent=1)
    bpy.ops.wm.save_as_mainfile(filepath=out or str(STYLED_BLEND), compress=True)
    _log("saved", out or STYLED_BLEND)
