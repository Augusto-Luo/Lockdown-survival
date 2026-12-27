"""Step 2b — one ground level for the play area. Runs at the end of stylize_play.py, and by itself on
the styled blend (so the whole stylize stage need not be re-run):

    Blender -b ../lockdown-source/lockdown-marathon.blend --python tools/map/ground_level.py
    ... -- --out <other.blend>     write somewhere else (scratch runs)
    ... -- --plan <folder>         change nothing, write plan.json and the height fields there

Why: the campus ground is a stack of thin slabs, each modelled at its own height: the site slab at
y 0, lawns at 0.16-0.18, roads at 0.22, paths at 0.29-0.31, plazas at 0.36-0.38, courts at 0.40-0.44,
the dark Lockdown paving at 0.41-0.45, ground-floor slabs at 0.41-0.46, machine pads at 0.54. Walking
across the play area crosses a slab edge every few metres. This step lays one sheet over them at Y0.

  plates   every flat-topped object whose top lies in the ground band (lawns, roads, paths, plazas,
           courts, slabs, the earlier MASS_地面找平 fill) is a plate; the site slab (校园用地) is one
           too. Their top faces are overlaid in plan: wherever a plate is the one you see today, the
           sheet gets that plate's outline and paint, at Y0. So the sheet is one surface with no
           layers, and the picture from above stays what it was. The plates themselves are not touched:
           legacy plates keep their legacy triangles and physics and lie buried under the sheet.
  slopes   faces that run down from a plate (the roads into the W2 terrace, the site slab into the
           sunken field) take part: the lift fades out over DROP of height, so a ramp keeps its foot.
           Whatever is deeper than DROP stays as it is, and the sheet ends where the plates end: at
           the stair wells, the bunker entrances and the west cliff (with a skirt down to the old top).
  pads     the wide plates that stand just above Y0 (the V45 machine pads at 0.54) go down to Y0 with
           everything in their group.
  edge     outside the play ring the sheet stays level for EDGE_FLAT metres and banks down to the old
           ground by EDGE_END, so nothing further out moves and there is no kerb at the ring. It also
           ends short of the fold hinge (fold.py X_W).
  objects  whatever stands on ground that rose by LIFT_MIN or more goes up with it, rigidly: props,
           lamps, fences, kerbs, trees; whatever sits on such an object goes with it. Parent groups
           move as one, merged meshes part by part. Thin paint on the ground (court lines, tactile
           tiles, the boundary hazard line, cable troughs) is draped onto the sheet whatever the rise
           and carries no physics of its own (lockdown_physics = "none": feet walk on the sheet under
           it, not over a 2 cm edge); paint that lies mostly over a gap keeps a floor and nothing else
           ("floor").
           Buildings, stairs, bridges, ramps, the underground and the hand-corrected W1 objects
           (w1_paths.py, export_runtime.py docstring) never move.
Left alone on purpose: stairs and ramps, stair wells, the bunker entrances, the west cliff terrace and
the sunken field (deeper than DROP), raised platforms and islands (tops above the band).

The sheet is a set of new objects, GL_<plate>, in 93_GROUND_统一地面 with lockdown_physics = "sheet":
its faces carry feet and nothing else (no boxes, no underside). The buried site slab is 0.46 below the
sheet, more than a step (0.425), so as it is the game would let a body walk about on it with its head
through the ground, and the nav bake would put nodes there. export_runtime.py therefore packs every
buried floor that lies a little more than a step under the sheet up to 0.40 under it
(pack_under_sheet): whoever gets under the sheet steps up onto it, and the bake sees one floor.
The objects are rebuilt from the untouched plates on every run. Lowered groups, lifted and draped
objects carry lockdown_ground (what was done), which is how a second run knows to leave them alone, and how
fold.py knows their legacy physics no longer fits. A legacy object moved as it is (a machine with its
pad, a bench) keeps its legacy physics, moved along (lockdown_physics_dy). A second run changes nothing.
"""
import json
import math
import os
import sys
import time
from collections import defaultdict

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(__file__))
from common import (LEGACY_DIR, OFFSET_X, OFFSET_Y, STYLED_BLEND, load_boundary, script_args,  # noqa: E402
                    world_matrix)
from meshdata import candidates, extract  # noqa: E402
from physics_gen import DECAL_WORDS, NO_SOLID_WORDS, RAIL_WORDS  # noqa: E402

Y0 = 0.46            # the highest ground-floor slab (B07c / B08c): nothing a building stands on goes down
PAD_MAX = 0.12       # plates up to this far above Y0 are pads and come down; higher ones are platforms
PAD_MIN_AREA = 20.0  # smaller plates above Y0 are steps and thresholds and stay
BAND_LO, BAND_HI = -0.06, Y0 + PAD_MAX   # a plate's top lies in this band
FLAT = 0.025         # faces within this of a plate's top are its flat top (cable troughs tilt by 1-2 cm)
MIN_PLATE = 3.0      # m2 of flat top
DROP = 1.2           # the lift fades out over this much height below a plate's top
EDGE_FLAT, EDGE_END = 1.0, 4.0
HINGE_X = -124.0     # fold.py X_W: the sheet ends before it, so the fold never cuts it
LIFT_MIN = 0.075     # objects go up with ground that rose this much; less (the courts and paving at 0.39-0.45,
#                      which is also where the buildings and bunker entrances stand) only buries a foot by a few cm
BURIED = 0.12        # ... and only if the rise would bury this share of their height: a bench or a shrub goes
#                      up, a lamp post, a tree or a wall keeps its place and stands a little deeper
PAINT_MIN = 0.003    # thin paint follows any rise
THIN = 0.08          # objects no taller than this, lying on the ground, are paint
ON_LEVEL = 0.75      # draped paint with this share of itself over level ground needs no floor of its own
STEP = 0.5           # height-field cell
COLL = "93_GROUND_统一地面"
PREFIX = "GL_"
PROP = "lockdown_ground"
# base terrain, top at 0: the site slab, and the boundary line along its edge (a bevelled curve, a ridge
# half a metre wide that stood 0.41 high; the sheet draws it flat)
SITE_WORDS = ("校园用地", "用地估算边界")
TREE_WORDS = ("Leaf", "Leaves", "Needles", "Bark", "Branch")
T0 = time.time()
POLY = np.array(load_boundary(), np.float64)


def log(*a):
    print(f"[ground {time.time() - T0:6.1f}s]", *a, flush=True)


# ------------------------------------------------------------------ the play ring
_AREA2 = float(np.sum(POLY[:, 0] * np.roll(POLY[:, 1], -1) - np.roll(POLY[:, 0], -1) * POLY[:, 1]))


def ring_distance(x, z, mitre=False):
    """Distance to the play polygon, negative inside. x, z arrays. mitre: outside a corner, the distance
    to the two edge lines that meet there rather than to the corner itself, so the lines at a given
    distance are the straight offsets of the edges (ring_lines) and not arcs."""
    x, z = np.asarray(x, np.float64), np.asarray(z, np.float64)
    if x.ndim != 1 or len(x) > 20000:   # any shape, in pieces: every point meets every edge below
        flat_x, flat_z = x.reshape(-1), z.reshape(-1)
        out = [ring_distance(flat_x[i:i + 20000], flat_z[i:i + 20000], mitre) for i in range(0, len(flat_x), 20000)]
        return (np.concatenate(out) if out else np.zeros(0)).reshape(x.shape)
    A, B = POLY, np.roll(POLY, -1, 0)
    d = B - A
    L = np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)
    px, pz = x[:, None] - A[None, :, 0], z[:, None] - A[None, :, 1]
    t = (px * d[None, :, 0] + pz * d[None, :, 1]) / (L * L)[None]
    tc = np.clip(t, 0.0, 1.0)
    dist = np.hypot(px - tc * d[None, :, 0], pz - tc * d[None, :, 1])
    with np.errstate(divide="ignore", invalid="ignore"):
        cross = ((A[None, :, 1] > z[:, None]) != (B[None, :, 1] > z[:, None])) \
            & (x[:, None] < d[None, :, 0] * pz / d[None, :, 1] + A[None, :, 0])
    inside = cross.sum(1) % 2 == 1
    k = dist.argmin(1)
    rows = np.arange(len(x))
    best = dist[rows, k]
    if mitre:
        sign = 1.0 if _AREA2 > 0 else -1.0
        side = (px * (d[None, :, 1] / L[None]) - pz * (d[None, :, 0] / L[None])) * sign   # out of each edge line
        tk = t[rows, k]
        other = np.where(tk < 0, (k - 1) % len(A), np.where(tk > 1, (k + 1) % len(A), k))
        m = np.maximum(side[rows, k], side[rows, other])
        best = np.where((other != k) & ~inside & (m > 0), np.minimum(best, m), best)
    return np.where(inside, -best, best)


def edge_weight(x, z):
    """1 inside the ring and for EDGE_FLAT outside it, 0 from EDGE_END on and at the fold hinge."""
    w = np.clip((EDGE_END - ring_distance(x, z, mitre=True)) / (EDGE_END - EDGE_FLAT), 0.0, 1.0)
    return w * np.clip((np.asarray(x, np.float64) - HINGE_X - 0.4) / 1.5, 0.0, 1.0)


RING_LO = POLY.min(0) - EDGE_END - 1.0
RING_HI = POLY.max(0) + EDGE_END + 1.0


def ring_lines():
    """The two offset rings as (point, outward normal, bbox) per polygon edge, for bisecting covers."""
    out = []
    sign = 1.0 if _AREA2 > 0 else -1.0
    for (x1, z1), (x2, z2) in zip(POLY, np.roll(POLY, -1, 0)):
        L = math.hypot(x2 - x1, z2 - z1)
        if L < 1e-6:
            continue
        nx, nz = (z2 - z1) / L * sign, -(x2 - x1) / L * sign   # outward
        for off in (EDGE_FLAT, EDGE_END):
            pad = EDGE_END + 0.5
            out.append(((x1 + nx * off, z1 + nz * off), (nx, nz),
                        (min(x1, x2) - pad, min(z1, z2) - pad, max(x1, x2) + pad, max(z1, z2) + pad)))
    for x in (HINGE_X + 0.4, HINGE_X + 1.9):
        out.append(((x, 0.0), (-1.0, 0.0), (-1e9, -1e9, 1e9, 1e9)))
    return out


# ------------------------------------------------------------------ scene survey
def tree_like(o):
    return o.type == "MESH" and any(s.material and any(w in s.material.name for w in TREE_WORDS)
                                    for s in o.material_slots)


class Item:
    __slots__ = ("name", "obj", "pos", "tris", "nrm", "area", "uv", "mat", "mats", "lo", "hi", "tree", "kind",
                 "top", "flat_area", "shown", "legacy", "kept", "root", "done", "raised")


def survey(dg, fp):
    items = []
    for o in candidates(bpy.context.scene):
        if o.name.startswith(PREFIX):
            continue
        d = extract(o, dg)
        if d is None:
            continue
        lo, hi = d["pos"].min(0), d["pos"].max(0)
        if hi[0] < RING_LO[0] or lo[0] > RING_HI[0] or hi[2] < RING_LO[1] or lo[2] > RING_HI[1]:
            continue
        it = Item()
        it.name, it.obj, it.pos, it.tris, it.uv, it.mat, it.mats = o.name, o, d["pos"], d["tris"], d["uv"], d["mat"], d["mats"]
        p, t = it.pos, it.tris
        n = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
        a2 = np.linalg.norm(n, axis=1)
        it.nrm, it.area = n / np.maximum(a2, 1e-12)[:, None], a2 / 2
        it.lo, it.hi, it.tree = lo, hi, tree_like(o)
        it.kind, it.top, it.flat_area, it.shown = None, None, 0.0, 0.0
        it.root = o
        while it.root.parent is not None:
            it.root = it.root.parent
        it.done = PROP in o.keys() or PROP in it.root.keys()
        it.raised = "lower" not in (o.get(PROP) or it.root.get(PROP) or "lower")   # lifted or draped earlier
        info = fp.get(o.name)
        it.legacy, it.kept = info is not None, bool(info and info["fingerprint"] == d["fingerprint"])
        items.append(it)
    return items


# never plates and never moved: the underground, stairs and ramps, bridges, the W1 hand-corrected objects
FIXED_WORDS = ("踏步", "楼梯", "梯段", "台阶", "步梯", "直跑", "坡道", "接驳", "梯井", "云梯", "连廊", "桥",
               "UpperDeck", "UPPER", "R05", "P04", "V41", "Preview_", "G11_ST")
UNDER_COLLS = ("25_V10_地下体育场", "UG_STADIUM")
PAINT_WORDS = tuple(dict.fromkeys(DECAL_WORDS + RAIL_WORDS + NO_SOLID_WORDS))   # never plates (physics_gen gives them no floor)
# never lifted: kerbs and the earlier fill end up under the sheet, which is the point; the west cliff
# entrances and the terrace stairs are built into the cliff
STAY_WORDS = FIXED_WORDS + ("路缘", "MASS_地面找平", "W13_", "HERO_")
SETS = ("MX_N2_",)   # the antenna yard (stylize_play.py step 6) stands on one repaved lawn


def under_names():
    out = set()
    for root in UNDER_COLLS:
        c = bpy.data.collections.get(root)
        stack = [c] if c else []
        while stack:
            c = stack.pop()
            out.update(o.name for o in c.objects)
            stack.extend(c.children)
    return out


def classify(items):
    """kind: 'site' (the site slab), 'plate', 'keep' (a landing or deck of a stair or bridge that lies
    in the ground band: it stays where it is, and the sheet is cut out around it instead of running
    over it, so the top landing of the terrace stairs becomes one more step), or None."""
    under = under_names()
    for it in items:
        o = it.obj
        if any(w in it.name for w in SITE_WORDS):
            it.kind, it.top = "site", 0.0   # only read, never edited: need not be a mesh
            continue
        if o.type != "MESH" or it.tree or it.raised:
            continue
        if it.name in under or any(w in it.name for w in PAINT_WORDS) or it.name.startswith(("MX_", "RCP_")):
            continue
        keep = any(w in it.name for w in FIXED_WORDS)
        if not (BAND_LO <= it.hi[1] <= (Y0 if keep else BAND_HI)):
            continue
        up = it.nrm[:, 1] > 0.55
        if not up.any():
            continue
        ty = it.pos[it.tris][:, :, 1]
        top = float(ty[up].max())
        flat = up & (ty.min(1) >= top - FLAT)
        it.flat_area = float(it.area[flat].sum())
        if it.flat_area >= MIN_PLATE and it.hi[1] <= top + 0.02:
            it.kind, it.top = ("keep" if keep else "plate"), top


def top_field(parts, grid):
    """parts: [(pos, tris, owner id)] -> (height, owner) of the highest up-facing surface per cell."""
    gx0, gz0, nx, nz = grid
    verts, tris, owner, base = [], [], [], 0
    for pos, t, oid in parts:
        t = np.asarray(t, np.int64).reshape(-1, 3)
        n = np.cross(pos[t[:, 1]] - pos[t[:, 0]], pos[t[:, 2]] - pos[t[:, 0]])
        a2 = np.linalg.norm(n, axis=1)
        t = t[(n[:, 1] > 0.55 * a2) & (a2 > 1e-10)]
        if not len(t):
            continue
        verts.append(pos)
        tris.append(t + base)
        owner.append(np.full(len(t), oid, np.int32))
        base += len(pos)
    H = np.full((nx, nz), np.nan)
    W = np.full((nx, nz), -1, np.int32)
    if not verts:
        return H, W
    bvh = BVHTree.FromPolygons(np.concatenate(verts).tolist(), np.concatenate(tris).tolist(), all_triangles=True)
    owner = np.concatenate(owner)
    down = Vector((0, -1, 0))
    for i in range(nx):
        x = gx0 + i * STEP
        for j in range(nz):
            loc, _, idx, _ = bvh.ray_cast(Vector((x, BAND_HI + 0.3, gz0 + j * STEP)), down, 8.0)
            if loc is not None:
                H[i, j] = loc[1]
                W[i, j] = owner[idx]
    return H, W


# ------------------------------------------------------------------ the sheet
def lift_of(y, top):
    """How far a vertex of a plate at height y goes up: onto Y0 on the flat top (a top that tilts by a
    centimetre or two comes out level; so does the berm on the site's edge), fading to nothing DROP
    below the top (slopes keep their foot). Plates above Y0 are not lifted."""
    if top > Y0:
        return np.zeros(len(y))
    fade = np.clip((y - (top - DROP)) / (DROP - FLAT), 0.0, 1.0)
    return np.where(y >= top - FLAT, np.maximum(Y0 - y, 0.0), (Y0 - top + FLAT) * fade)


def textured(it):
    import palette
    for n in it.mats:
        m = bpy.data.materials.get(n) if n else None
        if m is not None and palette.material_params(m, "WET").get("image") is not None:
            return True
    return False


def raw_cover(it):
    """A plate's up-facing faces down to DROP below its top, simplified, cut along the edge rings,
    with the lift each vertex takes: dict(pos (old), lift, tris, mat, uv) or None."""
    top = it.top
    tri = it.pos[it.tris]
    sel = (it.nrm[:, 1] > 0.55) & (it.area > 1e-8) & (tri[:, :, 1].max(1) > top - DROP + 1e-4) \
        & (tri[:, :, 0].max(1) >= RING_LO[0]) & (tri[:, :, 0].min(1) <= RING_HI[0]) \
        & (tri[:, :, 2].max(1) >= RING_LO[1]) & (tri[:, :, 2].min(1) <= RING_HI[1])
    sel = np.flatnonzero(sel)
    if not len(sel):
        return None
    idx = it.tris[sel]
    used, inv = np.unique(idx, return_inverse=True)
    keys = np.round(it.pos[used] * 10000).astype(np.int64)
    _, first, weld = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    P = it.pos[used][first]
    F = weld.reshape(-1)[inv.reshape(-1)].reshape(-1, 3)
    use_uv = it.uv is not None and textured(it)
    bm = bmesh.new()
    bv = [bm.verts.new(q) for q in P.tolist()]
    uvl = bm.loops.layers.uv.new("UVMap") if use_uv else None
    for row, ti in zip(F.tolist(), sel.tolist()):
        if row[0] == row[1] or row[1] == row[2] or row[0] == row[2]:
            continue
        try:
            f = bm.faces.new((bv[row[0]], bv[row[1]], bv[row[2]]))
        except ValueError:
            continue
        f.material_index = int(it.mat[ti])
        if uvl is not None:
            for k, loop in enumerate(f.loops):
                loop[uvl].uv = it.uv[ti * 3 + k]
    bm.normal_update()   # new faces carry no normal yet, and the dissolve goes by them
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(0.2), use_dissolve_boundaries=False,
                             verts=bm.verts, edges=bm.edges, delimit={"MATERIAL", "UV"} if uvl is not None else {"MATERIAL"})
    co = np.array([v.co[:] for v in bm.verts])
    if len(co) and (ring_distance(co[:, 0], co[:, 2]).max() > EDGE_FLAT - 1e-3 or co[:, 0].min() < HINGE_X + 1.9):
        for (px, pz), (nx_, nz_), (x0, z0, x1, z1) in ring_lines():
            faces = []
            for f in bm.faces:
                xs = [v.co.x for v in f.verts]
                zs = [v.co.z for v in f.verts]
                if max(xs) >= x0 and min(xs) <= x1 and max(zs) >= z0 and min(zs) <= z1:
                    side = [(v.co.x - px) * nx_ + (v.co.z - pz) * nz_ for v in f.verts]
                    if min(side) < -1e-4 and max(side) > 1e-4:
                        faces.append(f)
            if not faces:
                continue
            geom = set(faces)
            for f in faces:
                geom.update(f.edges)
                geom.update(f.verts)
            bmesh.ops.bisect_plane(bm, geom=list(geom), dist=1e-4, plane_co=(px, 0.0, pz), plane_no=(nx_, 0.0, nz_))
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method="BEAUTY", ngon_method="BEAUTY")
    bm.verts.index_update()
    if not bm.faces:
        bm.free()
        return None
    co = np.array([v.co[:] for v in bm.verts])
    lift = np.zeros(len(co)) if it.kind == "keep" else lift_of(co[:, 1], top) * edge_weight(co[:, 0], co[:, 2])
    lift[lift < 0.0005] = 0.0
    out = {"pos": co, "lift": lift,
           "tris": np.array([[v.index for v in f.verts] for f in bm.faces], np.int64),
           "mat": np.array([f.material_index for f in bm.faces], np.int32),
           "uv": np.array([[lp[uvl].uv[:] for lp in f.loops] for f in bm.faces], np.float64) if uvl is not None else None}
    bm.free()
    return out


def bary(p, a, b, c):
    """Barycentric weights of 2D points p[N,2] in triangles a, b, c [N,2] (clamped: p lies in or on them)."""
    v0, v1, v2 = b - a, c - a, p - a
    den = v0[:, 0] * v1[:, 1] - v1[:, 0] * v0[:, 1]
    den = np.where(np.abs(den) < 1e-12, 1e-12, den)
    u = (v2[:, 0] * v1[:, 1] - v1[:, 0] * v2[:, 1]) / den
    v = (v0[:, 0] * v2[:, 1] - v2[:, 0] * v0[:, 1]) / den
    raw = np.stack([1 - u - v, u, v], 1)
    w = np.clip(raw, 0.0, 1.0)
    return w / w.sum(1, keepdims=True), raw.min(1)


def build_sheet(ground):
    """Overlay every plate's cover in plan and keep, per piece, the plate seen from above today.
    Returns {index into ground: dict(pos, tris, mat, uv, n_top)} for the plates that own lifted pieces."""
    from mathutils.geometry import delaunay_2d_cdt
    raw = {}
    V, F, own, loc, base = [], [], [], [], 0
    for k, it in enumerate(ground):
        c = raw_cover(it)
        if c is None:
            continue
        raw[k] = c
        V.append(c["pos"])
        F.append(c["tris"] + base)
        own.append(np.full(len(c["tris"]), k))
        loc.append(np.arange(len(c["tris"])))
        base += len(c["pos"])
    if not V:
        return {}, 0.0
    V, F, own, loc = np.concatenate(V), np.concatenate(F), np.concatenate(own), np.concatenate(loc)
    LIFTV = np.concatenate([raw[k]["lift"] for k in sorted(raw)])
    # plan coordinates (x, -z): faces that look up run counter-clockwise, which is what the overlay keeps
    key = np.round(np.stack([V[:, 0], -V[:, 2]], 1) * 10000).astype(np.int64)
    uniq, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    P2 = uniq / 10000.0
    F2 = inv[F]
    e1, e2 = P2[F2[:, 1]] - P2[F2[:, 0]], P2[F2[:, 2]] - P2[F2[:, 0]]
    ok = np.abs(e1[:, 0] * e2[:, 1] - e2[:, 0] * e1[:, 1]) > 2e-6   # slivers would leak in the overlay
    F, F2, own, loc = F[ok], F2[ok], own[ok], loc[ok]
    ov, _, of, _, _, orig_f = delaunay_2d_cdt([Vector(q) for q in P2.tolist()], [], F2.tolist(), 1, 1e-5, True)
    OV = np.array([v[:] for v in ov], np.float64)
    OF = np.array(of, np.int64).reshape(-1, 3)
    # which plate shows on each piece: the highest one there today; ties go to the smaller (an inlay)
    order = {k: (ground[k].flat_area, ground[k].name) for k in raw}
    cen = OV[OF].mean(1)
    cand_face, cand_piece = [], []
    for i, srcs in enumerate(orig_f):
        cand_face += list(srcs)
        cand_piece += [i] * len(srcs)
    cand_face, cand_piece = np.array(cand_face, np.int64), np.array(cand_piece, np.int64)
    A, B, C = (P2[F2[cand_face, j]] for j in range(3))
    w, inside = bary(cen[cand_piece], A, B, C)
    old_y = (w * V[F[cand_face], 1]).sum(1)
    pick = np.full(len(OF), -1, np.int64)
    best = {}
    for i, y, f, m in zip(cand_piece.tolist(), old_y.tolist(), cand_face.tolist(), inside.tolist()):
        if m < -1e-4:
            continue   # the overlay named a face that does not contain this piece
        rank = (round(y, 3), -order[own[f]][0], order[own[f]][1])
        if i not in best or rank > best[i]:
            best[i], pick[i] = rank, f
    live = np.flatnonzero(pick >= 0)
    OF, pick = OF[live], pick[live]
    # heights of each piece's corners on its plate: before (old) and after (new)
    old = np.empty((len(OF), 3))
    new = np.empty((len(OF), 3))
    wts = []
    A, B, C = (P2[F2[pick, j]] for j in range(3))
    for j in range(3):
        w, _ = bary(OV[OF[:, j]], A, B, C)
        wts.append(w)
        old[:, j] = (w * V[F[pick], 1]).sum(1)
        new[:, j] = old[:, j] + (w * LIFTV[F[pick]]).sum(1)
    new[np.abs(new - Y0) < 2e-4] = Y0
    up = ((OV[OF[:, 1], 0] - OV[OF[:, 0], 0]) * (OV[OF[:, 2], 1] - OV[OF[:, 0], 1])
          - (OV[OF[:, 2], 0] - OV[OF[:, 0], 0]) * (OV[OF[:, 1], 1] - OV[OF[:, 0], 1]))
    flip = up < 0
    OF[flip] = OF[flip][:, [0, 2, 1]]
    old[flip] = old[flip][:, [0, 2, 1]]
    new[flip] = new[flip][:, [0, 2, 1]]
    wts = [wts[0], np.where(flip[:, None], wts[2], wts[1]), np.where(flip[:, None], wts[1], wts[2])]
    emit = ((new - old).max(1) > 0.0005) & (np.abs(up) > 1e-9)
    edges = defaultdict(list)
    for i, row in enumerate(OF.tolist()):
        for j in range(3):
            a, b = row[j], row[(j + 1) % 3]
            edges[(a, b) if a < b else (b, a)].append((i, j))
    out = {}

    def target(k):
        if k not in out:
            out[k] = {"vid": {}, "pos": [], "tris": [], "mat": [], "uv": [], "skirt": []}
        return out[k]

    def vert(o, v2, y):
        kk = (v2, int(round(y * 10000)))
        if kk not in o["vid"]:
            o["vid"][kk] = len(o["pos"])
            o["pos"].append((OV[v2, 0], y, -OV[v2, 1]))
        return o["vid"][kk]

    area = 0.0
    for i in np.flatnonzero(emit).tolist():
        k = int(own[pick[i]])
        o = target(k)
        row = OF[i]
        o["tris"].append([vert(o, int(row[j]), float(new[i, j])) for j in range(3)])
        m = int(raw[k]["mat"][loc[pick[i]]])
        o["mat"].append(m)
        if raw[k]["uv"] is not None:
            src = raw[k]["uv"][loc[pick[i]]]
            o["uv"].append([(wts[j][i][:, None] * src).sum(0) for j in range(3)])
        area += abs(up[i]) / 2
        # skirts: down to the neighbour's surface, or to the plate's own old top where the sheet ends
        for j in range(3):
            a, b = int(row[j]), int(row[(j + 1) % 3])
            ya, yb = float(new[i, j]), float(new[i, (j + 1) % 3])
            other = [e for e in edges[(a, b) if a < b else (b, a)] if e[0] != i]
            if other:
                n, jn = other[0]
                rn = OF[n].tolist()
                la, lb = float(new[n, rn.index(a)]), float(new[n, rn.index(b)])
            else:
                la, lb = float(old[i, j]), float(old[i, (j + 1) % 3])
            da, db = ya - la, yb - lb
            if max(da, db) < 0.001 or min(da, db) < -0.001:
                continue
            ring = [vert(o, b, yb), vert(o, a, ya)]
            if da >= 0.001:
                ring.append(vert(o, a, la))
            if db >= 0.001:
                ring.append(vert(o, b, lb))
            o["skirt"].append((ring, m))
    res = {}
    for k, o in out.items():
        n_top = len(o["tris"])
        tris, mat, uv = list(o["tris"]), list(o["mat"]), list(o["uv"])
        for ring, m in o["skirt"]:
            for t in ([ring] if len(ring) == 3 else [ring[:3], [ring[0], ring[2], ring[3]]]):
                tris.append(t)
                mat.append(m)
                if raw[k]["uv"] is not None:
                    uv.append([(o["pos"][v][0] + o["pos"][v][2], o["pos"][v][1]) for v in t])
        res[k] = {"pos": np.array(o["pos"], np.float64), "tris": np.array(tris, np.int64),
                  "mat": np.array(mat, np.int32), "n_top": n_top,
                  "uv": np.array(uv, np.float64) if raw[k]["uv"] is not None else None}
    return res, area


def cover_object(coll, it, cover, info):
    name = PREFIX + it.name
    pos = cover["pos"]
    co = np.stack([pos[:, 0] + OFFSET_X, -pos[:, 2] - OFFSET_Y, pos[:, 1]], 1)
    old = bpy.data.objects.get(name)
    if old is not None and old.type == "MESH" and len(old.data.vertices) == len(co) \
            and len(old.data.polygons) == len(cover["tris"]):
        have = np.empty(len(co) * 3, np.float32)
        old.data.vertices.foreach_get("co", have)
        same_mats = [s.material.name if s.material else None for s in old.material_slots] == list(it.mats)
        if same_mats and np.abs(have.reshape(-1, 3) - co).max() < 2e-5 \
                and np.allclose(np.array(world_matrix(old)), np.eye(4), atol=1e-7):
            return old, False
    if old is not None:
        bpy.data.objects.remove(old)
    me = bpy.data.meshes.new(name)
    me.from_pydata(co.tolist(), [], cover["tris"].tolist())
    me.polygons.foreach_set("material_index", cover["mat"])
    if cover["uv"] is not None:
        layer = me.uv_layers.new(name="UVMap")
        layer.data.foreach_set("uv", cover["uv"].reshape(-1))
    for n in it.mats:
        me.materials.append(bpy.data.materials.get(n) if n else None)
    me.update()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    ob["lockdown_physics"] = "sheet"   # export_runtime.py: floors only; buried floors are packed up under it
    ob[PROP] = json.dumps(info, ensure_ascii=False)
    return ob, True


# ------------------------------------------------------------------ what stands on the ground
def cells_of(pts, grid):
    gx0, gz0, nx, nz = grid
    ix = np.floor((pts[:, 0] - gx0) / STEP + 0.5).astype(np.int64)
    iz = np.floor((pts[:, 2] - gz0) / STEP + 0.5).astype(np.int64)
    ok = (ix >= 0) & (ix < nx) & (iz >= 0) & (iz < nz)
    return np.unique(ix[ok] * nz + iz[ok])


def footing(pos, grid, G0, D):
    """Where a thing meets the ground: (its lowest y, ground height under it, rise of that ground:
    median, low, high) or None where there is no ground under it."""
    lo = float(pos[:, 1].min())
    cells = cells_of(pos[pos[:, 1] <= lo + 0.3], grid)
    if not len(cells):
        return None
    g, d = G0.reshape(-1)[cells], D.reshape(-1)[cells]
    known = np.isfinite(g)
    if not known.any():
        return None
    g, d = g[known], d[known]
    return lo, float(np.median(g)), float(np.median(d)), float(np.percentile(d, 10)), float(np.percentile(d, 90))


def stands(lo, g):
    return g - 0.6 <= lo <= g + 0.08


def shift(o, dz):
    """Move an object up by dz (world), whatever its parent."""
    mw = world_matrix(o)
    mw.translation.z += dz
    o.matrix_basis = mw if o.parent is None else (world_matrix(o.parent) @ o.matrix_parent_inverse).inverted() @ mw


def carry_physics(it, dz):
    """A legacy object moved as it is keeps its legacy colliders, floors, ceilings and shelters, moved
    by the same amount (export_runtime.py PHYS_DY), instead of getting generated ones."""
    o = it.obj
    if it.legacy and (it.kept or o.get("lockdown_physics") == "legacy"):
        o["lockdown_physics"] = "legacy"
        o["lockdown_physics_dy"] = float(o.get("lockdown_physics_dy", 0.0)) + dz


def editable(o):
    """Vertices may be moved: an own mesh, under no modifier that would make something else of it."""
    return o.type == "MESH" and o.data.users == 1 and o.data.shape_keys is None \
        and all(m.type in ("WELD", "BEVEL", "EDGE_SPLIT", "TRIANGULATE", "WEIGHTED_NORMAL") for m in o.modifiers)


def game_of(o):
    """(bmesh of the object's mesh, its vertices in game coordinates, local vector of world up)."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    mw = world_matrix(o)
    co = np.array([(mw @ v.co)[:] for v in bm.verts], np.float64).reshape(-1, 3)
    up = mw.to_3x3().inverted() @ Vector((0.0, 0.0, 1.0))
    return bm, np.stack([co[:, 0] - OFFSET_X, co[:, 2], -(co[:, 1] + OFFSET_Y)], 1), up


def parts_of(bm):
    """Loose parts of a bmesh as lists of vertex indices."""
    bm.verts.index_update()
    seen = np.zeros(len(bm.verts), bool)
    bm.verts.ensure_lookup_table()
    out = []
    for v in bm.verts:
        if seen[v.index]:
            continue
        stack, part = [v], []
        seen[v.index] = True
        while stack:
            u = stack.pop()
            part.append(u.index)
            for e in u.link_edges:
                w = e.other_vert(u)
                if not seen[w.index]:
                    seen[w.index] = True
                    stack.append(w)
        out.append(part)
    return out


def level_share(pos, tris, grid, level_cells):
    """How much of a thing's up-facing parts lies over level ground (sampled every quarter metre)."""
    t = pos[tris]
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    t = t[n[:, 1] > 0.3 * np.maximum(np.linalg.norm(n, axis=1), 1e-12)]
    pts = [pos]
    for a, b, c in t:
        k = int(min(max(math.ceil(max(np.hypot(*(b - a)[[0, 2]]), np.hypot(*(c - a)[[0, 2]]),
                                      np.hypot(*(c - b)[[0, 2]])) / 0.25), 1), 60))
        if k == 1:
            pts.append(((a + b + c) / 3)[None])
            continue
        i, j = np.meshgrid(np.arange(k + 1), np.arange(k + 1), indexing="ij")
        m = i + j <= k
        pts.append(a + (b - a) * (i[m] / k)[:, None] + (c - a) * (j[m] / k)[:, None])
    cells = cells_of(np.concatenate(pts), grid)
    return float(level_cells.reshape(-1)[cells].mean()) if len(cells) else 0.0


def plan_objects(items, grid, G0, D, old_bvh, new_bvh, under, level_cells):
    """What to do with everything that is not ground: a list of (how, item, amount) with how
    'lift' (the object, by amount), 'group' (its parent group), 'verts' (per-vertex amounts),
    'drape' / 'drape+floor' (per-vertex amounts for thin paint: the first lies on level ground and
    needs no physics of its own, the second lies mostly over a gap and stays something to stand on)."""
    acts, loose, split = [], [], []
    c_lo, c_hi, c_d = [], [], []          # lifted things that carry what sits on them
    groups, sets = defaultdict(list), defaultdict(list)
    down = Vector((0.0, -1.0, 0.0))

    def carrier(lo, hi, d):
        c_lo.append(lo)
        c_hi.append(hi)
        c_d.append(d)

    def drape(co, dy, idx=None):
        for n in (range(len(co)) if idx is None else idx.tolist()):
            x, y, z = co[n].tolist()
            top = new_bvh.ray_cast(Vector((x, BAND_HI + 0.3, z)), down, 8.0)[0]
            was = old_bvh.ray_cast(Vector((x, y + 0.05, z)), down, 1.5)[0]
            if top is None or was is None or top[1] - was[1] < PAINT_MIN or y - was[1] > 0.12:
                continue
            dy[n] = top[1] + min(max(y - was[1], 0.002), 0.03) - y

    for it in items:
        if it.kind is not None or it.done or it.name in under or it.name.startswith(PREFIX) \
                or any(w in it.name for w in STAY_WORDS):
            continue
        o = it.obj
        size = it.hi - it.lo
        in_set = next((q for q in SETS if it.name.startswith(q)), None)
        if in_set:
            sets[in_set].append(it)
            continue
        big = max(size[0], size[2]) > 12.0 and it.root is o
        if editable(o) and big and (size[1] > THIN or any(w in it.name for w in DECAL_WORDS)):
            split.append(it)   # a merged mesh: its footing as a whole says nothing
            continue
        foot = footing(it.pos, grid, G0, D)
        if foot is None or foot[4] < PAINT_MIN:
            continue
        lo, g, d, _, _ = foot
        if not stands(lo, g):
            loose.append(it)
            continue
        thin = size[1] <= THIN
        if thin and editable(o):
            bm, co, _ = game_of(o)
            bm.free()
            dy = np.zeros(len(co))
            drape(co, dy)
            if np.abs(dy).max() >= 0.001:
                on = level_share(it.pos, it.tris, grid, level_cells) >= ON_LEVEL
                acts.append(("drape" if on else "drape+floor", it, dy))
        elif d >= (PAINT_MIN if thin else max(LIFT_MIN, BURIED * size[1])):
            if it.root is not o:
                groups[it.root.name].append((it, d))
            else:
                acts.append(("lift", it, d))
                if not it.tree:
                    carrier(it.lo, it.hi, d)
    # sets: generated yards whose ground rose as one go up as one, masts and paint included
    for q, mem in sets.items():
        ds = [f[2] for f in (footing(m.pos, grid, G0, D) for m in mem) if f is not None and stands(f[0], f[1])]
        if ds and max(ds) - min(ds) <= 0.02 and float(np.median(ds)) >= LIFT_MIN:
            for m in mem:
                acts.append(("lift", m, float(np.median(ds))))
    # parent groups: as one where the members agree, else each for itself
    members = defaultdict(list)
    for it in items:
        if it.root is not it.obj:
            members[it.root.name].append(it)
    grouped = set()
    for rname, lst in groups.items():
        ds = np.array([d for _, d in lst])
        mem = members[rname]
        lo = np.min([m.lo for m in mem], 0)
        hi = np.max([m.hi for m in mem], 0)
        fixed = any(m.kind is not None or m.name in under or any(w in m.name for w in STAY_WORDS) for m in mem)
        if not fixed and ds.max() - ds.min() <= 0.02 and max(hi[0] - lo[0], hi[2] - lo[2]) <= 30.0 \
                and float(np.median(ds)) >= BURIED * (hi[1] - lo[1]):
            acts.append(("group", lst[0][0], float(np.median(ds))))
            grouped.add(rname)
            carrier(lo, hi, float(np.median(ds)))
        else:
            for it, d in lst:
                acts.append(("lift", it, d))
                carrier(it.lo, it.hi, d)
    # merged meshes, part by part: paint is draped, a part that stands goes up by the rise under it
    pending = []
    for it in split:
        bm, co, _ = game_of(it.obj)
        parts = [np.array(q) for q in parts_of(bm)]
        bm.free()
        dy = np.zeros(len(co))
        paint = any(w in it.name for w in DECAL_WORDS)
        for part in parts:
            pc = co[part]
            lo, hi = pc.min(0), pc.max(0)
            if paint or hi[1] - lo[1] <= THIN:
                drape(co, dy, part)
                continue
            foot = footing(pc, grid, G0, D)
            if foot is None:
                continue
            if not stands(foot[0], foot[1]):
                pending.append((it, dy, part, lo, hi))
            elif foot[2] >= max(LIFT_MIN, BURIED * (hi[1] - lo[1])):
                dy[part] = foot[2]
                carrier(lo, hi, foot[2])
        acts.append(("verts", it, dy))
    # whatever sits on a lifted thing goes with it: boxes touch, and it does not reach below its carrier
    for _ in range(3):
        if not c_lo:
            break
        CL, CH, CD = np.array(c_lo), np.array(c_hi), np.array(c_d)
        n0 = len(c_lo)

        def carried(lo, hi):
            if max(hi[0] - lo[0], hi[2] - lo[2]) > 12.0:
                return None
            m = (lo <= CH + 0.03).all(1) & (hi >= CL - 0.03).all(1) & (lo[1] >= CL[:, 1] - 0.05)
            return float(CD[np.flatnonzero(m)[0]]) if m.any() else None
        rest = []
        for it in loose:
            d = None if it.root.name in grouped else carried(it.lo, it.hi)
            if d is None:
                rest.append(it)
            else:
                acts.append(("lift", it, d))
                carrier(it.lo, it.hi, d)
        loose = rest
        rest = []
        for it, dy, part, lo, hi in pending:
            d = carried(lo, hi)
            if d is None:
                rest.append((it, dy, part, lo, hi))
            else:
                dy[part] = d
                carrier(lo, hi, d)
        pending = rest
        if len(c_lo) == n0:
            break
    return [(how, it, amount) for how, it, amount in acts
            if not isinstance(amount, np.ndarray) or np.abs(amount).max() >= 0.001]


def apply_objects(acts, items):
    for kind, it, amount in acts:
        o = it.obj
        if kind in ("verts", "drape", "drape+floor"):
            bm, _, up = game_of(o)
            for v, d in zip(bm.verts, amount.tolist()):
                if d:
                    v.co += up * d
            bm.to_mesh(o.data)
            bm.free()
            o.data.update()
            o[PROP] = json.dumps({kind: round(float(np.abs(amount).max()), 4)})
            # paint that follows the sheet: feet walk on the sheet under it. Left to the generator it
            # would get an underside (a ceiling at ground level, over whatever stair it crosses) and boxes
            if kind != "verts" and o.get("lockdown_physics") != "none":
                o["lockdown_physics"] = "none" if kind == "drape" else "floor"
        elif kind == "group":
            shift(it.root, amount)
            it.root[PROP] = json.dumps({"lift": round(amount, 4)})
            for m in items:
                if m.root is it.root:
                    carry_physics(m, amount)
        else:
            shift(o, amount)
            o[PROP] = json.dumps({"lift": round(amount, 4)})
            carry_physics(it, amount)


# ------------------------------------------------------------------ run
def run(plan_dir=None, apply=True, say=log):
    scene = bpy.context.scene
    was = json.loads(scene.get(PROP, "{}"))
    if was and abs(was.get("y0", Y0) - Y0) > 1e-9:
        raise SystemExit(f"this blend was levelled to {was['y0']}; re-run stylize_play.py to level it to {Y0}")
    fp = json.loads((LEGACY_DIR / "fingerprints.json").read_text(encoding="utf-8"))
    dg = bpy.context.evaluated_depsgraph_get()
    items = survey(dg, fp)
    classify(items)
    under = under_names()
    report = {"y0": Y0, "pads": [], "covers": [], "objects": []}

    # pads: wide plates just above Y0 come down with their group
    moved_roots = {}
    for it in items:
        if it.kind == "plate" and it.top > Y0 + 0.0005 and it.flat_area >= PAD_MIN_AREA and not it.done:
            moved_roots.setdefault(it.root.name, []).append(it.top - Y0)
    for rname, drops in moved_roots.items():
        drop = float(np.median(drops))
        mem = [it for it in items if it.root.name == rname]
        for it in mem:
            it.pos = it.pos.copy()
            it.pos[:, 1] -= drop
            it.lo, it.hi = it.lo - (0, drop, 0), it.hi - (0, drop, 0)
            if it.top is not None:
                it.top -= drop
            it.done = True
        report["pads"].append({"root": rname, "down": round(drop, 4), "objects": len(mem),
                               "legacy": sum(1 for it in mem if it.kept)})
        if apply:
            root = bpy.data.objects[rname]
            shift(root, -drop)
            root[PROP] = json.dumps({"lower": round(drop, 4)})
            for it in mem:
                carry_physics(it, -drop)
    say(f"pads lowered {len(moved_roots)} groups, {sum(e['objects'] for e in report['pads'])} objects")

    ground = [it for it in items if it.kind in ("plate", "site", "keep")]
    report["kept"] = [it.name for it in ground if it.kind == "keep"]
    nx = int(math.ceil((RING_HI[0] - RING_LO[0]) / STEP)) + 1
    nz = int(math.ceil((RING_HI[1] - RING_LO[1]) / STEP)) + 1
    grid = (float(RING_LO[0]), float(RING_LO[1]), nx, nz)
    say(f"objects near the play area {len(items)}: plates {len(ground) - len(report['kept'])}, "
        f"landings and decks left as they are {len(report['kept'])}", report["kept"])
    sheet, area = build_sheet(ground)
    parts0 = [(it.pos, it.tris, k) for k, it in enumerate(ground)]
    G0, W0 = top_field(parts0, grid)
    tops = [(c["pos"], c["tris"][:c["n_top"]], -2) for c in sheet.values()]
    G1, _ = top_field(parts0 + tops, grid)
    D = np.nan_to_num(G1 - G0, nan=0.0)
    D[np.abs(D) < 0.0005] = 0.0
    say(f"sheet: {len(sheet)} objects, {sum(len(c['tris']) for c in sheet.values())} triangles, {area:.0f} m2")

    def bvh_of(parts):
        verts, tris, base = [], [], 0
        for pos, t, _ in parts:
            t = np.asarray(t, np.int64).reshape(-1, 3)
            n = np.cross(pos[t[:, 1]] - pos[t[:, 0]], pos[t[:, 2]] - pos[t[:, 0]])
            t = t[n[:, 1] > 0.55 * np.linalg.norm(n, axis=1)]
            verts.append(pos)
            tris.append(t + base)
            base += len(pos)
        return BVHTree.FromPolygons(np.concatenate(verts).tolist(), np.concatenate(tris).tolist(), all_triangles=True)
    level_cells = np.abs(np.nan_to_num(G1, nan=-99.0) - Y0) <= 0.02
    acts = plan_objects(items, grid, G0, D, bvh_of(parts0), bvh_of(parts0 + tops), under, level_cells)

    xs = grid[0] + np.arange(nx) * STEP
    zs = grid[1] + np.arange(nz) * STEP
    inside = ring_distance(*np.meshgrid(xs, zs, indexing="ij")) < 0
    band = inside & (G0 > BAND_LO) & (G0 < BAND_HI + 0.02)
    hist = defaultdict(float)
    for v in np.round(G1[band], 3):
        hist[float(v)] += STEP * STEP
    report["after"] = {f"{k:.3f}": round(v, 1) for k, v in sorted(hist.items(), key=lambda kv: -kv[1])[:12]}
    say("ground band after:", report["after"])

    coll = bpy.data.collections.get(COLL)
    if apply and coll is None:
        coll = bpy.data.collections.new(COLL)
        scene.collection.children.link(coll)
    made = 0
    keep = set()
    for k, c in sorted(sheet.items(), key=lambda kv: ground[kv[0]].name):
        it = ground[k]
        tri = c["pos"][c["tris"][:c["n_top"]]]
        a = float(np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1).sum() / 2)
        info = {"cover": it.name, "from": round(it.top, 4), "to": Y0}
        report["covers"].append({"name": it.name, "top": round(it.top, 4), "area": round(a, 1),
                                 "triangles": int(len(c["tris"])), "legacy": it.kept})
        if apply:
            ob, new = cover_object(coll, it, c, info)
            keep.add(ob.name)
            made += new
    stale = [o for o in (coll.objects if coll else []) if o.name not in keep] if apply else []
    for o in stale:
        bpy.data.objects.remove(o)
    for kind, it, amount in acts:
        report["objects"].append({"name": it.name, "how": kind, "root": it.root.name if kind == "group" else None,
                                  "by": round(float(np.abs(amount).max()), 4) if isinstance(amount, np.ndarray) else round(amount, 4),
                                  "legacy": it.kept, "tree": it.tree})
    if apply:
        apply_objects(acts, items)
        scene[PROP] = json.dumps({"y0": Y0})
        bpy.context.view_layer.update()
    kinds = defaultdict(int)
    for e in report["objects"]:
        kinds[e["how"]] += 1
    report["changed"] = {"covers": made, "stale": len(stale), "pads": len(moved_roots), **kinds}
    say(f"covers rebuilt {made} of {len(sheet)}, stale removed {len(stale)}; objects {dict(kinds)}")
    if plan_dir:
        os.makedirs(plan_dir, exist_ok=True)
        np.save(os.path.join(plan_dir, "G0.npy"), G0)
        np.save(os.path.join(plan_dir, "G1.npy"), G1)
        report["grid"] = list(grid) + [STEP]
        with open(os.path.join(plan_dir, "plan.json"), "w", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=1)
        say("plan written to", plan_dir)
    return report


if __name__ == "__main__":
    args = script_args()
    plan = args[args.index("--plan") + 1] if "--plan" in args else None
    out = args[args.index("--out") + 1] if "--out" in args else None
    rep = run(plan_dir=plan or (os.path.dirname(out) if out else None), apply=plan is None)
    if plan is None:
        bpy.ops.wm.save_as_mainfile(filepath=out or str(STYLED_BLEND), compress=True)
        log("saved", out or STYLED_BLEND)

