"""Link works: the workshop grows out of the hall into its neighbours and ships through B12.

Runs inside Blender after west_works.py (whose kit and parts it reuses) on the styled blend:

  gallery   B12, the link between B09 and B08b, rebuilt as one straight transport gallery: 54 m long, 11.3 m clear,
            floor at 8.5 m, two side bays, ribbon windows, pipes and a monorail under the roof, a conveyor
  B09       the second floor hollowed out: the hall's bridge walks in at the west, the gallery leaves at the east
  B08b      a dispatch room behind the gallery's east end, open to the corridor that leads to the relay-tower court
  B09b      ground floor and second floor made one workshop, with two decks, stairs and a ring bridge to B09
  yards     B10's column floor and B09's ground floor as stores; stores on the research station's old site

All colliders come from simple hidden boxes. `run()` can be repeated: it rebuilds its own collection.

  Blender -b x.blend --python tools/map/link_works.py -- --out y.blend
"""
import json
import math
import os
import re
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import OFFSET_X, OFFSET_Y, STYLED_BLEND, script_args, world_matrix  # noqa: E402
import tower_district as TD  # noqa: E402
import west_kit as W  # noqa: E402
import west_works as WW  # noqa: E402
from west_kit import UP, Y0, Frame, Path, bend, flat, pierced, ring, sweep, tube  # noqa: E402
from west_works import F9, FB, FLOOR2, arc, beam, crate, shelf, cabinet_row, tyre, xz  # noqa: E402

COLL = "96_LINK_运输连廊与车间扩建"
PRE = "LW"
FL = Frame((-25.77, 50.87), (0.9775, -0.2110))      # gallery: x from B09's east wall to B08b, z = 0 on its axis
F8 = Frame((24.47, 27.82), (0.978, -0.2076))        # B08b: x into the building, z along its west wall
FR = Frame(tuple(FB(0, 0, 13.0)[[0, 2]]), (FB.x[2], -FB.x[0]))   # B09b turned: x = 13 - FB.z, z = FB.x
F10 = Frame((-97.7, 42.8), (0.981, -0.1965))        # B10's column grid: 6.93 m by 13.25 m
FN = Frame((26.0, -132.0), (0.9397, -0.3420))       # old site of the research station
GL = 53.9                                           # length of the gallery
DECK_X = 12.0                                       # world x where the old gangway V38 now ends
LAND_X = 17.6                                       # and where its north rail starts, east of the landing
A0 = 11.95                                          # F8.z of the gallery's axis

GONE = re.compile("|".join((
    r"^V25_连廊", r"^V27_连廊", r"^V28_连廊", r"^BR16_", r"^V31_B12底层承重_", r"^Study_B12_",
    r"^MX_F(014|015|016|017|021|022|023|024|025|026|027|029|030|034|036|037|038|039|040|041|042|044|045|046|054|055|057|058|059|062|063)_",
    r"^V47_B08b_西立面", r"^V40_B08b_云梯入口门洞_墙面接口1", r"^V40_B08b_地面步梯真实入口", r"^V40_B09_斜墙真实互通段_",
    r"^V40_B09_连廊入口1_", r"^V40_B09_原有连廊接驳1_", r"^V40_B09_墙侧承托1$", r"^V32_B09b南侧_落地承重墙$", r"^MX_F00[67]_")))
OLD_WALK = re.compile(r"^V38_云梯_B08至B09_(栏杆立柱|侧向支撑|红色连接件|落地支撑排架)")


def log(*a):
    print("[link]", *a, flush=True)


# ------------------------------------------------------------------ clearing
def _centre(o):
    p = [world_matrix(o) @ Vector(c) for c in o.bound_box]
    return sum(v.x for v in p) / 8 - OFFSET_X


def clear(report):
    gone = [o for o in bpy.data.objects if GONE.match(o.name)]
    for o in bpy.data.objects:                                  # parts of the old gangway inside the gallery
        if OLD_WALK.match(o.name):
            north = o.name.startswith("V38_云梯_B08至B09_栏杆立柱-1_")
            if _centre(o) < (LAND_X if north else DECK_X):
                gone.append(o)
    report["removed"] = len(gone)
    for o in gone:
        bpy.data.objects.remove(o)
    # its deck, pipes and rails are pulled back to the landing
    d = np.array([52.2, 2.95]) / 52.2
    for o in bpy.data.objects:
        if not o.name.startswith(("V38_云梯_B08至B09_深色格栅桥面", "V38_云梯_B08至B09_底部管线", "V38_云梯_B08至B09_扶手")):
            continue
        end = LAND_X if o.name.startswith("V38_云梯_B08至B09_扶手-1") else DECK_X
        M = world_matrix(o)
        inv = M.inverted()
        if o.type == "CURVE":
            pts = [p for sp in o.data.splines for p in (sp.points or sp.bezier_points)]
        else:
            if o.data.users > 1:
                o.data = o.data.copy()
            pts = list(o.data.vertices)
        for p in pts:
            g = TD._game(M, p.co.xyz)
            if g[0] < end - 0.8:
                q = inv @ Vector((end + OFFSET_X, -(g[2] + (end - g[0]) * d[1] + OFFSET_Y), g[1]))
                p.co = (*q, 1.0) if len(p.co) == 4 else q
    # marks painted on faces that are gone
    dead_total = 0
    for o in [o for o in bpy.data.objects if o.type == "MESH" and
              (o.name.startswith("RCP_") and o.name.endswith("贴花") or o.name in ("TD_墙面图形贴花", "TD_警示贴花"))]:
        M = world_matrix(o)
        bm = bmesh.new()
        bm.from_mesh(o.data)
        dead = []
        for f in bm.faces:
            g = TD._game(M, f.calc_center_median())
            a, b, c = FL.local(g), FB.local(g), F8.local(g)
            if g[1] > 4.5 and (-1 < a[0] < GL + 0.6 and abs(a[2]) < 10.2) or (-1 < b[0] < 39 and 11.5 < b[2] < 15) or \
                    (g[1] > 4.5 and -0.8 < c[0] < 0.4 and 3 < c[2] < 20.5) or (g[1] > 4.5 and 9 < g[0] < 19.5 and 29.5 < g[2] < 33.5):
                dead.append(f)
        if dead:
            dead_total += len(dead)
            bmesh.ops.delete(bm, geom=dead, context="FACES")
            bm.to_mesh(o.data)
        bm.free()
    report["decalsRemoved"] = dead_total


def legacy_drop(colliders):
    """-> (ids, boxes[N,2,3]): small parts removed here that the legacy runtime still draws."""
    ids, out = set(), []
    for c in colliders:
        n = c["id"]
        if n in bpy.data.objects or not (GONE.match(n) or OLD_WALK.match(n)):
            continue
        ids.add(n)
        lo, hi = np.array([c["minX"], c["minY"], c["minZ"]]), np.array([c["maxX"], c["maxY"], c["maxZ"]])
        if (hi - lo).max() < 3.2:
            out.append((lo - 0.03, hi + 0.03))
    return ids, np.array(out).reshape(-1, 2, 3)


def _open_mesh(me, M, F, axis, at, s, y):
    """Deletes the part of one wall inside a rectangle: `at` = range along the wall's normal axis."""
    Minv, M3t = M.inverted(), M.to_3x3().transposed()
    other = 2 if axis == 0 else 0
    bm = bmesh.new()
    bm.from_mesh(me)

    def mine():
        return [f for f in bm.faces if all(at[0] < F.local(TD._game(M, v.co))[axis] < at[1] for v in f.verts)]
    for v in s:
        p = F(0, 0, v) if other == 2 else F(v, 0, 0)
        TD._cut(bm, mine(), *TD.CB._to_local(Minv, M3t, p, F.z if other == 2 else F.x))
    for v in y:
        TD._cut(bm, mine(), *TD.CB._to_local(Minv, M3t, (0, v, 0), (0, 1, 0)))
    dead = []
    for f in mine():
        q = F.local(TD._game(M, f.calc_center_median()))
        if s[0] < q[other] < s[1] and y[0] < q[1] < y[1]:
            dead.append(f)
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(me)
    bm.free()
    return len(dead)


def _applied(o):
    dg = bpy.context.evaluated_depsgraph_get()
    if o.modifiers:
        o.data = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)
        o.modifiers.clear()
    elif o.data.users > 1:
        o.data = o.data.copy()


def open_body(name, cuts, report):
    """Openings through a solid building; its colliders follow the opened mesh."""
    o = bpy.data.objects[name]
    if o.get("lockdown_link_cut"):
        return
    _applied(o)
    n = [_open_mesh(o.data, world_matrix(o), *c) for c in cuts]
    src = bpy.data.objects.get(o.get("lockdown_physics_source", ""))
    if src is not None:
        _applied(src)
        for c in cuts:
            _open_mesh(src.data, world_matrix(src), *c)
    elif "lockdown_physics" in o:
        del o["lockdown_physics"]
    o["lockdown_link_cut"] = 1
    report.setdefault("opened", {})[name] = n


def lift_body(name, y, report):
    """Takes everything below y off a solid block."""
    o = bpy.data.objects[name]
    if o.get("lockdown_link_cut"):
        return
    _applied(o)
    M = world_matrix(o)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    co, no = TD.CB._to_local(M.inverted(), M.to_3x3().transposed(), (0, y, 0), (0, 1, 0))
    TD._cut(bm, list(bm.faces), co, no)
    dead = [f for f in bm.faces if TD._game(M, f.calc_center_median())[1] < y]
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(o.data)
    bm.free()
    if "lockdown_physics" in o:
        del o["lockdown_physics"]
    o["lockdown_link_cut"] = 1
    report.setdefault("opened", {})[name] = len(dead)


# ------------------------------------------------------------------ small tools
def quad(mesh, q, mat, out, uv=None):
    """Quad turned so that it faces `out`."""
    q = [np.asarray(p, float) for p in q]
    n = np.cross(q[1] - q[0], q[2] - q[0])
    if np.linalg.norm(n) < 1e-9:
        n = np.cross(q[2] - q[0], q[3] - q[0])
    if n @ np.asarray(out, float) < 0:
        q, uv = q[::-1], uv[::-1] if uv else None
    mesh.face(q, mat, uv, exact=uv is not None)


SIGN = {"N": -1, "S": 1, "E": -1, "W": 1}                      # viewer's s = sign * local coordinate


def view(face, h):
    """Opening given in local coordinates (a, b, y0, y1, r) as the viewer of `face` sees it."""
    a, b = sorted((SIGN[face] * h[0], SIGN[face] * h[1]))
    return (a, b, *h[2:])


def panel(mesh, F, face, at, a, b, lo, hi, holes, mat, **kw):
    p = F.plane(mesh, face, at)
    a, b = sorted((SIGN[face] * a, SIGN[face] * b))
    pierced(mesh, p, a, b, lo, hi, [view(face, h) for h in holes], mat, **kw)
    return p


def frame_hole(Y, F, face, at, h, w=0.3, front=0.16, back=-0.5, mat="black", glow="glow", foot=None):
    p, v = F.plane(Y.gear, face, at), view(face, h)
    ring(Y.gear, p, v, w, front, back, Y.M[mat], lo=foot)
    if glow:
        ring(Y.light, F.plane(Y.light, face, at), v, 0.06, front + 0.016, front + 0.003, Y.M[glow], lo=foot, grow=w, closed=False)


def wall_solid(Y, F, axis, n0, n1, a, b, lo, hi, holes=()):
    """Boxes of a wall with openings: n0..n1 its thickness along `axis` ('x' or 'z'), a..b its run."""
    e = sorted({a, b} | {v for h in holes for v in h[:2] if a < v < b})
    for s0, s1 in zip(e, e[1:]):
        m = (s0 + s1) / 2
        y = lo
        for h in sorted((h for h in holes if h[0] < m < h[1]), key=lambda h: h[2]) + [(0, 0, hi, hi)]:
            if h[2] - y > 0.05:
                if axis == "x":
                    Y.block(F, n0, n1, y, h[2], s0, s1)
                else:
                    Y.block(F, s0, s1, y, h[2], n0, n1)
            y = max(y, h[3])


def deck_plate(Y, F, x0, x1, z0, z1, top, sides="NSEW", trim="w_acid", mat="w_perfdark"):
    M = Y.M
    F.box(Y.deck, x0, x1, top - 0.06, top, z0, z1, M[mat], faces=("top",))
    F.box(Y.deck, x0, x1, top - 0.3, top - 0.05, z0, z1, M["w_dark"], faces=("bottom",))
    for f, (a, b, c, d) in {"N": (x0, x1, z0, z0), "S": (x0, x1, z1, z1), "W": (x0, x0, z0, z1), "E": (x1, x1, z0, z1)}.items():
        if f in sides:
            w = 0.05
            F.box(Y.deck, a - (w if f == "W" else 0), b + (w if f == "E" else 0), top - 0.36, top + 0.02, c - (w if f == "N" else 0), d + (w if f == "S" else 0), M[trim])
    Y.deck_box(F, x0, x1, z0, z1, top)


def flight(Y, F, x0, x1, z0, y0, z1, y1):
    """Straight stair along F's z."""
    k, acid = Y.M["black"], Y.M["acid"]
    n = int(round((y1 - y0) / 0.178))
    d = 1 if z1 > z0 else -1
    for i in range(n):
        y = y0 + (y1 - y0) * (i + 1) / n
        a, b = sorted((z0 + (z1 - z0) * i / n, z0 + (z1 - z0) * (i + 1) / n + 0.03 * d))
        F.box(Y.steps, x0, x1, y - 0.05, y, a, b, Y.M["w_grey"])
        nose = z0 + (z1 - z0) * i / n
        a, b = sorted((nose - 0.012 * d, nose + 0.06 * d))
        F.box(Y.steps, x0, x1, y - 0.052, y + 0.004, a, b, acid)
    for x in (x0 - 0.06, x1):
        a, b, o = F(x, y0, z0), F(x, y1, z1), F.x * 0.06
        q = [a - UP * 0.1, b - UP * 0.34, b + UP * 0.06, a + UP * 0.3]
        quad(Y.steps, q, k, -F.x)
        quad(Y.steps, [p + o for p in q], k, F.x)
        quad(Y.steps, [q[3], q[3] + o, q[2] + o, q[2]], k, UP)
        quad(Y.steps, [q[0], q[0] + o, q[1] + o, q[1]], k, -UP)
    W.slope(Y.ramp, F((x0 + x1) / 2, y0, z0 - 0.05 * d), F((x0 + x1) / 2, y1, z1), x1 - x0, 0.2, k)


def post(Y, F, x, z, y0, y1, w=0.16, sock=1.4):
    F.box(Y.gear, x - w, x + w, y0, y1, z - w, z + w, Y.M["black"])
    F.box(Y.gear, x - w - 0.03, x + w + 0.03, y0, min(y1, y0 + sock), z - w - 0.03, z + w + 0.03, Y.M["acid"])
    Y.block(F, x - w, x + w, y0, y1, z - w, z + w)


def lamp(Y, F, x, z, y, along="z", L=2.6, mat="lamp"):
    """Work lamp under a ceiling at y."""
    a, b = (0.34, L / 2) if along == "z" else (L / 2, 0.34)
    F.box(Y.gear, x - a, x + a, y - 0.16, y, z - b, z + b, Y.M["black"])
    F.box(Y.light, x - a + 0.1, x + a - 0.1, y - 0.2, y - 0.15, z - b + 0.1, z + b - 0.1, Y.M[mat])


def duct_sign(P, s, y, k, mat, out=0.015):
    """The works' own sign, a folded duct, k metres per unit (about 6 x 8 units)."""
    for x0, y0, x1, y1 in ((0, 0, 1.2, 8), (1.2, 6.8, 3.5, 8), (2.3, 2.4, 3.5, 6.8), (2.3, 1.2, 5.8, 2.4), (4.6, 2.4, 5.8, 8), (3.2, -0.0, 4.2, 0.7)):
        P.rect(s + x0 * k, y + y0 * k, s + x1 * k, y + y1 * k, mat, out)


def canister(Y, F, x, z, y, h=1.02, r=0.3, key="w_acid", light="glow"):
    """Rounded shipping canister, upright, with a dark foot and a small status light."""
    M = Y.M
    c = (lambda v: F(x, y + v, z))
    prof = [(0, r * 0.9, M["black"]), (0.12, r * 0.9, M["black"]), (0.12, r, None), (h * 0.62, r, M["black"]), (h * 0.62 + 0.05, r, None), (h - 0.2, r, None),
            (h - 0.09, r * 0.86, None), (h - 0.02, r * 0.55, None), (h, r * 0.3, M["black"]), (h + 0.06, r * 0.3, M["black"]), (h + 0.06, 0, None)]
    W.lathe(Y.stock, c(0), c(1), prof, M[key], 12)
    for f, s in (("N", -r), ("S", r)):
        p = F.plane(Y.light, f, z + s, x)
        p.rect(-0.07, y + h * 0.4, 0.07, y + h * 0.45, M[light], 0.012)


def conveyor(Y, F, x0, x1, z0, z1, y, load, seed=1):
    """Roller bed along F's x with cases on it."""
    M = Y.M
    k = M["black"]
    top = y + 0.78
    for z in (z0, z1):
        F.box(Y.gear, x0, x1, top - 0.2, top + 0.06, z - 0.05, z + 0.05, M["w_acid"])
        F.box(Y.gear, x0, x1, top + 0.06, top + 0.09, z - 0.06, z + 0.06, k)
    F.box(Y.gear, x0 + 0.05, x1 - 0.05, top - 0.17, top - 0.12, z0, z1, k)
    n = int((x1 - x0) / 0.42)
    for i in range(n):
        x = x0 + 0.2 + (x1 - x0 - 0.4) * i / max(1, n - 1)
        Y.gear.cylinder(F(x, top - 0.05, z0 + 0.05), F(x, top - 0.05, z1 - 0.05), 0.07, M["w_pipe"], 6, caps=False)
    m = max(2, int(round((x1 - x0) / 2.6)) + 1)
    for i in range(m):
        x = x0 + 0.25 + (x1 - x0 - 0.5) * i / (m - 1)
        for z in (z0 + 0.06, z1 - 0.06):
            F.box(Y.gear, x - 0.06, x + 0.06, y, top - 0.17, z - 0.06, z + 0.06, k)
        F.box(Y.gear, x - 0.05, x + 0.05, y + 0.22, y + 0.3, z0, z1, k)
    for x, e in ((x0, -1), (x1, 1)):                            # end stops
        F.box(Y.gear, x - 0.06, x + 0.06, top - 0.24, top + 0.2, z0 - 0.08, z1 + 0.08, M["w_orange"])
    Y.block(F, x0 - 0.05, x1 + 0.05, y, top + 0.08, z0 - 0.06, z1 + 0.06, Y.cover)
    r = np.random.default_rng(seed)
    x = x0 + 0.7
    zc = (z0 + z1) / 2
    while load and x < x1 - 1.2:
        w = float(r.choice([0.9, 1.1, 1.3]))
        if r.random() < load:
            key = str(r.choice(["w_acid", "w_acid", "w_bone", "w_dark", "w_acid"]))
            crate(Y, F, x + w / 2, zc, top + 0.02, w, float(r.choice([0.6, 0.75, 0.9])), z1 - z0 - 0.35, key, f"{int(r.integers(2, 99)):02d}")
        x += w + float(r.uniform(0.35, 1.1))


def monorail(Y, F, x0, x1, z, y, top, load, seed=2):
    """Overhead rail with carriers; y is the rail's underside."""
    M = Y.M
    k = M["black"]
    F.box(Y.gear, x0, x1, y, y + 0.1, z - 0.13, z + 0.13, M["w_acid"])
    F.box(Y.gear, x0, x1, y + 0.1, y + 0.3, z - 0.05, z + 0.05, k)
    F.box(Y.gear, x0, x1, y + 0.3, y + 0.36, z - 0.12, z + 0.12, k)
    x = x0 + 1.0
    while x < x1:
        t = top(x) if callable(top) else top
        if t:
            F.box(Y.gear, x - 0.06, x + 0.06, y + 0.3, t, z - 0.06, z + 0.06, k)
        x += 2.9
    r = np.random.default_rng(seed)
    for i, x in enumerate(load):
        F.box(Y.gear, x - 0.5, x + 0.5, y - 0.2, y - 0.02, z - 0.17, z + 0.17, M["w_dark"])
        F.box(Y.light, x - 0.3, x - 0.18, y - 0.14, y - 0.08, z - 0.185, z + 0.185, M["glow"])
        for s in (-1, 1):                                       # C-shaped hanger
            F.box(Y.gear, x + s * 0.55 - 0.05, x + s * 0.55 + 0.05, y - 1.42, y - 0.1, z - 0.06, z + 0.06, M["w_orange"])
        F.box(Y.gear, x - 0.68, x + 0.68, y - 1.5, y - 1.4, z - 0.5, z + 0.5, k)
        if i % 3 == 1:
            for dx in (-0.31, 0.31):
                W.ball(Y.stock, F(x + dx, y - 1.09, z), 0.3, M["ball"], 7, 12)
        else:
            key = str(r.choice(["w_acid", "w_bone", "w_blue", "w_acid"]))
            F.box(Y.stock, x - 0.48, x + 0.48, y - 1.4, y - 0.68, z - 0.42, z + 0.42, M[key])
            for f, s in (("N", -0.42), ("S", 0.42)):
                p = F.plane(Y.stock, f, z + s, x)
                p.code(f"{int(r.integers(2, 99)):02d}", -0.36, y - 1.25, 0.3, k if key != "w_blue" else M["white"], 0.012)
                p.rect(-0.48, y - 0.86, 0.48, y - 0.8, k, 0.012)


# ------------------------------------------------------------------ the gallery's section
class Tube:
    """Rounded box carried along F's x; half width hw, from y0 to y1, corner radii r0 (foot) and r1 (shoulder)."""

    def __init__(self, F, hw, y0, y1, r0, r1):
        self.F, self.hw, self.y0, self.y1, self.r0, self.r1 = F, hw, y0, y1, r0, r1

    def outline(self, off=0.0):
        """[(z, y)...] and the tag of each segment, from the north foot over the roof to the south foot and back."""
        hw, r0, r1 = self.hw, self.r0, self.r1
        half = arc((hw - r1, self.y1 - r1), r1 + off, 90, 0, 7) + arc((hw - r0, self.y0 + r0), r0 + off, 0, -90, 4)
        tags = ["t"] * 7 + ["w"] + ["b"] * 4
        north = [(-z, y) for z, y in half[::-1]]
        return north + half, [t + "n" for t in tags[::-1]] + ["r"] + [t + "s" for t in tags]

    def shell(self, mesh, x0, x1, off, mat, flip=False, tags=("t", "r", "b", "f", "w")):
        P, T = self.outline(off)
        P, T = P + P[:1], T + ["f"]
        c = np.concatenate([[0], np.cumsum([math.dist(a, b) for a, b in zip(P, P[1:])])])
        for (a, b, t, u, v) in zip(P, P[1:], T, c, c[1:]):
            if t not in tags and t[0] not in tags:
                continue
            q = [self.F(x0, a[1], a[0]), self.F(x1, a[1], a[0]), self.F(x1, b[1], b[0]), self.F(x0, b[1], b[0])]
            out = self.F.z * (b[1] - a[1]) - UP * (b[0] - a[0])    # right of the direction of travel ...
            out = -out if not flip else out                        # ... is the inside
            quad(mesh, q, mat, out, [(x0 / 8, u / 8), (x1 / 8, u / 8), (x1 / 8, v / 8), (x0 / 8, v / 8)])

    def rib(self, mesh, x0, x1, o0, o1, mat, tags=("t", "r", "b", "f", "w")):
        self.shell(mesh, x0, x1, o1, mat, tags=tags)
        self.shell(mesh, x0, x1, o0, mat, flip=True, tags=tags)
        (A, T), (B, _) = self.outline(o0), self.outline(o1)
        A, B, T = A + A[:1], B + B[:1], T + ["f"]
        for j, t in enumerate(T):
            if t in tags or t[0] in tags:
                for x, s in ((x0, -1), (x1, 1)):
                    quad(mesh, [self.F(x, p[1], p[0]) for p in (A[j], B[j], B[j + 1], A[j + 1])], mat, self.F.x * s)

    def roof(self, z, off=0.0):
        e = self.hw - abs(z)
        r = self.r1
        return self.y1 + off if e >= r else self.y1 - r + math.sqrt(max(0.0, (r + off) ** 2 - (r - e) ** 2))


# ------------------------------------------------------------------ the gallery (B12)
T = Tube(FL, 6.0, 4.95, 15.2, 0.9, 2.2)
IN = 5.65                                                   # half of the clear width
BAYS = ((0.12, 8.6, "w_acid"), (8.6, 20.6, "w_bone"), (20.6, 33.2, "w_dark"), (33.2, 44.6, "w_bone"), (44.6, GL - 0.02, "w_acid"))
JOINTS = (8.6, 20.6, 33.2, 44.6)
NBAY, SBAY = (12.0, 31.0), (15.0, 34.0)                     # side bays, x ranges outside
BAY_OUT = 9.4
NHOLES = ((0.18, 2.15, FLOOR2, 11.3, 0.35), (NBAY[0] + 0.7, NBAY[1] - 0.7, FLOOR2, 12.4, 0.6),
          (3.6, 7.9, 10.0, 11.5, 0.35), (34.6, 43.6, 10.0, 11.5, 0.35), (46.0, 52.4, 10.0, 11.5, 0.35))
SHOLES = ((38.0, 42.0, FLOOR2, 11.4, 0.7), (SBAY[0] + 0.7, SBAY[1] - 0.7, FLOOR2, 12.4, 0.6),
          (1.6, 7.9, 10.0, 11.5, 0.35), (45.6, 52.4, 10.0, 11.5, 0.35))
ENDS = (-5.3, 5.3, FLOOR2, 12.9, 0.9)                       # openings at both ends, in z
CONV = (2.0, 3.35)                                          # conveyor, z
RAIL_Z, RAIL_Y = 2.68, 12.3                                 # monorail
LEGS = (6.4, 14.2, 37.0, 47.6)


def bay_path(north):
    a, b = NBAY if north else SBAY
    s = -1 if north else 1
    p = [(b, s * 6.0), (b, s * BAY_OUT), (a, s * BAY_OUT), (a, s * 6.0)]
    return Path([xz(FL, *q) for q in (p if north else p[::-1])], [0, 1.6, 1.6, 0])


def gallery_shell(Y):
    M = Y.M
    k = M["black"]
    lo, hi = T.y0 + T.r0, T.y1 - T.r1
    for x0, x1, key in BAYS:
        T.shell(Y.skin, x0, x1, 0.0, M[key], tags=("t", "b"))
        T.shell(Y.skin, x0, x1, 0.0, M["w_concrete"], tags=("f",))
        for f, at, H in (("N", -6.0, NHOLES), ("S", 6.0, SHOLES)):
            panel(Y.skin, FL, f, at, x0, x1, lo, hi, H, M[key])
    # roof with skylights over the lane
    sky = ((3.4, 7.4), (12.6, 18.6), (23.0, 31.0), (35.6, 42.2), (46.6, 51.6))
    H = [(a, b, -1.6, 0.6, 0.35) for a, b in sky]
    pierced(Y.skin, FL.floor(Y.skin, T.y1), 0.12, GL, -3.8, 3.8, [(a, b, -d, -c, r) for a, b, c, d, r in H], M["w_bone"])
    pierced(Y.skin, FL.floor(Y.skin, T.y1 - 0.4, True), 0.12, GL, -3.8, 3.8, H, M["w_night"])
    for a, b, c, d, r in H:
        ring(Y.gear, FL.floor(Y.gear, T.y1), (a, b, -d, -c, r), 0.16, 0.2, -0.42, k)
        FL.floor(Y.light, T.y1 - 0.12).rect(a, -d, b, -c, M["sky"], 0)
        FL.floor(Y.light, T.y1 - 0.22, True).rect(a, c, b, d, M["sky"], 0)
    # joints: black frames round the whole section with an acid lip
    for x in JOINTS:
        tags = ("t", "r", "b", "f") + tuple(t for t, b in (("wn", NBAY), ("ws", SBAY)) if not b[0] < x < b[1])
        T.rib(Y.gear, x - 0.28, x + 0.28, -0.04, 0.24, k, tags=tags)
        T.rib(Y.skin, x + 0.28, x + 0.5, -0.04, 0.12, M["w_acid"], tags=tags)
        T.shell(Y.light, x - 0.03, x + 0.03, 0.252, M["glow"], tags=tuple(t for t in tags if t != "f"))
    for x0, x1, t in ((0.02, 0.4, ("t", "r", "b", "f", "ws")), (GL - 0.42, GL - 0.04, ("t", "r", "b", "f", "w"))):
        T.rib(Y.gear, x0, x1, -0.04, 0.2, k, tags=t)
    # inside: walls, shoulders, end walls
    for f, at, H in (("S", -IN, NHOLES), ("N", IN, SHOLES)):
        for x0, x1, key in ((-0.4, 8.6, "w_dark"), (8.6, 33.2, "w_night"), (33.2, 44.6, "w_dark"), (44.6, GL + 0.3, "w_night")):
            panel(Y.skin, FL, f, at, x0, x1, FLOOR2, hi, H, M[key])
    T.shell(Y.skin, -0.3, GL + 0.3, -0.35, M["w_night"], flip=True, tags=("t",))
    ex = [e for z in np.linspace(3.8, IN, 7) for e in (z, -z)]
    for face, x in (("E", 0.42), ("W", GL - 0.42)):
        panel(Y.skin, FL, face, x, -IN, IN, FLOOR2, lambda s: T.roof(s, -0.35) - 0.02, [ENDS], M["w_dark"], extra=ex)
        frame_hole(Y, FL, face, x, ENDS, 0.4, 0.2, -1.25, foot=FLOOR2)
        frame_hole(Y, FL, face, x, (ENDS[0] - 0.75, ENDS[1] + 0.75 if face == "W" else ENDS[1] + 0.35, FLOOR2, ENDS[3] + 0.75, 1.3), 0.22, 0.08, 0.0, "w_acid", None, FLOOR2)
    # openings: black surrounds inside and out
    for f, at, H in (("N", -6.0, NHOLES), ("S", 6.0, SHOLES)):
        o = "S" if f == "N" else "N"
        for i, h in enumerate(H):
            foot = FLOOR2 if h[2] == FLOOR2 else None
            if i == 1:                                          # side bays: a frame inside only
                frame_hole(Y, FL, o, IN if at > 0 else -IN, h, 0.35, 0.14, -0.4, foot=foot)
                continue
            frame_hole(Y, FL, f, at, h, 0.2 if i else 0.3, 0.12, -0.42, glow=None if i > 1 else "glow", foot=foot)
            frame_hole(Y, FL, o, IN if at > 0 else -IN, h, 0.14, 0.06, 0.0, glow=None, foot=foot)
            if i > 1:                                           # bars in the ribbon windows
                n = int(round((h[1] - h[0]) / 1.5))
                for j in range(1, n):
                    x = h[0] + (h[1] - h[0]) * j / n
                    z = (abs(at) - 0.17) * (1 if at > 0 else -1)
                    FL.box(Y.gear, x - 0.045, x + 0.045, h[2], h[3], z - 0.12, z + 0.12, k)
    # floor
    F = FL
    F.box(Y.deck, -0.5, GL + 0.4, FLOOR2 - 0.05, FLOOR2, -IN, IN, M["w_grey"], faces=("top",))
    Y.deck_box(FL, -0.6, GL + 0.5, -IN - 0.35, IN + 0.35, FLOOR2, 0.3)
    # physics: belly, walls, roof, end walls
    Y.block(FL, 0.1, GL, T.y0, 8.15, -5.95, 5.95)
    for n0, n1, H in ((-6.0, -IN, NHOLES), (IN, 6.0, SHOLES)):
        wall_solid(Y, FL, "z", n0, n1, 0.0, GL, 8.2, T.y1 - 0.5, H)
    Y.block(FL, 0.0, GL, T.y1 - 0.4, T.y1, -5.4, 5.4)
    for x0, x1 in ((0.05, 0.45), (GL - 0.45, GL - 0.05)):
        wall_solid(Y, FL, "x", x0, x1, -IN, IN, FLOOR2, T.y1 - 0.4, [ENDS])


def gallery_bays(Y):
    """The two side bays: pods on the outside, open to the lane inside."""
    M = Y.M
    k = M["black"]
    for north in (True, False):
        path = bay_path(north)
        body = "w_acid" if north else "w_bone"
        y0, y1, top = 5.5, 13.3, 12.4
        prof, mats, _ = WW.pod_profile(M, y0, y1, (9.7, 11.2), (11.95, 12.7), body, crown=0.55)
        sweep(Y.skin, path, prof, mats)
        flat(Y.skin, W.outline(path, -0.35, []), y0, M["w_concrete"], up=False)
        flat(Y.skin, W.outline(path, -0.55, []), y1, M[body])
        sweep(Y.skin, path, [(-0.4, FLOOR2), (-0.4, top)], M["w_bone" if north else "w_dark"], flip=True)
        flat(Y.skin, W.outline(path, -0.4, []), top, M["w_night"], up=False)
        flat(Y.deck, W.outline(path, -0.38, []), FLOOR2 - 0.004, M["w_perfdark"])
        a, b = NBAY if north else SBAY
        s = -1 if north else 1
        z0, z1 = sorted((s * 5.9, s * (BAY_OUT - 0.4)))
        Y.deck_box(FL, a + 0.4, b - 0.4, z0, z1, FLOOR2)
        FL.box(Y.deck, a + 0.5, b - 0.5, FLOOR2 - 0.05, FLOOR2 - 0.008, *sorted((s * (IN - 0.05), s * 6.5)), M["w_perfdark"], faces=("top",))   # sill between lane and bay
        Y.block(FL, a + 0.3, b - 0.3, y0, 8.15, z0, z1)
        Y.block(FL, a + 0.3, b - 0.3, top, y1, z0, z1)
        W.wall_boxes(Y.solid, path, -0.38, -0.02, 8.1, 12.9, k)
        s0 = path.len / 2 - (b - a - 3.2) / 2                   # start of the straight front
        L = b - a - 3.2
        WW.mullions(Y, path, 9.7, 11.2, [s0 + L * i / 6 for i in range(7)])
        Y.three_pipes(path, 0.3, path.len - 0.3, (6.15, 6.59, 7.03), "w_acid" if north else "w_pipe")
        for t in (0.8, L - 1.0):
            Y.bundle(path, s0 + t, 7.6, 12.6, "w_acid", over=0.5)
        for t in (3.0, L - 4.0):
            Y.hatch(path, s0 + t, 12.05, 0.5, 0.55, 0.24)
        p = path.plane(Y.plate, s0)
        if north:
            p.code("B12", 3.0, 7.55, 1.75, k, 0.015)
            p.rect(9.0, 7.55, 13.4, 7.67, k, 0.015)
            p.rect(9.0, 7.95, 11.6, 8.07, k, 0.015)
            for i in range(3):
                p.chevron(9.0 + 1.1 * i, 8.4, 0.9, 1.0, k, out=0.015)
        else:
            p.stripes(2.4, 7.55, 6.4, 9.2, k, 0.4, 0.84, out=0.015)
            p.code("12", 7.4, 7.55, 1.75, k, 0.015)
            p.code("+", 12.6, 8.1, 0.5, k, 0.015)
            p.rect(10.6, 7.55, 13.4, 7.67, k, 0.015)
        for i in range(5):
            Y.downlight(FL(a + 2 + (b - a - 4) * i / 4, y0, s * 7.7), FL)
        for i in range(4):
            lamp(Y, FL, a + 3 + (b - a - 6) * i / 3, s * 7.6, top, "x", 2.8)


def gallery_outside(Y):
    M = Y.M
    k = M["black"]
    # pipes under the ribbon windows, between the bays and the portals
    N = Path([xz(FL, GL - 0.5, -6.0), xz(FL, NBAY[1], -6.0)], [0, 0])
    Y.three_pipes(N, 0.1, N.len, (6.15, 6.59, 7.03), "w_acid")
    N = Path([xz(FL, NBAY[0], -6.0), xz(FL, 2.6, -6.0)], [0, 0])
    Y.three_pipes(N, 0.0, N.len, (6.15, 6.59, 7.03), "w_acid")
    for a, b, m in ((0.5, SBAY[0], "w_acid"), (SBAY[1], 37.4, "w_pipe"), (42.6, GL - 0.5, "w_acid")):
        S = Path([xz(FL, a, 6.0), xz(FL, b, 6.0)], [0, 0])
        Y.three_pipes(S, 0.0, S.len, (6.15, 6.59, 7.03), m)
    n, s = Path([xz(FL, GL, -6.0), xz(FL, 0, -6.0)], [0, 0]), Path([xz(FL, 0, 6.0), xz(FL, GL, 6.0)], [0, 0])
    for x in (33.95, 45.3):
        Y.bundle(n, n.len - x, 7.6, 12.9, "w_acid", over=0.9)
    for x in (9.9, 35.6, 44.0):
        Y.bundle(s, x, 7.6, 12.9, "w_acid" if x != 35.6 else "w_pipe", over=0.9)
    # graphics
    p = FL.plane(Y.plate, "N", -6.0)
    p.code("12", -43.4, 7.55, 2.0, k, 0.015)
    p.rect(-38.6, 7.55, -36.0, 7.67, k, 0.015)
    p.stripes(-43.6, 11.8, -34.6, 12.8, k, 0.5, 1.05, out=0.015)
    p.code("B08", -52.6, 7.55, 1.9, k, 0.015)
    p.code("B09", -7.9, 7.6, 1.7, k, 0.015)
    p.code("+", -10.6, 11.9, 0.6, k, 0.015)
    p.stripes(-52.4, 11.8, -46.2, 12.8, k, 0.24, 0.5, out=0.015)
    p = FL.plane(Y.plate, "S", 6.0)
    p.code("B09", 2.0, 7.6, 1.7, k, 0.015)
    p.stripes(1.6, 11.8, 7.8, 12.8, k, 0.24, 0.5, out=0.015)
    duct_sign(p, 10.9, 7.6, 0.6, M["charcoal"])
    p.code("12", 45.2, 7.55, 2.0, k, 0.015)
    p.rect(50.0, 7.55, 52.6, 7.67, k, 0.015)
    p.rect(50.0, 7.95, 51.4, 8.07, k, 0.015)
    p.stripes(45.6, 11.8, 52.4, 12.8, k, 0.5, 1.05, out=0.015)
    for x in (9.4, 12.0, 43.4):
        Y.hatch(s, x, 12.0, 0.45, 0.6)
    # soffit lamps, legs
    for i in range(14):
        for z in (-4.2, 4.2):
            if min(abs(2.4 + 3.75 * i - x) for x in LEGS) > 1.0:
                Y.downlight(FL(2.4 + 3.75 * i, T.y0, z), FL)
    for a, b in ((1.2, 5.4), (15.4, 35.8), (38.2, 46.4), (48.8, 52.8)):      # keel: a dark girder between the legs
        FL.box(Y.gear, a, b, T.y0 - 0.34, T.y0 + 0.02, -0.8, 0.8, M["w_night"])
        FL.box(Y.plate, a + 0.2, b - 0.2, T.y0 - 0.37, T.y0 - 0.34, -0.62, 0.62, M["w_acid"])
    for x in LEGS:
        FL.box(Y.gear, x - 0.8, x + 0.8, T.y0 - 0.4, T.y0 + 0.3, -5.2, 5.2, M["w_dark"])
        for s_ in (-1, 1):
            foot, head = FL(x, Y0, s_ * 4.9), FL(x, T.y0 - 0.1, s_ * 3.2)
            beam(Y.gear, foot, head, 0.85, 1.05, M["w_dark"])
            FL.box(Y.gear, x - 0.95, x + 0.95, Y0, Y0 + 0.4, s_ * 4.9 - 0.8, s_ * 4.9 + 0.8, k)
            FL.box(Y.gear, x - 0.8, x + 0.8, Y0 + 0.4, Y0 + 0.62, s_ * 4.9 - 0.66, s_ * 4.9 + 0.66, M["w_acid"])
            for i in range(4):
                z = s_ * (4.9 - 1.7 * (i + 0.5) / 4)
                Y.block(FL, x - 0.55, x + 0.55, Y0 + 1.1 * i, Y0 + 1.1 * (i + 1), z - 0.42, z + 0.42)
            for i in range(4):                                  # gauge marks
                c = foot + (head - foot) * (0.24 + 0.13 * i)
                l = FL.local(c)
                for f, dx in (("E", 0.545), ("W", -0.545)):
                    FL.plane(Y.plate, f, x + dx, l[2]).rect(-0.2, l[1], 0.2 if i % 2 else 0.04, l[1] + 0.06, M["white"], 0.0)
    # roof: main duct with saddles, units, rails, a sign over the avenue
    line = bend([FL(1.2, 15.0, 3.3), FL(1.2, 16.4, 3.3), FL(27.0, 16.4, 3.3), FL(29.5, 16.4, 4.6), FL(52.4, 16.4, 4.6), FL(52.4, 15.0, 4.6)], 1.2, 6)
    tube(Y.pipe, line, 0.62, M["w_pipe"], 14)
    for x in np.arange(4.0, 52.0, 4.8):
        z = 3.3 if x < 27 else 3.3 + 1.3 * min(1.0, (x - 27) / 2.5)
        FL.box(Y.gear, x - 0.16, x + 0.16, T.roof(z + 0.7) - 0.4, 17.12, z - 0.72, z + 0.72, k)
        if int(x) % 3 == 0:
            FL.box(Y.gear, x + 0.5, x + 0.9, 15.76, 17.04, z - 0.64, z + 0.64, M["orange"])
    for x, w, h, d, m in ((10.4, 2.4, 1.3, 2.2, "w_dark"), (20.9, 3.0, 1.8, 2.6, "w_bone"), (33.6, 2.6, 1.3, 2.4, "w_acid"), (44.4, 3.2, 1.7, 2.6, "w_dark")):
        FL.box(Y.gear, x - w / 2, x + w / 2, T.y1, T.y1 + h, -3.4 - d / 2 + 0.6, -3.4 + d / 2 + 0.6, M[m], faces=("top", "px", "nx", "pz", "nz"))
        FL.box(Y.gear, x - w / 2 - 0.06, x + w / 2 + 0.06, T.y1 + h * 0.6, T.y1 + h * 0.6 + 0.12, -2.8 - d / 2 - 0.06, -2.8 + d / 2 + 0.06, k)
        W.lathe(Y.gear, FL(x, T.y1 + h, -2.8), FL(x, T.y1 + h + 0.35, -2.8), [(0, 0.6, None), (0.3, 0.6, None), (0.35, 0.48, None), (0.35, 0, None)], M["w_grey"], 14)
    for z in (-4.4, 5.6):
        y = T.roof(z)
        pts = [FL(x, y + 0.72, z) for x in (0.8, GL - 0.8)]
        tube(Y.rail, pts, 0.05, M["w_acid"], 6)
        for x in np.arange(0.8, GL, 2.18):
            Y.rail.cylinder(FL(x, y - 0.1, z), FL(x, y + 0.72, z), 0.035, M["w_acid"], 6, caps=False)
    for x in (23.4, 29.4):
        beam(Y.gear, FL(x, 15.0, -4.2), FL(x, 20.0, -4.2), 0.3, 0.3, k)
        beam(Y.gear, FL(x, 15.0, -1.4), FL(x, 18.6, -4.1), 0.16, 0.16, k)
    FL.box(Y.gear, 22.6, 30.2, 16.6, 20.4, -4.62, -4.36, M["w_dark"])
    FL.box(Y.gear, 22.5, 30.3, 16.5, 16.62, -4.68, -4.3, M["acid"])
    for f, z, a in (("N", -4.62, -29.7), ("S", -4.36, 23.1)):
        p = FL.plane(Y.plate, f, z)
        p.code("B12", a, 17.2, 2.4, M["bone"], 0.015)
        p.stripes(a + 6.0, 17.2, a + 7.0, 19.6, M["acid"], 0.3, 0.62, out=0.015)
    # cables from the sign to the neighbours
    for q in (F9(12.6, 24.7, 9.0), FL(12.0, 15.3, -4.4), FL(44.0, 15.3, -4.4)):
        tube(Y.cable, W.sag(FL(26.4, 20.3, -4.2), q, 0.9, 9), 0.035, k, 4)


def gallery_inside(Y):
    M = Y.M
    k, acid, white, bone = M["black"], M["acid"], M["white"], M["bone"]
    y = FLOOR2
    # the lane
    g = FL.floor(Y.floor, y)

    def r(x0, z0, x1, z1, mat, o=0.012):
        g.rect(x0, -z1, x1, -z0, M[mat], o)
    r(-0.4, -4.1, GL + 0.3, 1.35, "w_night")
    for z in (-4.1, 1.23):
        r(-0.4, z, GL + 0.3, z + 0.12, "acid", 0.02)
    for i in range(34):                                         # small arrows along both edges, eastwards
        x = 1.0 + 1.6 * i
        for z in (-3.72, 1.0):
            g.chevron(x, -z - 0.09, 0.2, 0.18, bone, out=0.02)
    for x in (4.4, 36.0, 49.4):                                 # dashes on the centre line
        for i in range(3):
            r(x + 1.5 * i, -1.42, x + 0.9 + 1.5 * i, -1.32, "bone", 0.02)
    cx, cz = 22.4, -1.37                                        # emblem: ring, broken ring, folded duct
    g.ring(cx, -cz, 2.12, 2.3, bone, step=6, out=0.02)
    for a in range(4):
        g.ring(cx, -cz, 1.72, 1.96, bone, 90 * a + 14, 90 * a + 76, step=6, out=0.02)
    duct_sign(g, cx - 0.75, -cz - 1.05, 0.262, bone, 0.02)
    for s in (-1, 1):
        r(cx + s * 3.1 - 0.5, cz - 0.05, cx + s * 3.1 + 0.5, cz + 0.05, "bone", 0.02)
    g.code("12", 9.6, 0.55, 1.6, bone, 0.02)
    g.code("B08", 41.4, 0.55, 1.6, bone, 0.02)
    for i in range(3):
        g.chevron(46.4 + 1.0 * i, 0.55, 0.85, 1.6, acid, out=0.02)
    g.code("B09", 1.2, 0.55, 1.2, bone, 0.02)
    for a, b in ((CONV[0] - 0.4, CONV[1] + 0.4),):              # hazard border where the conveyor is crossed
        for x0, x1 in ((9.2, 11.4), (36.3, 42.4)):
            g.stripes(x0, -b, x1, -a, acid, 0.22, 0.46, out=0.014)
    # conveyor in three beds with crossings, monorail over it
    for i, (a, b) in enumerate(((3.9, 9.1), (11.5, 36.2), (42.5, 51.2))):
        conveyor(Y, FL, a, b, *CONV, y, 0.8, 11 + i)
    monorail(Y, FL, -11.4, GL + 5.6, RAIL_Z, RAIL_Y, lambda x: T.y1 - 0.4 if 0.8 < x < GL - 0.8 else 13.2 if x < -0.6 else 12.9 if x > GL + 0.6 else None,
             [-9.2, -6.0, -2.6, 2.4, 6.6, 13.0, 17.2, 21.4, 25.6, 31.0, 34.8, 39.4, 44.6, 48.8, GL + 2.4])
    # pipes under the roof: five over three, with yokes and hanging number plates
    for i, z in enumerate((-3.7, -3.08, -2.46, -1.84)):
        tube(Y.pipe, [FL(0.3, 13.42, z), FL(GL - 0.3, 13.42, z)], 0.27, M["w_acid"], 10)
    for z in (-3.39, -2.77, -2.15):
        tube(Y.pipe, [FL(0.3, 13.96, z), FL(GL - 0.3, 13.96, z)], 0.27, M["w_acid"], 10)
    tube(Y.pipe, [FL(0.3, 13.7, 4.35), FL(GL - 0.3, 13.7, 4.35)], 0.3, M["w_acid"], 10)
    tube(Y.pipe, [FL(0.3, 13.2, 4.95), FL(GL - 0.3, 13.2, 4.95)], 0.2, M["w_pipe"], 9)
    for i, x in enumerate(np.arange(3.2, GL, 5.95)):
        FL.box(Y.gear, x - 0.14, x + 0.14, 13.08, 13.2, -4.1, -1.44, k)
        for z in (-4.06, -1.48):
            FL.box(Y.gear, x - 0.12, x + 0.12, 13.1, T.y1 - 0.4, z - 0.06, z + 0.06, k)
        for z in (-3.7, -3.08, -2.46, -1.84):
            W.lathe(Y.gear, FL(x - 0.12, 13.42, z), FL(x + 0.12, 13.42, z), [(0, 0.27, None), (0, 0.32, None), (0.24, 0.32, None), (0.24, 0.27, None)], k, 10)
        W.lathe(Y.gear, FL(x - 0.12, 13.7, 4.35), FL(x + 0.12, 13.7, 4.35), [(0, 0.3, None), (0, 0.36, None), (0.24, 0.36, None), (0.24, 0.3, None)], k, 10)
        FL.box(Y.gear, x - 0.03, x + 0.03, 12.5, 13.08, -3.35, -2.2, M["w_bone"] if i % 2 else M["w_dark"])
        for f, e in (("W", -0.03), ("E", 0.03)):
            FL.plane(Y.plate, f, x + e, -2.775).code(f"{i + 1:02d}", -0.32, 12.6, 0.36, k if i % 2 else M["acid"], 0.012)
    # low pipes along the north wall
    for a, b in ((3.0, NBAY[0] + 0.1), (NBAY[1] - 0.1, GL - 1.5)):
        for h in (0.32, 0.72, 1.12):
            pts = [FL(a, y + h, -5.7), FL(a, y + h, -5.4), FL(b, y + h, -5.4), FL(b, y + h, -5.7)]
            tube(Y.pipe, bend(pts, 0.25), 0.15, M["w_acid"], 8)
        for x in np.arange(a + 1.0, b - 0.5, 2.9):
            FL.box(Y.gear, x - 0.07, x + 0.07, y + 0.1, y + 1.32, -5.64, -5.2, k)
        Y.block(FL, a, b, y, y + 1.3, -5.65, -5.22, Y.cover)
    # canisters in rows between pipes and lane, dark tray under each group
    for x0, n, key in ((3.9, 9, "w_acid"), (33.0, 8, "w_acid"), (39.6, 5, "w_bone"), (44.6, 9, "w_acid")):
        L = 0.68 * n
        FL.box(Y.gear, x0 - 0.1, x0 + L, y, y + 0.08, -5.05, -4.3, k)
        for i in range(n):
            canister(Y, FL, x0 + 0.3 + 0.68 * i, -4.68, y + 0.08, key=key, light="hose" if i % 4 == 1 else "glow")
        Y.block(FL, x0 - 0.05, x0 + L - 0.05, y, y + 1.15, -5.0, -4.36, Y.cover)
    # frames across the lane at the joints, thin light along the shoulder and the kick line
    for x in JOINTS:
        T.rib(Y.gear, x - 0.2, x + 0.2, -0.75, -0.35, M["w_dark"], tags=("t",))
        FL.box(Y.gear, x - 0.2, x + 0.2, T.y1 - 0.8, T.y1 - 0.4, -3.8, 3.8, M["w_dark"])
        for z in (-IN, IN):
            if (NBAY if z < 0 else SBAY)[0] < x < (NBAY if z < 0 else SBAY)[1]:
                continue
            s = -1 if z < 0 else 1
            FL.box(Y.gear, x - 0.2, x + 0.2, y, 13.0, *sorted((z, z - 0.3 * s)), M["w_dark"])
            FL.box(Y.light, x - 0.03, x + 0.03, y + 0.2, 12.9, *sorted((z - 0.3 * s, z - 0.315 * s)), M["lamp"])
            Y.block(FL, x - 0.2, x + 0.2, y, 13.0, *sorted((z, z - 0.3 * s)))
    for x in np.arange(2.2, GL - 2, 5.95):
        FL.box(Y.light, x, x + 3.4, 12.92, 12.98, IN - 0.08, IN - 0.02, M["lamp"])
        FL.box(Y.light, x, x + 3.4, 12.92, 12.98, -IN + 0.02, -IN + 0.08, M["lamp"])
        lamp(Y, FL, x + 1.6, 1.55, T.y1 - 0.4, "x", 2.6)
    for a, b in ((2.4, 9.0), (14.0, 36.0), (43.0, 53.0)):
        FL.box(Y.light, a, b, y + 0.06, y + 0.1, CONV[1] + 0.02, CONV[1] + 0.05, M["glow"])
    # large pale graphics on the dark walls
    p = FL.plane(Y.plate, "S", -IN)                              # north wall, seen from the lane
    p.stripes(33.8, 11.75, 44.0, 12.8, bone, 0.5, 1.05, out=0.015)
    p.code("12", 45.6, 11.75, 1.05, bone, 0.015)
    p.rect(48.0, 11.75, 52.4, 11.87, bone, 0.015)
    p.rect(48.0, 12.05, 50.6, 12.17, bone, 0.015)
    p.code("09", 3.7, 11.75, 1.05, bone, 0.015)
    p.dots(6.2, 11.85, 6, 3, 0.36, 0.14, 0.05, bone, out=0.015)
    p = FL.plane(Y.plate, "N", IN)
    p.stripes(-52.4, 11.75, -45.6, 12.8, bone, 0.5, 1.05, out=0.015)
    p.rect(-52.4, y + 0.3, -45.4, y + 0.42, bone, 0.015)
    duct_sign(p, -14.2, y + 0.55, 0.42, bone)
    p.rect(-11.4, y + 0.55, -9.4, y + 0.67, bone, 0.015)
    p.rect(-11.4, y + 0.95, -10.2, y + 1.07, bone, 0.015)
    p.stripes(-7.8, 11.75, -1.8, 12.8, bone, 0.24, 0.5, out=0.015)
    p = FL.plane(Y.plate, "S", -(BAY_OUT - 0.4))                  # back wall of the north bay
    a = NBAY[0] + 1.8
    p.code("12", a + 0.4, 9.0, 2.9, k, 0.015)
    p.rect(a + 7.0, 9.0, a + 7.5, 11.9, k, 0.015)
    p.dots(a + 8.6, 9.2, 10, 6, 0.5, 0.2, 0.05, k, out=0.015)
    p.rect(a + 0.4, 12.1, a + 15.2, 12.2, k, 0.015)
    p = FL.plane(Y.plate, "N", BAY_OUT - 0.4)                     # and of the south bay
    b = -SBAY[1] + 1.8
    p.ring(b + 3.2, 10.5, 1.35, 1.62, bone, step=7.5, out=0.015)
    p.ring(b + 3.2, 10.5, 0.75, 0.95, bone, 20, 250, step=7.5, out=0.015)
    p.stripes(b + 6.2, 9.2, b + 9.4, 11.8, bone, 0.5, 1.05, out=0.015)
    p.code("B12", b + 10.2, 9.2, 1.9, bone, 0.015)
    # stores in the bays
    N = Frame(tuple(FL(0, 0, 0)[[0, 2]]), (FL.z[0], FL.z[2]))      # shelves with their long side along the bay
    # in N: x = FL.z, z = -FL.x
    shelf(Y, N, -8.85, -7.95, -19.4, -14.2, y, 2.9, 21)
    shelf(Y, N, -8.85, -7.95, -29.2, -23.6, y, 2.9, 22)
    shelf(Y, N, 7.95, 8.85, -31.8, -26.8, y, 2.9, 23)
    for x, z, w, h, d, m, n in ((21.4, -7.6, 1.5, 1.2, 1.4, "w_dark", "12"), (22.0, -8.3, 1.1, 0.8, 0.9, "w_bone", "31"), (17.6, 8.0, 1.7, 1.2, 1.3, "w_acid", "08"),
                                (19.7, 8.1, 1.3, 1.0, 1.2, "w_bone", "24"), (22.6, 7.9, 1.6, 1.3, 1.5, "w_blue", "03"), (24.6, 8.2, 1.2, 0.8, 1.0, "w_acid", "17")):
        crate(Y, FL, x, z, y, w, h, d, m, n)
    crate(Y, FL, 17.7, 8.0, y + 1.2, 1.1, 0.7, 1.0, "w_dark", "09")
    for i in range(5):
        canister(Y, FL, 13.4 + 0.7 * i, -6.5, y, key="w_bone", light="hose" if i == 2 else "glow")
    Y.block(FL, 13.1, 16.5, y, y + 1.05, -6.8, -6.2, Y.cover)
    # work lamp at the east end, looking back down the lane
    for dx, dz in ((0.5, 0), (-0.3, 0.45), (-0.3, -0.45)):
        beam(Y.gear, FL(52.2 + dx, y, -3.1 + dz), FL(52.2, y + 1.5, -3.1), 0.05, 0.05, k)
    FL.box(Y.gear, 52.14, 52.26, y + 1.4, y + 2.1, -3.16, -3.04, k)
    FL.box(Y.gear, 52.1, 52.3, y + 1.95, y + 2.45, -3.6, -2.6, k)
    FL.box(Y.light, 52.06, 52.1, y + 2.0, y + 2.4, -3.52, -2.68, M["lamp"])


def gangways(Y):
    """Joints with the old upper walks: the deck along B09 from the north, the landing to V38 in the south."""
    M = Y.M
    k = M["black"]
    y = FLOOR2
    a, b = np.array([-28.06, 36.86]), np.array([-26.12, 45.25])     # centre line of the deck along B09
    u = (b - a) / np.linalg.norm(b - a)
    G = Frame(tuple(a), tuple(u))
    L = float(np.linalg.norm(b - a))
    G.box(Y.deck, 0.35, L, y - 0.05, y - 0.004, -0.93, 0.93, M["w_perfdark"], faces=("top",))
    G.box(Y.deck, 0.35, L, y - 0.34, y - 0.05, -0.97, 0.97, M["w_dark"], faces=("bottom", "pz", "nz"))
    for z in (-0.5, 0.5):
        tube(Y.pipe, [G(0.4, y - 0.42, z), G(L + 0.3, y - 0.42, z)], 0.12, M["w_acid"], 8)
    post(Y, G, L * 0.55, -0.6, Y0, y - 0.34, 0.14)
    post(Y, G, L * 0.55, 0.6, Y0, y - 0.34, 0.14)
    # landing from the south portal to the old gangway
    P = [(37.5, 5.8), (42.5, 5.8), (42.5, 9.36), (37.5, 7.98)]
    q = [FL(x, y - 0.006, z) for x, z in P]
    flat(Y.deck, q, y - 0.006, M["w_perfdark"])
    flat(Y.deck, q, y - 0.3, M["w_dark"], up=False)
    for a_, b_ in zip(q, q[1:] + q[:1]):
        quad(Y.deck, [a_, b_, b_ - UP * 0.3, a_ - UP * 0.3], M["w_acid"], (a_ + b_) / 2 - sum(q) / 4)
    for x0, x1, z in ((37.5, 38.8, 8.2), (38.8, 40.0, 8.5), (40.0, 41.3, 8.8), (41.3, 42.5, 9.2)):
        Y.deck_box(FL, x0, x1, 5.8, z + 0.1, y)
    p = (lambda x, z: FL(x, y, z))
    end = np.array([DECK_X, y, 50.0 + (DECK_X + 20.75) * 0.0565])       # west end of the old deck
    v = np.array([0.0565, 0, -1.0]) / math.hypot(0.0565, 1)             # across it, northwards
    Y.railing([p(37.55, 6.3), p(37.55, 7.95), end + v * 1.05, end - v * 1.05])
    n0 = np.array([LAND_X, y, 50.0 + (LAND_X + 20.75) * 0.0565]) + v * 1.08
    Y.railing([p(42.45, 6.3), p(42.45, 9.3), n0])
    post(Y, FL, 38.4, 7.4, Y0, y - 0.3, 0.15)
    post(Y, FL, 41.6, 7.4, Y0, y - 0.3, 0.15)
    beam(Y.gear, FL(38.4, 5.4, 7.4), FL(41.6, 8.1, 7.4), 0.12, 0.12, k)


# ------------------------------------------------------------------ B09: the hall's product comes through here
R9 = (0.95, 13.25, 0.45, 36.9)                              # the second floor's room: x0, x1, z0, z1 in F9
R9_TOP = 13.2


def _in9(z):
    return float(F9.local(FL(0, 0, z))[2])


def b09_openings():
    lo, hi = _in9(ENDS[0]), _in9(ENDS[1])
    return {"door": WW.B09_DOOR, "bridge": (*WW.LBRIDGE_Z, FLOOR2, 11.15, 0.6), "link": (lo, hi, *ENDS[2:])}


def b09_inside(Y):
    M = Y.M
    k, acid, white = M["black"], M["acid"], M["white"]
    y = FLOOR2
    x0, x1, z0, z1 = R9
    H = b09_openings()
    west, east = [H["door"], H["bridge"]], [H["link"]]
    panel(Y.skin, F9, "E", x0, z0, z1, y, R9_TOP, west, M["w_bone"])
    for a, b, key in ((z0, 9.0, "w_bone"), (9.0, 23.0, "w_dark"), (23.0, z1, "w_bone")):
        panel(Y.skin, F9, "W", x1, a, b, y, R9_TOP, east, M[key])
    panel(Y.skin, F9, "S", z0, x0, x1, y, R9_TOP, [], M["w_dark"])
    panel(Y.skin, F9, "N", z1, x0, x1, y, R9_TOP, [], M["w_night"])
    F9.floor(Y.skin, R9_TOP, True).rect(x0, z0, x1, z1, M["w_dark"], 0)
    for h, d in ((H["door"], -1.1), (H["bridge"], -2.0)):
        frame_hole(Y, F9, "E", x0, h, 0.28, 0.14, d, foot=y)
    frame_hole(Y, F9, "W", x1, H["link"], 0.45, 0.2, -1.0, foot=y)
    F9.box(Y.deck, -0.7, x1 + 0.35, y - 0.05, y, z0, z1, M["w_grey"], faces=("top",))
    Y.deck_box(F9, -0.8, x1 + 0.6, z0 - 0.2, z1 + 0.2, y, 0.3)
    wall_solid(Y, F9, "x", 0.05, x0, z0, z1, y, R9_TOP, west)
    wall_solid(Y, F9, "x", x1, x1 + 0.45, z0, z1, y, R9_TOP, east)
    Y.block(F9, x0, x1, y, R9_TOP, 0.0, z0)
    Y.block(F9, x0, x1, y, R9_TOP, z1, z1 + 0.4)
    Y.block(F9, 0.0, x1, R9_TOP, R9_TOP + 0.4, z0, z1)
    # floor paint: from the bridge door and the ring bridge to the gallery
    g = F9.floor(Y.floor, y)

    def r(a, c, b, d, mat, o=0.012):
        g.rect(a, -d, b, -c, M[mat], o)
    zc = _in9(-1.37)
    r(x0, 0.6, 6.4, 3.1, "w_blue")
    r(3.9, 3.1, 6.4, 30.7, "w_blue")
    r(x0, 28.3, 3.9, 30.7, "w_blue")
    r(6.4, zc - 2.7, x1 + 0.3, zc + 2.7, "w_night")
    for a, c, b, d in ((3.9, 3.1, 4.02, 28.3), (6.28, 3.1, 6.4, zc - 2.7), (6.28, zc + 2.7, 6.4, 30.7), (6.4, zc - 2.7, x1 + 0.3, zc - 2.58), (6.4, zc + 2.58, x1 + 0.3, zc + 2.7),
                       (x0, 3.0, 3.9, 3.1), (6.28, 0.6, 6.4, 3.1), (x0, 28.3, 3.9, 28.42), (x0, 30.58, 6.4, 30.7)):
        r(a, c, b, d, "acid", 0.02)
    for i in range(3):
        g.chevron(7.6 + 1.3 * i, -zc - 0.8, 1.0, 1.6, white, out=0.02)
    g.code("09", 4.2, -7.4, 1.5, white, 0.02)
    g.code("12", 11.4, -zc + 1.1, 1.0, white, 0.02)
    for i in range(5):
        r(5.1, 9.0 + 3.6 * i, 5.24, 10.8 + 3.6 * i, "white", 0.02)
    r(7.4, 24.4, 12.7, 35.6, "teal")
    r(7.62, 24.62, 12.48, 35.38, "red", 0.018)
    r(7.74, 24.74, 12.36, 35.26, "w_bone", 0.024)
    # columns, portal frames, ceiling
    for z in (6.6, 24.0, 32.6):
        for x in (3.3, 10.4):
            if (x, z) == (10.4, 32.6) or (x, z) == (10.4, 24.0):
                continue
            post(Y, F9, x, z, y, R9_TOP, 0.17)
    for z in (6.6, 23.6, 32.6):
        F9.box(Y.gear, x0, x1, R9_TOP - 0.45, R9_TOP, z - 0.2, z + 0.2, M["w_dark"])
    for x, w, m in ((2.6, 0.62, "w_acid"), (8.6, 0.5, "w_blue")):
        for a, b in ((1.0, zc + (3.0 if x < 3 else -4.0)), (zc + 5.2, 36.5)):
            F9.box(Y.gear, x - w, x + w, R9_TOP - 1.1, R9_TOP - 0.45, a, b, M["w_night"])
            F9.box(Y.plate, x - w * 0.8, x + w * 0.8, R9_TOP - 1.15, R9_TOP - 1.09, a + 0.2, b - 0.2, M[m])
    for z in (3.4, 9.4, 14.6, 20.6, 27.4, 34.6):
        for x in (5.2, 11.2):
            lamp(Y, F9, x, z, R9_TOP, "z", 2.4)
    for i, h in enumerate((12.1, 12.45)):
        tube(Y.pipe, [F9(x0 + 0.05, h, 4.2), F9(x0 + 0.32, h, 4.2), F9(x0 + 0.32, h, 27.6), F9(x0 + 0.05, h, 27.6)], 0.14, M["w_acid" if i else "w_pipe"], 8)
    # packing line: conveyor bed towards the gallery, two presses, stores
    a = -11.0
    conveyor(Y, FL, a, -2.2, *CONV, y, 0.85, 5)
    WW.press(Y, 8.0, 3.4, y, F9, "W2")
    WW.press(Y, 10.7, 3.4, y, F9, "W3")
    hauler(Y, 10.1, 30.2, F9, y, "09")
    shelf(Y, F9, 1.05, 1.9, 5.2, 12.6, y, 3.2, 31)
    shelf(Y, F9, 1.05, 1.9, 19.8, 26.8, y, 3.2, 32)
    cabinet_row(Y, F9, x0 + 0.02, x0 + 0.7, 32.0, 36.6, y, 2.4)
    cabinet_row(Y, F9, x1 - 0.72, x1 - 0.02, 0.9, 3.0, y, 2.4, "W")
    for x, z, w, h, d, m, n in ((8.0, 1.2, 1.7, 1.2, 1.2, "w_acid", "14"), (9.9, 1.2, 1.3, 0.9, 1.1, "w_bone", "15"), (12.3, 8.5, 1.4, 1.2, 1.3, "w_acid", "21"), (2.7, 14.4, 1.5, 1.2, 1.5, "w_bone", "18"),
                                (2.6, 16.4, 1.2, 0.9, 1.2, "w_acid", "19"), (12.4, 23.2, 1.3, 1.1, 1.2, "w_dark", "26"), (4.6, 35.8, 1.8, 1.3, 1.4, "w_acid", "28"), (6.6, 35.9, 1.3, 1.0, 1.2, "w_blue", "29")):
        crate(Y, F9, x, z, y, w, h, d, m, n)
    crate(Y, F9, 4.6, 35.8, y + 1.3, 1.1, 0.75, 1.0, "w_bone", "30")
    for i in range(3):
        tyre(Y, F9(8.3, y + 0.21 + 0.42 * i, 36.0), UP)
    Y.block(F9, 7.7, 8.9, y, y + 1.26, 35.4, 36.6, Y.cover)
    for i in range(4):
        canister(Y, F9, 7.4 + 0.7 * i, 8.3, y, key="w_acid")
    Y.block(F9, 7.1, 9.8, y, y + 1.05, 8.0, 8.6, Y.cover)
    for pts, rr in (([(9.2, 6.9), (8.6, 7.6), (7.2, 7.5), (6.9, 9.4), (7.3, 12.0)], 0.1), ([(11.8, 6.9), (11.2, 7.5), (10.4, 9.6), (11.4, 11.0)], 0.1)):
        tube(Y.cable, TD._spline([F9(x, y + rr + 0.02, z) for x, z in pts], 7), rr, M["rubber"], 8)
    # graphics
    p = F9.plane(Y.plate, "W", x1)
    p.code("09", 1.4, 10.9, 1.9, k, 0.015)
    p.stripes(4.4, 11.0, 8.6, 12.7, k, 0.5, 1.05, out=0.015)
    p.code("12", 24.0, 11.0, 1.7, k, 0.015)
    p.rect(27.4, 11.0, 36.0, 11.14, k, 0.015)
    p.dots(28.0, 11.5, 14, 3, 0.5, 0.18, 0.04, k, out=0.015)
    p = F9.plane(Y.plate, "S", z0)
    p.stripes(1.4, 11.4, 12.8, 12.8, acid, 0.6, 1.25, out=0.015)
    p.code("W-09", 6.9, 9.2, 1.7, M["bone"], 0.015)
    p = F9.plane(Y.plate, "N", z1)
    duct_sign(p, -12.4, 9.0, 0.45, M["bone"])
    p.code("09", -8.4, 9.0, 3.4, M["bone"], 0.015)
    p.stripes(-3.4, 9.0, -1.4, 12.4, acid, 0.3, 0.62, out=0.015)
    q = F9.plane(Y.plate, "E", x0)
    q.stripes(-27.6, 11.6, -19.4, 12.0, k, 0.3, 0.62, out=0.015)
    q.code("09-12", -18.6, 9.4, 1.6, k, 0.015)


def hauler(Y, x, z, F, y, num):
    """The hall's tracked hauler on another floor."""
    G = Frame((0, 0), tuple(F.x[[0, 2]]))
    o = F(0, 0, 0)
    G.o = np.array([o[0], y - Y0, o[2]])
    WW.machine(Y, x, z, G, num)


# ------------------------------------------------------------------ B08b: where the product arrives
ROOM8 = (0.36, 7.15, 4.7)                                   # x0, x1, z0 in F8; the corridor closes it in the south
SLOT = ((-0.08, 26.0), (8.0, 16.9))                         # the corridor's north wall, in F8
R8_TOP = 12.9


def b08_room():
    a, b = (np.array(p) for p in SLOT)
    u = (b - a) / np.linalg.norm(b - a)
    n = np.array([u[1], -u[0]])                                 # into the room (north)
    n = n if n[1] < 0 else -n
    at = (lambda x: a + n * 0.36 + u * ((x - (a + n * 0.36)[0]) / u[0]))
    return u, n, at(ROOM8[0]), at(ROOM8[1])


def dispatch(Y):
    M = Y.M
    k, acid, white, bone = M["black"], M["acid"], M["white"], M["bone"]
    y = FLOOR2
    x0, x1, z0 = ROOM8
    u, n, p0, p1 = b08_room()
    link = (A0 + ENDS[0], A0 + ENDS[1], *ENDS[2:])
    panel(Y.skin, F8, "E", x0, z0, p0[1], y, R8_TOP, [link], M["w_bone"])
    panel(Y.skin, F8, "W", x1, z0, p1[1], y, R8_TOP, [], M["w_dark"])
    panel(Y.skin, F8, "S", z0, x0, x1, y, R8_TOP, [], M["w_bone"])
    poly = [xz(F8, x0, z0), xz(F8, x1, z0), xz(F8, *p1), xz(F8, *p0)]
    flat(Y.skin, poly, R8_TOP, M["w_night"], up=False)
    flat(Y.deck, poly, y, M["w_grey"])
    frame_hole(Y, F8, "E", x0, link, 0.45, 0.2, -0.9, foot=y)
    # south side: opening into the corridor
    S = Frame(xz(F8, *p0), tuple((F8.x * u[0] + F8.z * u[1])[[0, 2]]))      # x along the wall eastwards, z away from the room
    L = float(np.linalg.norm(p1 - p0))
    hole = (1.5, L - 0.9, y, 11.1, 0.02)
    panel(Y.skin, S, "N", 0.0, 0.0, L, y, R8_TOP, [hole], M["w_dark"])
    frame_hole(Y, S, "N", 0.0, hole, 0.3, 0.14, -0.5, foot=y)
    ring(Y.gear, S.plane(Y.gear, "S", 0.4), view("S", hole), 0.12, 0.05, -0.1, k, lo=y)
    a, b = S(hole[0], y, -0.05), S(hole[1], y, -0.05)
    flat(Y.deck, [S(hole[0], 0, -0.05), S(hole[1], 0, -0.05), S(hole[1], 0, 0.5), S(hole[0], 0, 0.5)], y + 0.004, M["w_blue"])
    # physics
    for i in range(7):                                          # floor in strips, the corridor side being slanted
        xa, xb = x0 + (x1 - x0) * i / 7, x0 + (x1 - x0) * (i + 1) / 7
        zb = float(np.interp((xa + xb) / 2, [p0[0], p1[0]], [p0[1], p1[1]]))
        Y.deck_box(F8, xa - 0.3 * (i == 0) - 0.05, xb + 0.05, z0, zb + 0.5, y, 0.3)
    wall_solid(Y, F8, "x", 0.02, x0, z0, float(p0[1]), y, R8_TOP, [link])
    Y.block(F8, x1, x1 + 0.35, y, R8_TOP, z0, float(p1[1]))
    Y.block(F8, x0, x1, y, R8_TOP, z0 - 0.35, z0)
    wall_solid(Y, S, "z", 0.0, 0.34, 0.0, L, y, R8_TOP, [hole])
    Y.block(F8, x0, x1, R8_TOP, R8_TOP + 0.4, z0, 17.0)
    # floor paint: lane from the gallery, turning into the corridor
    g = F8.floor(Y.floor, y)

    def r(a, c, b, d, mat, o=0.012):
        g.rect(a, -d, b, -c, M[mat], o)
    zc = A0 - 1.37
    r(-0.2, zc - 2.7, 6.2, zc + 2.7, "w_night")
    r(-0.2, zc - 2.7, 6.2, zc - 2.58, "acid", 0.02)
    r(6.08, zc - 2.58, 6.2, zc + 2.7, "acid", 0.02)
    for i in range(3):
        g.chevron(0.6 + 1.2 * i, -zc - 0.7, 0.9, 1.4, white, out=0.02)
    v = TD.Plane(Y.floor, S(L * 0.55, y, -3.4), S.z, np.cross(UP, S.z))      # right x up points up
    for i in range(3):
        v.chevron(0.2 + 1.0 * i, -0.7, 0.8, 1.4, acid, out=0.02)
    # end of the conveyor, lift frame, stores
    conveyor(Y, FL, GL + 0.6, GL + 4.6, *CONV, y, 0.9, 41)
    for x in (5.0, 6.6):
        for z in (A0 + CONV[0] - 0.2, A0 + CONV[1] + 0.2):
            F8.box(Y.gear, x - 0.09, x + 0.09, y, 12.2, z - 0.09, z + 0.09, M["w_orange"])
    F8.box(Y.gear, 4.9, 6.7, 11.9, 12.2, A0 + CONV[0] - 0.3, A0 + CONV[1] + 0.3, M["w_dark"])
    shelf(Y, F8, 6.2, 7.05, 5.2, 8.4, y, 3.0, 51)
    cabinet_row(Y, F8, x0 + 0.02, x0 + 0.65, 4.9, 6.2, y, 2.3)
    for x, z, w, h, d, m, n_ in ((2.2, 5.6, 1.6, 1.2, 1.3, "w_acid", "40"), (4.0, 5.5, 1.3, 1.0, 1.2, "w_bone", "41"), (1.3, 19.4, 1.4, 1.1, 1.3, "w_acid", "43"), (1.2, 21.2, 1.2, 0.9, 1.2, "w_dark", "44")):
        crate(Y, F8, x, z, y, w, h, d, m, n_)
    crate(Y, F8, 2.2, 5.6, y + 1.2, 1.0, 0.7, 1.0, "w_dark", "42")
    for i in range(4):
        canister(Y, F8, 6.75, 9.2 + 0.7 * i, y, key="w_acid", light="hose" if i == 1 else "glow")
    Y.block(F8, 6.45, 7.05, y, y + 1.05, 8.9, 11.6, Y.cover)
    for x, z in ((3.7, 7.2), (3.7, 11.4), (2.6, 16.6)):
        lamp(Y, F8, x, z, R8_TOP, "z", 2.6)
    p = F8.plane(Y.plate, "W", x1)
    p.code("B08", 5.4, 10.9, 1.7, bone, 0.015)
    p.stripes(10.6, 10.9, 15.6, 12.6, acid, 0.5, 1.05, out=0.015)
    p = F8.plane(Y.plate, "S", z0)
    duct_sign(p, 0.8, 9.9, 0.36, k)
    p.code("12", 3.6, 10.4, 1.9, k, 0.015)
    Y.block(F8, 4.9, 6.7, 11.9, 12.2, A0 + CONV[0] - 0.3, A0 + CONV[1] + 0.3)


# ------------------------------------------------------------------ B09b: ground floor and second floor, one workshop
BX0, BX1, BZ1 = -0.1, 38.2, 13.0                            # inside faces in FB; north side 0.4 (ground) / -2.1 (above)
BTOP = 13.0
BN = ((12.6, 19.4, Y0, 4.65, 0.9), (26.6, 32.0, Y0, 4.65, 0.9))      # doors to the yard
BS = ((13.0, 18.2, Y0, 5.6, 1.1),)
BW = ((4.4, 9.4, Y0, 3.95, 0.8),)
BE = ((4.2, 8.4, Y0, 4.2, 0.8),)
STAIR_Z = (11.25, 12.7)


def workshop_shell(Y):
    M = Y.M
    k = M["black"]
    out = BZ1 + 0.4
    # north side: wall under the pod, lining behind the pod
    q = FB.plane(Y.skin, "N", 0.0)
    for a, b, key in ((-0.5, 9.4, "w_acid"), (9.4, 22.6, "w_dark"), (22.6, 38.6, "w_acid")):
        panel(Y.skin, FB, "N", 0.0, a, b, Y0, 4.97, BN, M[key])
    # inside it runs on up to the upper deck: the pod's shell has no back, so a gap here looks straight out
    panel(Y.skin, FB, "S", 0.4, BX0, BX1, Y0, FLOOR2 - 0.25, BN, M["w_bone"])
    p = FB.plane(Y.plate, "S", 0.4)
    p.rect(BX0, 5.0, BX1, 5.14, k, 0.015)
    for a in (2.0, 21.0):
        p.stripes(a, 5.7, a + 8.4, 7.3, k, 0.4, 0.84, out=0.015)
    p.code("09B", 11.6, 5.7, 1.6, k, 0.015)
    for h in BN:
        frame_hole(Y, FB, "N", 0.0, h, 0.4, 0.3, -0.75, foot=Y0)
    panel(Y.skin, FB, "S", -2.1, BX0, BX1, FLOOR2, 11.7, [(*WW.LBRIDGE_X, FLOOR2, 11.15, 0.6)], M["w_bone"])
    F = FB.floor(Y.skin, 11.7, True)
    F.rect(BX0, -2.1, BX1, 0.4, M["w_dark"], 0)
    FB.plane(Y.skin, "S", 0.4).rect(BX0, 11.7, BX1, BTOP, M["w_dark"], 0)
    FB.floor(Y.skin, BTOP, True).rect(BX0, 0.4, BX1, BZ1, M["w_dark"], 0)
    # south side, the hall's section turned: wall, rounded shoulder up to the old block
    for a, b, key in ((-0.5, 8.6, "w_acid"), (8.6, 22.4, "w_bone"), (22.4, 31.0, "w_dark"), (31.0, 38.6, "w_acid")):
        panel(Y.skin, FB, "S", out, a, b, Y0, 11.6, BS, M[key])
        s = Path([xz(FB, a, out), xz(FB, b, out)], [0, 0])
        sweep(Y.skin, s, arc((-1.5, 11.6), 1.5, 0, 90, 6) + [(-1.9, 13.35)], M[key])
        for x in ((a, b) if a < 0 else (b,)):
            FB.box(Y.gear, x - 0.22, x + 0.22, Y0, 11.7, out - 0.05, out + 0.22, k)
            sweep(Y.gear, Path([xz(FB, x - 0.22, out), xz(FB, x + 0.22, out)], [0, 0]), arc((-1.5, 11.6), 1.72, 0, 90, 6), k)
    panel(Y.skin, FB, "N", BZ1, BX0, BX1, Y0, BTOP, BS, M["w_bone"])
    for h in BS:
        frame_hole(Y, FB, "S", out, h, 0.55, 0.35, -0.8, foot=Y0)
    # ends
    for f, at, inn, H in (("W", -0.5, "E", BW), ("E", 38.6, "W", BE)):
        panel(Y.skin, FB, f, at, 0.0, out, Y0, 13.3, H, M["w_dark" if f == "W" else "w_bone"])
        panel(Y.skin, FB, inn, BX0 if f == "W" else BX1, 0.4, BZ1, Y0, BTOP, H, M["w_bone"])
        panel(Y.skin, FB, inn, BX0 if f == "W" else BX1, -2.1, 0.4, FLOOR2, 11.7, [], M["w_bone"])
        for h in H:
            frame_hole(Y, FB, f, at, h, 0.35, 0.25, -0.7, foot=Y0)
    # ribbon windows, pipes, bundles and marks on the south side
    p = FB.plane(Y.plate, "S", out)
    for a, b in ((1.0, 7.4), (9.4, 21.6), (23.2, 30.2), (31.9, 37.8)):
        p.slab(a, 8.7, b, 10.4, 0.06, M["pane"], k)
        for i in range(1, int((b - a) / 1.9)):
            p.rect(a + 1.9 * i - 0.05, 8.7, a + 1.9 * i + 0.05, 10.4, k, 0.075)
    s = Path([xz(FB, -0.5, out), xz(FB, 38.6, out)], [0, 0])
    for a, b, m in ((0.3, 12.6, "w_acid"), (19.7, 38.7, "w_acid")):
        Y.three_pipes(s, a, b, (0.95, 1.36), m, d=0.16, r=0.17)
    for x in (8.0, 24.6, 36.8):
        Y.bundle(s, x + 0.5, 1.9, 11.3, "w_acid", over=1.6)
    p.code("09", 1.2, 2.4, 3.6, k, 0.015)
    p.stripes(1.2, 6.6, 6.6, 7.9, k, 0.4, 0.84, out=0.015)
    p.rect(9.4, 6.6, 12.2, 6.74, k, 0.015)
    duct_sign(p, 26.2, 2.2, 0.62, M["acid"])
    p.code("B09", 32.0, 6.4, 1.5, k, 0.015)
    p.rect(32.0, 5.9, 35.8, 6.02, k, 0.015)
    p.stripes(32.2, 2.0, 35.6, 5.2, k, 0.5, 1.05, out=0.015)
    q = FB.plane(Y.plate, "N", 0.0)
    q.code("02", -8.6, 1.3, 2.6, k, 0.015)
    q.stripes(-4.4, 1.3, -0.6, 3.9, k, 0.4, 0.84, out=0.015)
    q.code("+", -23.6, 3.2, 0.7, M["acid"], 0.015)
    q.code("02", -25.6, 1.3, 1.8, k, 0.015)
    q.stripes(-38.0, 1.3, -33.4, 3.9, k, 0.5, 1.05, out=0.015)
    # physics
    B = Y.block
    wall_solid(Y, FB, "z", 0.0, 0.4, -0.5, 38.6, 0.2, 5.0, BN)
    wall_solid(Y, FB, "z", BZ1, out, -0.5, 38.6, 0.2, 13.0, BS)
    wall_solid(Y, FB, "x", -0.5, BX0, 0.0, out, 0.2, 13.0, BW)
    wall_solid(Y, FB, "x", BX1, 38.6, 0.0, out, 0.2, 13.0, BE)
    B(FB, BX0, BX1, 5.0, FLOOR2 - 0.3, 0.0, 0.4)
    B(FB, -0.5, BX0, FLOOR2, 11.7, -2.1, 0.0)
    B(FB, BX0, BX1, 11.7, BTOP + 0.3, 0.0, 0.4)
    B(FB, -0.5, 38.6, BTOP, BTOP + 0.3, 0.4, out)
    flat(Y.floor, [xz(FB, x, z) for x, z in ((-0.7, -0.2), (38.8, -0.2), (38.8, out + 0.2), (-0.7, out + 0.2))], Y0 + 0.02, M["w_grey"])
    Y.deck_box(FB, -0.5, 38.6, 0.0, out, Y0 + 0.02, 0.6)


def workshop_inside(Y):
    M = Y.M
    k, acid, white = M["black"], M["acid"], M["white"]
    y, L1, L2 = Y0 + 0.02, 4.5, FLOOR2
    g = FB.floor(Y.floor, y)

    def r(a, c, b, d, mat, o=0.012):
        g.rect(a, -d, b, -c, M[mat], o)
    r(BX0, 4.6, BX1, 8.6, "w_blue")                             # lane from end to end, spurs to the doors
    r(13.4, 0.4, 18.6, 4.6, "w_blue")
    r(27.2, 0.4, 31.4, 4.6, "w_blue")
    r(13.4, 8.6, 17.8, BZ1, "w_blue")
    for a, c, b, d in ((BX0, 4.6, 13.4, 4.74), (18.6, 4.6, 27.2, 4.74), (31.4, 4.6, BX1, 4.74), (BX0, 8.46, 13.4, 8.6), (17.8, 8.46, BX1, 8.6),
                       (13.4, 0.4, 13.54, 4.6), (18.46, 0.4, 18.6, 4.6), (27.2, 0.4, 27.34, 4.6), (31.26, 0.4, 31.4, 4.6), (13.4, 8.6, 13.54, BZ1), (17.66, 8.6, 17.8, BZ1)):
        r(a, c, b, d, "acid", 0.024)
    for i in range(9):
        if not 12 < 1.4 + 4.2 * i < 18:
            r(1.4 + 4.2 * i, 6.53, 3.4 + 4.2 * i, 6.67, "white", 0.024)
    for i in range(3):
        g.chevron(32.6 + 1.5 * i, -7.4, 1.2, 1.6, white, out=0.024)
    g.code("02", 7.6, -7.5, 1.8, white, 0.024)
    Y.d.band("hazard", FB(12.8, y + 0.03, 0.75), FB.x, -FB.z, 6.4, 0.4)
    Y.d.band("hazard", FB(13.2, y + 0.03, BZ1 - 0.35), FB.x, -FB.z, 4.8, 0.4)
    for a, b in ((0.6, 11.8), (20.0, 26.4)):                    # bays along the north side
        r(a, 0.9, b, 4.2, "teal")
        r(a + 0.22, 1.12, b - 0.22, 3.98, "red", 0.018)
        r(a + 0.34, 1.24, b - 0.34, 3.86, "w_bone" if a < 5 else "w_perf", 0.024)
    # decks
    deck_plate(Y, FB, 0.0, 5.6, 2.9, 12.98, L1, "NE")
    deck_plate(Y, FB, 0.0, BX1, -2.08, 2.6, L2, "S")
    deck_plate(Y, FB, 33.9, BX1, 2.6, 12.98, L2, "W")
    for x, z in ((5.4, 3.1), (5.4, 8.0)):
        post(Y, FB, x, z, y, L1 - 0.3, 0.14)
    for x in (6.6, 12.2, 19.6, 26.2, 33.0):
        post(Y, FB, x, 2.45, y, L2 - 0.3)
    for x, z in ((34.1, 10.4),):
        post(Y, FB, x, z, y, L2 - 0.3)
    # stairs: west pair by the first deck, east pair with a landing
    a, b = 13.0 - STAIR_Z[1], 13.0 - STAIR_Z[0]
    flight(Y, FR, a, b, 12.1, y, 5.6, L1)
    flight(Y, FB, 0.12, 1.6, 9.1, L1, 2.6, L2)
    flight(Y, FR, a, b, 19.4, y, 25.9, L1)
    deck_plate(Y, FB, 25.9, 27.5, STAIR_Z[0] - 0.1, 12.98, L1, "NEW")
    flight(Y, FR, a, b, 27.5, L1, 33.9, L2)
    post(Y, FB, 26.7, STAIR_Z[0] + 0.1, y, L1 - 0.3, 0.13)
    R = Y.railing
    P = (lambda x, h, z: FB(x, h, z))
    e = STAIR_Z[0] - 0.05
    R([P(0.05, L1, 2.95), P(5.58, L1, 2.95), P(5.58, L1, e)])
    R([P(12.1, y, e), P(5.6, L1, e)])
    R([P(1.66, L1, 9.1), P(1.66, L2, 2.6)])
    R([P(1.7, L2, 2.58), P(33.92, L2, 2.58), P(33.92, L2, e)])
    R([P(19.4, y, e), P(25.9, L1, e)])
    R([P(25.9, L1, e - 0.04), P(27.5, L1, e - 0.04)])
    R([P(27.5, L1, e), P(33.9, L2, e)])
    # lamps
    for x in np.arange(3.0, 38, 5.4):
        for z in (4.8, 9.6):
            lamp(Y, FB, x, z, BTOP, "x", 2.8)
        FB.box(Y.light, x - 1.0, x + 1.0, L2 - 0.37, L2 - 0.31, 1.3, 1.6, M["lamp"])
        FB.box(Y.light, x - 1.2, x + 1.2, 11.6, 11.68, -1.0, -0.7, M["lamp"])
    for x in (1.6, 4.0):
        FB.box(Y.light, x, x + 0.3, L1 - 0.37, L1 - 0.31, 5.0, 11.0, M["lamp"])
    for x in (6.6, 12.2, 19.6, 26.2, 33.0):
        FB.box(Y.gear, x - 0.2, x + 0.2, BTOP - 0.55, BTOP, 0.4, BZ1, M["w_dark"])
        FB.box(Y.gear, x - 0.2, x + 0.2, y, BTOP - 0.5, BZ1 - 0.28, BZ1, M["w_dark"])
        FB.box(Y.light, x - 0.03, x + 0.03, 9.4, 12.2, BZ1 - 0.3, BZ1 - 0.28, M["lamp"])
    # racks on a rail along the hall, orange gantry, ducts
    FB.box(Y.gear, 19.4, 33.2, 11.45, 11.75, 9.55, 9.95, k)
    for x in (20.0, 26.4, 32.6):
        FB.box(Y.gear, x - 0.1, x + 0.1, 11.75, BTOP, 9.65, 9.85, k)
    for i, x in enumerate((21.0, 23.8, 28.6, 31.4)):
        WW.rack(Y, 13.0 - 9.75, x, f"{i + 21}", FR)
    FB.box(Y.gear, 2.0, 18.4, 10.2, 11.3, 9.4, 10.2, M["w_orange"])
    FB.box(Y.gear, 1.9, 18.6, 9.98, 10.2, 9.55, 10.05, k)
    for x in (2.6, 10.0, 17.8):
        for z in (9.5, 10.1):
            FB.box(Y.gear, x - 0.09, x + 0.09, 11.3, BTOP, z - 0.09, z + 0.09, k)
        FB.box(Y.gear, x - 0.3, x + 0.3, 10.1, 11.42, 9.3, 10.3, M["w_dark"])
    FB.box(Y.gear, 8.6, 10.2, 9.3, 9.98, 9.3, 10.3, M["w_dark"])
    for dx in (-0.2, 0.2):
        tube(Y.cable, [FB(9.4 + dx, 9.3, 9.8), FB(9.4 + dx, 6.3, 9.8)], 0.025, k, 5)
    FB.box(Y.gear, 9.1, 9.7, 5.9, 6.3, 9.6, 10.0, M["w_orange"])
    FB.box(Y.stock, 8.6, 10.2, 4.7, 5.7, 9.2, 10.4, M["w_acid"])
    FB.box(Y.gear, 8.5, 10.3, 5.7, 5.8, 9.1, 10.5, k)
    p = FB.plane(Y.plate, "N", 9.4)
    p.code("02", -12.6, 10.4, 0.7, k, 0.015)
    p.stripes(-8.0, 10.4, -4.0, 11.1, k, 0.3, 0.62, out=0.015)
    for z, w, m in ((3.6, 0.6, "w_acid"), (11.6, 0.5, "w_blue")):
        FB.box(Y.gear, 0.4, 37.8, BTOP - 1.3, BTOP - 0.6, z - w, z + w, M["w_night"])
        FB.box(Y.plate, 0.6, 37.6, BTOP - 1.35, BTOP - 1.29, z - w * 0.8, z + w * 0.8, M[m])
    # machines and stores on the ground
    Q = Frame(tuple(FB(0, 0, 0)[[0, 2]]), tuple(-FB.z[[0, 2]]))      # turned: x = -FB.z, z = FB.x
    WW.press(Y, -3.7, 2.4, y, Q, "W4")
    WW.press(Y, -3.7, 7.2, y, Q, "W5")
    WW.machine(Y, -2.6, 23.2, Q, "02")
    shelf(Y, FR, 0.05, 0.9, 35.0, 38.0, y, 3.4, 61)
    shelf(Y, FB, 0.1, 0.95, 10.0, 12.9, y, 3.2, 62)
    shelf(Y, FB, 37.2, 38.1, 9.6, 12.8, y, 3.4, 63)
    cabinet_row(Y, FB, 37.45, 38.15, 0.7, 3.6, y, 2.5, "W")
    conveyor(Y, FB, 20.2, 31.4, 5.0, 6.3, y, 0.8, 71)
    for x, z, w, h, d, m, n in ((8.6, 10.6, 1.8, 1.3, 1.5, "w_acid", "33"), (10.6, 10.4, 1.3, 1.0, 1.2, "w_bone", "34"), (6.8, 9.6, 1.2, 0.9, 1.2, "w_dark", "35"), (33.4, 1.6, 1.6, 1.3, 1.5, "w_acid", "36"),
                                (35.2, 1.6, 1.4, 1.0, 1.3, "w_bone", "37"), (34.6, 10.0, 1.5, 1.2, 1.4, "w_blue", "38"), (3.4, 10.6, 1.4, 1.1, 1.4, "w_acid", "39")):
        crate(Y, FB, x, z, y, w, h, d, m, n)
    crate(Y, FB, 8.6, 10.6, y + 1.3, 1.1, 0.8, 1.1, "w_bone", "32")
    for i in range(3):
        tyre(Y, FB(25.4, y + 0.21 + 0.42 * i, 1.6), UP)
    Y.block(FB, 24.8, 26.0, y, y + 1.26, 1.0, 2.2, Y.cover)
    for i in range(6):
        canister(Y, FB, 20.6 + 0.7 * i, 7.9, y, key="w_acid", light="hose" if i == 3 else "glow")
    Y.block(FB, 20.3, 24.4, y, y + 1.05, 7.6, 8.2, Y.cover)
    for pts in ([(5.8, 3.9), (7.0, 5.4), (9.6, 5.9), (11.8, 7.2), (12.4, 9.8)], [(10.6, 3.8), (11.6, 5.2), (12.4, 7.4), (12.9, 10.2)]):
        tube(Y.cable, TD._spline([FB(x, y + 0.12, z) for x, z in pts], 7), 0.1, M["rubber"], 8)
    # upper decks
    crate(Y, FB, 4.4, 4.2, L1, 1.3, 1.0, 1.2, "w_acid", "45")
    for x in (6.0, 9.4, 21.6, 25.0):
        FB.box(Y.gear, x, x + 2.2, L2, L2 + 0.95, -2.02, -1.3, M["w_dark"])
        FB.box(Y.gear, x + 0.1, x + 2.1, L2 + 0.95, L2 + 1.75, -2.04, -1.8, M["w_blue"])
        q = FB.plane(Y.light, "S", -1.8)
        q.rect(x + 0.2, L2 + 1.05, x + 1.2, L2 + 1.6, M["glow"], 0.012)
        q.rect(x + 1.3, L2 + 1.05, x + 2.0, L2 + 1.3, M["lamp"], 0.012)
        Y.block(FB, x, x + 2.2, L2, L2 + 1.2, -2.05, -1.3, Y.cover)
    crate(Y, FB, 14.6, -1.3, L2, 1.6, 1.2, 1.3, "w_acid", "46")
    crate(Y, FB, 16.4, -1.4, L2, 1.2, 0.9, 1.1, "w_bone", "47")
    crate(Y, FB, 37.2, 5.0, L2, 1.4, 1.2, 1.6, "w_acid", "48")
    crate(Y, FB, 37.3, 7.0, L2, 1.2, 0.9, 1.3, "w_dark", "49")
    for i in range(5):
        canister(Y, FB, 28.6 + 0.7 * i, -1.6, L2, key="w_bone")
    Y.block(FB, 28.3, 31.7, L2, L2 + 1.05, -1.9, -1.3, Y.cover)
    # graphics inside
    p = FB.plane(Y.plate, "N", BZ1)
    p.code("02", -36.6, 9.4, 2.6, k, 0.015)
    p.stripes(-31.6, 9.4, -27.0, 11.9, k, 0.5, 1.05, out=0.015)
    p.code("B09", -12.0, 7.4, 2.2, k, 0.015)
    p.rect(-12.0, 6.9, -7.0, 7.04, k, 0.015)
    p = FB.plane(Y.plate, "S", -2.1)
    p.stripes(0.6, 11.0, 32.4, 11.5, k, 0.4, 0.84, out=0.015)
    p.code("12", 31.0, 9.4, 1.1, k, 0.015)
    p = FB.plane(Y.plate, "W", BX1)
    p.code("B09", 4.4, 5.4, 2.2, k, 0.015)
    p = FB.plane(Y.plate, "E", BX0)
    duct_sign(p, -8.4, 9.2, 0.42, k)


def upper_front(Y, report):
    """The old blocks above the workshop, seen from the south: one coat, large marks."""
    n = ("OC18_B09b_教室后退实体_01",)
    w = TD.Wall("9bS", (-71.45, 95.95), (-34.95, 88.72), 13.3, 23.8, n)
    TD.FIELDS["9bS"] = [(None, None, None, None, "white"), (None, 9.2, None, None, "acid"), (22.8, 31.4, None, None, "charcoal"), (31.4, None, None, None, "acid"),
                        (None, None, 21.9, None, "charcoal"), (None, None, None, 13.9, "black")]
    TD.paint_wall(w, Y.M, report)
    k = Y.M["black"]
    p = w.plane(Y.plate, w.out)
    p.code("09", 1.4, 15.0, 4.6, k)
    p.code("B09B", 10.4, 15.4, 2.6, k)
    p.stripes(10.4, 18.9, 21.8, 20.9, k, 0.7, 1.5)
    p.dots(23.6, 15.0, 9, 9, 0.8, 0.28, 0.06, Y.M["acid"])
    p.rect(32.2, 15.2, 36.0, 15.5, k)
    p.code("+", 32.4, 18.4, 1.2, k)


def ring_bridge(Y):
    """From B09b's upper deck north, then east into B09: two spans and a corner box."""
    M = Y.M
    k = M["black"]
    y = FLOOR2
    a = FB(sum(WW.LBRIDGE_X) / 2, 0, -2.45)
    q = F9.local(a)
    zc = sum(WW.LBRIDGE_Z) / 2
    cx = float(q[0])
    c0, c1 = zc - 1.5, zc + 1.5
    WW.span(Y, Frame((a[0], a[2]), tuple(-F9.z[[0, 2]])), float(q[2]) - c1, pipes=False)
    b = F9(cx + 1.5, 0, zc)
    WW.span(Y, Frame((b[0], b[2]), tuple(F9.x[[0, 2]])), -0.85 - (cx + 1.5), pipes=False)
    # corner: deck, two blind sides, roof, post
    F9.box(Y.deck, cx - 1.5, cx + 1.5, y - 0.05, y, c0, c1, M["w_perfdark"], faces=("top",))
    F9.box(Y.gear, cx - 1.9, cx + 1.6, y - 0.6, y - 0.05, c0 - 0.4, c1 + 0.1, k, faces=("bottom", "px", "nx", "pz", "nz"))
    F9.box(Y.gear, cx - 1.9, cx + 1.6, 11.1, 11.6, c0 - 0.4, c1 + 0.1, k)
    F9.box(Y.plate, cx - 1.7, cx + 1.4, 11.6, 11.68, c0 - 0.2, c1 - 0.1, M["w_acid"])
    F9.box(Y.skin, cx - 1.9, cx - 1.45, y - 0.05, 11.1, c0 - 0.4, c1 + 0.1, M["w_acid"])
    F9.box(Y.skin, cx - 1.9, cx + 1.6, y - 0.05, 11.1, c0 - 0.4, c0 + 0.02, M["w_acid"])
    p = F9.plane(Y.plate, "N", c0 - 0.4)
    p.code("09", -cx - 0.9, 9.1, 1.1, k, 0.015)
    p = F9.plane(Y.plate, "W", cx - 1.9)
    p.stripes(c0, 9.0, c1 - 0.5, 10.4, k, 0.3, 0.62, out=0.015)
    F9.box(Y.light, cx - 0.9, cx + 0.9, 11.04, 11.1, zc - 0.12, zc + 0.12, M["lamp"])
    Y.deck_box(F9, cx - 1.5, cx + 1.6, c0, c1 + 0.1, y)
    Y.block(F9, cx - 1.9, cx - 1.45, y - 0.5, 11.5, c0 - 0.4, c1 + 0.1)
    Y.block(F9, cx - 1.9, cx + 1.6, y - 0.5, 11.5, c0 - 0.4, c0 + 0.02)
    Y.block(F9, cx - 1.5, cx + 1.5, 11.1, 11.6, c0, c1)
    beam(Y.gear, F9(cx - 0.6, Y0, zc - 0.2), F9(cx - 0.6, y - 0.5, zc - 0.2), 0.7, 0.7, M["w_dark"])
    F9.box(Y.gear, cx - 1.2, cx, Y0, Y0 + 0.5, zc - 0.8, zc + 0.4, M["w_acid"])
    Y.block(F9, cx - 0.95, cx - 0.25, Y0, y - 0.4, zc - 0.55, zc + 0.15)


# ------------------------------------------------------------------ stores under and between the buildings
def drum(Y, F, x, z, key):
    a, b = F(x, Y0 + 0.75, z - 0.45), F(x, Y0 + 0.75, z + 0.45)
    r = Y.M["rubber"]
    W.lathe(Y.stock, a, b, [(0, 0, None), (0, 0.75, None), (0.1, 0.75, None), (0.1, 0.42, r), (0.8, 0.42, None), (0.8, 0.75, None), (0.9, 0.75, None), (0.9, 0, None)], Y.M[key], 16)
    Y.block(F, x - 0.7, x + 0.7, Y0, Y0 + 1.5, z - 0.45, z + 0.45, Y.cover)


def container(Y, F, x, z, key, num, y=Y0, L=6.0, w=2.4, h=2.5):
    """Ribbed freight box, long side along F's x."""
    M = Y.M
    k = M["black"]
    F.box(Y.stock, x - L / 2 + 0.05, x + L / 2 - 0.05, y + 0.14, y + h - 0.05, z - w / 2 + 0.05, z + w / 2 - 0.05, M[key])
    for sx in (-1, 1):
        for sz in (-1, 1):
            F.box(Y.stock, *sorted((x + sx * L / 2, x + sx * (L / 2 - 0.16))), y, y + h, *sorted((z + sz * w / 2, z + sz * (w / 2 - 0.16))), k)
    for s in (-1, 1):
        F.box(Y.stock, x - L / 2, x + L / 2, y, y + 0.16, *sorted((z + s * w / 2, z + s * (w / 2 - 0.12))), k)
        F.box(Y.stock, x - L / 2, x + L / 2, y + h - 0.14, y + h, *sorted((z + s * w / 2, z + s * (w / 2 - 0.12))), k)
    ink = M["white"] if key in ("w_dark", "w_blue") else k
    for f, s in (("N", -1), ("S", 1)):
        for i in range(9):
            t = x - L / 2 + 0.55 + (L - 1.1) * i / 8
            F.box(Y.stock, t - 0.08, t + 0.08, y + 0.2, y + h - 0.16, *sorted((z + s * (w / 2 - 0.05), z + s * w / 2)), M[key])
        p = F.plane(Y.stock, f, z + s * w / 2, x)
        p.code(num, -L / 2 + 0.6, y + 0.75, 1.0, ink, 0.012)
        p.stripes(L / 2 - 1.9, y + 0.6, L / 2 - 0.6, y + 1.9, ink, 0.2, 0.42, out=0.012)
    p = F.plane(Y.stock, "E", x + L / 2 - 0.05, z)
    p.rect(-0.03, y + 0.3, 0.03, y + h - 0.2, k, 0.012)
    for s in (-0.5, 0.42):
        p.rect(s, y + 0.3, s + 0.08, y + h - 0.2, M["w_pipe"], 0.04)
    Y.block(F, x - L / 2, x + L / 2, y, y + h, z - w / 2, z + w / 2, Y.cover)


def b10_yard(Y):
    """B10's column floor: raw material for the workshop, open on all sides."""
    M = Y.M
    k = M["black"]
    F = F10
    g = F.floor(Y.floor, Y0)
    dx, dz = 6.93, 13.25

    def r(a, c, b, d, mat, o=0.03):
        g.rect(a, -d, b, -c, M[mat], o)
    r(15.4, 34.4, 24.4, 39.6, "w_blue")                         # lane to the workshop's west door
    r(4.4, -1.0, 9.4, 52.0, "w_blue")
    for a, c, b, d in ((4.4, -1.0, 4.54, 52.0), (9.26, -1.0, 9.4, 34.4), (9.26, 39.6, 9.4, 52.0), (9.4, 34.4, 24.4, 34.54), (9.4, 39.46, 24.4, 39.6)):
        r(a, c, b, d, "acid", 0.042)
    r(9.4, 34.4, 15.4, 39.6, "w_blue")
    for i in range(3):
        g.chevron(16.6 + 1.6 * i, -37.9, 1.3, 1.8, M["white"], out=0.042)
    g.code("10", 5.6, -8.6, 2.2, M["white"], 0.042)
    g.code("10", 5.6, -47.0, 2.2, M["white"], 0.042)
    for i in range(3):                                          # collars and lamps at the columns
        for j in range(5):
            x, z = dx * i, dz * j
            F.box(Y.gear, x - 0.8, x + 0.8, Y0, 1.5, z - 0.8, z + 0.8, M["w_acid"])
            F.box(Y.gear, x - 0.82, x + 0.82, 1.5, 1.62, z - 0.82, z + 0.82, k)
            F.box(Y.gear, x - 0.82, x + 0.82, 4.3, 4.9, z - 0.82, z + 0.82, M["w_dark"])
            Y.block(F, x - 0.8, x + 0.8, Y0, 1.6, z - 0.8, z + 0.8)
    for i in range(3):
        for j in range(8):
            Y.downlight(F(1.6 + 5.4 * i, 5.08, 2.4 + 6.7 * j), F)
    shelf(Y, F, 1.0, 1.9, 2.0, 11.4, Y0, 3.4, 81)
    shelf(Y, F, 1.0, 1.9, 28.4, 37.6, Y0, 3.4, 82)
    shelf(Y, F, 12.2, 13.1, 15.0, 24.4, Y0, 3.4, 83)
    container(Y, Frame(tuple(F(0, 0, 0)[[0, 2]]), tuple(-F.z[[0, 2]])), -46.4, 11.8, "w_acid", "10")
    container(Y, Frame(tuple(F(0, 0, 0)[[0, 2]]), tuple(-F.z[[0, 2]])), -6.4, 11.6, "w_bone", "12")
    container(Y, Frame(tuple(F(0, 0, 0)[[0, 2]]), tuple(-F.z[[0, 2]])), -19.6, 1.9, "w_dark", "09")
    for x, z, w, h, d, m, n in ((2.4, 42.4, 2.0, 1.3, 1.6, "w_acid", "51"), (2.2, 44.4, 1.4, 1.0, 1.4, "w_bone", "52"), (12.4, 28.6, 1.8, 1.3, 1.6, "w_acid", "53"), (12.2, 30.6, 1.3, 1.0, 1.3, "w_dark", "54"),
                                (2.6, 24.6, 1.6, 1.2, 1.5, "w_bone", "55")):
        crate(Y, F, x, z, Y0, w, h, d, m, n)
    crate(Y, F, 2.4, 42.4, Y0 + 1.3, 1.2, 0.8, 1.1, "w_dark", "56")
    drum(Y, F, 2.0, 48.6, "w_orange")
    drum(Y, F, 3.6, 49.0, "w_acid")
    for i in range(3):
        tube(Y.pipe, [F(0.9 + 0.02 * i, 4.7 - 0.36 * i, -0.4), F(0.9, 4.7 - 0.36 * i, 53.4)], 0.15, M["w_acid"], 8)


def b09_ground(Y):
    """Under B09: goods in, on their way to the hall's yard door."""
    M = Y.M
    F = F9
    g = F.floor(Y.floor, Y0)

    def r(a, c, b, d, mat, o=0.03):
        g.rect(a, -d, b, -c, M[mat], o)
    r(0.6, 8.0, 13.2, 13.0, "w_blue")
    for c in (8.0, 12.86):
        r(0.6, c, 13.2, c + 0.14, "acid", 0.042)
    for i in range(3):
        g.chevron(3.4 + 2.6 * i, -11.3, 1.3, 1.8, M["white"], out=0.042)
    g.code("09", 5.2, -6.6, 2.6, M["bone"], 0.042)
    r(6.4, 15.0, 12.8, 24.4, "teal")
    r(6.62, 15.22, 12.58, 24.18, "red", 0.036)
    r(6.74, 15.34, 12.46, 24.06, "w_perf", 0.042)
    shelf(Y, F, 7.2, 8.1, 16.0, 23.4, Y0, 3.2, 91)
    shelf(Y, F, 10.9, 11.8, 16.0, 23.4, Y0, 3.2, 92)
    container(Y, F, 6.6, 34.6, "w_bone", "09")
    for x, z, w, h, d, m, n in ((3.2, 3.6, 1.9, 1.3, 1.5, "w_acid", "61"), (11.6, 4.4, 1.6, 1.2, 1.5, "w_dark", "62"), (11.4, 28.0, 1.8, 1.3, 1.6, "w_acid", "63"), (9.4, 28.2, 1.3, 1.0, 1.3, "w_bone", "64")):
        crate(Y, F, x, z, Y0, w, h, d, m, n)
    crate(Y, F, 3.2, 3.6, Y0 + 1.3, 1.1, 0.8, 1.1, "w_bone", "65")
    drum(Y, F, 4.6, 26.4, "w_acid")


def north_yard(Y):
    """The research station's old site: its three footings, and freight waiting to go south."""
    M = Y.M
    F = FN
    k = M["black"]
    g = F.floor(Y.floor, Y0)
    o = 0.03
    g.ring(0, 0, 13.6, 14.0, M["w_acid"], step=5, out=o)
    g.ring(0, 0, 10.6, 10.75, M["bone"], step=6, out=o)
    g.ring(0, 0, 0, 13.6, M["w_concrete"], step=6, out=o - 0.012)
    for a in (30, 150, 270):                                    # footings with cut anchor bolts
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        x, z = 10.6 * c, -10.6 * s
        F.box(Y.gear, x - 1.7, x + 1.7, Y0, Y0 + 0.75, z - 1.7, z + 1.7, M["w_concrete"])
        F.box(Y.gear, x - 1.74, x + 1.74, Y0 + 0.5, Y0 + 0.62, z - 1.74, z + 1.74, M["orange"])
        for i in (-1, 1):
            for j in (-1, 1):
                Y.gear.cylinder(F(x + i, Y0 + 0.75, z + j), F(x + i, Y0 + 1.05, z + j), 0.09, k, 8)
        Y.block(F, x - 1.7, x + 1.7, Y0, Y0 + 0.75, z - 1.7, z + 1.7)
    duct_sign(g, -3.2, -4.4, 1.1, M["w_dark"], o + 0.012)
    G = Frame(tuple(F(0, 0, 0)[[0, 2]]), tuple(F.z[[0, 2]]))
    for a in ((F, -15.0, 6.6, "w_acid", "21"), (F, -15.0, 9.3, "w_bone", "22"), (G, -1.6, 17.6, "w_dark", "23"), (F, 14.8, -4.4, "w_acid", "24"), (G, -14.4, 2.6, "w_bone", "25"), (F, 5.2, 15.4, "w_blue", "26")):
        container(Y, *a)
    container(Y, F, -14.6, 7.9, "w_dark", "27", y=Y0 + 2.5)
    shelf(Y, F, 3.4, 4.3, -5.6, 1.6, Y0, 3.2, 95)
    for x, z, w, h, d, m, n in ((-5.2, 5.8, 2.0, 1.3, 1.6, "w_acid", "71"), (-3.0, 6.4, 1.4, 1.0, 1.4, "w_bone", "72"), (-7.4, -4.0, 1.8, 1.3, 1.6, "w_dark", "73"), (8.4, 6.8, 1.9, 1.3, 1.6, "w_acid", "74"),
                                (0.8, -8.6, 1.7, 1.2, 1.5, "w_bone", "75"), (17.0, 8.6, 2.0, 1.3, 1.6, "w_acid", "76")):
        crate(Y, F, x, z, Y0, w, h, d, m, n)
    crate(Y, F, -5.2, 5.8, Y0 + 1.3, 1.2, 0.8, 1.1, "w_dark", "77")
    drum(Y, F, -8.6, 3.0, "w_orange")
    drum(Y, F, 9.8, 1.2, "w_acid")
    drum(Y, F, 11.4, 1.6, "w_orange")


# ------------------------------------------------------------------ assembly
def shelters():
    """Rain volumes. The rain shader holds 64 for the whole map, so these are few, each the full extent of its piece:
    where a building stands askew they cover a metre outside its walls rather than leave a dry room raining."""
    out = []
    b = BAY_OUT
    for tag, F, top, cells in (
            ("LW_运输连廊屋面", FL, T.y1, ((0, 11.6, -6, 6), (11.6, 22.8, -b, b), (22.8, 34.2, -b, b), (34.2, 44, -6, 6), (44, GL, -6, 6))),
            ("LW_B08b收货间屋面", F8, 23.8, ((0, 7.6, 4, 14.5), (0, 7.6, 14.5, 25))),
            ("LW_B09b车间屋面", FB, 13.3, tuple((-0.5 + 9.8 * i, 9.3 + 9.8 * i, -2.5, 13.4) for i in range(4)))):
        for i, (x0, x1, z0, z1) in enumerate(cells):
            p = np.array([F(x, 0, z) for x in (x0, x1) for z in (z0, z1)])
            lo, hi = p.min(0), p.max(0)
            out.append({"id": f"{tag}_{i}", "min": [round(float(lo[0]), 3), 0.1, round(float(lo[2]), 3)],
                        "max": [round(float(hi[0]), 3), top, round(float(hi[2]), 3)], "authoredLight": True})
    return out


def open_buildings(report):
    H = b09_openings()
    cut9 = [(F9, 0, (12.0, 14.9), H["link"][:2], (FLOOR2, ENDS[3])), (F9, 0, (-0.6, 1.8), WW.B09_DOOR[:2], (FLOOR2, 11.15)), (F9, 0, (-0.6, 1.8), WW.LBRIDGE_Z, (FLOOR2, 11.15))]
    open_body("V32_B09_贴平无窗主体", cut9, report)
    u, n, p0, p1 = b08_room()
    S = Frame(xz(F8, *p0), tuple((F8.x * u[0] + F8.z * u[1])[[0, 2]]))
    L = float(np.linalg.norm(p1 - p0))
    open_body("V32_B08b_贴平无窗主体", [(F8, 0, (-0.6, 2.4), (A0 + ENDS[0], A0 + ENDS[1]), (FLOOR2, ENDS[3])), (S, 2, (0.2, 0.5), (1.5, L - 0.9), (FLOOR2 + 0.02, 11.08))], report)
    for i in (1, 2):
        lift_body(f"OC18_B09b_教室后退实体_{i:02d}", 13.3, report)


def run():
    scene = bpy.context.scene
    TD.GLYPHS["1"] = WW.ONE
    report = {"painted": []}
    old = bpy.data.collections.get(COLL)
    if old is None:
        old = bpy.data.collections.new(COLL)
        scene.collection.children.link(old)
    for o in list(old.objects):
        me = o.data
        bpy.data.objects.remove(o)
        if me and me.users == 0:
            bpy.data.meshes.remove(me)
    bpy.context.view_layer.update()
    clear(report)
    open_buildings(report)
    bpy.context.view_layer.update()
    Y = WW.Works(old)
    for part in (gallery_shell, gallery_bays, gallery_outside, gallery_inside, gangways, b09_inside, dispatch, workshop_shell, workshop_inside, ring_bridge,
                 b10_yard, b09_ground, north_yard):
        part(Y)
    upper_front(Y, report)
    WW.assemble(Y, report, PRE)
    extra = json.loads(scene.get("lockdown_runtime_extra", "{}"))
    extra["shelters"] = [s for s in extra.get("shelters", []) if not s["id"].startswith("LW_")] + shelters()
    scene["lockdown_runtime_extra"] = json.dumps(extra, ensure_ascii=False)
    log("link works:", json.dumps(report, ensure_ascii=False))
    return report


if __name__ == "__main__":
    args = script_args()
    out = args[args.index("--out") + 1] if "--out" in args else None
    run()
    bpy.ops.wm.save_as_mainfile(filepath=out or str(STYLED_BLEND), compress="--out" not in args)
    log("saved", out or STYLED_BLEND)
