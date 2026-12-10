"""Step 2a — massing for the play area. Imported by stylize_play.py; runs inside Blender before
any dressing, so the facade and roof passes read the new shapes.

  cuts     exact-boolean differences in each block's own rotated frame: monopitch slopes,
           sawtooth roofs, stepped setbacks, top-edge chamfers and curtain-wall recesses.
           Cut faces take the cutter's material: dark metal on new roof planes, bone panels on
           exposed walls, black soffits, a lit back panel inside curtain-wall recesses.
  glazing  mullion grids, spandrel bands and glass set into the recesses.
  bridges  a closed glazed skybridge and an open truss bridge between blocks.
  parking  E3 (PK14) restyle: lighter rails with kick plates, hazard column sleeves, painted
           slab edges, ceiling light bars, level numerals, a fin screen and roof plant.
  ground   pits and slivers where the bare campus slab (y 0) shows between 0.2-0.4 m paving
           are filled flush (S1/W2 sunken courts and the stair wells are left alone).
  hidden   strip_hidden() (called at the end of stylize) deletes faces buried inside other
           closed solids.
Unreachable upper volumes carry lockdown_collide_max (the exporter drops collider boxes above
it); purely decorative sky parts carry lockdown_physics="none". Bullets and line of sight use
the full triangle set, so neither changes what blocks a shot.
"""
import json
import math
import time
from collections import defaultdict, deque

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from common import LEGACY_DIR, OFFSET_X, OFFSET_Y, REPO, load_boundary, point_in_polygon
from meshdata import candidates, extract
import style_kit as K

T0 = time.time()
POLY = load_boundary()
MASS_COLL = "91_MASSING_体量"
CUT_COLL = "98_MASSING_布尔辅助"
COLLIDE_MAX = 14.0          # nothing walks above ~12 m (nav samples up to 12)
TREE_WORDS = ("Leaf", "Leaves", "Needles", "Bark", "Branch")
PROTECT = ("云梯", "穹顶", "球冠", "天文", "校园用地", "UG0", "H10_", "TR19", "PN20", "VG21")
DECOR = ("编号", "贴花", "标识", "文字", "铭牌", "灯带", "灯光", "灯罩", "Text")
REPORT = {"cut": [], "deleted": [], "trimmed": [], "bridges": [], "curtainWalls": [], "ground": [],
          "parking": {}, "hidden": {}}


def log(*a):
    print(f"[massing {time.time() - T0:6.1f}s]", *a, flush=True)


def g2b(p):
    return Vector((p[0] + OFFSET_X, -p[2] - OFFSET_Y, p[1]))


def b2g_dir(n):
    return np.array([n.x, n.z, -n.y])


def coll(name, hidden=False):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(c)
    for o in list(c.objects):
        bpy.data.objects.remove(o)
    c.hide_render = hidden
    return c


def tree_like(o):
    return o.type == "MESH" and any(s.material and any(w in s.material.name for w in TREE_WORDS)
                                    for s in o.material_slots)


# ------------------------------------------------------------------ materials
def materials():
    return {
        "slope": K.material("MX_斜屋面_深色金属", "#1c1e21", 0.38, 0.55),
        "terrace": K.material("MX_退台地面", "graphite", 0.7, 0.05),
        "wall": K.material("MX_切口白墙", "white", 0.5),
        "soffit": K.material("MX_黑色结构", "black", 0.55, 0.2),
        "back": K.material("MX_幕墙内衬_发光", "#0f2a33", 0.3, 0.1, emit="#6fd6e8", strength=0.9),
        "clerestory": K.material("MX_天窗_发光玻璃", "#1b2b31", 0.12, 0.5, emit="#bfefff", strength=1.6),
        "glass": K.material("MX_幕墙玻璃", "glass", 0.08, 0.6),
        "mullion": K.material("MX_黑色结构", "black", 0.55, 0.2),
        "acid": K.material("MX_酸性涂装", "acid", 0.42),
        "white": K.material("MX_白色面板", "white", 0.5),
        "graphite": K.material("MX_石墨模块", "graphite", 0.6, 0.1),
        "magenta": K.material("MX_品红设备", "magenta", 0.42),
        "teal": K.material("MX_青绿管线", "teal", 0.4, 0.1),
        "steel": K.material("MX_拉丝钢", "steel", 0.38, 0.75),
        "hazard": K.material("MX_警示斜纹", "white", 0.55, image=K.stripe_texture("MX_hazard_acid", "black", "acid")),
        "hazard_w": K.material("MX_黑白斜纹", "white", 0.55,
                               image=K.stripe_texture("MX_hazard_white", "black", "white")),
        "light_white": K.material("MX_灯带_白", "white", 0.4, emit="white", strength=6.0),
        "light_acid": K.material("MX_灯带_酸绿", "acid", 0.4, emit="acid", strength=7.0),
        "light_teal": K.material("MX_灯带_青", "teal", 0.4, emit="teal", strength=7.0),
    }


# ------------------------------------------------------------------ block frames
class Frame:
    """Minimum-area rectangle of a block body in game XZ. s runs along the long axis L (pointing
    east or south), r along R = L turned 90 deg; (s, r) = (0, 0) is the rectangle centre."""

    def __init__(self, name, dg=None, pos=None):
        p = pos if pos is not None else extract(bpy.data.objects[name], dg, want_uv=False)["pos"]
        xz = p[:, [0, 2]]
        best = None
        for a in np.arange(0.0, 90.0, 0.25):
            t = math.radians(a)
            u = np.array([math.cos(t), math.sin(t)])
            v = np.array([-u[1], u[0]])
            s, r = xz @ u, xz @ v
            area = (s.max() - s.min()) * (r.max() - r.min())
            if best is None or area < best[0]:
                best = (area, u, v, s.min(), s.max(), r.min(), r.max())
        _, u, v, s0, s1, r0, r1 = best
        self.c = u * (s0 + s1) / 2 + v * (r0 + r1) / 2
        A, B = (s1 - s0) / 2, (r1 - r0) / 2
        L, self.HL, self.HS = (u, A, B) if A >= B else (v, B, A)
        if (abs(L[0]) >= abs(L[1]) and L[0] < 0) or (abs(L[0]) < abs(L[1]) and L[1] < 0):
            L = -L
        self.L, self.R = L, np.array([-L[1], L[0]])
        self.y0, self.y1 = float(p[:, 1].min()), float(p[:, 1].max())
        self.name = name
        self.yaw = math.atan2(-L[1], L[0])  # K.Mesh.box yaw that runs local x along L

    def p(self, s, r, y):
        q = self.c + s * self.L + r * self.R
        return np.array([q[0], y, q[1]])

    def toward(self, dx, dz):
        """(axis, sign, half) of the frame axis closest to world direction (dx, dz)."""
        a, b = self.L @ (dx, dz), self.R @ (dx, dz)
        if abs(a) >= abs(b):
            return "s", (1 if a > 0 else -1), self.HL
        return "r", (1 if b > 0 else -1), self.HS

    def at(self, axis, t, o, y):
        return self.p(t, o, y) if axis == "s" else self.p(o, t, y)

    def n(self, side):
        """Outward horizontal normal (game xz) of side 's+', 's-', 'r+', 'r-'."""
        v = self.L if side[0] == "s" else self.R
        return v if side[1] == "+" else -v

    def __repr__(self):
        return (f"{self.name}: c=({self.c[0]:.1f},{self.c[1]:.1f}) L=({self.L[0]:.2f},{self.L[1]:.2f}) "
                f"HL={self.HL:.1f} HS={self.HS:.1f} y={self.y0:.1f}-{self.y1:.1f}")


# ------------------------------------------------------------------ cutters
class Cutters:
    def __init__(self, mats):
        self.coll = coll(CUT_COLL)
        self.items = []
        self.mats = mats

    def hull(self, name, pts, mats, facade_n=None):
        """Convex cutter from game-space points; faces get roof / wall / soffit / back slots."""
        bm = bmesh.new()
        for q in pts:
            bm.verts.new(g2b(q))
        res = bmesh.ops.convex_hull(bm, input=list(bm.verts))
        junk = [g for g in res["geom_interior"] + res["geom_unused"] if isinstance(g, bmesh.types.BMVert)]
        if junk:
            bmesh.ops.delete(bm, geom=junk, context="VERTS")
        bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(0.5), verts=list(bm.verts), edges=list(bm.edges))
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        slots = ["roof", "wall", "soffit", "back"]
        planes = []
        uv = bm.loops.layers.uv.new("UVMap")
        for f in bm.faces:
            ng = b2g_dir(f.normal)
            if ng[1] < -0.3:
                k = "roof"
            elif ng[1] > 0.3:
                k = "soffit"
            elif facade_n is not None and ng[0] * facade_n[0] + ng[2] * facade_n[1] < -0.7:
                k = "back"
            else:
                k = "wall"
            f.material_index = slots.index(k)
            v0 = f.verts[0].co
            pg = np.array([v0.x - OFFSET_X, v0.z, -v0.y - OFFSET_Y])
            planes.append((ng, float(ng @ pg)))
            ax = int(np.argmax(np.abs([f.normal.x, f.normal.y, f.normal.z])))
            for loop in f.loops:
                c = loop.vert.co
                loop[uv].uv = {0: (c.y, c.z), 1: (c.x, c.z), 2: (c.x, c.y)}[ax]
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        for k in slots:
            me.materials.append(mats.get(k) or mats["wall"])
        ob = bpy.data.objects.new(name, me)
        self.coll.objects.link(ob)
        P = np.asarray(pts)
        self.items.append({"obj": ob, "planes": planes, "lo": P.min(0) - 0.01, "hi": P.max(0) + 0.01,
                           "name": name, "tag": name})
        return self.items[-1]

    # --- operations in a block frame -----------------------------------------------------
    def slope(self, fr, tag, axis, a, b, span=None, ext=None, mats=None):
        """Remove everything above the line through a=(t, y) and b=(t, y) along axis 's'/'r',
        for t in ext (default a.t .. b.t + 4 m past b), across span on the other axis."""
        (ta, ya), (tb, yb) = a, b
        line = lambda t: ya + (yb - ya) * (t - ta) / (tb - ta)  # noqa: E731
        t0, t1 = ext if ext else (ta, tb + 4.0 * np.sign(tb - ta))
        other = fr.HS if axis == "s" else fr.HL
        o0, o1 = span if span else (-other - 3.0, other + 3.0)
        ytop = max(fr.y1 + 8.0, line(t0) + 1.0, line(t1) + 1.0)
        pts = []
        for t, y in ((t0, line(t0)), (t1, line(t1)), (t1, ytop), (t0, ytop)):
            for o in (o0, o1):
                pts.append(fr.p(t, o, y) if axis == "s" else fr.p(o, t, y))
        m = dict(self.mats["cut"], **(mats or {}))
        return self.hull(f"MASS_布尔辅助_{tag}", pts, m)

    def box(self, fr, tag, s, r, y, mats=None, facade_n=None):
        pts = [fr.p(a, b, c) for a in s for b in r for c in y]
        m = dict(self.mats["cut"], **(mats or {}))
        return self.hull(f"MASS_布尔辅助_{tag}", pts, m, facade_n)

    def saw(self, fr, tag, s0, s1, n, top, drop, r=None, mats=None):
        """Sawtooth roof along s: each tooth slopes down toward +s, then rises on a glazed face."""
        w = (s1 - s0) / n
        out = []
        for k in range(n):
            ta = s0 + k * w
            out.append(self.slope(fr, f"{tag}_{k}", "s", (ta, top), (ta + w, top - drop), span=r,
                                  ext=(ta, ta + w), mats=dict({"wall": self.mats["clerestory"]}, **(mats or {}))))
        return out


def inside_mask(item, pts):
    m = np.ones(len(pts), bool)
    for n, d in item["planes"]:
        m &= pts @ n - d <= 1e-4
    return m


# ------------------------------------------------------------------ applying cuts
def bake(o):
    """Replace an object's data with its evaluated mesh (modifiers applied). Curves and text
    become mesh objects of the same name."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    if o.type == "MESH":
        o.modifiers.clear()
        o.data = me
        return o
    name, colls, mw = o.name, list(o.users_collection), o.matrix_world.copy()
    props = {k: o[k] for k in o.keys()}
    o.name = name + "__old"
    n = bpy.data.objects.new(name, me)
    n.matrix_world = mw
    for k, v in props.items():
        n[k] = v
    for c in colls:
        c.objects.link(n)
    bpy.data.objects.remove(o)
    return n


def closed(tris):
    e = np.sort(np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]]), 1)
    _, counts = np.unique(e, axis=0, return_counts=True)
    return bool((counts == 2).all())


def intersects(item, pos, tris, bvh):
    """Mesh vs convex cutter: a vertex inside, a cutter edge through the mesh, or a mesh edge
    through the cutter."""
    if inside_mask(item, pos).any():
        return True
    me = item["obj"].data
    cv = [np.array([v.co.x - OFFSET_X, v.co.z, -v.co.y - OFFSET_Y]) for v in me.vertices]
    for e in me.edges:
        a, b = cv[e.vertices[0]], cv[e.vertices[1]]
        d = b - a
        L = float(np.linalg.norm(d))
        if L > 1e-6 and bvh.ray_cast(Vector(a), Vector(d / L), L)[0] is not None:
            return True
    cut_bvh = item.get("bvh")
    if cut_bvh is None:
        cut_bvh = item["bvh"] = BVHTree.FromPolygons(cv, [list(p.vertices) for p in me.polygons])
    e = np.unique(np.sort(np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]]), 1), axis=0)
    for i, j in e:
        a, b = pos[i], pos[j]
        d = b - a
        L = float(np.linalg.norm(d))
        if L > 1e-6 and cut_bvh.ray_cast(Vector(a), Vector(d / L), L)[0] is not None:
            return True
    return False


def apply_cuts(cutters):
    dg = bpy.context.evaluated_depsgraph_get()
    lo = np.min([c["lo"] for c in cutters], 0)
    hi = np.max([c["hi"] for c in cutters], 0)
    work = []
    for o in list(candidates(bpy.context.scene)):
        if o.name.startswith(("MASS_", "MX_")) or tree_like(o):
            continue
        d = extract(o, dg, want_uv=False)
        if d is None:
            continue
        olo, ohi = d["pos"].min(0), d["pos"].max(0)
        if (ohi < lo).any() or (olo > hi).any():
            continue
        hits = [c for c in cutters if not ((ohi < c["lo"]).any() or (olo > c["hi"]).any())]
        if not hits:
            continue
        bvh = BVHTree.FromPolygons(d["pos"].tolist(), d["tris"].tolist(), all_triangles=True)
        hits = [c for c in hits if intersects(c, d["pos"], d["tris"], bvh)]
        if hits:
            work.append((o, d, hits))
    log(f"cut candidates: {len(work)} objects")
    tmp = bpy.data.collections.new("MASS_tmp_operands")
    bpy.context.scene.collection.children.link(tmp)
    for o, d, hits in work:
        name = o.name
        if any(w in name for w in PROTECT):
            log("  protected, left as is:", name, [h["tag"] for h in hits])
            continue
        inside = np.zeros(len(d["pos"]), bool)
        for c in hits:
            inside |= inside_mask(c, d["pos"])
        if inside.all() or o.type == "FONT" or any(w in name for w in DECOR):
            REPORT["deleted"].append(name)
            bpy.data.objects.remove(o)
            continue
        o = bake(o)
        if closed(d["tris"]):
            for c in hits:
                tmp.objects.link(c["obj"])
            mod = o.modifiers.new("MASS_cut", "BOOLEAN")
            mod.operation, mod.solver, mod.operand_type = "DIFFERENCE", "EXACT", "COLLECTION"
            mod.collection, mod.material_mode, mod.use_hole_tolerant = tmp, "TRANSFER", True
            o = bake(o)
            for c in hits:
                tmp.objects.unlink(c["obj"])
            REPORT["cut"].append(name)
        else:  # open surface: drop the faces inside the cutters
            me = o.data
            bm = bmesh.new()
            bm.from_mesh(me)
            mw = o.matrix_world
            doomed = []
            for f in bm.faces:
                cb = mw @ f.calc_center_median()
                cg = np.array([[cb.x - OFFSET_X, cb.z, -cb.y - OFFSET_Y]])
                if any(inside_mask(c, cg)[0] for c in hits):
                    doomed.append(f)
            bmesh.ops.delete(bm, geom=doomed, context="FACES")
            bm.to_mesh(me)
            bm.free()
            REPORT["trimmed"].append(name)
        o["lockdown_collide_max"] = COLLIDE_MAX
    bpy.data.collections.remove(tmp)
    log(f"cuts: {len(REPORT['cut'])} boolean, {len(REPORT['trimmed'])} trimmed, {len(REPORT['deleted'])} deleted")


# ------------------------------------------------------------------ scene BVH (pre-cut)
def scene_bvh(dg, lo, hi, skip=()):
    verts, tris, owner, names, base = [], [], [], [], 0
    for o in candidates(bpy.context.scene):
        if tree_like(o) or o.name.startswith(skip):
            continue
        d = extract(o, dg, want_uv=False)
        if d is None:
            continue
        a, b = d["pos"].min(0), d["pos"].max(0)
        if (b < lo).any() or (a > hi).any():
            continue
        verts.append(d["pos"])
        tris.append(d["tris"] + base)
        owner.append(np.full(len(d["tris"]), len(names), np.int32))
        names.append(o.name)
        base += len(d["pos"])
    V, T = np.concatenate(verts), np.concatenate(tris)
    return BVHTree.FromPolygons(V.tolist(), T.tolist(), all_triangles=True), np.concatenate(owner), names


def cast(bvh, owner, names, o, d, dist=200.0):
    loc, nrm, idx, _ = bvh.ray_cast(Vector(o), Vector(d).normalized(), dist)
    if loc is None:
        return None
    return np.array(loc), np.array(nrm), names[owner[idx]]


def facade_depth(S, fr, side, t, y):
    """Distance from the frame edge (outward) to the outermost wall surface at (t, y) on side."""
    n = fr.n(side)
    edge = fr.HL if side[0] == "s" else fr.HS
    p = fr.p(t, edge + 6.0, y) if side[0] == "r" else fr.p(edge + 6.0, t, y)
    if side[1] == "-":
        p = fr.p(t, -edge - 6.0, y) if side[0] == "r" else fr.p(-edge - 6.0, t, y)
    hit = cast(*S, p, (-n[0], 0.0, -n[1]), 14.0)
    if hit is None:
        return None
    return 6.0 - float(np.linalg.norm(hit[0] - p))   # >0: wall sits outside the frame edge


# ------------------------------------------------------------------ the plan
def plan(cut, F, S, mats):
    """Per-block operations. Coordinates are (s, r) in the block frame; heights are game y."""
    C = mats
    walls = []   # curtain walls: (frame, side, t0, t1, y0, y1, depth, tag)
    b07, b07b, b07c, f08 = F["B07"], F["B07b"], F["B07c"], F["F08"]
    b08, b08b, b08c = F["B08"], F["B08b"], F["B08c"]
    top = 24.15  # body top 23.8 + roof plate

    # E1 · B07 north bar: two setbacks at the west end (toward the boulevard), a chamfered north
    # top edge over the east third (clear of the CTRL lettering and the dome), a curtain wall
    # under the setbacks.
    w = -b07.HL
    cut.box(b07, "B07_退台1", (w - 3, w + 20.0), (-b07.HS - 3, b07.HS + 3), (16.2, 40), {"roof": C["terrace"]})
    cut.box(b07, "B07_退台2", (w - 3, w + 8.5), (-b07.HS - 3, b07.HS + 3), (12.6, 40), {"roof": C["terrace"]})
    cut.slope(b07, "B07_北檐斜切", "r", (-b07.HS + 4.2, top + 0.4), (-b07.HS - 0.4, 19.6), span=(15.5, b07.HL + 3),
              ext=(-b07.HS + 4.2, -b07.HS - 3.0))
    walls.append((b07, "r-", w + 9.5, w + 19.0, 5.4, 15.8, 1.1, "B07_北幕墙"))
    # B07b west wing: monopitch falling toward the boulevard (west); its north 5.5 m (where it
    # meets B07) stays square
    ax, sg, half = b07b.toward(-1, 0)
    nax, nsg, nhalf = b07b.toward(0, -1)
    keep = (-nhalf - 3, nhalf - 5.5) if nsg > 0 else (-nhalf + 5.5, nhalf + 3)
    cut.slope(b07b, "B07b_单坡", ax, (-sg * half, top), (sg * half, 15.4), span=keep,
              ext=(-sg * (half + 1), sg * (half + 3)))
    # B07c east wing: two terraces stepping down to the south (toward E2)
    cut.box(b07c, "B07c_退台1", (b07c.HL - 12.0, b07c.HL + 3), (-b07c.HS - 3, b07c.HS + 3), (20.4, 40),
            {"roof": C["terrace"]})
    cut.box(b07c, "B07c_退台2", (b07c.HL - 6.0, b07c.HL + 3), (-b07c.HS - 3, b07c.HS + 3), (16.8, 40),
            {"roof": C["terrace"]})
    # F08 tiered lecture hall: roof follows the rake, high against B07, low to the south
    ax, sg, half = f08.toward(0, 1)
    cut.slope(f08, "F08_阶梯斜屋面", ax, (sg * (-half + 2.0), 16.9), (sg * half, 11.2),
              ext=(sg * (-half + 2.0), sg * (half + 3.0)))

    # E2 · B08 south bar: five-tooth sawtooth roof over the part clear of both wings
    r_n = -b08.HS + 4.6 if b08.R[1] > 0 else b08.HS - 4.6   # keep a 4.6 m strip on the court side
    r_span = (r_n, b08.HS + 3) if b08.R[1] > 0 else (-b08.HS - 3, r_n)
    cut.saw(b08, "B08_锯齿", -b08.HL + 13.0, b08.HL + 0.5, 5, top, 4.6, r=r_span)
    court = "r-" if b08.R[1] > 0 else "r+"
    walls.append((b08, court, -b08.HL + 17.0, -b08.HL + 29.0, 8.8, 19.6, 1.1, "B08_庭院幕墙"))
    # B08b west wing: a long wedge rising from the north tip
    north = -1 if b08b.L[1] > 0 else 1
    cut.slope(b08b, "B08b_北楔", "s", (north * 2.0, top), (north * b08b.HL, 13.2),
              span=(-b08b.HS - 1.0, b08b.HS + 1.0), ext=(north * 2.0, north * (b08b.HL + 3.0)))
    # B08c east wing: east half slopes down toward the parking deck
    east = "r+" if b08c.R[0] > 0 else "r-"
    se = 1 if east == "r+" else -1
    cut.slope(b08c, "B08c_东坡", "r", (0.0, top), (se * b08c.HS, 16.6), span=(-b08c.HL + 7.0, b08c.HL - 6.0),
              ext=(0.0, se * (b08c.HS + 3.0)))
    walls.append((b08c, east, -b08c.HL + 9.0, -b08c.HL + 21.0, 5.4, 12.2, 1.0, "B08c_东幕墙"))
    return walls


def recess_cutters(cut, S, walls, mats):
    """Curtain-wall recess cutters; returns the glazing specs placed after the cut."""
    specs = []
    for fr, side, t0, t1, y0, y1, depth, tag in walls:
        ds = [facade_depth(S, fr, side, t, y) for t in np.linspace(t0, t1, 5) for y in (y0 + 0.5, y1 - 0.5)]
        ds = [d for d in ds if d is not None]
        if len(ds) < 6:
            log("  curtain wall skipped (no facade found):", tag)
            continue
        face = fr.HS + max(ds) if side[0] == "r" else fr.HL + max(ds)
        sg = 1 if side[1] == "+" else -1
        inner = face - depth
        n = fr.n(side)
        if side[0] == "r":
            cut.box(fr, f"{tag}_凹槽", (t0, t1), (sg * (face + 1.5), sg * inner), (y0, y1),
                    {"back": mats["back"], "roof": mats["soffit"], "soffit": mats["soffit"], "wall": mats["soffit"]},
                    facade_n=n)
        else:
            cut.box(fr, f"{tag}_凹槽", (sg * (face + 1.5), sg * inner), (t0, t1), (y0, y1),
                    {"back": mats["back"], "roof": mats["soffit"], "soffit": mats["soffit"], "wall": mats["soffit"]},
                    facade_n=n)
        specs.append((fr, side, t0, t1, y0, y1, face, inner, tag))
    return specs


def glazing(specs, mats, out):
    for fr, side, t0, t1, y0, y1, face, inner, tag in specs:
        sg = 1 if side[1] == "+" else -1
        along_s = side[0] == "r"
        yaw = fr.yaw if along_s else fr.yaw - math.pi / 2

        def P(t, depth, y):
            q = sg * (inner + depth)
            return fr.p(t, q, y) if along_s else fr.p(q, t, y)

        frame_m, glass_m = K.Mesh(), K.Mesh()
        L, Hh, mid_t = t1 - t0, y1 - y0, (t0 + t1) / 2
        glass_m.box(P(mid_t, 0.35, (y0 + y1) / 2), (L - 0.05, Hh - 0.05, 0.04), mats["glass"], yaw=yaw)
        for t in np.arange(t0, t1 + 0.01, 1.5):
            frame_m.box(P(t, 0.48, (y0 + y1) / 2), (0.12, Hh, 0.2), mats["mullion"], yaw=yaw)
        floors = [y for y in np.arange(8.4, y1, 3.6) if y > y0 + 0.6]
        for y in floors:
            frame_m.box(P(mid_t, 0.5, y), (L, 0.55, 0.26), mats["white"], yaw=yaw)       # spandrel band
            frame_m.box(P(mid_t, 0.2, y - 0.4), (L - 0.1, 0.1, 0.1), mats["light_teal"], yaw=yaw)
        frame_m.box(P(mid_t, 0.55, y0 + 0.1), (L, 0.2, 0.3), mats["acid"], yaw=yaw)       # sill
        frame_m.build(f"MASS_幕墙_{tag}_竖梃", out)["lockdown_physics"] = "none"
        glass_m.build(f"MASS_幕墙_{tag}_玻璃", out)["lockdown_physics"] = "none"
        REPORT["curtainWalls"].append({"id": tag, "length": round(L, 1), "height": round(Hh, 1),
                                       "at": [round(float(v), 1) for v in P(mid_t, 0, y0)[[0, 2]]]})


# ------------------------------------------------------------------ bridges
def bridge(S, mats, out, tag, mid, direction, y_deck, width, closed_tube):
    """Bridge across the gap around game point mid (x, z) along direction (dx, dz): ray casts
    find both facades; the deck runs 0.6 m into each."""
    d = np.array([direction[0], 0.0, direction[1]])
    d /= np.linalg.norm(d)
    probe = y_deck + 1.6
    ends = []
    for sgn in (1, -1):
        hit = cast(*S, (mid[0], probe, mid[1]), tuple(sgn * d), 60.0)
        if hit is None:
            log("  bridge skipped (open end):", tag)
            return
        ends.append(hit[0])
    a, b = ends[1] - d * 0.6, ends[0] + d * 0.6
    a[1] = b[1] = y_deck
    L = float(np.linalg.norm((b - a)[[0, 2]]))
    c = (a + b) / 2
    yaw = math.atan2(-d[2], d[0])
    side = np.array([-d[2], 0.0, d[0]])
    m, g, lights = K.Mesh(), K.Mesh(), K.Mesh()
    if closed_tube:
        H = 3.4
        m.box(c + [0, -0.22, 0], (L, 0.45, width), mats["graphite"], yaw=yaw, mats={"bottom": mats["soffit"]})
        m.box(c + [0, H + 0.17, 0], (L, 0.35, width + 0.3), mats["soffit"], yaw=yaw)
        m.box(c + [0, H - 0.05, 0], (L, 0.12, width + 0.34), mats["acid"], yaw=yaw)
        for k in np.arange(-L / 2 + 0.6, L / 2 - 0.5, 2.4):
            for sd in (-1, 1):
                m.box(c + d * k + side * sd * (width / 2 - 0.1) + [0, H / 2, 0], (0.22, H, 0.22), mats["soffit"],
                      yaw=yaw)
        for sd in (-1, 1):
            g.box(c + side * sd * (width / 2 - 0.12) + [0, H / 2, 0], (L - 1.2, H - 0.2, 0.05), mats["glass"],
                  yaw=yaw)
            m.box(c + side * sd * (width / 2 - 0.08) + [0, 1.05, 0], (L - 1.2, 0.14, 0.12), mats["white"], yaw=yaw)
        for e in (a + d * 0.9, b - d * 0.9):   # portal frames where the tube meets the walls
            m.box(e + [0, H / 2, 0], (0.6, H + 0.8, width + 0.8), mats["acid"], yaw=yaw,
                  mats={"px": mats["hazard"], "nx": mats["hazard"]})
        lights.box(c + [0, H - 0.25, 0], (L - 1.6, 0.06, 0.25), mats["light_white"], yaw=yaw)
        lights.box(c + [0, -0.48, 0], (L - 1.0, 0.05, 0.18), mats["light_acid"], yaw=yaw)
    else:
        H = 1.5
        m.box(c + [0, -0.15, 0], (L, 0.3, width), mats["graphite"], yaw=yaw, mats={"top": mats["hazard_w"]})
        for sd in (-1, 1):
            o = side * sd * (width / 2 + 0.05)
            m.box(c + o + [0, 0.06, 0], (L, 0.24, 0.24), mats["acid"], yaw=yaw)            # bottom chord
            m.box(c + o + [0, H, 0], (L, 0.2, 0.2), mats["acid"], yaw=yaw)                 # top chord / rail
            step = 2.5
            ks = np.arange(-L / 2, L / 2 + 0.01, step)
            for i, k in enumerate(ks):
                m.box(c + d * k + o + [0, H / 2, 0], (0.16, H, 0.16), mats["acid"], yaw=yaw)
                if i + 1 < len(ks):   # diagonal
                    p0 = c + d * k + o + [0, 0.1, 0]
                    p1 = c + d * ks[i + 1] + o + [0, H - 0.05, 0]
                    if i % 2:
                        p0, p1 = p0 + [0, H - 0.15, 0], p1 - [0, H - 0.15, 0]
                    m.cylinder(p0, p1, 0.06, mats["soffit"], 6)
        for e in (a + d * 0.5, b - d * 0.5):
            m.box(e + [0, 1.3, 0], (0.4, 2.9, width + 0.8), mats["soffit"], yaw=yaw,
                  mats={"px": mats["hazard"], "nx": mats["hazard"]})
        lights.box(c + [0, -0.32, 0], (L - 1.0, 0.05, 0.16), mats["light_acid"], yaw=yaw)
    kind = "封闭" if closed_tube else "开放"
    for mesh, suffix in ((m, "结构"), (g, "玻璃"), (lights, "灯带")):
        ob = mesh.build(f"MASS_连廊_{kind}_{tag}_{suffix}", out)
        if ob is not None:
            ob["lockdown_physics"] = "none"
    REPORT["bridges"].append({"id": tag, "kind": kind, "length": round(L, 1), "deck": round(y_deck, 2),
                              "a": [round(float(v), 1) for v in a[[0, 2]]],
                              "b": [round(float(v), 1) for v in b[[0, 2]]]})
    log(f"  bridge {tag}: {kind}, {L:.1f} m at y {y_deck}")


# ------------------------------------------------------------------ E3 parking deck
def parking(mats, out):
    objs = [o for o in bpy.context.scene.objects if o.name.startswith("PK14_") and o.type == "MESH"
            and o.visible_get() and not any(w in o.name for w in ("辅助", "视角", "归档"))]
    dg = bpy.context.evaluated_depsgraph_get()
    geo = {o.name: extract(o, dg, want_uv=False) for o in objs}
    geo = {k: v for k, v in geo.items() if v is not None}
    stats = defaultdict(int)
    kit, rail, decal, lights, screen = K.Mesh(), K.Mesh(), K.Mesh(), K.Mesh(), K.Mesh()
    slab = geo.get("PK14_二层停车楼板")
    roof = geo.get("PK14_连续平屋顶_非停车层")
    fr = None
    if slab is not None:
        fr = Frame("PK14", pos=slab["pos"])
    # 1. rails: keep the bars (they carry the rail colliders), replace the 1 m post rhythm with
    #    3 m posts and a painted kick plate that follows each run (ramp runs are sloped)
    bars = [n for n in geo if "护栏_横杆" in n]
    posts = [n for n in geo if "护栏_立杆" in n]
    post_xyz = []
    for n in posts:
        q = geo[n]["pos"]
        post_xyz.append(((q[:, 0].min() + q[:, 0].max()) / 2, q[:, 1].min(), (q[:, 2].min() + q[:, 2].max()) / 2))
    post_xyz = np.array(post_xyz) if post_xyz else np.zeros((0, 3))
    runs = {}
    for n in bars:
        q = geo[n]["pos"]
        lo, hi = q.min(0), q.max(0)
        key = (round((lo[0] + hi[0]) / 2), round((lo[2] + hi[2]) / 2), n.split("_横杆")[0])
        if key not in runs or q[:, 1].mean() > runs[key][:, 1].mean():
            runs[key] = q
    for q in runs.values():
        xz = q[:, [0, 2]]
        c = xz.mean(0)
        ax = np.linalg.eigh(np.cov((xz - c).T))[1][:, 1]
        t = (xz - c) @ ax
        if t.max() - t.min() < 1.0:
            continue
        top_fit = np.polyfit(t, q[:, 1], 1) if np.ptp(t) > 0 else (0.0, q[:, 1].mean())
        rel = post_xyz[:, [0, 2]] - c if len(post_xyz) else np.zeros((0, 2))
        tp = rel @ ax
        off = np.abs(rel @ np.array([-ax[1], ax[0]]))
        mine = (off < 0.4) & (tp > t.min() - 0.6) & (tp < t.max() + 0.6)
        if mine.sum() >= 2 and np.ptp(tp[mine]) > 0.5:
            base_fit = np.polyfit(tp[mine], post_xyz[mine, 1], 1)
        else:
            base_fit = (top_fit[0], top_fit[1] - 1.05)
        ybase = lambda tt: float(np.polyval(base_fit, tt))  # noqa: E731
        ytop = lambda tt: float(np.polyval(top_fit, tt))  # noqa: E731
        t0, t1 = float(t.min()), float(t.max())
        a3 = np.array([*(c + ax * t0)]); b3 = np.array([*(c + ax * t1)])
        side = np.array([-ax[1], ax[0]]) * 0.025
        A = np.array([a3[0], ybase(t0), a3[1]]); B = np.array([b3[0], ybase(t1), b3[1]])
        sd = np.array([side[0], 0.0, side[1]])
        h = np.array([0.0, 0.28, 0.0])
        rail.face([A - sd, B - sd, B - sd + h, A - sd + h], mats["acid"])
        rail.face([B + sd, A + sd, A + sd + h, B + sd + h], mats["acid"])
        rail.face([A - sd + h, B - sd + h, B + sd + h, A + sd + h], mats["acid"])
        yaw = math.atan2(-ax[1], ax[0])
        n_post = max(2, int(round((t1 - t0) / 3.0)) + 1)
        for tt in np.linspace(t0, t1, n_post):
            xy = c + ax * tt
            yb, yt = ybase(tt), ytop(tt) + 0.03
            rail.box((xy[0], (yb + yt) / 2, xy[1]), (0.09, yt - yb, 0.09), mats["soffit"], yaw=yaw)
        stats["railRuns"] += 1
    for n in posts:
        bpy.data.objects.remove(bpy.data.objects[n])
    stats["postsRemoved"] = len(posts)
    # 2. columns: hazard sleeves at the foot, acid band under the beam
    for n, d in geo.items():
        if "承重柱" not in n:
            continue
        p = d["pos"]
        lo, hi = p.min(0), p.max(0)
        c = (lo + hi) / 2
        sx, sz = hi[0] - lo[0] + 0.05, hi[2] - lo[2] + 0.05
        decal.box((c[0], lo[1] + 0.6, c[2]), (sx, 1.2, sz), mats["hazard"], faces=("px", "nx", "pz", "nz"))
        decal.box((c[0], hi[1] - 0.35, c[2]), (sx, 0.25, sz), mats["acid"], faces=("px", "nx", "pz", "nz"))
        stats["columns"] += 1
    # 3. painted slab edges
    for n in geo:
        if "周边混凝土梁" in n:
            o = bpy.data.objects[n]
            o.data.materials.clear()
            o.data.materials.append(mats["acid"] if "二层" in n else mats["soffit"])
            stats["edgeBeams"] += 1
    if fr is not None:
        # 4. ceiling light bars under the deck and under the roof
        for y in ((slab["pos"][:, 1].min() - 0.06), (roof["pos"][:, 1].min() - 0.06 if roof else None)):
            if y is None:
                continue
            for s in np.arange(-fr.HL + 4.0, fr.HL - 3.0, 6.0):
                for r in (-fr.HS * 0.5, 0.0, fr.HS * 0.5):
                    q = fr.p(s, r, y)
                    lights.box(q, (0.22, 0.06, fr.HS * 0.42), mats["light_white"], yaw=fr.yaw)
                    stats["lightBars"] += 1
        # 5. level numerals on the deck floors (flat), near both ends
        for lvl, y in (("L1", 0.42), ("L2", slab["pos"][:, 1].max() + 0.02)):
            for s in (-fr.HL + 7.0, fr.HL - 7.0):
                q = fr.p(s, fr.HS * 0.45, y)
                decal.box((q[0], y + 0.005, q[2]), (5.2, 0.01, 3.2), mats["acid"], yaw=fr.yaw,
                          faces=("top",))
                K.text(f"MASS_PK14_{lvl}_{int(s)}_编号贴花", lvl, out, mats["soffit"], (q[0], y + 0.02, q[2]),
                       2.4, (fr.L[0], fr.L[1]), flat=True)
                stats["numerals"] += 1
        # 6. fin screen on the upper level of the west face (toward E1/E2), with gaps
        west = "r+" if fr.R[0] < 0 else "r-"
        sg = 1 if west == "r+" else -1
        y0 = slab["pos"][:, 1].max() + 1.1
        y1 = (roof["pos"][:, 1].min() if roof else y0 + 2.5) - 0.05
        for i, s in enumerate(np.arange(-fr.HL + 3.0, fr.HL - 3.0, 1.4)):
            if (i // 6) % 3 == 2:
                continue  # leave openings every few bays
            q = fr.p(s, sg * (fr.HS + 0.35), (y0 + y1) / 2)
            screen.box(q, (0.18, y1 - y0, 0.7), mats["acid"] if (i // 6) % 3 == 0 else mats["soffit"], yaw=fr.yaw)
            stats["fins"] += 1
        # 7. roof plant: stair tower with a monopitch top, two tanks, a mast
        if roof is not None:
            yr = roof["pos"][:, 1].max()
            tower = fr.p(-fr.HL + 4.5, -fr.HS + 4.0, 0)
            kit.box((tower[0], yr + 2.6, tower[2]), (6.0, 5.2, 5.0), mats["graphite"], yaw=fr.yaw,
                    mats={"top": mats["soffit"]})
            kit.box((tower[0], yr + 1.0, tower[2]), (6.06, 2.0, 5.06), mats["hazard"], yaw=fr.yaw,
                    faces=("px", "nx", "pz", "nz"))
            # monopitch hood: a wedge from the tower top
            hood = [fr.p(-fr.HL + 1.5, -fr.HS + 1.5, yr + 5.2), fr.p(-fr.HL + 7.5, -fr.HS + 1.5, yr + 5.2),
                    fr.p(-fr.HL + 7.5, -fr.HS + 6.5, yr + 5.2), fr.p(-fr.HL + 1.5, -fr.HS + 6.5, yr + 5.2),
                    fr.p(-fr.HL + 1.5, -fr.HS + 1.5, yr + 7.6), fr.p(-fr.HL + 1.5, -fr.HS + 6.5, yr + 7.6)]
            kit.face([hood[0], hood[3], hood[5], hood[4]], mats["acid"])
            kit.face([hood[1], hood[4], hood[5], hood[2]], mats["slope"])
            kit.face([hood[0], hood[4], hood[1]], mats["acid"])
            kit.face([hood[3], hood[2], hood[5]], mats["acid"])
            kit.face([hood[0], hood[1], hood[2], hood[3]], mats["soffit"])
            for k, (s, col) in enumerate(((-fr.HL * 0.3, "magenta"), (fr.HL * 0.15, "teal"))):
                q = fr.p(s, 0.0, yr + 1.3)
                ax = np.array([fr.L[0], 0, fr.L[1]]) * 3.2
                kit.cylinder(q - ax, q + ax, 1.15, mats[col], 16)
                for sd in (-0.7, 0.7):
                    kit.box(tuple(q + ax * sd - [0, 0.95, 0]), (0.4, 0.7, 2.2), mats["soffit"], yaw=fr.yaw)
            mast = fr.p(fr.HL - 4.0, -fr.HS + 3.0, yr)
            kit.box((mast[0], yr + 0.25, mast[2]), (1.2, 0.5, 1.2), mats["soffit"])
            kit.cylinder(mast + [0, 0.5, 0], mast + [0, 11.0, 0], 0.12, mats["steel"], 8, caps=False)
            lights.box((mast[0], yr + 11.1, mast[2]), (0.3, 0.3, 0.3), mats["light_acid"])
            stats["roofPlant"] = 4
    ob = kit.build("MASS_PK14_屋顶设备", out)
    if ob:
        ob["lockdown_collide_max"] = COLLIDE_MAX
    # the legacy deck rails never had colliders (only the columns do): keep movement as it was,
    # bullets still hit these through the ballistic triangles
    for b, name in ((rail, "MASS_PK14_护栏立柱与踢脚"), (screen, "MASS_PK14_西侧格栅立面")):
        ob = b.build(name, out)
        if ob:
            ob["lockdown_physics"] = "none"
    decal.build("MASS_PK14_柱脚警示贴花", out)
    lights.build("MASS_PK14_顶棚灯带", out)
    REPORT["parking"] = dict(stats)
    log("parking:", dict(stats))


# ------------------------------------------------------------------ ground levelling
def level_ground(out, step=0.5):
    regions = json.loads((REPO / "docs/artbook/regions.json").read_text(encoding="utf-8"))
    keep_out = [z["poly"] for z in regions["zones"] if z["code"] in ("S1", "W2")]
    dg = bpy.context.evaluated_depsgraph_get()
    xs, zs = [p[0] for p in POLY], [p[1] for p in POLY]
    lo = np.array([min(xs) - 2, -6.0, min(zs) - 2])
    hi = np.array([max(xs) + 2, 1.9, max(zs) + 2])
    bvh, owner, names = scene_bvh(dg, lo, hi, skip=("MASS_", "MX_"))
    gx = np.arange(lo[0], hi[0], step)
    gz = np.arange(lo[2], hi[2], step)
    Hm = np.full((len(gx), len(gz)), np.nan)
    own = np.full(Hm.shape, -1, np.int32)
    inp = np.zeros(Hm.shape, bool)
    for i, x in enumerate(gx):
        for j, z in enumerate(gz):
            if not point_in_polygon(x, z, POLY):
                continue
            inp[i, j] = True
            o = Vector((x, 1.8, z))
            for _ in range(4):   # skip down-facing and steep faces (rail tops, wall caps stay)
                loc, nrm, idx, dist = bvh.ray_cast(o, Vector((0, -1, 0)), 12.0)
                if loc is None:
                    break
                if abs(nrm[1]) > 0.55:
                    Hm[i, j] = loc[1]
                    own[i, j] = owner[idx]
                    break
                o = loc - Vector((0, 0.01, 0))
    names_arr = np.array(names, object)
    base = np.zeros(Hm.shape, bool)
    has = own >= 0
    base[has] = [names_arr[k].startswith("校园用地") for k in own[has]]
    low = inp & base & (np.abs(np.nan_to_num(Hm, nan=9)) < 0.04)
    raised = inp & (np.nan_to_num(Hm, nan=-9) > 0.15) & (np.nan_to_num(Hm, nan=-9) < 0.7)
    for i in range(Hm.shape[0]):
        for j in range(Hm.shape[1]):
            if low[i, j] and any(point_in_polygon(gx[i], gz[j], p) for p in keep_out):
                low[i, j] = False
    # (a) enclosed pits: flat base regions whose rim is >= 80 % raised paving
    fill = np.zeros(Hm.shape, bool)
    seen = np.zeros(Hm.shape, bool)
    nb = ((1, 0), (-1, 0), (0, 1), (0, -1))
    for i, j in zip(*np.nonzero(low)):
        if seen[i, j]:
            continue
        q, cells, rim, leak = deque([(i, j)]), [], [], False
        seen[i, j] = True
        while q:
            a, b = q.popleft()
            cells.append((a, b))
            for da, db in nb:
                c, e = a + da, b + db
                if not (0 <= c < Hm.shape[0] and 0 <= e < Hm.shape[1]) or not inp[c, e]:
                    leak = True
                    continue
                if low[c, e]:
                    if not seen[c, e]:
                        seen[c, e] = True
                        q.append((c, e))
                else:
                    rim.append(raised[c, e])
        if not leak and rim and len(cells) * step * step <= 900 and np.mean(rim) >= 0.8:
            for a, b in cells:
                fill[a, b] = True
    pits = int(fill.sum())
    # (b) slivers: base cells with raised paving within 1.5 m on two opposite sides
    reach = int(round(1.5 / step))
    for i, j in zip(*np.nonzero(low & ~fill)):
        for di, dj in ((1, 0), (0, 1), (1, 1), (1, -1)):
            hit_a = any(0 <= i + di * k < Hm.shape[0] and 0 <= j + dj * k < Hm.shape[1]
                        and raised[i + di * k, j + dj * k] for k in range(1, reach + 1))
            hit_b = any(0 <= i - di * k < Hm.shape[0] and 0 <= j - dj * k < Hm.shape[1]
                        and raised[i - di * k, j - dj * k] for k in range(1, reach + 1))
            if hit_a and hit_b:
                fill[i, j] = True
                break
    # drop tiny islands of sliver cells (single-cell noise at path corners)
    lab = np.zeros(Hm.shape, np.int32)
    groups = []
    for i, j in zip(*np.nonzero(fill)):
        if lab[i, j]:
            continue
        gid = len(groups) + 1
        lab[i, j] = gid
        q, cells = deque([(i, j)]), []
        while q:
            a, b = q.popleft()
            cells.append((a, b))
            for da, db in nb:
                c, e = a + da, b + db
                if 0 <= c < Hm.shape[0] and 0 <= e < Hm.shape[1] and fill[c, e] and not lab[c, e]:
                    lab[c, e] = gid
                    q.append((c, e))
        groups.append(cells)
    base_obj = next((bpy.data.objects[n] for n in names if n.startswith("校园用地")), None)
    base_mat = base_obj.material_slots[0].material if base_obj and base_obj.material_slots else None
    made = 0
    for gid, cells in enumerate(groups, 1):
        if len(cells) * step * step < 1.0:
            continue
        rim_h, rim_own = [], defaultdict(int)
        for a, b in cells:
            for da, db in nb:
                c, e = a + da, b + db
                if 0 <= c < Hm.shape[0] and 0 <= e < Hm.shape[1] and raised[c, e]:
                    rim_h.append(Hm[c, e])
                    rim_own[own[c, e]] += 1
        if not rim_h:
            continue
        top = float(np.percentile(rim_h, 10)) - 0.012
        src = bpy.data.objects.get(names[max(rim_own, key=rim_own.get)])
        mat = src.material_slots[0].material if src and src.material_slots else None
        soft = mat is not None and any(w in mat.name for w in ("green", "草", "绿地", "lawn", "soil"))
        if top < 0.22 and not soft:   # a curb-high pocket: raise the bare ground, keep its look
            mat = base_mat
        mat = mat or base_mat or K.material("MX_退台地面", "graphite", 0.7, 0.05)
        # grow one cell under the raised neighbours so no seam shows, then merge rows
        cellset = set(cells)
        for a, b in list(cells):
            for da, db in nb:
                c, e = a + da, b + db
                if 0 <= c < Hm.shape[0] and 0 <= e < Hm.shape[1] and raised[c, e]:
                    cellset.add((c, e))
        mesh = K.Mesh()
        rows = defaultdict(list)
        for a, b in cellset:
            rows[b].append(a)
        rects = []
        for b, col in rows.items():
            col.sort()
            start = prev = col[0]
            for a in col[1:] + [None]:
                if a is not None and a == prev + 1:
                    prev = a
                    continue
                rects.append((start, prev, b))
                if a is not None:
                    start = prev = a
        for a0, a1, b in rects:
            x0, x1 = gx[a0] - step / 2, gx[a1] + step / 2
            z0, z1 = gz[b] - step / 2, gz[b] + step / 2
            mesh.box(((x0 + x1) / 2, (top - 0.06) / 2, (z0 + z1) / 2), (x1 - x0, top + 0.06, z1 - z0), mat,
                     faces=("top", "px", "nx", "pz", "nz"))
        ci = np.array(cells)
        cx, cz = float(gx[ci[:, 0]].mean()), float(gz[ci[:, 1]].mean())
        ob = mesh.build(f"MASS_地面找平_铺地_{made:02d}", out)
        ob["lockdown_physics"] = "support"
        REPORT["ground"].append({"id": ob.name, "area": round(len(cells) * step * step, 1), "x": round(cx, 1),
                                 "z": round(cz, 1), "top": round(top, 3), "material": mat.name})
        made += 1
    # (c) holes: no ground at all inside the play polygon (corners past the campus slab)
    holes = inp & np.isnan(Hm)
    if holes.any():
        mat = base_mat
        mesh = K.Mesh()
        for i, j in zip(*np.nonzero(holes)):
            mesh.box((gx[i], -0.06, gz[j]), (step * 2, 0.1, step * 2), mat, faces=("top",))
        ob = mesh.build("MASS_地面找平_补洞_铺地", out)
        ob["lockdown_physics"] = "support"
        REPORT["ground"].append({"id": ob.name, "area": round(float(holes.sum()) * step * step, 1), "holes": True})
    log(f"ground: {pits * step * step:.0f} m2 enclosed pits, {made} patches, holes {holes.sum() * step * step:.0f} m2")


# ------------------------------------------------------------------ hidden faces
def strip_hidden(objects, occluders, offset=0.03):
    """Delete faces of `objects` whose sample points, nudged `offset` along the face normal, lie
    inside one of the closed, opaque `occluders` (ray parity on two skew rays)."""
    dg = bpy.context.evaluated_depsgraph_get()
    occ = []
    for o in occluders:
        d = extract(o, dg, want_uv=False)
        if d is None or not closed(d["tris"]):
            continue
        occ.append((o.name, d["pos"].min(0) - 0.05, d["pos"].max(0) + 0.05,
                    BVHTree.FromPolygons(d["pos"].tolist(), d["tris"].tolist(), all_triangles=True)))
    dirs = [Vector((0.123, 0.981, 0.149)).normalized(), Vector((-0.71, -0.31, 0.63)).normalized()]

    def inside(p, skip):
        for name, lo, hi, bvh in occ:
            if name == skip or (p < lo).any() or (p > hi).any():
                continue
            ok = True
            for d in dirs:
                count, o = 0, Vector(p)
                for _ in range(64):
                    loc, _, _, _ = bvh.ray_cast(o, d, 400.0)
                    if loc is None:
                        break
                    count += 1
                    o = loc + d * 1e-4
                if count % 2 == 0:
                    ok = False
                    break
            if ok:
                return True
        return False

    # legacy objects that reach this pass unchanged keep their legacy physics in the export:
    # dropping faces nobody can see must not swap hand-made colliders for voxel ones
    legacy_fp = json.loads((LEGACY_DIR / "fingerprints.json").read_text(encoding="utf-8"))
    removed = kept = 0
    for o in objects:
        if o.type != "MESH" or o.name not in bpy.data.objects:
            continue
        if o.modifiers or o.data.users > 1:   # instanced meshes (trees): an edit would hit every copy
            continue
        untouched = False
        if o.get("lockdown_physics") is None and o.name in legacy_fp:
            d0 = extract(o, dg, want_uv=False)
            untouched = d0 is not None and d0["fingerprint"] == legacy_fp[o.name]["fingerprint"]
        mw = o.matrix_world
        nm = mw.to_3x3().inverted_safe().transposed()
        bm = bmesh.new()
        bm.from_mesh(o.data)
        doomed = []
        for f in bm.faces:
            nb = (nm @ f.normal).normalized()
            ng = np.array([nb.x, nb.z, -nb.y])
            c = f.calc_center_median()
            pts = [c] + [c.lerp(v.co, 0.9) for v in f.verts]
            hidden = True
            for q in pts:
                w = mw @ q
                g = np.array([w.x - OFFSET_X, w.z, -w.y - OFFSET_Y]) + ng * offset
                if not inside(g, o.name):
                    hidden = False
                    break
            if hidden:
                doomed.append(f)
        if doomed:
            tri = sum(len(f.verts) - 2 for f in doomed)
            removed += tri
            bmesh.ops.delete(bm, geom=doomed, context="FACES")
            bm.to_mesh(o.data)
            REPORT["hidden"][o.name] = tri
            if untouched:
                o["lockdown_physics"] = "legacy"
        kept += 1
        bm.free()
    empty = [o for o in objects if o.name in bpy.data.objects and o.type == "MESH" and not o.data.polygons]
    for o in empty:
        bpy.data.objects.remove(o)
    log(f"hidden faces: {removed} triangles removed from {len(REPORT['hidden'])} of {kept} objects, "
        f"{len(empty)} objects emptied")
    return removed


# ------------------------------------------------------------------ entry
BLOCKS = {"B07": "V33_B07_酸性绿贴平主体", "B07b": "V33_B07b_酸性绿贴平主体", "B07c": "V33_B07c_酸性绿贴平主体",
          "F08": "F08_阶梯教室_F3_实体", "B08": "V32_B08_贴平无窗主体", "B08b": "V32_B08b_贴平无窗主体",
          "B08c": "V32_B08c_贴平无窗主体"}


def run():
    mats = materials()
    mats["cut"] = {"roof": mats["slope"], "wall": mats["wall"], "soffit": mats["soffit"], "back": mats["back"]}
    out = coll(MASS_COLL)
    dg = bpy.context.evaluated_depsgraph_get()
    F = {k: Frame(v, dg) for k, v in BLOCKS.items() if v in bpy.data.objects}
    for k, fr in F.items():
        log(" ", k, fr)
    xs, zs = [p[0] for p in POLY], [p[1] for p in POLY]
    S = scene_bvh(dg, np.array([min(xs) - 10, -2.0, min(zs) - 10]), np.array([max(xs) + 10, 60.0, max(zs) + 10]),
                  skip=("MASS_", "MX_"))
    cut = Cutters(mats)
    walls = plan(cut, F, S, mats)
    specs = recess_cutters(cut, S, walls, mats)
    apply_cuts(cut.items)
    glazing(specs, mats, out)
    # bridges: B07c -> B08c (closed, floor 4) and F08 -> B08b (open, floor 3); probes from the gap
    gap = lambda a, b: (F[a].p(F[a].HL, 0, 0)[[0, 2]] + F[b].p(-F[b].HL, 0, 0)[[0, 2]]) / 2  # noqa: E731
    if "B07c" in F and "B08c" in F:
        m = gap("B07c", "B08c")
        bridge(S, mats, out, "B07c_B08c", m, F["B07c"].L, 12.45, 4.2, True)
    if "F08" in F and "B08b" in F:
        ax, sg, half = F["F08"].toward(0, 1)
        a = F["F08"].at(ax, sg * half, -0.35 * (F["F08"].HS if ax == "s" else F["F08"].HL), 0)[[0, 2]]
        b = F["B08b"].p(-F["B08b"].HL, 0.0, 0)[[0, 2]]
        bridge(S, mats, out, "F08_B08b", (a + b) / 2, b - a, 8.62, 3.0, False)
    parking(mats, out)
    level_ground(out)
    for c in cut.items:
        bpy.data.objects.remove(c["obj"])
    bpy.data.collections.remove(bpy.data.collections[CUT_COLL])
    for o in out.objects:
        if "lockdown_physics" not in o and "lockdown_collide_max" not in o:
            o["lockdown_collide_max"] = COLLIDE_MAX
    log("massing done:", {k: (len(v) if isinstance(v, (list, dict)) else v) for k, v in REPORT.items()})
    return REPORT


def hidden_pass(extra_names=()):
    """Called by stylize after all dressing: strip buried faces in E1/E2/E3 blocks and in
    everything massing touched."""
    regions = json.loads((REPO / "docs/artbook/regions.json").read_text(encoding="utf-8"))
    zones = [z["poly"] for z in regions["zones"] if z["code"] in ("E1", "E2", "E3")]
    dg = bpy.context.evaluated_depsgraph_get()
    targets, occluders = [], []
    touched = set(REPORT["cut"]) | set(REPORT["trimmed"]) | set(extra_names)
    for o in candidates(bpy.context.scene):
        if o.type != "MESH" or tree_like(o):
            continue
        d = extract(o, dg, want_uv=False)
        if d is None:
            continue
        lo, hi = d["pos"].min(0), d["pos"].max(0)
        cx, cz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2
        in_zone = any(point_in_polygon(cx, cz, z) for z in zones)
        if not in_zone and o.name not in touched:
            continue
        glassy = any(w in o.name for w in ("玻璃", "Glass", "glass", "格栅", "网", "栏杆", "扶手", "护栏", "灯"))
        if hi[1] < 1.0 or any(w in o.name for w in ("校园用地", "地坪", "铺装", "铺地", "步道")):
            continue
        targets.append(o)
        if not glassy and min(hi - lo) > 0.05:
            occluders.append(o)
    return strip_hidden(targets, occluders)
