"""Hero landmarks: two authored GLBs placed whole in the play area, and the E2 scaffold works.

  N1  research-station-v2.glb replaces B05 科技楼 (N1-01) and its east wing B05b (N1-02). Its three
      cantilevered arms (10° / 130° / 250°) sit over the old blocks and stay clear of B06 (N1-03).
  E2  relay-tower-v2.glb stands in the 二教 inner court between the B08b / B08c wings, its 42 m
      deck along the court. The court becomes a construction site around it: pipe scaffolds on the
      three court faces, two stair towers up to the deck level (8.8 m), gangways onto the tower
      deck, trussed struts from the wing and B08 roofs to a collar on the shaft, and the tower's guy
      cables re-anchored where they meet a roof or wall. The 云梯 B07-B08 skybridge that crossed
      the court and the oval lawn under the tower go.

Both GLBs keep their authored size, UVs, materials and textures (marathon_panel_detail /
marathon_decals) and collide through their own *-collision.glb, kept as a hidden physics proxy
("lockdown_physics_source"). Everything here lives in 92_HERO_地标 and carries
lockdown_recipe = "hero", so the colour-block and recipe passes leave it alone.

stylize_play.py calls clear_sites() right after massing (before any scan sees the old buildings)
and build() after the hidden-face pass.
"""
import json
import math
import os
import re
import struct
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import OFFSET_X, OFFSET_Y, WORKSPACE, point_in_polygon
from meshdata import candidates, extract
import palette
import recipe as RCP
import style_kit as K

HERO_COLL = "92_HERO_地标"
GLB_DIR = WORKSPACE
TREE_WORDS = ("Leaf", "Leaves", "Needles", "Bark", "Branch")
SKIP_COLLS = ("90_MARATHON_风格化", "UG_STADIUM", HERO_COLL)
N1_REMOVE = ("B05_", "B05b_", "V34_B05_")      # 科技楼主楼 + 东翼 and the B05 checker sign
N1_BLOCKS = ("B05_科技楼", "B05b_科技楼 · 东翼")
E2_REMOVE = ("V38_云梯_B07至B08",)               # diagonal skybridge across the 二教 court
E2_LAWN = "二教学楼椭圆庭园"
COURT = "二教学楼内院"
N1_SITE = (28.0, -73.5, -8.0)    # x, z, yaw°: on the antenna yard north of B07. At this yaw every part of the
                                 # station keeps 2.3 m or more from B07's roofs, the masts and the dishes
N1_SCALE = 1.6
N1_NAME = "HERO_N1_研究站"
TOWER_SHIFT = (-1.0, 1.45)       # tower origin from the court centre along U (north) and V (east):
                                 # the deck sits 3 m north of centre, the west tripod foot clears the
                                 # B08b body (which starts 4.8 m up) and the east feet stay in the court
LIFT = 4.4                       # scaffold deck spacing; the tower deck is two lifts up (8.8 m)
ROW_IN, ROW_OUT = 0.45, 1.75     # scaffold rows off the wall
BAY = 2.5
REACH = 10.0                     # decks / rails up to here are walkable (stairs reach 8.8 m)
STAIR_LEN, LANE = 7.0, 1.3
KEEP_OUT = 0.35                  # scaffold members keep this far from the tower's collision parts


def g2b(p):
    p = np.asarray(p, float)
    return np.stack([p[..., 0] + OFFSET_X, -p[..., 2] - OFFSET_Y, p[..., 1]], -1)


def b2g(p):
    p = np.asarray(p, float)
    return np.stack([p[..., 0] - OFFSET_X, p[..., 2], -(p[..., 1] + OFFSET_Y)], -1)


def _bounds(o):
    mw = o.matrix_world
    pts = b2g(np.array([mw @ Vector(c) for c in o.bound_box]))
    return pts.min(0), pts.max(0)


def _tree(o):
    return any(s.material and any(w in s.material.name for w in TREE_WORDS) for s in o.material_slots)


def _hull(pts):
    pts = sorted(set(map(tuple, np.round(pts, 3))))
    if len(pts) < 3:
        return pts

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0:
            lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0:
            up.pop()
        up.append(p)
    return [list(p) for p in lo[:-1] + up[:-1]]


def _footprint(o):
    mw = np.array(o.matrix_world)
    v = np.array([mw[:3, :3] @ np.array(x.co) + mw[:3, 3] for x in o.data.vertices])
    return _hull(b2g(v)[:, [0, 2]])


def _remove(names):
    for n in names:
        o = bpy.data.objects.get(n)
        if o is not None:
            bpy.data.objects.remove(o)


# ------------------------------------------------------------------ 1. clear the sites
def clear_sites(log):
    """Delete B05 / B05b (and whatever stands inside their footprints), the court skybridge and the
    oval lawn the tower stands on. Runs before stylize scans anything."""
    hulls = [_footprint(bpy.data.objects[n]) for n in N1_BLOCKS if n in bpy.data.objects]
    gone = {o.name for o in bpy.data.objects if o.name.startswith(N1_REMOVE + E2_REMOVE)}
    for o in bpy.context.scene.objects:
        if o.name in gone or o.type != "MESH" or o.hide_render or not o.visible_get() or _tree(o):
            continue
        lo, hi = _bounds(o)
        if hi[1] < 1.0 or max(hi - lo) > 40:
            continue
        cx, cz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2
        if any(point_in_polygon(cx, cz, h) for h in hulls):
            gone.add(o.name)
    if E2_LAWN in bpy.data.objects:
        gone.add(E2_LAWN)
    _remove(sorted(gone))
    log(f"heroes: cleared {len(gone)} objects (B05/B05b blocks, court skybridge, oval lawn)")
    return {"removed": sorted(gone), "n1Footprints": [[[round(a, 2), round(b, 2)] for a, b in h] for h in hulls]}


# ------------------------------------------------------------------ scene ray caster (game space)
class Caster:
    def __init__(self, regions):
        dg = bpy.context.evaluated_depsgraph_get()
        skip = set()
        for cn in SKIP_COLLS:
            c = bpy.data.collections.get(cn)
            if c:
                skip |= {o.name for o in c.all_objects}
        V, T, O, self.names = [], [], [], []
        base = 0
        for o in candidates(bpy.context.scene):
            if o.name in skip or o.name.startswith(("MX_", "RCP_", "HERO_")) or _tree(o):
                continue
            d = extract(o, dg, want_uv=False)
            if d is None:
                continue
            lo, hi = d["pos"].min(0), d["pos"].max(0)
            if not any((hi >= a).all() and (lo <= b).all() for a, b in regions):
                continue
            V.append(d["pos"])
            T.append(d["tris"] + base)
            O.append(np.full(len(d["tris"]), len(self.names), np.int32))
            self.names.append(o.name)
            base += len(d["pos"])
        self.owner = np.concatenate(O)
        self.bvh = BVHTree.FromPolygons(np.concatenate(V).tolist(), np.concatenate(T).tolist(), all_triangles=True)

    def cast(self, origin, direction, dist=200.0):
        d = Vector(direction).normalized()
        loc, n, i, dd = self.bvh.ray_cast(Vector(origin), d, dist)
        if loc is None:
            return None
        n = np.array(n)
        if np.dot(n, np.array(d)) > 0:
            n = -n
        return np.array(loc), n, self.names[self.owner[i]], dd

    def ground(self, x, z, top=40.0):
        h = self.cast((x, top, z), (0, -1, 0), top + 20)
        return None if h is None else float(h[0][1])


# ------------------------------------------------------------------ 2. GLB import
def _gltf_json(path):
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    return json.loads(b[20:20 + n])


def _layer(coll, lc=None):
    lc = lc or bpy.context.view_layer.layer_collection
    if lc.collection == coll:
        return lc
    for c in lc.children:
        r = _layer(coll, c)
        if r:
            return r
    return None


def _import(path, coll):
    before_o, before_i = set(bpy.data.objects), set(bpy.data.images)
    bpy.context.view_layer.active_layer_collection = _layer(coll)
    bpy.ops.import_scene.gltf(filepath=str(path))
    objs = [o for o in bpy.data.objects if o not in before_o]
    for o in objs:
        for c in list(o.users_collection):
            if c != coll:
                c.objects.unlink(o)
        if coll not in o.users_collection:
            coll.objects.link(o)
    return objs, [i for i in bpy.data.images if i not in before_i]


def _canon_images(images):
    for img in images:
        canon = "HERO_" + re.sub(r"\.\d{3}$", "", img.name)
        have = bpy.data.images.get(canon)
        if have is not None and have != img:
            img.user_remap(have)
            bpy.data.images.remove(img)
        else:
            img.name = canon
            if img.packed_file is None:
                img.pack()


def _canon_materials(objs, gj, tag, shared):
    """GLB materials -> shared HERO_ materials with the exporter's custom properties."""
    defs = {m["name"]: m for m in gj["materials"]}
    for o in objs:
        for slot in o.material_slots:
            m = slot.material
            if m is None or m.get("lockdown_hero_mat"):
                continue
            base = re.sub(r"\.\d{3}$", "", m.name)
            d = defs.get(base)
            if d is None:
                continue
            pbr = d.get("pbrMetallicRoughness", {})
            col = tuple(round(float(v), 5) for v in pbr.get("baseColorFactor", [1, 1, 1, 1]))
            rough, metal = float(pbr.get("roughnessFactor", 1.0)), float(pbr.get("metallicFactor", 1.0))
            mode = d.get("alphaMode", "OPAQUE")
            kind = "decal" if mode == "MASK" else "cloth" if mode == "BLEND" else \
                "hero" if "baseColorTexture" in pbr else None
            key = (base, col, round(rough, 4), round(metal, 4), kind)
            if key in shared:
                slot.material = shared[key]
                if m.users == 0:
                    bpy.data.materials.remove(m)
                continue
            name = f"HERO_{base}"
            if name in bpy.data.materials:
                name = f"HERO_{base}_{tag}"
            m.name = name
            m["lockdown_tint"] = [1.0, 1.0, 1.0] if kind == "decal" else list(col[:3])
            m["lockdown_rough"] = rough
            m["lockdown_metal"] = metal
            if kind:
                m["lockdown_recipe"] = kind
            m[palette.STYLE_PROP] = 1
            m["lockdown_hero_mat"] = 1
            m.diffuse_color = (*col[:3], col[3])
            shared[key] = m


class Hero:
    """One placed GLB: visual objects baked to world space, its collision proxy and local frame."""

    def __init__(self, key, glb, name, origin, yaw, coll, shared, tag, scale=1.0):
        self.key, self.name = key, name
        self.origin = np.asarray(origin, float)            # game space (x, y, z)
        self.yaw, self.scale = yaw, scale
        self.ex = np.array([math.cos(yaw), 0.0, -math.sin(yaw)])
        self.ez = np.array([math.sin(yaw), 0.0, math.cos(yaw)])
        P = Matrix.Translation(Vector(g2b(self.origin).tolist())) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Scale(scale, 4)
        path = GLB_DIR / f"{glb}.glb"
        objs, imgs = _import(path, coll)
        _canon_images(imgs)
        _canon_materials(objs, _gltf_json(path), tag, shared)
        meshes = [o for o in objs if o.type == "MESH"]
        for o in objs:
            if o.type != "MESH":
                bpy.data.objects.remove(o)
        # the main body is the biggest mesh; others (the station's tarp) are cloth without physics
        meshes.sort(key=lambda o: -len(o.data.polygons))
        self.body, self.extras = meshes[0], meshes[1:]
        for o in meshes:
            o.matrix_world = P @ o.matrix_world
            o.data.transform(o.matrix_world)
            o.matrix_world = Matrix.Identity(4)
        self.body.name = name
        for i, o in enumerate(self.extras):
            o.name = f"{name}_{re.sub(r'[.0-9]+$', '', o.name) or 'part'}{i or ''}"
            o["lockdown_physics"] = "none"
        cobjs, _ = _import(GLB_DIR / f"{glb}-collision.glb", coll)
        for o in cobjs[1:]:
            bpy.data.objects.remove(o)
        proxy = cobjs[0]
        pts = [p * scale for p in self._parts_local(proxy)]
        self.local_parts = np.array([(p.min(0), p.max(0)) for p in pts])
        obbs = [self._obb(p) for p in pts]
        self.obb_c = np.array([o[0] for o in obbs])
        self.obb_r = np.array([o[1] for o in obbs])
        self.obb_h = np.array([o[2] for o in obbs])
        proxy.matrix_world = P @ proxy.matrix_world
        proxy.data.transform(proxy.matrix_world)
        proxy.matrix_world = Matrix.Identity(4)
        proxy.name = f"{name}·物理源"
        proxy.hide_render = True
        proxy.data.materials.clear()
        self.proxy = proxy
        self.body["lockdown_physics_source"] = proxy.name
        self.body["lockdown_collide_max"] = 14.0   # nothing walks above ~12 m; bullets use triangles
        for o in meshes + [proxy]:
            o["lockdown_recipe"] = "hero"
            o["lockdown_hero"] = key

    @staticmethod
    def _obb(p):
        """Tighter of the axis box and the PCA box: the tripod legs are long diagonal boxes."""
        lo, hi = p.min(0), p.max(0)
        best = ((lo + hi) / 2, np.eye(3), (hi - lo) / 2)
        c = p.mean(0)
        R = np.linalg.svd(p - c, full_matrices=False)[2]
        q = (p - c) @ R.T
        qlo, qhi = q.min(0), q.max(0)
        if np.prod(qhi - qlo) < 0.8 * np.prod(hi - lo):
            best = (c + ((qlo + qhi) / 2) @ R, R, (qhi - qlo) / 2)
        return best

    @staticmethod
    def _parts_local(o):
        """Loose parts of the collision mesh as local (glTF frame) vertex arrays."""
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.transform(o.matrix_world)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
        bm.faces.ensure_lookup_table()
        seen, out = set(), []
        for f in bm.faces:
            if f.index in seen:
                continue
            stack, verts = [f], []
            seen.add(f.index)
            while stack:
                g = stack.pop()
                verts.extend(v.co[:] for v in g.verts)
                for e in g.edges:
                    for h in e.link_faces:
                        if h.index not in seen:
                            seen.add(h.index)
                            stack.append(h)
            v = np.array(verts)
            out.append(np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1))   # blender import frame -> glTF/local
        bm.free()
        return out

    def to_local(self, p):
        d = np.asarray(p, float) - self.origin
        return np.stack([d[..., :] @ self.ex, d[..., 1], d[..., :] @ self.ez], -1)

    def to_world(self, p):
        p = np.asarray(p, float)
        return self.origin + p[..., 0:1] * self.ex + p[..., 1:2] * np.array([0, 1.0, 0]) + p[..., 2:3] * self.ez

    def hits(self, pts, pad=KEEP_OUT):
        """[points, parts] mask: game-space point inside a (padded) collision part box."""
        loc = self.to_local(np.atleast_2d(pts))
        q = np.einsum("nij,pnj->pni", self.obb_r, loc[:, None, :] - self.obb_c[None])
        return (np.abs(q) <= self.obb_h[None] + pad).all(-1)

    def blocked(self, pts, pad=KEEP_OUT, skip=None):
        """True if any game-space point lies inside a (padded) collision part."""
        inside = self.hits(pts, pad)
        if skip is not None:
            inside[:, skip] = False
        return bool(inside.any())


# ------------------------------------------------------------------ 3. guy cables
def _loose_parts(me):
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    _, vid = np.unique(np.round(co * 1000).astype(np.int64), axis=0, return_inverse=True)
    vid = vid.reshape(-1)
    parent = np.arange(vid.max() + 1)

    def find(x):
        r = x
        while parent[r] != r:
            r = parent[r]
        while parent[x] != r:
            parent[x], x = r, parent[x]
        return r
    polys = [list(p.vertices) for p in me.polygons]
    for p in polys:
        r0 = find(vid[p[0]])
        for v in p[1:]:
            r = find(vid[v])
            if r != r0:
                parent[r] = r0
    groups = {}
    for i, p in enumerate(polys):
        groups.setdefault(find(vid[p[0]]), []).append(i)
    out = []
    for fs in groups.values():
        vs = sorted({v for f in fs for v in polys[f]})
        out.append((fs, np.array(vs)))
    return co, out


def _rot_between(a, b):
    a, b = np.asarray(a, float), np.asarray(b, float)
    v, c = np.cross(a, b), float(np.dot(a, b))
    if np.linalg.norm(v) < 1e-9:
        return np.eye(3) if c > 0 else np.diag([1.0, -1.0, -1.0])
    vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + vx + vx @ vx * (1.0 / (1.0 + c))


def _swing_in(co, vs, avs, a_base, top, bot, h_att, hero, caster, margin=4.0):
    home = hero.origin[[0, 2]]
    flat = bot[[0, 2]] - home
    dist = float(np.linalg.norm(flat))
    flat /= dist
    for r in np.arange(dist - 1.0, 8.0, -1.0):
        x, z = home + flat * r
        gs = [caster.ground(*(home + flat * (r + m)), top[1]) for m in (0.0, margin)]
        if any(g is None or g < hero.origin[1] - 1.0 for g in gs):
            continue
        new_bot = np.array([x, gs[0] + h_att, z])
        d1 = new_bot - top
        if caster.cast(top, d1, float(np.linalg.norm(d1)) - 0.3) is not None:
            continue
        d0 = bot - top
        L0, L1 = float(np.linalg.norm(d0)), float(np.linalg.norm(d1))
        ax = d0 / L0
        R = _rot_between(ax, d1 / L1)
        rel = co[vs] - top
        sa = rel @ ax
        co[vs] = top + (sa[:, None] * (L1 / L0) * ax + (rel - sa[:, None] * ax)) @ R.T
        co[avs] = co[avs] - a_base + np.array([x, gs[0], z])
        return {"cable": "swung onto campus", "from": [round(float(v), 1) for v in bot[[0, 2]]],
                "at": [round(float(x), 1), round(float(gs[0]), 2), round(float(z), 1)]}
    return None


def reanchor_cables(hero, caster):
    """Guy cables that would pass through a roof or wall end there instead: the cable is shortened
    along its own axis and its ground anchor moves onto the surface, turned to face it."""
    me = hero.body.data
    co_b, parts = _loose_parts(me)
    co = b2g(co_b)
    mats = [s.material.name if s.material else "" for s in hero.body.material_slots]
    pmat = np.array([p.material_index for p in me.polygons])
    y0, k = hero.origin[1], hero.scale
    cables, blocks = [], []
    for fs, vs in parts:
        p = co[vs]
        lo, hi = p.min(0), p.max(0)
        name = mats[pmat[fs[0]]]
        if name.startswith("HERO_cable") and len(fs) <= 12 and np.linalg.norm(hi - lo) > 10 and lo[1] < y0 + 2.5 * k:
            cables.append(vs)
        elif hi[1] < y0 + 1.6 * k and max(hi - lo) < 3.5 * k:
            blocks.append((vs, lo, hi))
    moved, report = set(), []
    for vs in cables:
        p = co[vs]
        c = p.mean(0)
        axis = np.linalg.svd(p - c)[2][0]
        if axis[1] > 0:
            axis = -axis                          # top -> bottom
        s = (p - c) @ axis
        top, bot = c + axis * s.min(), c + axis * s.max()
        L = float(np.linalg.norm(bot - top))
        d = (bot - top) / L
        anchor = next((b for b in blocks if b[1][0] - 1.2 * k <= bot[0] <= b[2][0] + 1.2 * k
                       and b[1][2] - 1.2 * k <= bot[2] <= b[2][2] + 1.2 * k and not set(b[0].tolist()) & moved), None)
        if anchor is None:
            continue
        avs, alo, ahi = anchor
        a_base = np.array([(alo[0] + ahi[0]) / 2, alo[1], (alo[2] + ahi[2]) / 2])
        h_att = float(bot[1] - alo[1])
        hit = caster.cast(top, d, L - 0.3)
        if hit is None:
            g = caster.ground(bot[0], bot[2], bot[1] + 3.0)
            if g is None or g < y0 - 1.0:
                # the anchor lands off the campus plot (the backdrop ground sits 5 m down):
                # swing the cable about its top towards the hero until the anchor is on campus
                r = _swing_in(co, vs, avs, a_base, top, bot, h_att, hero, caster)
                if r is not None:
                    moved |= set(avs.tolist())
                    report.append(r)
                continue
            if abs(g - alo[1]) < 0.05:
                continue
            shift = np.array([0.0, g - alo[1], 0.0])
            co[avs] += shift
            ends = vs[s > s.max() - 0.3]
            co[ends] += shift
            moved |= set(avs.tolist())
            report.append({"cable": "ground", "dy": round(float(shift[1]), 2),
                           "at": [round(float(v), 1) for v in a_base]})
            continue
        H, n, owner, dist = hit
        E = H - d * (h_att / max(-float(d @ n), 0.25))
        scale = float(np.linalg.norm(E - top)) / L
        rel = (co[vs] - top) @ d
        co[vs] += d[None] * (rel * (scale - 1.0))[:, None]
        R = _rot_between((0, 1, 0), n) if n[1] < 0.9 else np.eye(3)
        new_base = E - n * h_att if n[1] < 0.9 else np.array([E[0], E[1] - h_att, E[2]])
        co[avs] = (co[avs] - a_base) @ R.T + new_base
        moved |= set(avs.tolist())
        report.append({"cable": owner, "at": [round(float(v), 1) for v in H], "wall": bool(n[1] < 0.9)})
    me.vertices.foreach_set("co", g2b(co).reshape(-1))
    me.update()
    return report


# ------------------------------------------------------------------ 4. E2 court frame and walls
def court_frame():
    o = bpy.data.objects[COURT]
    mw = np.array(o.matrix_world)
    v = b2g(np.array([mw[:3, :3] @ np.array(x.co) + mw[:3, 3] for x in o.data.vertices]))[:, [0, 2]]
    C = v.mean(0)
    w, ev = np.linalg.eigh((v - C).T @ (v - C))
    U = ev[:, 1] if ev[1, 1] < 0 else -ev[:, 1]     # long axis, pointing north (-z)
    V = np.array([-U[1], U[0]])                       # east
    return C, U, V


def _xz3(p, y):
    return np.array([p[0], y, p[1]])


def wall_side(C, tan, probe, rng, want, caster, y_g):
    """Fit the court face of one wing: wall point W(t) = C + t*tan + d(t)*probe, d = a + b*t.
    Probes at three heights (the nearest hit on the wanted body wins, so recessed glass bands do
    not count), a median-anchored robust line fit, then the longest run of inliers."""
    rec = []
    for t in np.arange(rng[0], rng[1] + 1e-6, 0.5):
        p = C + t * tan
        wall, near = None, None
        for dy in (6.0, 12.0, 18.0):
            h = caster.cast((p[0], y_g + dy, p[1]), (probe[0], 0, probe[1]), 45)
            if h is None:
                continue
            near = h[3] if near is None else min(near, h[3])
            if h[2].startswith(want):
                wall = h[3] if wall is None else min(wall, h[3])
        rec.append((t, wall, near))
    good = np.array([(t, w) for t, w, _ in rec if w is not None])
    sel = good[np.abs(good[:, 1] - np.median(good[:, 1])) < 1.5]
    for tol in (0.8, 0.4):
        b, a = np.polyfit(sel[:, 0], sel[:, 1], 1)
        sel = good[np.abs(good[:, 1] - (a + b * good[:, 0])) < tol]
    ts = sel[:, 0]
    runs, start = [], 0
    for i in range(1, len(ts) + 1):
        if i == len(ts) or ts[i] - ts[i - 1] > 1.6:
            runs.append((ts[start], ts[i - 1]))
            start = i
    t0, t1 = (float(v) for v in max(runs, key=lambda r: r[1] - r[0]))
    blocked = [t for t, w, n in rec if t0 <= t <= t1 and n is not None and n < a + b * t - 0.5]
    tw = tan + b * probe
    tw /= np.linalg.norm(tw)
    nb = probe - (probe @ tw) * tw
    nb /= np.linalg.norm(nb)
    side = {"C": C, "tan": tan, "probe": probe, "a": float(a), "b": float(b), "t0": t0, "t1": t1,
            "blocked": blocked, "Tw": tw, "N": -nb, "y_g": y_g,
            "Tw3": _xz3(tw, 0.0), "N3": _xz3(-nb, 0.0), "yaw": math.atan2(-tw[1], tw[0])}
    side["W"] = lambda t, s=side: s["C"] + t * s["tan"] + (s["a"] + s["b"] * t) * s["probe"]
    # roof height just behind the wall, per 0.5 m
    side["roof"] = {}
    for t in np.arange(t0, t1 + 1e-6, 0.5):
        q = side["W"](t) - side["N"] * 1.5
        h = caster.cast((q[0], 60.0, q[1]), (0, -1, 0), 80)
        side["roof"][round(t * 2) / 2] = float(h[0][1]) if h and h[0][1] > y_g + 6 else None
    return side


def _roof(side, t):
    return side["roof"].get(round(t * 2) / 2)


# ------------------------------------------------------------------ 5. mesh helpers (game space)
def _bar(mesh, a, b, size, mat, up=None):
    """Square-section member from a to b (four sides, no caps)."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    u = b - a
    L = np.linalg.norm(u)
    if L < 1e-3:
        return
    u /= L
    ref = np.array([0, 1.0, 0]) if abs(u[1]) < 0.9 else np.array([1.0, 0, 0])
    v = np.cross(u, ref) if up is None else np.asarray(up, float)
    v = v - (v @ u) * u
    v /= np.linalg.norm(v)
    w = np.cross(u, v)
    h = size / 2
    ring = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    pa = [a + h * (i * v + j * w) for i, j in ring]
    pb = [b + h * (i * v + j * w) for i, j in ring]
    for i in range(4):
        j = (i + 1) % 4
        mesh.face([pa[i], pa[j], pb[j], pb[i]], mat)


def _obox(mesh, c, u, v, w, hu, hv, hw, mat):
    """Oriented box; (u, v, w) right-handed unit axes, half sizes."""
    c, u, v, w = (np.asarray(x, float) for x in (c, u, v, w))
    P = {(i, j, k): c + i * hu * u + j * hv * v + k * hw * w for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)}
    for q in ([P[-1, 1, -1], P[-1, 1, 1], P[1, 1, 1], P[1, 1, -1]],     # +v
              [P[-1, -1, -1], P[1, -1, -1], P[1, -1, 1], P[-1, -1, 1]],   # -v
              [P[1, -1, -1], P[1, 1, -1], P[1, 1, 1], P[1, -1, 1]],       # +u
              [P[-1, -1, -1], P[-1, -1, 1], P[-1, 1, 1], P[-1, 1, -1]],   # -u
              [P[-1, -1, 1], P[1, -1, 1], P[1, 1, 1], P[-1, 1, 1]],       # +w
              [P[-1, -1, -1], P[-1, 1, -1], P[1, 1, -1], P[1, -1, -1]]):  # -w
        mesh.face(q, mat)


def _plate(mesh, p0, p1, across, width, thick, mat):
    """Plate whose top surface runs along the centreline p0 -> p1 (may slope), `across` horizontal."""
    p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
    u = p1 - p0
    L = np.linalg.norm(u)
    u /= L
    w = np.asarray(across, float)
    w = w - (w @ u) * u
    w /= np.linalg.norm(w)
    v = np.cross(w, u)
    if v[1] < 0:
        v, w = -v, -w
    c = (p0 + p1) / 2 - v * thick / 2
    _obox(mesh, c, u, v, w, L / 2, thick / 2, width / 2, mat)


def _samples(a, b, step=0.5):
    a, b = np.asarray(a, float), np.asarray(b, float)
    n = max(1, int(np.ceil(np.linalg.norm(b - a) / step)))
    return a[None] + (b - a)[None] * np.linspace(0, 1, n + 1)[:, None]


class Kit:
    """One K.Mesh per physics role; build() names them so physics_gen reads the role."""
    ROLES = {
        "post": "脚手架_立杆",        # solid thin posts
        "web": "脚手架_腹杆",         # ledgers, transoms, braces: drawn and shot, never walked into
        "deck": "脚手架_平台",        # walk-only plates
        "rail": "脚手架_护栏",        # rail colliders
        "toe": "脚手架_挡脚板",       # below step height
        "ramp": "楼梯塔_坡道",
        "landing": "楼梯塔_平台",
        "srail": "楼梯塔_护栏",
        "bridge": "栈桥_桥面",
        "brail": "栈桥_护栏",
        "truss": "斜撑桁架",          # non-solid (桁架), above reach
        "plate": "斜撑_屋面底座",
        "light": "脚手架_灯带",
    }

    def __init__(self, hero):
        self.hero = hero
        self.m = {k: K.Mesh() for k in self.ROLES}
        self.skipped = 0

    def clear(self, *segments, pad=KEEP_OUT, skip=None):
        pts = np.concatenate([_samples(a, b) for a, b in segments])
        if self.hero.blocked(pts, pad, skip):
            self.skipped += 1
            return False
        return True

    def build(self, prefix, coll):
        out = []
        for k, role in self.ROLES.items():
            o = self.m[k].build(f"{prefix}_{role}", coll)
            if o is None:
                continue
            o["lockdown_recipe"] = "hero"
            o["lockdown_hero"] = "E2"
            o["lockdown_collide_max"] = 14.0
            if k in ("truss", "light", "toe", "plate"):
                o["lockdown_physics"] = "none"
            out.append(o)
        return out


# ------------------------------------------------------------------ 6. scaffolds, stairs, gangways, struts
def bay_ts(side):
    t0, t1 = side["t0"] + 0.3, side["t1"] - 0.3
    n = max(1, int(math.ceil((t1 - t0) / BAY)))
    return [float(t) for t in np.linspace(t0, t1, n + 1) if all(abs(t - b) > 1.2 for b in side["blocked"])]


def mid_bays(ts, want):
    """Bay centres nearest `want` first: stairs and gangways cross the outer row between standards."""
    mids = [(a + b) / 2 for a, b in zip(ts, ts[1:]) if b - a < BAY + 0.6]
    return sorted(mids, key=lambda m: abs(m - want))


def scaffold_run(kit, side, M, ts, gaps=()):
    """Two-row pipe scaffold on one wall face, ground to 1.1 m above the roof."""
    y_g = side["y_g"]
    N, N3, yaw = side["N"], side["N3"], side["yaw"]
    std = []
    for t in ts:
        roof = _roof(side, t)
        if roof is None:
            continue
        top = roof + 1.1
        base = side["W"](t)
        pin, pout = base + ROW_IN * N, base + ROW_OUT * N
        for p in (pin, pout):
            a, b = _xz3(p, y_g), _xz3(p, top)
            if kit.clear((a, b)):
                kit.m["post"].box(((a + b) / 2).tolist(), (0.06, top - y_g, 0.06), M["black"], yaw=yaw,
                                  faces=("px", "nx", "pz", "nz"))
                kit.m["toe"].box([p[0], y_g + 0.02, p[1]], (0.28, 0.04, 0.28), M["steel"], yaw=yaw)
        std.append((t, pin, pout, top))
    levels = [y_g + LIFT * k for k in range(1, 8)]
    decks, has = 0, {}
    for i, (t, pin, pout, top) in enumerate(std):
        for L in levels:
            if L > top - 1.0:
                break
            a, b = _xz3(pin - 0.1 * N, L), _xz3(pout + 0.1 * N, L)
            if kit.clear((a, b)):
                _bar(kit.m["web"], a, b, 0.05, M["steel"])
        if i + 1 >= len(std):
            continue
        t2, pin2, pout2, top2 = std[i + 1]
        if t2 - t > BAY + 0.6:
            continue
        for k, L in enumerate(levels):
            if L > min(top, top2) - 1.0:
                break
            reach = L <= REACH
            gap = any(g0 - 0.2 < (t + t2) / 2 < g1 + 0.2 for g0, g1 in gaps) and reach
            # ledgers, inner and outer
            for pa, pb in ((pin, pin2), (pout, pout2)):
                a, b = _xz3(pa, L), _xz3(pb, L)
                if kit.clear((a, b)):
                    _bar(kit.m["web"], a, b, 0.05, M["steel"])
            # deck plate between the rows
            c0, c1 = (pin + pout) / 2, (pin2 + pout2) / 2
            corners = [_xz3(p, L) for p in (pin - 0.15 * N, pout + 0.15 * N, pin2 - 0.15 * N, pout2 + 0.15 * N)]
            # the plate itself may pass a tower leg closely; the walkway between the rows (player
            # radius) must be clear, so a deck only drops out where a leg crosses the walk
            if kit.clear((corners[0], corners[1]), (corners[2], corners[3]), (corners[0], corners[2]),
                         (corners[1], corners[3]), pad=0.05) and \
                    kit.clear((_xz3(c0, L + 0.4), _xz3(c1, L + 0.4)), (_xz3(c0, L + 1.7), _xz3(c1, L + 1.7)), pad=0.32):
                _plate(kit.m["deck"], _xz3(c0, L), _xz3(c1, L), N3, ROW_OUT - ROW_IN + 0.3, 0.06, M["charcoal"])
                decks += 1
                has[i, k] = (pin, pout, pin2, pout2)
                # toe board and guard rail on the outer row (open where a stair or gangway lands)
                ta, tb = _xz3(pout + 0.05 * N, L + 0.08), _xz3(pout2 + 0.05 * N, L + 0.08)
                ra, rb = _xz3(pout, L + 1.0), _xz3(pout2, L + 1.0)
                if kit.clear((ta, tb), pad=0.05):
                    _bar(kit.m["toe"], ta, tb, 0.15, M["yellow"], up=(0, 1, 0))
                if not gap and kit.clear((ra, rb), pad=0.05):
                    _bar(kit.m["rail" if reach else "web"], ra, rb, 0.05, M["orange"])
                    if reach and k % 2 == 1:
                        la, lb = _xz3(pout + 0.04 * N, L + 0.12), _xz3(pout2 + 0.04 * N, L + 0.12)
                        _bar(kit.m["light"], la, lb, 0.04, M["light"], up=(0, 1, 0))
            # outer-face diagonal brace every third bay
            if i % 3 == 0:
                lo_y = y_g if k == 0 else levels[k - 1]
                a, b = (_xz3(pout, lo_y), _xz3(pout2, L)) if k % 2 == 0 else (_xz3(pout2, lo_y), _xz3(pout, L))
                a, b = a + 0.06 * N3, b + 0.06 * N3
                if kit.clear((a, b)):
                    _bar(kit.m["web"], a, b, 0.05, M["acid"])
    # a deck that stops (run end, or a tower leg through the walk) gets a closing rail across it
    ends = 0
    for (i, k), (pin, pout, pin2, pout2) in has.items():
        L = levels[k]
        for nb, (pa, pb) in ((i - 1, (pin, pout)), (i + 1, (pin2, pout2))):
            if (nb, k) in has:
                continue
            for h in (0.5, 1.0):
                a, b = _xz3(pa - 0.1 * N, L + h), _xz3(pb + 0.1 * N, L + h)
                if kit.clear((a, b), pad=0.05):
                    _bar(kit.m["rail" if L <= REACH else "web"], a, b, 0.05, M["orange"])
            ends += 1
    return {"standards": len(std), "decks": decks, "endRails": ends}


def stair_tower(kit, side, t0, M):
    """Switchback scaffold stair beside the outer row: ground -> 4.4 -> 8.8, landings at both ends.
    Lane A (next to the scaffold) climbs along +t, lane B returns; the 4.4 / 8.8 landings at the
    t0 end meet the scaffold decks."""
    y_g, N, N3 = side["y_g"], side["N"], side["N3"]
    o1 = ROW_OUT + 0.15
    lanes = {"A": o1 + LANE / 2, "B": o1 + LANE * 1.5}

    def P(t, off, y):
        return _xz3(side["W"](t) + off * N, y)
    tA, tB = t0 + LANE, t0 + STAIR_LEN - LANE
    flights = [("A", tA, tB, 0.0, 2.2), ("B", tB, tA, 2.2, 4.4), ("A", tA, tB, 4.4, 6.6), ("B", tB, tA, 6.6, 8.8)]
    for lane, ta, tb, ya, yb in flights:
        _plate(kit.m["ramp"], P(ta, lanes[lane], y_g + ya), P(tb, lanes[lane], y_g + yb), N3, LANE - 0.1, 0.1, M["charcoal"])
    for y in (2.2, 6.6):        # far landings
        _plate(kit.m["landing"], P(tB, o1 + LANE, y_g + y), P(t0 + STAIR_LEN, o1 + LANE, y_g + y), N3, 2 * LANE, 0.1, M["charcoal"])
    for y in (4.4, 8.8):        # near landings, meet the scaffold decks
        _plate(kit.m["landing"], P(t0, o1 + LANE - 0.15, y_g + y), P(tA, o1 + LANE - 0.15, y_g + y), N3, 2 * LANE + 0.3, 0.1, M["charcoal"])
    out_off = o1 + 2 * LANE
    # outer rails follow every flight and the far landings; the middle rail splits the lanes
    for lane, ta, tb, ya, yb in flights:
        off = out_off if lane == "B" else o1 + LANE
        _bar(kit.m["srail"], P(ta, off, y_g + ya + 1.0), P(tb, off, y_g + yb + 1.0), 0.05, M["orange"])
    for y in (2.2, 4.4, 6.6, 8.8):
        ta, tb = (tB, t0 + STAIR_LEN) if y in (2.2, 6.6) else (t0, tA)
        if y != 8.8:     # the top landing opens onto the gangway to the tower deck
            _bar(kit.m["srail"], P(ta, out_off, y_g + y + 1.0), P(tb, out_off, y_g + y + 1.0), 0.05, M["orange"])
        tend = t0 + STAIR_LEN if y in (2.2, 6.6) else t0
        _bar(kit.m["srail"], P(tend, o1, y_g + y + 1.0), P(tend, out_off, y_g + y + 1.0), 0.05, M["orange"])
    # posts on the outer edge and the far end; none on the lane divider (the landings turn there)
    for t, off in [(t, out_off) for t in (t0, tA, tB, t0 + STAIR_LEN)] + [(t0 + STAIR_LEN, o1)]:
        a, b = P(t, off, y_g), P(t, off, y_g + 10.0)
        kit.m["post"].box(((a + b) / 2).tolist(), (0.07, 10.0, 0.07), M["black"],
                          yaw=side["yaw"], faces=("px", "nx", "pz", "nz"))
    clear = kit.clear((P(t0, o1, y_g + 1.0), P(t0 + STAIR_LEN, out_off, y_g + 9.8)),
                      (P(t0, out_off, y_g + 1.0), P(t0 + STAIR_LEN, o1, y_g + 9.8)))
    return (t0, tA), out_off, clear


def gangway(kit, side, t, off, hero, M, deck_part, dry=False):
    """Walkway at the tower deck level (8.8 m) from a scaffold / landing edge straight to the deck."""
    y_g, N = side["y_g"], side["N"]
    y = y_g + 8.8
    start = side["W"](t) + off * N
    # march along N until the point is over the tower deck (local deck AABB)
    lo, hi = hero.local_parts[deck_part]
    end = None
    for s in np.arange(0.2, 25.0, 0.1):
        q = hero.to_local(_xz3(start + s * N, y))
        if lo[0] + 0.3 <= q[0] <= hi[0] - 0.3 and lo[2] + 0.25 <= q[2] <= hi[2] - 0.3:
            end = start + s * N
            break
    if end is None:
        return "no deck"
    a, b = _xz3(start - 0.15 * N, y + 0.02), _xz3(end, y + 0.02)
    width = 1.5
    Tw = side["Tw3"]
    # the walk: both edges and the centre, on to 1.2 m over the deck, must be clear of tower parts
    over = _xz3(end + 1.2 * N, y + 0.02)
    segs = [(a + e * Tw + (0, h, 0), over + e * Tw + (0, h, 0)) for e in (-0.55, 0.0, 0.55) for h in (0.4, 1.6)]
    if not kit.clear(*segs, pad=0.12, skip=[deck_part]):
        hit = hero.hits(np.concatenate([_samples(p, q) for p, q in segs]), 0.12).any(0)
        hit[deck_part] = False
        return "blocked by parts " + ",".join(map(str, np.nonzero(hit)[0].tolist()))
    if dry:
        return round(float(np.linalg.norm(b - a)), 1)
    _plate(kit.m["bridge"], a, b, Tw, width, 0.1, M["steel"])
    for sgn in (-1, 1):
        ra = a + sgn * Tw * (width / 2) + (0, 1.0, 0)
        rb = b + sgn * Tw * (width / 2) + (0, 1.0, 0)
        _bar(kit.m["brail"], ra, rb, 0.05, M["fluoro"])
        _bar(kit.m["toe"], a + sgn * Tw * (width / 2) + (0, 0.1, 0), b + sgn * Tw * (width / 2) + (0, 0.1, 0),
             0.15, M["yellow"], up=(0, 1, 0))
        for q in _samples(ra, rb, 1.6):
            kit.m["post"].box((q - (0, 0.5, 0)).tolist(), (0.05, 1.0, 0.05), M["black"], faces=("px", "nx", "pz", "nz"))
    return round(float(np.linalg.norm(b - a)), 1)


def strut(kit, side, t, hero, M, collar_y):
    """Trussed strut from the roof edge behind the wall to the shaft collar."""
    roof = _roof(side, t)
    if roof is None:
        return None
    N = side["N"]
    foot = _xz3(side["W"](t) - 2.2 * N, roof)
    o = hero.origin
    dxz = foot[[0, 2]] - o[[0, 2]]
    dxz /= np.linalg.norm(dxz)
    head = np.array([o[0] + dxz[0] * 4.3, collar_y, o[2] + dxz[1] * 4.3])
    axis = head - foot
    side_v = np.cross(axis, (0, 1, 0))
    side_v /= np.linalg.norm(side_v)
    up = np.cross(side_v, axis / np.linalg.norm(axis))
    for sgn in (-1, 1):
        a, b = foot + sgn * 0.6 * side_v + (0, 0.5, 0), head + sgn * 0.6 * side_v
        _bar(kit.m["truss"], a, b, 0.32, M["white"], up=up)
    L = np.linalg.norm(axis)
    n = max(2, int(L / 2.4))
    for i in range(n):
        f0, f1 = i / n, (i + 1) / n
        a = foot + axis * f0 + (0, 0.5 * (1 - f0), 0) + (-1 if i % 2 else 1) * 0.6 * side_v
        b = foot + axis * f1 + (0, 0.5 * (1 - f1), 0) + (1 if i % 2 else -1) * 0.6 * side_v
        _bar(kit.m["truss"], a, b, 0.14, M["yellow"], up=up)
    kit.m["plate"].box((foot + (0, 0.15, 0)).tolist(), (2.0, 0.3, 2.0), M["black"],
                       yaw=side["yaw"])
    kit.m["plate"].box((foot + (0, 0.6, 0)).tolist(), (0.6, 0.9, 1.6), M["yellow"],
                       yaw=math.atan2(-side_v[2], side_v[0]))
    return [round(float(v), 1) for v in foot]


def collar(kit, hero, y, M):
    """Steel band round the shaft where the struts land."""
    for x, z, sx, sz in ((0, 4.15, 9.0, 0.8), (0, -4.15, 9.0, 0.8), (4.15, 0, 0.8, 7.5), (-4.15, 0, 0.8, 7.5)):
        c = hero.to_world(np.array([x, y - hero.origin[1], z]))
        kit.m["truss"].box(c.tolist(), (sx, 1.4, sz), M["steel"], yaw=hero.yaw)


# ------------------------------------------------------------------ 7. overlaps
def clear_overlaps(objs, log, keep=()):
    """Small things (lamps, benches, trees, style-kit dressing) that the new geometry runs through go."""
    dg = bpy.context.evaluated_depsgraph_get()
    trees = []
    lo_all, hi_all = [], []
    for o in objs:
        d = extract(o, dg, want_uv=False)
        if d is None:
            continue
        trees.append(BVHTree.FromPolygons(d["pos"].tolist(), d["tris"].tolist(), all_triangles=True))
        lo_all.append(d["pos"].min(0))
        hi_all.append(d["pos"].max(0))
    lo, hi = np.min(lo_all, 0) - 0.5, np.max(hi_all, 0) + 0.5
    hero_names = {o.name for o in objs}
    gone, kept, cut = [], [], {}
    for o in list(candidates(bpy.context.scene)):
        if o.name in hero_names or o.name.startswith("HERO_") or o.name in keep:
            continue
        a, b = _bounds(o)
        if (b < lo).any() or (a > hi).any() or b[1] < 0.8:
            continue
        d = extract(o, dg, want_uv=False)
        if d is None:
            continue
        t = BVHTree.FromPolygons(d["pos"].tolist(), d["tris"].tolist(), all_triangles=True)
        if not any(t.overlap(h) for h in trees):
            continue
        size = d["pos"].max(0) - d["pos"].min(0)
        if o.name.startswith("MX_") and max(size) >= 12.0 and o.type == "MESH" and not o.modifiers:
            cut[o.name] = _cut_parts(o, trees)        # a whole facade / roof kit: only the parts hit
        elif o.name.startswith("MX_") or _tree(o) or max(size) < 12.0:
            gone.append(o.name)
        else:
            kept.append(o.name)
    _remove(gone)
    log(f"heroes: removed {len(gone)} overlapping props, trimmed {cut}; big overlaps kept: {kept[:12]}")
    return {"removed": gone, "trimmedFaces": cut, "bigOverlaps": kept}


def _cut_parts(o, trees):
    """Delete the loose parts of a style-kit mesh that the new geometry runs through."""
    me = o.data
    mw = np.array(o.matrix_world)
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    g = b2g(co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3])
    t = BVHTree.FromPolygons(g.tolist(), [list(p.vertices) for p in me.polygons])
    hit = set()
    for h in trees:
        hit |= {a for a, _ in t.overlap(h)}
    if not hit:
        return 0
    _, parts = _loose_parts(me)
    kill = sorted({f for fs, _ in parts if hit.intersection(fs) for f in fs})
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in kill], context="FACES")
    bm.to_mesh(me)
    bm.free()
    return len(kill)


# ------------------------------------------------------------------ 8. build
def _collection():
    coll = bpy.data.collections.get(HERO_COLL) or bpy.data.collections.new(HERO_COLL)
    if coll.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects):
        bpy.data.objects.remove(o)
    return coll


def place_station(coll, shared, caster):
    x, z, yaw = N1_SITE
    y = caster.ground(x, z)
    station = Hero("N1", "research-station-v2", N1_NAME, (x, y, z), math.radians(yaw), coll, shared, "RS", N1_SCALE)
    return station, {"glb": "research-station-v2.glb", "at": [x, round(y, 2), z], "yaw": yaw, "scale": N1_SCALE,
                     "cables": reanchor_cables(station, caster)}


def move_station(log):
    """The station alone, on a styled blend that already has it: taken down and put up again at N1_SITE."""
    coll = bpy.data.collections[HERO_COLL]
    old = [o for o in coll.objects if o.name.startswith(N1_NAME)]
    shared = {}
    for o in old:                                       # the new import takes over the old one's materials
        for m in (s.material for s in o.material_slots):
            if m is not None:
                m.name = m.name + "~old"
        me = o.data
        bpy.data.objects.remove(o)
        if me.users == 0:
            bpy.data.meshes.remove(me)
    for m in [m for m in bpy.data.materials if m.name.endswith("~old")]:
        if m.users == 0:
            bpy.data.materials.remove(m)
        else:
            m.name = m.name[:-4]                        # shared with the relay tower
    bpy.context.view_layer.update()
    caster = Caster([(np.array([-90.0, -10, -200]), np.array([150.0, 120, 30]))])
    station, report = place_station(coll, shared, caster)
    report["overlaps"] = clear_overlaps([station.proxy], log)
    log("station:", json.dumps(report, ensure_ascii=False))
    return report


def build(log):
    coll = _collection()
    C, U, V = court_frame()
    caster = Caster([(np.array([-60.0, -10, -200]), np.array([110.0, 120, -60])),
                     (np.array([-10.0, -10, -30]), np.array([120.0, 120, 100]))])
    shared = {}
    report = {}
    # --- N1 research station
    station, report["N1"] = place_station(coll, shared, caster)
    # --- E2 relay tower
    o2 = C + TOWER_SHIFT[0] * U + TOWER_SHIFT[1] * V
    y_g = caster.ground(o2[0], o2[1])
    tyaw = math.atan2(-U[1], U[0])
    tower = Hero("E2", "relay-tower-v2", "HERO_E2_中继塔", (o2[0], y_g, o2[1]), tyaw, coll, shared, "RT")
    cables = reanchor_cables(tower, caster)
    # --- court faces
    W = wall_side(C, U, -V, (-26, 22), "V32_B08b_", caster, y_g)
    E = wall_side(C, U, V, (-26, 22), "V32_B08c_", caster, y_g)
    S = wall_side(C, V, -U, (-18, 20), "V32_B08_", caster, y_g)
    M = RCP.materials()
    M = dict(M)
    M["light"] = bpy.data.materials.get("MX_灯带_酸绿") or M["acid"]
    kit = Kit(tower)
    deck = int(np.argmax([(hi[0] - lo[0]) * (hi[2] - lo[2]) * (6 < lo[1] < 9) for lo, hi in tower.local_parts]))
    stairs = {"W": -14.0, "E": -6.0}
    gw_extra = {"W": [5.0], "E": [], "S": [0.0]}
    runs, gws, struts, stair_rep = {}, [], [], {}
    for key, side in (("W", W), ("E", E), ("S", S)):
        ts = bay_ts(side)
        out_off = ROW_OUT + 0.15 + 2 * LANE

        def pick(want, off):
            for m in mid_bays(ts, want)[:8]:
                if isinstance(gangway(kit, side, m, off, tower, M, deck, dry=True), float):
                    return m
            return mid_bays(ts, want)[0]
        gaps, st = [], None
        gx = [pick(t, ROW_OUT + 0.15) for t in gw_extra[key]]
        if key in stairs:
            st = pick(stairs[key] + LANE / 2, out_off) - LANE / 2
            gaps.append((st, st + LANE))
        gaps += [(t - 0.9, t + 0.9) for t in gx]
        runs[key] = scaffold_run(kit, side, M, ts, gaps)
        if st is not None:
            (g0, g1), out_off, ok = stair_tower(kit, side, st, M)
            stair_rep[key] = {"t0": round(st, 2), "clear": ok}
            gws.append((key, gangway(kit, side, (g0 + g1) / 2, out_off, tower, M, deck)))
        for t in gx:
            gws.append((key, gangway(kit, side, t, ROW_OUT + 0.15, tower, M, deck)))
    collar_y = y_g + 40.4
    for key, side, ts in (("W", W, (-10.0, 1.0)), ("E", E, (-10.0, 6.0)), ("S", S, (-8.0, 8.0))):
        for t in ts:
            f = strut(kit, side, t, tower, M, collar_y)
            if f:
                struts.append({"side": key, "foot": f})
    collar(kit, tower, collar_y, M)
    scaffold_objs = kit.build("HERO_E2", coll)
    report["E2"] = {"glb": "relay-tower-v2.glb", "at": [round(float(o2[0]), 2), round(y_g, 2), round(float(o2[1]), 2)],
                    "yaw": round(math.degrees(tyaw), 2), "cables": cables,
                    "walls": {k: {"t": [round(s["t0"], 1), round(s["t1"], 1)], "d": [round(s["a"], 2), round(s["b"], 4)],
                                  "blocked": len(s["blocked"])} for k, s in (("W", W), ("E", E), ("S", S))},
                    "scaffold": runs, "stairs": stair_rep, "gangways": gws, "struts": struts,
                    "keepOutSkips": kit.skipped,
                    "objects": [o.name for o in scaffold_objs]}
    report["overlaps"] = {"N1": clear_overlaps([station.proxy], log),
                          "E2": clear_overlaps([tower.proxy, *scaffold_objs], log)}
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in coll.objects if not o.hide_render)
    report["triangles"] = tris
    log(f"heroes: station at {report['N1']['at']} yaw {yaw}°, tower at {report['E2']['at']} yaw "
        f"{report['E2']['yaw']}°, scaffold {runs}, gangways {gws}, struts {len(struts)}, "
        f"cables N1 {len(report['N1']['cables'])} E2 {len(cables)}, {tris} triangles")
    return report


if __name__ == "__main__":
    # Blender -b lockdown-marathon.blend --python tools/map/heroes.py [-- --out x.blend]: moves the station only
    from common import STYLED_BLEND, script_args
    args = script_args()
    out = args[args.index("--out") + 1] if "--out" in args else None
    move_station(lambda *a: print("[heroes]", *a, flush=True))
    bpy.ops.wm.save_as_mainfile(filepath=out or str(STYLED_BLEND), compress="--out" not in args)
