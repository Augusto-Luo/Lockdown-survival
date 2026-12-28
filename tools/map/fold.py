"""Inception fold: the decorative campus west and north of the lockdown area is folded 90° up
so the city stands as two walls around the play area.

Run inside Blender on the stylized blend:
    Blender -b ../lockdown-source/lockdown-marathon.blend --python tools/map/fold.py

Writes ../lockdown-source/lockdown-fold.blend; the stylized blend is left untouched.
    ... -- --out <other.blend>     write somewhere else (scratch runs)

Fold geometry, in game coordinates (x east, y up, z south):
    west hinge  x = X_W  for z >= Z_N  -> everything at x < X_W stands up as the W wall
    north hinge z = Z_N  for x >= X_W  -> everything at z < Z_N stands up as the N wall
    the NW quadrant (x < X_W, z < Z_N) would land behind both walls and is dropped.
The rotation keeps the ground line at the hinge fixed and turns "up" toward the play area, so
buildings on the walls point inward like the folded streets in the film. East and south stay flat.

Rules
  * whole objects (and parent groups up to 120 m across) turn by their group centre's region;
  * low ground (roads, lawns, track, curbs, the base slab) that crosses a hinge is cut on the
    hinge: the outer part is a new folded copy, the flat part stays. Originals touching the play
    area stay intact (their outer part lies hidden behind the wall), so their physics is untouched;
  * boolean users whose cutters would end up on the other side are baked first;
  * every folded object is decoration only (lockdown_physics = "none", lockdown_fold = region).
"""
import json
import os
import re
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(__file__))
from common import (LEGACY_DIR, OFFSET_X, OFFSET_Y, SOURCE_DIR, load_boundary, point_in_polygon,  # noqa: E402
                    script_args, world_matrix)
from meshdata import candidates  # noqa: E402

FOLD_BLEND = SOURCE_DIR / "lockdown-fold.blend"
X_W, Z_N = -124.0, -200.0
GROUP_SPAN = 120.0       # parent groups wider than this are split up per object
LOW_TOP, LOW_BOTTOM = 2.6, -6.5   # "ground-like" for cutting at the hinge
SLIVER = 0.3             # ignore bboxes reaching less than this across a hinge
CLEARANCE = 22.0         # folded geometry may hang over the play area only above this height
TREE_WORDS = ("Leaf", "Leaves", "Needles", "Bark", "Branch")
# the presentation apron under the whole site reaches far past the campus outline: folded, it stood
# up as blank 460 m panels that read as a cut in the sky. It stays flat (under the slab, unseen).
STAY_FLAT = ("展示地面",)
T0 = time.time()
POLY = load_boundary()
FP = set(json.loads((LEGACY_DIR / "fingerprints.json").read_text(encoding="utf-8")))   # legacy-runtime objects
REPORT = {"hinge": {"x": X_W, "z": Z_N}, "rotated": {"W": 0, "N": 0}, "dropped": 0, "cut": [], "baked": [],
          "intrusions": [], "addedTriangles": 0, "droppedTriangles": 0}


def log(*a):
    print(f"[fold {time.time() - T0:6.1f}s]", *a, flush=True)


G2B = Matrix(((1, 0, 0, OFFSET_X), (0, 0, -1, -OFFSET_Y), (0, 1, 0, 0), (0, 0, 0, 1)))
B2G = G2B.inverted()
R_GAME = {
    "W": Matrix(((0, 1, 0, X_W), (-1, 0, 0, X_W), (0, 0, 1, 0), (0, 0, 0, 1))),   # x'=X_W+y, y'=X_W-x
    "N": Matrix(((1, 0, 0, 0), (0, 0, -1, Z_N), (0, 1, 0, Z_N), (0, 0, 0, 1))),   # y'=Z_N-z, z'=Z_N+y
}
R_BL = {k: G2B @ m @ B2G for k, m in R_GAME.items()}
BX_W = X_W + OFFSET_X          # hinge planes in Blender coordinates
BY_N = -Z_N - OFFSET_Y
CORNER = 6.0   # each folded ground piece runs this far past the corner, behind the other wall
# The fold pivots at grade, so ground sunk by h meets its folded half h short of the hinge on both
# legs (the W2 track field sits at -2.7 m). Flat and folded pieces both run SEAM past the hinge: the
# flat overrun hides behind the wall face, the folded overrun goes under grade, and pits up to SEAM
# deep close at their inner corner.
SEAM = 4.0
# (plane point, normal pointing at the side to drop)
KEEP = {
    "W": [((BX_W + SEAM, 0, 0), (1, 0, 0)), ((0, BY_N + CORNER, 0), (0, 1, 0))],
    "N": [((0, BY_N - SEAM, 0), (0, -1, 0)), ((BX_W - CORNER, 0, 0), (-1, 0, 0))],
    None: [((BX_W - SEAM, 0, 0), (-1, 0, 0)), ((0, BY_N + SEAM, 0), (0, 1, 0))],
}


def region(x, z):
    if x < X_W:
        return "NW" if z < Z_N else "W"
    return "N" if z < Z_N else None


def regions_hit(lo, hi):
    xs = {x < X_W for x in (lo[0] + SLIVER, hi[0] - SLIVER)} if hi[0] - lo[0] > 2 * SLIVER else {lo[0] < X_W}
    zs = {z < Z_N for z in (lo[2] + SLIVER, hi[2] - SLIVER)} if hi[2] - lo[2] > 2 * SLIVER else {lo[2] < Z_N}
    return {region(X_W - 1 if a else X_W + 1, Z_N - 1 if b else Z_N + 1) for a in xs for b in zs}


def game_bounds(o, dg, mw=None):
    mw = mw or world_matrix(o)
    pts = [B2G @ (mw @ Vector(c)) for c in o.evaluated_get(dg).bound_box]
    return [min(p[i] for p in pts) for i in range(3)], [max(p[i] for p in pts) for i in range(3)]


def touches_play(lo, hi):
    n = 8
    return any(point_in_polygon(lo[0] + (hi[0] - lo[0]) * i / n, lo[2] + (hi[2] - lo[2]) * j / n, POLY)
               for i in range(n + 1) for j in range(n + 1))


def tree_like(o):
    return o.type == "MESH" and any(s.material and any(w in s.material.name for w in TREE_WORDS)
                                    for s in o.material_slots)


CODE = re.compile(r"^([A-Z]{1,3}\d{1,3})[a-z]?_")   # B02 and its wing B02b fold together


def root(o):
    while o.parent is not None:
        o = o.parent
    return o


def tris(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)


def bake(o, dg):
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    o.modifiers.clear()
    o.data = me


def world_mesh(o, dg):
    """Evaluated mesh of o in Blender world space, material slots resolved onto the mesh."""
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    me.transform(world_matrix(o))
    if world_matrix(o).determinant() < 0:
        me.flip_normals()
    me.materials.clear()
    for s in o.material_slots:
        me.materials.append(s.material)
    return me


def outer_mesh(o, dg, bottom):
    """World mesh for the folded copies: booleans that punch clean through the object (stairwells,
    entrance digs) are left out, or the wall would show daylight where the flat ground used to be."""
    through = []
    for m in o.modifiers:
        if m.type == "BOOLEAN" and m.show_viewport and m.operand_type == "OBJECT" and m.object is not None:
            if game_bounds(m.object, dg)[0][1] <= bottom + 0.05:
                through.append(m)
    if not through:
        return world_mesh(o, dg), []
    for m in through:
        m.show_viewport = False
    dg2 = bpy.context.evaluated_depsgraph_get()
    dg2.update()
    me = world_mesh(o, dg2)
    for m in through:
        m.show_viewport = True
    bpy.context.evaluated_depsgraph_get().update()
    return me, [m.name for m in through]


def clip(me, reg):
    """Copy of world-space mesh `me` cut to one fold region; None when nothing is left."""
    bm = bmesh.new()
    bm.from_mesh(me)
    for co, no in KEEP[reg]:
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-4, plane_co=co, plane_no=no, clear_outer=True)
    if not bm.faces:
        bm.free()
        return None
    out = me.copy()
    bm.to_mesh(out)
    bm.free()
    return out


def place(name, me, src, reg):
    ob = bpy.data.objects.new(name, me)
    for c in src.users_collection:
        c.objects.link(ob)
    for k in src.keys():
        if k.startswith("lockdown_") or k.startswith("cycles"):
            continue
        try:
            ob[k] = src[k]
        except TypeError:
            pass
    if reg:
        me.transform(R_BL[reg])
        ob["lockdown_physics"] = "none"
        ob["lockdown_fold"] = reg
    return ob


def run():
    """All bookkeeping is by object name: objects are removed along the way."""
    scene = bpy.context.scene
    OB = bpy.data.objects
    dg = bpy.context.evaluated_depsgraph_get()
    objs = [o.name for o in candidates(scene)]
    log(f"renderable objects {len(objs)}")

    users = {}
    for o in scene.objects:
        for m in o.modifiers:
            if m.type != "BOOLEAN":
                continue
            ops = [m.object] if m.operand_type == "OBJECT" else list(m.collection.all_objects) if m.collection else []
            for c in ops:
                if c is not None:
                    users.setdefault(c.name, set()).add(o.name)

    bounds = {n: game_bounds(OB[n], dg) for n in objs}
    mold = {o.name: world_matrix(o) for o in scene.objects}
    parent = {o.name: o.parent.name if o.parent else None for o in scene.objects}
    # units: parent trees. Units of one building code (B01_, P01_ ...) that touch in plan form
    # a cluster; a cluster up to GROUP_SPAN across folds as one piece by its centre.
    tree = {n: root(OB[n]).name for n in mold}
    units = {}
    for n in objs:
        if n not in users:
            units.setdefault(tree[n], []).append(n)
    ubox = {u: (np.min([bounds[n][0] for n in ms], 0), np.max([bounds[n][1] for n in ms], 0)) for u, ms in units.items()}
    family = {}
    for u in units:
        m = CODE.match(u)
        family.setdefault(m.group(1) if m else u, []).append(u)
    roots, members, group_reg = {}, {}, {}
    for fam, us in family.items():
        lo = np.array([ubox[u][0] for u in us]) - 0.5
        hi = np.array([ubox[u][1] for u in us]) + 0.5
        parent_of = list(range(len(us)))

        def find(i):
            while parent_of[i] != i:
                parent_of[i] = parent_of[parent_of[i]]
                i = parent_of[i]
            return i
        for i in range(len(us)):
            hit = np.nonzero((lo[:, 0] <= hi[i, 0]) & (hi[:, 0] >= lo[i, 0]) & (lo[:, 2] <= hi[i, 2]) & (hi[:, 2] >= lo[i, 2]))[0]
            for j in hit:
                a, b = find(i), find(int(j))
                if a != b:
                    parent_of[a] = b
        for i, u in enumerate(us):
            key = f"{fam}#{find(i)}"
            for n in units[u]:
                roots[n] = key
            members.setdefault(key, []).extend(units[u])
    for key, ms in members.items():
        lo = np.min([bounds[n][0] for n in ms], 0)
        hi = np.max([bounds[n][1] for n in ms], 0)
        if max(hi[0] - lo[0], hi[2] - lo[2]) <= GROUP_SPAN:
            group_reg[key] = region((lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2)
            if len(regions_hit(lo, hi)) > 1 and len(ms) > 1:
                log("  straddling group", key, len(ms), "->", group_reg[key], lo.round().tolist(), hi.round().tolist())
        elif len(regions_hit(lo, hi)) > 1 and len(ms) > 1 and hi[1] > LOW_TOP:
            log("  loose group", key, len(ms), lo.round().tolist(), hi.round().tolist())
    for n in mold:   # empties and hidden children follow their tree's cluster
        if n not in roots:
            t = tree[n]
            roots[n] = roots[units[t][0]] if t in units else t

    R, cut = {}, []
    for n in objs:
        if n in users:
            continue
        if any(w in n for w in STAY_FLAT):
            R[n] = None
            continue
        o = OB[n]
        lo, hi = bounds[n]
        hit = regions_hit(lo, hi)
        solo = roots[n] not in group_reg or len(members[roots[n]]) == 1
        if len(hit) > 1 and hi[1] <= LOW_TOP and lo[1] >= LOW_BOTTOM and solo and not o.children \
                and not tree_like(o):
            cut.append(n)
            continue
        R[n] = group_reg[roots[n]] if roots[n] in group_reg else region((lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2)
    cut_set = set(cut)
    # parents, hidden children and empties of tight groups go with their group
    for n in mold:
        reg = group_reg.get(roots[n], "loose")
        if reg != "loose" and n not in R and n not in users and n not in cut_set \
                and not any(w in n for w in STAY_FLAT):
            R[n] = reg
    # cutters follow their users when they all agree; users that disagree are baked
    for c, us in users.items():
        regs = {R.get(u) for u in us if u not in cut_set}
        R[c] = regs.pop() if len(regs) == 1 else None
    for c, us in users.items():
        for u in us:
            if u in cut_set or u in REPORT["baked"] or R.get(u) == R.get(c) or R.get(u) not in ("W", "N"):
                continue
            if OB[u].type == "MESH":
                bake(OB[u], dg)
                REPORT["baked"].append(u)
    if REPORT["baked"]:
        dg = bpy.context.evaluated_depsgraph_get()
        log(f"baked {len(REPORT['baked'])} boolean users whose cutters stay behind")

    # ---- cut ground across the hinges
    for n in cut:
        o = OB[n]
        lo, hi = bounds[n]
        hit = regions_hit(lo, hi)
        me = world_mesh(o, dg)
        # only the site slab has nothing under it once folded; thin ground keeps its cut-outs
        outer, skipped = outer_mesh(o, dg, lo[1]) if hit - {None} and "校园用地" in n else (me, [])
        made = []
        for reg in ("W", "N"):
            if reg not in hit:
                continue
            piece = clip(outer, reg)
            if piece is None:
                continue
            place(f"{n}·折{reg}", piece, o, reg)
            REPORT["addedTriangles"] += tris(piece)
            made.append(reg)
        # the original keeps only its flat side, so nothing of it lies on behind the walls. Ground the
        # legacy runtime already carried keeps that legacy physics (lockdown_physics = "legacy"), so
        # feet, colliders and floor sources inside the play area stay exactly as on the main map.
        touching = touches_play(lo, hi)
        # (not what ground_level.py lifted or draped: its legacy physics lies where it used to be)
        legacy = touching and (n in FP or o.get("lockdown_physics") == "legacy") and "lockdown_ground" not in o.keys()
        flat = clip(me, None) if None in hit else None
        REPORT["droppedTriangles"] += tris(me) - (tris(flat) if flat else 0)
        props = {k: o[k] for k in o.keys()}
        colls = list(o.users_collection)
        proxy = None
        if touching and not legacy and flat is not None:
            # generated physics filters colliders by the centre of each loose part, so trimming would
            # move them; the untrimmed original stays as a hidden physics source for the exporter
            o.name = f"{n}·物理源"
            o.hide_render = True
            proxy = o.name
        else:
            OB.remove(o)
        if flat is not None:
            ob = OB.new(n, flat)
            for k, v in props.items():
                try:
                    ob[k] = v
                except TypeError:
                    pass
            for c in colls:
                c.objects.link(ob)
            if legacy:
                ob["lockdown_physics"] = "legacy"
            if proxy:
                ob["lockdown_physics_source"] = proxy
            # the exporter decides play / touches from the evaluated mesh bbox; keep the untrimmed one
            # (from the mesh itself: a curve's bound_box overshoots) so its classification is unchanged
            co = np.empty(len(me.vertices) * 3)
            me.vertices.foreach_get("co", co)
            co = co.reshape(-1, 3)
            gx, gz = co[:, 0] - OFFSET_X, -(co[:, 1] + OFFSET_Y)
            ob["lockdown_play_ref"] = [float(gx.min()), float(gz.min()), float(gx.max()), float(gz.max())]
        action = ("trimmed, legacy physics" if legacy else "trimmed, physics from original" if proxy else "split") \
            if flat is not None else "moved"
        bpy.data.meshes.remove(me)
        if outer is not me:
            bpy.data.meshes.remove(outer)
        REPORT["cut"].append({"name": n, "into": made, "original": action, "noThroughCuts": skipped})
    log(f"cut {len(cut)} ground objects across the hinges")

    # ---- turn whole objects (Blender world: M' = G2B R B2G M), compensating children that stay
    def rot(name):
        r = R.get(name) if name else None
        return r if r in ("W", "N") else None

    moved = []
    for o in list(scene.objects):
        n = o.name
        if n not in mold or n in cut_set:
            continue
        ro, rp = rot(n), rot(parent[n])
        if ro != rp:
            new = R_BL[ro] @ mold[n] if ro else mold[n]
            if parent[n]:
                pn = parent[n]
                pnew = R_BL[rp] @ mold[pn] if rp else mold[pn]
                o.matrix_basis = (pnew @ o.matrix_parent_inverse).inverted() @ new
            else:
                o.matrix_basis = new
        if ro:
            moved.append(o)
    for o in moved:
        o["lockdown_physics"] = "none"
        o["lockdown_fold"] = R[o.name]
        if o.type != "EMPTY":
            REPORT["rotated"][R[o.name]] += 1

    # ---- drop the NW quadrant (hidden behind both walls)
    for n, reg in list(R.items()):
        if reg != "NW" or n not in OB:
            continue
        o = OB[n]
        if o.type == "MESH" and n in bounds:
            REPORT["droppedTriangles"] += tris(o.data)
        if o.children:
            o.hide_render = True
            o.hide_set(True)
        else:
            OB.remove(o)
        REPORT["dropped"] += 1
    log(f"rotated W {REPORT['rotated']['W']}, N {REPORT['rotated']['N']}, dropped NW {REPORT['dropped']}")

    # ---- nothing folded may hang into the play area below the clearance height
    dg = bpy.context.evaluated_depsgraph_get()
    for o in list(scene.objects):
        if o.get("lockdown_fold") not in ("W", "N") or o.type not in ("MESH", "CURVE", "FONT") or o.hide_render:
            continue
        lo, hi = game_bounds(o, dg)
        if lo[1] < CLEARANCE and touches_play(lo, hi):
            REPORT["intrusions"].append({"name": o.name, "min": [round(v, 1) for v in lo],
                                         "max": [round(v, 1) for v in hi]})
            if not o.children:
                OB.remove(o)
            else:
                o.hide_render = True
    log(f"intrusions removed: {len(REPORT['intrusions'])}", [i["name"] for i in REPORT["intrusions"]][:12])
    tops = sorted(((game_bounds(o, dg)[1][1], o.name, o.get("lockdown_fold")) for o in scene.objects
                   if o.get("lockdown_fold") in ("W", "N") and o.type in ("MESH", "CURVE", "FONT") and not o.hide_render),
                  reverse=True)
    REPORT["wallTop"] = {r: round(max([t for t, _, f in tops if f == r] or [0]), 1) for r in ("W", "N")}
    log("tallest folded pieces", [(round(t), n[:28], f) for t, n, f in tops[:8]])

    REPORT["cutSummary"] = {k: sum(1 for c in REPORT["cut"] if c["original"] == k)
                            for k in ("trimmed, legacy physics", "trimmed, physics from original", "split", "moved")}
    scene["lockdown_fold"] = json.dumps(REPORT, ensure_ascii=False)
    log("report", json.dumps({k: v for k, v in REPORT.items() if k not in ("cut", "baked", "intrusions")},
                             ensure_ascii=False))
    log("cut objects", [(c["name"][:24], c["into"], c["original"], c["noThroughCuts"][:3]) for c in REPORT["cut"]][:80])
    # flat objects that still reach well behind a wall (hidden, but worth knowing about)
    behind = []
    for o in scene.objects:
        if o.type not in ("MESH", "CURVE", "FONT") or o.hide_render or o.get("lockdown_fold"):
            continue
        lo, hi = game_bounds(o, dg)
        reach = max(X_W - lo[0] if lo[2] >= Z_N - CORNER else 0, Z_N - lo[2] if lo[0] >= X_W - CORNER else 0)
        if reach > SEAM + 2:
            behind.append((round(reach), o.name[:28]))
    log(f"flat objects reaching > {SEAM + 2:.0f} m behind a wall: {len(behind)}", sorted(behind, reverse=True)[:16])


if __name__ == "__main__":
    run()
    import fold_works
    fold_works.run()     # the walls' own look: what was folded up is hidden and drawn again at about a hundredth of the triangles
    _args = script_args()
    _out = _args[_args.index("--out") + 1] if "--out" in _args else str(FOLD_BLEND)
    bpy.ops.wm.save_as_mainfile(filepath=_out, compress=False)
    log("saved", _out)
