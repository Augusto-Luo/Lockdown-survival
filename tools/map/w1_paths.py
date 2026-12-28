"""W1 skybridge junctions: handrails that block the walkways, and the 5 -> 7.2 m stair.

Three layers of upper walkways meet around the W1 modules P01-P04: the V39 module bridges, the
V40 junction platforms and the V41 circulation add-ons. Each layer fenced its own deck, so their
handrails run straight across each other's decks at almost every junction, and the V40 5 -> 7.2 m
stair climbs under the P02-P03 bridge and into the underside of the high diagonal link (0.2 m of
head room). The nav graph showed ten of the walkways as islands nobody could walk onto.

Two halves, because the legacy runtime is the truth for some of these objects:

  stylize_play.py -> apply(log)
      Rails are two-point bevelled curves whose blend geometry matches the legacy runtime. Inside
      each junction opening their spline is cut away (the curve keeps its caps), whole fences that
      stand inside a junction are deleted, the stair goes, and two short rails close the deck edges
      the stair and its approach bridge leave open. Edited curves export fresh, with new colliders.

  export_runtime.py -> legacy_drop(colliders, fp)
      Posts and stair stringers were hand-placed in the legacy runtime (their blend copies sit
      elsewhere: fingerprint match 0), so they stay untouched in the blend and are removed from the
      legacy data instead: their colliders, and the legacy triangles lying wholly inside them.

All boxes are game coordinates (x, y up, z): game = (bx - 95, bz, -(by + 75)).
"""
import json

import numpy as np

from common import LEGACY_DIR, OFFSET_X, OFFSET_Y

# junction openings: rails crossing one of these boxes are cut, posts standing in it are removed
CUTS = [
    {"id": "P01-P02 bridge x low link", "x": (-58.36, -56.74), "y": (4.08, 5.30), "z": (-29.80, -28.90)},
    {"id": "5 m bridge rails inside the 5 m platform", "x": (-58.36, -56.74), "y": (5.03, 6.20), "z": (-41.20, -40.00)},
    {"id": "5 m bridge x P03-P04 bridge", "x": (-58.36, -56.74), "y": (5.03, 6.20), "z": (-44.10, -43.20)},
    {"id": "transfer x P03-P04 bridge / east link", "x": (-56.62, -55.38), "y": (5.03, 6.20), "z": (-44.85, -43.90)},
    {"id": "transfer x P04 roof stair", "x": (-55.60, -55.30), "y": (5.03, 6.20), "z": (-45.60, -44.80)},
    {"id": "roof stair post on the transfer", "x": (-56.10, -55.35), "y": (5.03, 6.20), "z": (-44.98, -44.78)},
    {"id": "V41 east stair top x east link", "x": (-53.86, -53.64), "y": (5.03, 6.20), "z": (-44.10, -43.20)},
    {"id": "7.2 m hub", "x": (-67.20, -64.25), "y": (7.23, 8.70), "z": (-41.20, -38.70)},
    {"id": "high diagonal x P02-P03 bridge", "x": (-60.35, -57.15), "y": (7.05, 8.70), "z": (-38.75, -35.95)},
]

# whole objects to remove (name or prefix*). Fences that stand inside a junction, the stair that
# runs into the bridges above it, and the stub bridge that only led to that stair.
DELETE = [
    "V40_路口_5至7.2米_*",
    "V40_路口_5米至第二短梯_*",
    "V40_路口_7.2米平台_外侧扶手", "V40_路口_7.2米平台_外侧栏杆柱*",
    "V40_路口_5米平台_外侧扶手", "V40_路口_5米平台_外侧栏杆柱*",
]
KEEP = ["V40_路口_5至7.2米_顶部_平台"]          # the stair's top landing is half of the 7.2 m hub floor
LEGACY_ONLY = ["Preview_V41_平台扶手12"]       # hand-added legacy rail along the hub / V41 roof-entrance seam
# stair stringers: no collider and no matching blend geometry; their legacy boxes (12 triangles each)
STRINGERS = [((-65.24, 4.70, -39.72), (-59.16, 7.06, -39.55)),
             ((-65.24, 4.70, -40.645), (-59.16, 7.06, -40.48))]

# new deck-edge rails, polylines in game (x, z) at deck height y; bars at +0.53 / +1.05, posts at the corners
NEW_RAILS = [
    {"name": "W1_路口_5米平台_西缘", "y": 5.0,
     "path": [(-58.30, -41.18), (-58.50, -41.18), (-58.50, -39.20), (-58.30, -39.20)]},
    {"name": "W1_路口_7.2米平台_东缘", "y": 7.2,
     "path": [(-64.32, -41.00), (-64.32, -40.22)]},
]
RAIL_TEMPLATE = "V40_路口_5米接低连廊_扶手-1_0_1.05"
RAIL_WORDS = ("扶手", "栏杆", "护栏")
POST_WORDS = ("立柱", "栏杆柱", "端柱", "承重梯梁")
LOW_MATCH = 0.6
EPS = 0.03
MIN_PIECE = 0.12


def _match(name, pats):
    return any(name.startswith(p[:-1]) if p.endswith("*") else name == p for p in pats)


def deleted(name):
    return _match(name, DELETE) and not _match(name, KEEP)


def _post(name):
    return any(w in name for w in POST_WORDS)


def _runtime_only(name, fp):
    """Posts and stringers whose blend copy does not match the legacy runtime stay in the blend."""
    info = fp.get(name)
    return info is not None and info["match"] < LOW_MATCH and _post(name)


def _in_cut(lo, hi, c, centre=False):
    if centre:
        x, z = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2
        return c["x"][0] < x < c["x"][1] and c["z"][0] < z < c["z"][1] and hi[1] > c["y"][0] and lo[1] < c["y"][1]
    return all(hi[i] > c[k][0] and lo[i] < c[k][1] for i, k in enumerate("xyz"))


def _clip_segment(a, b):
    """Parts of segment a->b (game coords) outside every cut box, as [(t0, t1)]."""
    inside = []
    d = b - a
    for c in CUTS:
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


def _g2b(p):
    return (p[0] + OFFSET_X, -p[2] - OFFSET_Y, p[1])


def _b2g(p):
    return np.array([p[0] - OFFSET_X, p[2], -(p[1] + OFFSET_Y)])


# ------------------------------------------------------------------ blend side (stylize_play.py)
def apply(log):
    import bpy
    from mathutils import Vector

    fp = json.loads((LEGACY_DIR / "fingerprints.json").read_text(encoding="utf-8"))
    legacy = json.loads((LEGACY_DIR / "map.json").read_text(encoding="utf-8"))
    legacy_box = {}
    for c in legacy["colliders"]:
        lo, hi = legacy_box.get(c["id"], ((1e9,) * 3, (-1e9,) * 3))
        legacy_box[c["id"]] = (tuple(min(a, c[k]) for a, k in zip(lo, ("minX", "minY", "minZ"))),
                               tuple(max(a, c[k]) for a, k in zip(hi, ("maxX", "maxY", "maxZ"))))
    report = {"deleted": [], "kept_for_runtime": [], "cut": {}, "visual_only": [], "skipped": [], "added": []}

    template = bpy.data.objects.get(RAIL_TEMPLATE)
    for o in list(bpy.data.objects):
        if not deleted(o.name):
            continue
        if _runtime_only(o.name, fp):
            report["kept_for_runtime"].append(o.name)
            continue
        report["deleted"].append(o.name)
        bpy.data.objects.remove(o)

    for o in list(bpy.data.objects):
        if o.type != "CURVE" or not any(w in o.name for w in RAIL_WORDS) or _post(o.name):
            continue
        mw = o.matrix_world
        polys = [[_b2g(mw @ (p.co.xyz if s.type == "POLY" else p.co)) for p in
                  (s.points if s.type == "POLY" else s.bezier_points)] for s in o.data.splines]
        pts = np.concatenate([np.array(p) for p in polys if p]) if polys else np.zeros((0, 3))
        if not len(pts) or not any(_in_cut(pts.min(0) - 0.1, pts.max(0) + 0.1, c) for c in CUTS):
            continue
        if any(s.type != "POLY" for s in o.data.splines):
            report["skipped"].append((o.name, "not a poly spline"))
            continue
        # the legacy runtime must agree with the blend, or a fresh export would move the rail
        if o.name in legacy_box:
            llo, lhi = (np.array(v) for v in legacy_box[o.name])
            if np.abs(llo[[0, 2]] - pts.min(0)[[0, 2]]).max() > 0.15 or np.abs(lhi[[0, 2]] - pts.max(0)[[0, 2]]).max() > 0.15:
                report["skipped"].append((o.name, "legacy runtime differs"))
                continue
        pieces = []
        for poly in polys:
            run = []
            for a, b in zip(poly, poly[1:]):
                for t0, t1 in _clip_segment(a, b):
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
        report["cut"][o.name] = round(before - after, 2)
        if o.name in fp and o.name not in legacy_box:
            o["lockdown_physics"] = "none"   # visual-only in the legacy runtime: a fresh export must not add colliders
            report["visual_only"].append(o.name)
        if not pieces:
            bpy.data.objects.remove(o)
            continue
        inv = mw.inverted()
        radius = o.data.splines[0].points[0].radius
        o.data.splines.clear()
        for p in pieces:
            s = o.data.splines.new("POLY")
            s.points.add(len(p) - 1)
            for sp, q in zip(s.points, p):
                sp.co = (*(inv @ Vector(_g2b(q))), 1.0)
                sp.radius = radius

    if template is not None:
        coll = template.users_collection[0]
        for r in NEW_RAILS:
            y = r["y"]
            pieces = {f"{r['name']}_扶手_0.53": [[(x, y + 0.53, z) for x, z in r["path"]]],
                      f"{r['name']}_扶手_1.05": [[(x, y + 1.05, z) for x, z in r["path"]]],
                      f"{r['name']}_栏杆立柱": [[(x, y, z), (x, y + 1.05, z)] for x, z in r["path"]]}
            for name, polys in pieces.items():
                cu = template.data.copy()
                cu.name = name
                cu.splines.clear()
                for p in polys:
                    s = cu.splines.new("POLY")
                    s.points.add(len(p) - 1)
                    for sp, q in zip(s.points, p):
                        sp.co = (*_g2b(q), 1.0)
                ob = bpy.data.objects.new(name, cu)
                coll.objects.link(ob)
                report["added"].append(name)
    else:
        report["skipped"].append((RAIL_TEMPLATE, "rail template missing, no edge rails added"))
    log(f"W1 paths: deleted {len(report['deleted'])}, rails cut {len(report['cut'])} "
        f"({sum(report['cut'].values()):.1f} m), posts left to the runtime pass {len(report['kept_for_runtime'])}, "
        f"new rail parts {len(report['added'])}, skipped {report['skipped']}")
    return report


# ------------------------------------------------------------------ runtime side (export_runtime.py)
def legacy_drop(colliders, fp):
    """-> (ids, boxes[N,2,3]): legacy collider ids to drop and boxes whose wholly-inside legacy
    triangles go with them (posts in junction openings, the deleted stair's posts and stringers,
    the hand-added legacy rail across the hub)."""
    by_id = {}
    for c in colliders:
        by_id.setdefault(c["id"], []).append(c)
    ids = set()
    for name, boxes in by_id.items():
        if name in LEGACY_ONLY or (deleted(name) and _runtime_only(name, fp)):
            ids.add(name)
            continue
        if not _post(name):
            continue
        lo = np.array([min(b[k] for b in boxes) for k in ("minX", "minY", "minZ")])
        hi = np.array([max(b[k] for b in boxes) for k in ("maxX", "maxY", "maxZ")])
        if any(_in_cut(lo, hi, c, centre=True) for c in CUTS):
            ids.add(name)
    out = [(np.array([b["minX"], b["minY"], b["minZ"]]) - EPS, np.array([b["maxX"], b["maxY"], b["maxZ"]]) + EPS)
           for name in sorted(ids) for b in by_id[name]]
    out += [(np.array(lo), np.array(hi)) for lo, hi in STRINGERS]
    return ids, np.array(out).reshape(-1, 2, 3)


def inside_any(tri, boxes):
    """tri [T,3,3] -> bool mask of triangles with all three corners inside one of the boxes."""
    mask = np.zeros(len(tri), bool)
    if not len(boxes) or not len(tri):
        return mask
    cand = np.flatnonzero(((tri >= boxes[:, 0].min(0)) & (tri <= boxes[:, 1].max(0))).all(2).all(1))
    if not len(cand):
        return mask
    t = tri[cand]
    lo, hi = t.min(1), t.max(1)
    hit = np.zeros(len(cand), bool)
    for a, b in boxes[((boxes[:, 0] <= lo.max(0)) & (boxes[:, 1] >= hi.min(0))).all(1)]:
        hit |= ((lo >= a) & (hi <= b)).all(1)
    mask[cand] = hit
    return mask
