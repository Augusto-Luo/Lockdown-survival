"""West works: B09's outside, the production hall that replaces B11, and the upper walk that joins them.

Runs inside Blender after tower_district.py (its kit is reused) on the styled blend:

  clear     B09's free-standing balcony frame, fins and old fittings, B09b's open grid, the solid block B11
  B09       a two-storey pod with rounded corners wraps the north gable: acid below (the walk at 8.5 m runs
            inside it, behind an open ribbon window), bone white above; the west face gets a white bay, a
            rust-to-pale slab, a rounded dark end block and a thick pipe that comes down to the yard
  B09b      the yard front in the same language, over the recessed classrooms
  hall      B11 rebuilt as a hollow production hall with a rounded shoulder: open to the north, south and
            east, two galleries (4.5 m, 8.5 m), racks on a ceiling rail, shelves, machines, a run-out crane
  walk      hall gallery - ring bridge - pod - the old gangways V39, V40, V38: rails re-cut at their joints

All colliders come from simple hidden boxes. `run()` can be repeated: it rebuilds its own collection.

  Blender -b x.blend --python tools/map/west_works.py -- --out y.blend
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
from west_kit import UP, Y0, Frame, Path, bend, flat, pierced, ring, sag, sweep, tube  # noqa: E402

COLL = "95_WEST_西区车间"
PRE = "WW"
TD.GLYPHS.setdefault("W", [(0, 0, 1.1, 6), (2.9, 0, 4, 6), (1.45, 0, 2.55, 3.4), (1.1, 0, 1.45, 1.1), (2.55, 0, 2.9, 1.1)])
TD.GLYPHS.setdefault("-", [(0.6, 2.4, 3.4, 3.6)])
TD.GLYPHS.setdefault("+", [(1.4, 0.8, 2.6, 5.2), (0, 2.4, 1.2, 3.6), (2.8, 2.4, 4, 3.6)])

F9 = Frame((-42.61, 38.50), (0.9766, -0.2149))      # B09: x east along the north gable, z south
F11 = Frame((-78.27, 37.66), (0.976, -0.217))       # the hall
FB = Frame((-74.0, 83.2), (0.981, -0.197))          # B09b: front of the recessed classrooms at z = 0
FLOOR2 = 8.5                                        # every upper walk of the district

GONE = re.compile("|".join((
    r"^OC18_B09_F\d+_北", r"^OC18_B09b_F\d+_(北|西)_", r"^MX_F(008|010|011|019)_", r"^MX_F(014|015|023)_立面构件",
    r"^Study_B09_", r"^V40_B09_北立面粗管排风", r"^V47_B09_东立面", r"^V40_B09_原有连廊接驳\d_(扶手|栏杆立柱)",
    r"^V40_B09_斜墙真实互通段_(扶手|栏杆立柱)", r"^V39_模块连廊_P04至B09_栏杆立柱-?1_23$", r"^V39_模块连廊_P04至B09_真实落地排架3_侧向斜撑", r"^B11_综合楼报告厅$",
    r"^B11_屋顶面$", r"^MX_R027_", r"^V34_B11_", r"^V38_楼下设备_V32_B09_贴平无窗主体_1_")))


def log(*a):
    print("[west]", *a, flush=True)


def xz(F, x, z):
    p = F(x, 0, z)
    return p[0], p[2]


# ------------------------------------------------------------------ clearing
def clear(report):
    gone = [o for o in bpy.data.objects if GONE.match(o.name)]
    report["removed"] = len(gone)
    for o in gone:
        bpy.data.objects.remove(o)
    dead_total = 0
    for o in [o for o in bpy.data.objects if o.name.startswith("RCP_") and o.name.endswith(("立面贴花", "文字贴花"))]:
        M = world_matrix(o)
        bm = bmesh.new()
        bm.from_mesh(o.data)
        dead = []
        for fa in bm.faces:
            g = TD._game(M, fa.calc_center_median())
            a, b, c = F9.local(g), F11.local(g), FB.local(g)
            if (-1.2 < a[0] < 14.8 and -1.2 < a[2] < 38.6 and a[1] > 0.6) or \
                    (-0.8 < b[0] < 21.5 and -0.8 < b[2] < 28.2) or (-2.5 < c[0] < 38 and -3.6 < c[2] < 0.6 and c[1] > 4.5):
                dead.append(fa)
        if dead:
            dead_total += len(dead)
            bmesh.ops.delete(bm, geom=dead, context="FACES")
            bm.to_mesh(o.data)
        bm.free()
    report["decalsRemoved"] = dead_total
    for o in bpy.data.objects:                                   # coral clamps and braces join the dark steelwork
        near = o.name.startswith("V38_云梯_B08至B09") and world_matrix(o).translation.x - OFFSET_X < -8
        if near or o.name.startswith(("V40_B09_", "V39_模块连廊_P04至B09")):
            for s in o.material_slots:
                if s.material and s.material.name.startswith(("M24_珊瑚红", "RCP_品红")):
                    s.material = W.RCP.materials()["black"]
    for n in ("V32_B09北侧_落地承重墙", "V32_B09西侧_落地承重墙"):   # bearing walls: one pale coat
        o = bpy.data.objects[n]
        if o.data.users > 1:
            o.data = o.data.copy()
        slot = TD.CB._slot(o, W.RCP.materials()["light"])
        for f in o.data.polygons:
            f.material_index = slot


def trim_v39():
    """V39's west rail ran across the gangway it meets; it now stops at that gangway's edge."""
    for o in bpy.data.objects:
        if not o.name.startswith("V39_模块连廊_P04至B09_扶手-1_") or o.type != "CURVE":
            continue
        M = world_matrix(o)
        inv = M.inverted()
        for sp in o.data.splines:
            pts = list(sp.points or sp.bezier_points)
            for p in pts:
                g = TD._game(M, p.co.xyz)
                if g[2] > 35.0:
                    q = inv @ Vector((-21.92 + OFFSET_X, -(34.80 + OFFSET_Y), g[1]))
                    p.co = (*q, 1.0) if len(p.co) == 4 else q


# The gangway ran into the solid side walls of the link wing (their name promises an opening, the mesh had
# none). Openings in the wing's frame: x range, height range, z range of the wall they go through.
FW = Frame((-26.41, 47.87), (0.9775, -0.2110))
WING = "V25_连廊平整墙_北西翼_墙体实开洞"
WING_CUTS = (((-0.35, 2.4), (8.46, 11.1), (-0.5, 0.75)), ((1.6, 10.4), (8.46, 11.3), (2.6, 3.8)))


def open_wing(report):
    o = bpy.data.objects[WING]
    if o.get("lockdown_west_cut"):
        return
    dg = bpy.context.evaluated_depsgraph_get()
    o.data = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)      # its bevels, applied
    o.modifiers.clear()
    M = world_matrix(o)
    Minv, M3t = M.inverted(), M.to_3x3().transposed()
    bm = bmesh.new()
    bm.from_mesh(o.data)
    n = 0
    for (x0, x1), (y0, y1), (z0, z1) in WING_CUTS:
        def mine():
            return [f for f in bm.faces if any(z0 < FW.local(TD._game(M, v.co))[2] < z1 for v in f.verts)]
        for x in (x0, x1):
            TD._cut(bm, mine(), *TD.CB._to_local(Minv, M3t, FW(x, 0, 0), FW.x))
        for y in (y0, y1):
            TD._cut(bm, mine(), *TD.CB._to_local(Minv, M3t, (0, y, 0), (0, 1, 0)))
        dead = []
        for f in bm.faces:
            q = FW.local(TD._game(M, f.calc_center_median()))
            if x0 < q[0] < x1 and y0 < q[1] < y1 and z0 < q[2] < z1:
                dead.append(f)
        n += len(dead)
        bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(o.data)
    bm.free()
    if "lockdown_physics" in o:
        del o["lockdown_physics"]                               # colliders from the opened mesh
    o["lockdown_west_cut"] = 1
    report["wingFacesCut"] = n


# this district is full of elevens: a 1 with feet, so that none of them reads as a 7
ONE = [(1.5, 0, 2.8, 6), (0.3, 4.7, 1.2, 6), (0.2, 0, 1.2, 1.2), (3.1, 0, 4.1, 1.2)]


# ------------------------------------------------------------------ runtime side (export_runtime.py)
def legacy_drop(colliders):
    """-> (ids, boxes[N,2,3]): posts of the rails replaced here that the legacy runtime still draws,
    because their copy in the blend never matched it."""
    ids, out = set(), []
    for c in colliders:
        n = c["id"]
        if "栏杆立柱" in n and GONE.match(n) and n not in bpy.data.objects:
            ids.add(n)
            out.append((np.array([c["minX"], c["minY"], c["minZ"]]) - 0.03, np.array([c["maxX"], c["maxY"], c["maxZ"]]) + 0.03))
    # four faces of the brace under V39 that hung in front of the pod: the key match missed them
    out.append((np.array([-29.1, 4.5, 23.2]), np.array([-21.4, 5.4, 26.1])))
    return ids, np.array(out).reshape(-1, 2, 3)


# ------------------------------------------------------------------ the kit in use
class Works:
    def __init__(self, coll):
        self.c, self.M = coll, W.paints()
        for k in ("skin", "plate", "pipe", "cable", "light", "deck", "rail", "steps", "gear", "stock", "floor",
                  "solid", "walk", "bar", "ramp", "cover"):
            setattr(self, k, W.Mesh())
        self.d = TD.Bands()

    # physics
    def block(self, F, x0, x1, y0, y1, z0, z1, mesh=None):
        F.box(mesh or self.solid, x0, x1, y0, y1, z0, z1, self.M["black"])

    def deck_box(self, F, x0, x1, z0, z1, top, thick=0.24):
        F.box(self.walk, x0, x1, top - thick, top, z0, z1, self.M["black"])

    def railing(self, pts, h=1.1, paint="acid", solid=True, pitch=1.7):
        """Posts, a top rail, a knee rail and a kick plate line along 3D points."""
        P = [np.asarray(p, float) for p in pts]
        for a, b in zip(P, P[1:]):
            L = float(np.linalg.norm(b - a))
            if L < 0.05:
                continue
            u = (b - a) / L
            n = max(1, int(round(L / pitch)))
            for i in range(n + 1):
                q = a + (b - a) * i / n
                self.rail.cylinder(q, q + UP * h, 0.028, self.M["black"], 6, caps=False)
            tube(self.rail, [a + UP * h, b + UP * h], 0.036, self.M[paint], 6)
            tube(self.rail, [a + UP * h * 0.55, b + UP * h * 0.55], 0.018, self.M["black"], 5)
            tube(self.rail, [a + UP * 0.1, b + UP * 0.1], 0.03, self.M["black"], 5)
            if solid:
                m = max(1, int(math.ceil(L / (0.6 if abs(u[1]) > 0.05 else 60))))
                yaw = math.atan2(-u[2], u[0])
                for i in range(m):
                    q0, q1 = a + (b - a) * i / m, a + (b - a) * (i + 1) / m
                    c, lo, hi = (q0 + q1) / 2, min(q0[1], q1[1]), max(q0[1], q1[1]) + h
                    self.bar.box((c[0], (lo + hi) / 2, c[2]), (math.hypot(q1[0] - q0[0], q1[2] - q0[2]), hi - lo, 0.08), self.M["black"], yaw)

    def downlight(self, p, F, size=0.34, mat="warm"):
        """Square lamp in a dark tray under a soffit; p is the soffit point."""
        self.gear.box(p - UP * 0.03, (size + 0.22, 0.06, size + 0.22), self.M["black"], F.yaw, faces=("px", "nx", "pz", "nz", "bottom"))
        self.light.box(p - UP * 0.075, (size, 0.03, size), self.M[mat], F.yaw, faces=("px", "nx", "pz", "nz", "bottom"))

    def bundle(self, path, s, y0, y1, mat, d=0.24, n=3, r=0.17, pitch=0.42, over=0.0):
        """Vertical pipes side by side, with clamps; `over` metres of run across the roof edge."""
        for i in range(n):
            t = s + (i - (n - 1) / 2) * pitch
            pts = [path.pt(t, y0, -0.1), path.pt(t, y0, d), path.pt(t, y1, d)]
            pts += [path.pt(t, y1 + 0.75, d - 0.75), path.pt(t, y1 + 0.78, d - 0.75 - over)] if over else [path.pt(t, y1, -0.1)]
            tube(self.pipe, bend(pts, 0.35), r, self.M[mat], 8)
        _, nn, tt = path.at(s)
        yaw = math.atan2(-tt[1], tt[0])
        y = y0 + 0.9
        while y < y1 - 0.4:
            self.gear.box(path.pt(s, y, d * 0.55), (pitch * n + 0.16, 0.16, 2 * d + 0.12), self.M["black"], yaw)
            y += 2.6

    def three_pipes(self, path, s0, s1, ys, mat, d=0.17, r=0.19, ends=True):
        q = path.cut(s0, s1)
        for y in ys:
            pts = [np.array([p[0], y, p[1]]) for p in q.ring(d)]
            if ends:
                pts = [q.pt(0, y, -0.2)] + pts + [q.pt(q.len, y, -0.2)]
            tube(self.pipe, pts, r, self.M[mat], 8)
        s = s0 + 1.2
        while s < s1 - 0.5:                                   # dark straps
            p, n, t = path.at(s)
            y = (min(ys) + max(ys)) / 2
            self.gear.box(path.pt(s, y, d), (0.14, max(ys) - min(ys) + 2 * r + 0.06, 2 * r + 0.1), self.M["black"], math.atan2(-t[1], t[0]))
            s += 3.9

    def hatch(self, path, s, y, w=0.5, h=0.75, d=0.0, mat="black"):
        path.plane(self.plate, s, d).stripes(0, y, w, y + h, self.M[mat], 0.09, 0.19, 0.6, out=0.012)

    def plus(self, P, s, y, r, w, mat, out=0.02):
        P.rect(s - w / 2, y - r, s + w / 2, y + r, self.M[mat], out)
        P.rect(s - r, y - w / 2, s - w / 2, y + w / 2, self.M[mat], out)
        P.rect(s + w / 2, y - w / 2, s + r, y + w / 2, self.M[mat], out)


def arc(c, r, a0, a1, n=5):
    return [(c[0] + r * math.cos(t), c[1] + r * math.sin(t)) for t in np.radians(np.linspace(a0, a1, n + 1))]


def pod_profile(M, y0, y1, win, bulge, body, pane="pane", crown=1.0, cuts=(), foot=0.35, low=None):
    """Shell of a pod from its soffit edge up over the roof edge. Returns the profile, its paints and the
    index of the window pane."""
    P, m = [(-foot, y0)], []

    def go(pts, mat):
        for p in pts:
            P.append(p)
            m.append(mat)
    b = M[body]
    go(arc((-foot, y0 + foot), foot, -72, 0, 4), M[low] if low else b)
    a, c = win
    go([(0, v) for v in cuts if v < a] + [(0, a), (-0.05, a + 0.05)], b)
    go([(-0.32, a + 0.07)], M["black"])
    k = len(m)
    go([(-0.32, c - 0.07)], M[pane])
    go([(-0.05, c - 0.05)], M["black"])
    go([(0, c)] + [(0, v) for v in cuts if v > c] + [(0, bulge[0])], b)
    go(arc((0, bulge[0] + 0.24), 0.24, -90, 0, 4), b)
    go(arc((0, bulge[1] - 0.24), 0.24, 0, 90, 4), b)
    go(arc((-crown, y1 - crown), crown, 0, 90, 7), b)
    return P, m, k


def mullions(Y, path, y0, y1, ss):
    for s in ss:
        _, _, t = path.at(s)
        Y.gear.box(path.pt(s, (y0 + y1) / 2, -0.18), (0.14, y1 - y0, 0.3), Y.M["black"], math.atan2(-t[1], t[0]))


# ------------------------------------------------------------------ B09
LOW = Path([xz(F9, 16.8, 0.1), xz(F9, 16.8, -3.3), xz(F9, -3.2, -3.3), xz(F9, -3.2, 11.0)], [0, 2.0, 2.0, 0])
TOP = Path([xz(F9, 14.4, 10.3), xz(F9, 14.4, -0.95), xz(F9, -1.0, -0.95), xz(F9, -1.0, 11.0)], [0, 1.6, 1.6, 0])
S_FRONT = 1.4 + math.pi                                       # LOW: where the north front begins
S_WEST = S_FRONT + 16.0 + math.pi                             # and the west side (local z = -1.3)
BRIDGE_Z = (0.15, 2.85)                                       # local z of the bridge's clear width


def low_z(z):
    """Arc length on LOW's west side at local z."""
    return S_WEST + z + 1.3


def b09(Y):
    M = Y.M
    k, white, acid = M["black"], M["white"], M["acid"]
    # ---- acid pod, 4.95 - 13.7, with the walk inside
    b0, b1 = low_z(BRIDGE_Z[0] - 0.25), low_z(BRIDGE_Z[1] + 0.25)
    a0, a1 = S_FRONT - 1.6, low_z(-0.6)                       # open part of the ribbon window
    path = Path.cut(LOW, 0, LOW.len)
    ss = sorted(set(np.round(np.concatenate([LOW.s, [a0, a1, b0, b1, low_z(4.2)]]), 5)))
    a = [LOW.at(s) for s in ss]
    path.p, path.n, path.s = np.array([v[0] for v in a]), np.array([v[1] for v in a]), np.array(ss)
    prof, mats, kp = pod_profile(M, 4.95, 13.7, (9.45, 11.0), (11.75, 12.5), "w_acid", crown=1.05, cuts=(8.3, 11.4))
    hole = [j for j in range(len(prof) - 1) if prof[j][1] > 8.29 and prof[j + 1][1] < 11.41]
    sweep(Y.skin, path, prof, mats, skip=lambda j, s: (j == kp and a0 < s < a1) or (j in hole and b0 < s < b1))
    W.cap(Y.skin, path, 0, prof, -0.3, M["w_acid"])
    W.cap(Y.skin, path, 1, prof, -3.15, M["w_night"])
    inner = [xz(F9, 0.0, 11.0), xz(F9, 0.0, 0.0), xz(F9, 13.6, 0.0), xz(F9, 13.6, 0.1)]
    flat(Y.skin, W.outline(LOW, -0.35, inner), 4.95, M["w_concrete"], up=False)
    flat(Y.skin, W.outline(LOW, -1.05, inner), 13.7, M["w_acid"])
    # south side of its east end: portal on to the old gangway
    p = F9.plane(Y.skin, "S", 0.1)
    port = (13.85, 16.35, FLOOR2, 11.1, 0.55)
    pierced(Y.skin, p, 13.55, 16.8, 4.95, 13.4, [port], M["w_acid"])
    ring(Y.gear, p, port, 0.3, 0.14, -0.42, k, lo=FLOOR2)
    ring(Y.light, p, port, 0.05, 0.16, 0.145, M["glow"], lo=FLOOR2, grow=0.3, closed=False)
    e = F9.plane(Y.plate, "S", 11.0)                            # its south end: service panel in a lit frame
    ring(Y.gear, e, (-2.75, -0.85, 5.6, 12.6, 0.4), 0.14, 0.1, 0.0, M["w_acid"])
    for i in range(16):
        e.rect(-2.5, 9.2 + 0.19 * i, -1.1, 9.29 + 0.19 * i, M["w_pipe"], 0.015)
    e.code("09", -2.45, 7.7, 0.95, M["acid"], 0.015)
    e.stripes(-2.5, 5.9, -1.1, 7.2, M["acid"], 0.22, 0.46, out=0.015)
    F9.box(Y.light, -2.6, -1.0, 8.95, 9.02, 11.0, 11.05, M["glow"])
    # inside: floor, ceiling, linings, frames
    fl = [tuple(q) for q in LOW.cut(0, low_z(4.2)).ring(-0.32)] + [xz(F9, -0.12, 4.2), xz(F9, -0.12, -0.12), xz(F9, 13.6, -0.12), xz(F9, 13.6, 0.1)]
    flat(Y.deck, fl, FLOOR2, M["w_grey"])
    flat(Y.skin, fl, 11.5, M["w_dark"], up=False)
    run = path.cut(0, low_z(4.2))
    skip = (lambda j, s: b0 < s < b1)
    sweep(Y.skin, run, [(-0.32, FLOOR2), (-0.32, 9.45)], M["w_bone"], flip=True, skip=skip)
    sweep(Y.skin, run, [(-0.32, 11.0), (-0.32, 11.5)], M["w_dark"], flip=True, skip=skip)
    for u, v in ((0, a0), (a1, b0), (b1, low_z(4.2))):        # blind stretches of the window
        sweep(Y.skin, LOW.cut(u, v), [(-0.33, 9.45), (-0.33, 11.0)], M["w_dark"], flip=True)
    p = F9.plane(Y.skin, "N", -0.12)
    p.rect(-13.6, FLOOR2, 0.12, 11.5, M["w_bone"], 0)
    q = p.clad(-13.3, 8.72, 0.0, 9.6, M["w_blue"], 2.66)
    q.rect(-13.2, 9.75, -0.1, 9.82, acid, -0.03)
    for i in range(4):
        q.code(f"0{i + 1}", -12.9 + 3.3 * i, 8.86, 0.55, white, 0.012)
    F9.plane(Y.skin, "W", -0.12).rect(-0.12, FLOOR2, 4.2, 11.5, M["w_bone"], 0)
    F9.plane(Y.skin, "N", 4.2).rect(0.1, FLOOR2, 2.9, 11.5, M["w_dark"], 0)
    e = F9.plane(Y.plate, "N", 4.2)
    e.slab(0.5, 8.9, 2.5, 10.9, 0.12, M["w_blue"], k)
    e.code("B09", 0.75, 9.6, 0.62, white, 0.14)
    for x in (12.9, 9.9, 6.9, 3.9, 0.9):                      # nested frames across the walk
        ring(Y.gear, F9.plane(Y.gear, "E", x), (0.22, 2.9, FLOOR2, 11.35, 0.7), 0.32, 0.22, -0.22, M["w_dark"], lo=FLOOR2)
        ring(Y.light, F9.plane(Y.light, "E", x), (0.26, 2.86, FLOOR2, 11.31, 0.68), 0.03, 0.06, -0.06, M["lamp"], lo=FLOOR2)
    F9.floor(Y.floor, FLOOR2).rect(-1.4, 1.35, 13.2, 1.85, M["w_blue"], 0.012)
    F9.floor(Y.floor, FLOOR2).stripes(13.8, 0.3, 16.3, 0.7, acid, 0.16, 0.34, out=0.012)
    for x in (11.4, 8.4, 5.4, 2.4):
        F9.box(Y.light, x - 0.7, x + 0.7, 11.44, 11.5, -1.75, -1.45, M["lamp"])
    F9.box(Y.gear, 4.5, 5.6, 8.5, 10.4, -0.55, -0.14, M["w_dark"])
    F9.box(Y.gear, 5.65, 6.3, 8.5, 9.7, -0.6, -0.14, M["w_blue"])
    tube(Y.cable, bend([F9(5.0, 10.4, -0.35), F9(5.0, 11.2, -0.35), F9(8.2, 11.25, -0.3), F9(8.2, 11.5, -0.3)], 0.4), 0.06, M["rubber"], 6)
    # dressing outside
    mullions(Y, LOW, 9.45, 11.0, [S_FRONT + v for v in (0.2, 3.2, 6.4, 9.6, 12.8, 15.9)] + [low_z(v) for v in (5.2, 8.2)])
    Y.three_pipes(LOW, 0.7, LOW.len - 0.1, (5.62, 6.06, 6.5), "w_acid")
    for s in (S_FRONT + 0.6, S_FRONT + 8.4, low_z(6.0)):
        Y.hatch(LOW, s, 11.85, 0.5, 0.55, 0.24)
        Y.hatch(LOW, s + 0.9, 7.05, 0.42, 0.42, 0.0, "orange")
    Y.bundle(LOW, low_z(9.6), 7.2, 12.35, "w_acid", over=0.9)
    Y.bundle(LOW, S_FRONT + 14.9, 7.2, 12.35, "w_acid", over=0.9)
    p = LOW.plane(Y.plate, S_FRONT, 0.0)                       # small technical marks, own drawing
    p.code("09", 11.0, 7.05, 1.05, k, 0.012)
    p.rect(9.7, 7.05, 10.7, 7.13, k, 0.012)
    p.rect(9.7, 7.3, 10.3, 7.38, k, 0.012)
    p.code("+", 1.6, 8.2, 0.34, k, 0.012)
    p.code("+", 7.6, 8.2, 0.34, k, 0.012)
    p = LOW.plane(Y.plate, low_z(3.6), 0.0)
    p.code("B09", 0.2, 7.2, 1.25, k, 0.012)
    p.rect(0.2, 8.65, 4.4, 8.72, k, 0.012)
    for x in range(6):
        for z in (-2.5, -0.9):
            Y.downlight(F9(-1.0 + 3.1 * x, 4.95, z), F9)
    for z in (2.2, 5.4, 8.6):
        Y.downlight(F9(-1.7, 4.95, z), F9)
    # physics of the pod: mass under and over the walk, parapet, ends
    Y.block(F9, -3.1, 16.7, 4.95, 8.2, -3.2, -0.05)
    Y.block(F9, -3.1, -0.05, 4.95, 8.2, -0.05, 11.0)
    Y.block(F9, -3.1, -0.05, 8.2, 13.6, 4.2, 11.0)
    Y.block(F9, -2.4, 16.0, 11.5, 13.6, -3.0, -0.05)
    Y.block(F9, -3.0, -0.05, 11.5, 13.6, -1.5, 4.2)
    Y.deck_box(F9, -3.0, 16.6, -3.05, 0.1, FLOOR2)
    Y.deck_box(F9, -3.0, -0.05, 0.1, 4.2, FLOOR2)
    for u, v in ((0.0, b0), (b1, low_z(4.2))):
        W.wall_boxes(Y.solid, LOW, -0.32, -0.02, 8.4, 9.45, k, u, v)
    for u, v in ((0.0, a0), (a1, b0), (b1, low_z(4.2))):
        W.wall_boxes(Y.solid, LOW, -0.32, -0.02, 9.45, 11.5, k, u, v)
    Y.block(F9, 13.5, 13.85, 8.4, 11.5, -0.25, 0.1)
    Y.block(F9, 16.35, 16.8, 8.4, 11.5, -0.25, 0.1)

    # ---- bone pod above, 13.7 - 24.6
    prof, mats, _ = pod_profile(M, 13.62, 24.65, (19.0, 21.0), (21.8, 22.6), "w_bone", crown=1.2, foot=0.3)
    sweep(Y.skin, TOP, prof, mats)
    for e in (0, 1):
        W.cap(Y.skin, TOP, e, prof, -1.6, M["w_night"])
    ring_in = [xz(F9, 0.9, 11.0), xz(F9, 0.9, 0.9), xz(F9, 12.6, 0.9), xz(F9, 12.6, 10.3)]
    flat(Y.skin, W.outline(TOP, -1.2, ring_in), 24.65, M["w_bone"])
    for a, b in zip(ring_in, ring_in[1:]):
        Y.skin.face([(b[0], 24.0, b[1]), (a[0], 24.0, a[1]), (a[0], 24.65, a[1]), (b[0], 24.65, b[1])], M["w_grey"])
    s0 = 11.25 - 1.6 + 1.6 * math.pi / 2                       # TOP: start of its north front
    w0 = s0 + 12.2 + 1.6 * math.pi / 2                         # and of its west side (local z = 0.65)
    mullions(Y, TOP, 19.0, 21.0, [s0 + v for v in (0.1, 4.1, 8.1, 12.1)] + [w0 + v for v in (3.4, 6.8)] + [2.4, 5.8])
    Y.three_pipes(TOP, 0.2, TOP.len - 0.1, (14.25, 14.62), "w_bone", d=0.12, r=0.15)
    Y.bundle(TOP, s0 + 0.9, 15.1, 23.2, "w_bone", over=0.8)
    Y.bundle(TOP, w0 + 9.0, 15.1, 23.2, "w_acid", over=0.8)
    p = TOP.plane(Y.plate, s0, 0.0)
    p.code("09", 6.6, 15.2, 3.3, k, 0.015)
    p.rect(2.6, 15.2, 5.9, 15.62, k, 0.015)
    p.rect(2.6, 16.0, 4.6, 16.42, k, 0.015)
    p.stripes(2.6, 17.2, 5.9, 18.5, k, 0.32, 0.66, out=0.015)
    p = TOP.plane(Y.plate, w0, 0.0)
    p.stripes(0.5, 15.1, 1.3, 18.6, k, 0.2, 0.42, out=0.015)
    p.code("+", 2.4, 17.6, 0.6, k, 0.015)
    p.code("+", 5.6, 17.6, 0.6, k, 0.015)
    for s in (s0 + 3.0, w0 + 1.6):
        Y.hatch(TOP, s, 21.92, 0.5, 0.56, 0.24)

    # ---- west face: white bay, slab, end block
    bay = Path([xz(F9, -0.75, 11.7), xz(F9, -0.75, 17.3)], [0, 0])
    prof = [(-0.4, 4.9), (-0.1, 4.98), (0, 5.25), (0, 23.3), (-0.12, 23.7), (-0.5, 23.95), (-1.5, 24.1)]
    sweep(Y.skin, bay, prof, M["w_bone"])
    for e in (0, 1):
        W.cap(Y.skin, bay, e, prof, -1.2, M["w_night"])
    p = bay.plane(Y.plate, 0.0)
    for x0, y0, x1, y1 in ((0.9, 8.4, 1.75, 19.6), (0.9, 18.6, 3.3, 19.6), (2.45, 12.6, 3.3, 18.6), (2.45, 12.6, 4.8, 13.6),   # own sign: a folded duct
                           (3.95, 8.4, 4.8, 12.6), (3.1, 8.4, 3.95, 9.4)):
        p.rect(x0, y0, x1, y1, M["charcoal"], 0.015)
    p.stripes(0.15, 14.4, 0.6, 21.6, k, 0.12, 0.26, 0.6, out=0.015)
    p.rect(0.9, 21.0, 4.8, 21.12, k, 0.015)
    p.code("09-11", 0.9, 21.5, 0.9, k, 0.015)
    p.rect(0.9, 7.5, 2.6, 7.6, k, 0.015)
    Y.three_pipes(bay, 0.05, bay.len - 0.05, (5.62, 6.06, 6.5), "w_bone")
    for z in (11.35, 17.75):
        v = Path([xz(F9, -0.35, z - 0.8), xz(F9, -0.35, z + 0.8)], [0, 0])
        Y.bundle(v, 0.8, 5.0 if z > 12 else 14.0, 23.6, "w_acid" if z > 12 else "w_bone", d=0.3, r=0.16, pitch=0.36, over=0.9)

    a, b = np.array(xz(F9, -0.75, 18.6)), np.array(xz(F9, -0.05, 31.4))
    slab = Path([a, b], [0, 0])
    p = slab.plane(Y.skin, 0.0)
    L = slab.len
    pierced(Y.skin, p, 0, L, 5.2, 23.4, [], M["w_rust"], uvbox=(0, 5.2, L, 23.4))
    for q in ([(0, 23.4), (L, 23.4)], [(L, 5.2), (0, 5.2)]):    # top and foot
        Y.skin.face([p.at(*q[0], 0), p.at(*q[1], 0), p.at(*q[1], -1.3), p.at(*q[0], -1.3)], M["w_pipe"])
    Y.skin.face([p.at(0, 5.2, -1.3), p.at(0, 5.2, 0), p.at(0, 23.4, 0), p.at(0, 23.4, -1.3)], M["w_pipe"])
    g = slab.plane(Y.plate, 0.0)
    for s, y, r in ((2.3, 20.3, 0.85), (6.6, 21.2, 0.85), (6.4, 12.4, 0.85), (2.0, 7.4, 0.6)):
        Y.plus(g, s, y, r, r * 0.42, "teal")
    g.stripes(9.6, 22.0, L - 0.1, 23.3, M["teal"], 0.5, 1.05, out=0.02)
    for i in range(6):
        for j in range(8):
            g.rect(9.9 + 0.5 * i, 17.3 + 0.52 * j, 10.06 + 0.5 * i, 17.46 + 0.52 * j, M["bone"], 0.02)
    g.code("11", 9.9, 14.2, 1.6, M["teal"], 0.02)
    g.rect(9.9, 13.6, 12.5, 13.72, M["teal"], 0.02)
    edge = Path([b, xz(F9, 0.05, 33.1)], [0, 0])
    prof = [(-1.2, 4.95), (0.22, 4.95), (0.22, 24.3), (-1.2, 24.3)]
    sweep(Y.skin, edge, prof, M["w_pipe"])
    for e in (0, 1):
        W.cap(Y.skin, edge, e, prof, -1.2, M["w_pipe"])
    end = Path([xz(F9, -0.75, 33.3), xz(F9, -0.75, 38.5), xz(F9, 7.6, 38.5)], [0, 1.7, 0])
    prof = arc((-1.3, 6.1), 1.3, -90, 0, 6) + arc((-1.3, 24.0), 1.3, 0, 90, 6)
    sweep(Y.skin, end, prof, M["w_night"])
    for e in (0, 1):
        W.cap(Y.skin, end, e, prof, -1.6, M["w_night"])
    g = end.plane(Y.plate, 0.0)
    g.rect(0.7, 7.0, 1.15, 23.2, M["w_pipe"], 0.015)
    g.stripes(1.8, 7.0, 3.3, 9.6, M["w_pipe"], 0.3, 0.62, out=0.015)
    g.code("W", 1.85, 20.6, 1.5, M["white"], 0.015)
    # the thick pipe: out of the slab, down across it, along the foot, into the ground
    line = bend([F9(-0.4, 15.6, 19.4), F9(-1.75, 15.2, 20.0), F9(-1.75, 1.75, 32.6), F9(-1.75, 1.45, 39.6), F9(-1.75, -0.9, 40.4)], 1.9, 8)
    tube(Y.pipe, line, 0.8, M["w_pipe"], 18)
    P = np.array(line)
    cum = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])

    def along(s):
        i = int(np.clip(np.searchsorted(cum, s) - 1, 0, len(P) - 2))
        return P[i] + (P[i + 1] - P[i]) * (s - cum[i]) / (cum[i + 1] - cum[i]), (P[i + 1] - P[i]) / (cum[i + 1] - cum[i])
    for s in (2.6, 7.6, 12.6, 17.6, 22.5, 26.0):
        c, u = along(s)
        W.lathe(Y.pipe, c - u * 0.2, c + u * 0.2, [(0, 0.8, k), (0.02, 0.92, k), (0.38, 0.92, k), (0.4, 0.8, k)], k, 18)
    for s in (10.0, 10.5, 11.0):
        c, u = along(s)
        W.lathe(Y.pipe, c, c + u * 0.24, [(0, 0.8, k), (0.0, 0.812, M["orange"]), (0.24, 0.812, M["orange"]), (0.24, 0.8, k)], k, 18)
    for i in range(int(cum[-1] / 0.6)):
        c, _ = along(0.6 * i + 0.3)
        if c[1] < 6.5:
            l = F9.local(c)
            Y.block(F9, l[0] - 0.75, l[0] + 0.75, max(0.2, l[1] - 0.8), l[1] + 0.8, l[2] - 0.32, l[2] + 0.32)
    for z in (34.3, 37.6):                                    # saddles
        F9.box(Y.gear, -2.7, -0.8, Y0, 0.85, z - 0.25, z + 0.25, M["orange"])

    # ---- east face: belt under the gangway, lamps over it
    belt = Path([xz(F9, 14.05, 11.4), xz(F9, 14.05, 0.12)], [0, 0])
    prof = [(-0.4, 4.95), (-0.1, 5.02), (0, 5.3), (0, 7.55), (-0.1, 7.85), (-0.4, 7.95)]
    sweep(Y.skin, belt, prof, M["w_acid"])
    W.cap(Y.skin, belt, 0, prof, -0.5, M["w_night"])
    Y.three_pipes(belt, 0.1, belt.len, (5.62, 6.06, 6.5), "w_acid")
    p = F9.plane(Y.plate, "E", 13.75)
    for z in (1.0, 5.5, 10.0):
        F9.box(Y.light, 13.66, 13.76, 12.6, 12.75, z, z + 3.2, M["lamp"])
    F9.box(Y.gear, 13.6, 13.9, 12.75, 12.9, 0.3, 13.6, k)

    # ---- soffit and the bearing walls below
    body = [(-42.61, 38.5), (-29.34, 35.58), (-20.75, 72.4), (-33.78, 75.0), (-38.66, 56.6)]
    flat(Y.skin, body, 4.76, M["w_concrete"], up=False)
    for x in (2.2, 6.8, 11.4):
        for z in range(9):
            if not (z == 7 and x < 3):
                Y.downlight(F9(x + 0.25 * (z > 4), 4.76, 2.0 + 4.1 * z), F9)
    p = F9.plane(Y.plate, "N", -0.33)
    q = p.clad(-12.2, 0.5, -0.1, 4.72, M["w_concrete"], 4.03, depth=0.06)
    q.code("09", -11.6, 1.2, 2.5, M["mid"], 0.012)
    q.code("B", -4.9, 1.2, 2.5, M["mid"], 0.012)
    q.chevron(-2.4, 1.2, 0.7, 0.8, M["mid"], out=0.012)
    q.chevron(-1.6, 1.2, 0.7, 0.8, M["mid"], out=0.012)
    q.rect(-7.6, 0.6, -7.4, 4.6, M["acid"], 0.012)
    F9.box(Y.gear, -0.1, 13.7, 4.7, 4.97, -0.4, -0.02, k)       # dark joint between wall and pod
    p = F9.plane(Y.plate, "W", -0.12)
    q = p.clad(26.1, 0.5, 31.0, 4.72, M["w_concrete"], 2.4, depth=0.05)
    q.code("11", 26.6, 1.4, 2.2, M["mid"], 0.012)


def b09_paint(Y, report):
    """Flat fields on the faces the shells leave free; physics untouched."""
    body = ("V32_B09_贴平无窗主体",)
    walls = [TD.Wall("9E", (-20.75, 72.4), (-29.34, 35.58), 4.8, 23.8, body),
             TD.Wall("9S", (-33.78, 75.0), (-20.75, 72.4), 4.8, 23.8, body),
             TD.Wall("9W", (-42.61, 38.5), (-38.66, 56.6), 4.8, 23.8, body),
             TD.Wall("9V", (-38.66, 56.6), (-33.78, 75.0), 4.8, 23.8, body)]
    TD.FIELDS["9E"] = [(None, None, None, None, "charcoal"), (None, 11.4, None, None, "white"), (None, 11.4, None, 9.2, "acid"),
                       (11.4, 13.2, None, None, "black"), (None, None, 21.6, None, "charcoal"), (None, None, None, 5.35, "black")]
    TD.FIELDS["9S"] = [(None, None, None, None, "white"), (None, None, None, 9.2, "acid"), (None, None, 21.6, None, "charcoal")]
    TD.FIELDS["9W"] = TD.FIELDS["9V"] = [(None, None, None, None, "charcoal")]
    for w in walls:
        TD.paint_wall(w, Y.M, report)
    k = Y.M["black"]
    p = walls[0].plane(Y.plate, walls[0].out)
    p.code("B09", 1.2, 11.0, 5.0, k)
    p.stripes(0.4, 5.6, 11.0, 8.8, k, 0.7, 1.5)
    p.rect(1.2, 17.0, 10.4, 17.35, k)
    p.dots(14.0, 10.5, 14, 6, 0.7, 0.06, 0.26, Y.M["acid"])
    p = walls[1].plane(Y.plate, walls[1].out)
    p.code("09", 8.75, 11.0, 2.8, k)


# ------------------------------------------------------------------ B09b, the yard's south front
def b09b(Y):
    M = Y.M
    k = M["black"]
    low = Path([xz(FB, 38.7, 7.0), xz(FB, 38.7, -2.5), xz(FB, -2.6, -2.5)], [0, 2.0, 0])
    prof, mats, _ = pod_profile(M, 4.95, 13.4, (8.7, 10.7), (11.5, 12.25), "w_bone", crown=1.05)
    sweep(Y.skin, low, prof, mats)
    W.cap(Y.skin, low, 0, prof, -1.7, M["w_night"])
    inner = [xz(FB, -2.6, 0.05), xz(FB, 37.0, 0.05), xz(FB, 37.0, 7.0)]
    flat(Y.skin, W.outline(low, -0.35, inner), 4.95, M["w_concrete"], up=False)
    flat(Y.skin, W.outline(low, -1.05, inner), 13.4, M["w_bone"])
    s0 = 7.5 + math.pi                                         # start of the front (local x = 36.7)
    mullions(Y, low, 8.7, 10.7, [s0 + 3.9 * i for i in range(10)] + [2.0, 5.4])
    Y.three_pipes(low, 0.2, low.len, (5.62, 6.06, 6.5), "w_acid")
    for i, s in enumerate((9.2, 20.8, 32.6)):
        Y.bundle(low, s0 + s, 7.1, 12.1, "w_acid", over=0.9)
        Y.hatch(low, s0 + s + 1.4, 11.6, 0.5, 0.55, 0.24)
    p = low.plane(Y.plate, s0)
    p.code("B09B", 11.4, 6.95, 1.35, k, 0.015)
    p.rect(15.9, 6.95, 18.6, 7.05, k, 0.015)
    p.rect(15.9, 7.3, 17.4, 7.4, k, 0.015)
    p.stripes(2.0, 6.95, 5.4, 8.1, k, 0.26, 0.54, out=0.015)
    p.code("+", 24.0, 7.3, 0.6, k, 0.015)
    p.code("+", 28.0, 7.3, 0.6, k, 0.015)
    for i in range(12):
        Y.downlight(FB(0.8 + 3.3 * i, 4.95, -1.4), FB)
    # above: acid corner pod, slab, dark block, grey panels
    top = Path([xz(FB, 37.9, 7.0), xz(FB, 37.9, -0.8), xz(FB, 28.4, -0.8)], [0, 1.6, 0])
    prof, mats, _ = pod_profile(M, 13.32, 24.75, (18.6, 20.8), (21.7, 22.5), "w_acid", crown=1.2, foot=0.3)
    sweep(Y.skin, top, prof, mats)
    for e in (0, 1):
        W.cap(Y.skin, top, e, prof, -1.6, M["w_night"])
    flat(Y.skin, W.outline(top, -1.2, [xz(FB, 28.4, 1.5), xz(FB, 35.5, 1.5), xz(FB, 35.5, 7.0)]), 24.75, M["w_acid"])
    t0 = 6.2 + 0.8 * math.pi
    mullions(Y, top, 18.6, 20.8, [t0 + 0.2, t0 + 4.0, 1.5, 5.0])
    Y.bundle(top, t0 + 6.6, 14.6, 23.2, "w_acid", over=0.8)
    q = top.plane(Y.plate, t0)
    q.code("09", 1.0, 14.6, 3.0, k, 0.015)
    p = FB.plane(Y.skin, "N", -0.75)
    a, b = -27.9, -13.6                                         # viewer's s = -x
    pierced(Y.skin, p, a, b, 13.6, 23.6, [], M["w_rust"], uvbox=(a, 11.0, b, 23.6))
    for q in ([(a, 23.6), (b, 23.6)],):
        Y.skin.face([p.at(*q[0]), p.at(*q[1]), p.at(*q[1], -1.0), p.at(*q[0], -1.0)], M["w_pipe"])
    for s, e in ((a, 0), (b, 1)):
        f = [p.at(s, 13.3, -1.0), p.at(s, 13.3, 0), p.at(s, 23.6, 0), p.at(s, 23.6, -1.0)]
        Y.skin.face(f if e == 0 else f[::-1], M["w_pipe"])
    g = FB.plane(Y.plate, "N", -0.75)
    for s, y in ((-26.0, 21.4), (-21.0, 21.9), (-21.2, 16.0)):
        Y.plus(g, s, y, 0.8, 0.34, "teal", 0.02)
    g.stripes(-17.6, 22.3, -13.7, 23.5, M["teal"], 0.5, 1.05, out=0.02)
    for i in range(6):
        for j in range(6):
            g.rect(-17.2 + 0.52 * i, 18.6 + 0.52 * j, -17.04 + 0.52 * i, 18.76 + 0.52 * j, M["bone"], 0.02)
    blk = Path([xz(FB, 13.3, 1.5), xz(FB, 13.3, -1.5), xz(FB, 9.4, -1.5), xz(FB, 9.4, 1.5)], [0, 1.0, 1.0, 0])
    prof = [(0, 13.3)] + arc((-0.9, 24.2), 0.9, 0, 90, 5)
    sweep(Y.skin, blk, prof, M["w_night"])
    flat(Y.skin, [tuple(q) for q in blk.ring(-0.9)], 25.1, M["w_night"])
    g = FB.plane(Y.plate, "N", -1.5)
    g.rect(-12.0, 14.4, -11.6, 23.8, M["w_pipe"], 0.015)
    g.code("W", -10.9, 21.0, 1.0, M["white"], 0.015)
    rest = Path([xz(FB, 9.2, -0.7), xz(FB, -2.6, -0.7)], [0, 0])
    prof, mats, _ = pod_profile(M, 13.32, 24.4, (18.6, 20.8), (21.7, 22.5), "w_dark", crown=1.0, foot=0.3)
    sweep(Y.skin, rest, prof, mats)
    W.cap(Y.skin, rest, 0, prof, -1.4, M["w_night"])
    flat(Y.skin, W.outline(rest, -1.0, [xz(FB, -2.6, 1.5), xz(FB, 9.2, 1.5)]), 24.4, M["w_dark"])
    mullions(Y, rest, 18.6, 20.8, [2.8, 5.6, 8.4])
    q = rest.plane(Y.plate, 0.0)
    q.stripes(0.8, 14.6, 5.0, 17.4, M["acid"], 0.5, 1.1, out=0.015)
    q.code("02", 6.2, 14.6, 2.6, M["acid"], 0.015)
    # physics: the front keeps bodies and bullets out of the classrooms
    Y.block(FB, -2.5, 38.6, 4.95, 13.3, -2.4, 0.3)
    Y.block(FB, 37.0, 38.6, 4.95, 13.3, 0.3, 7.0)
    Y.block(FB, -2.5, 37.8, 13.3, 24.4, -0.8, 0.3)


# ------------------------------------------------------------------ the production hall
HX, HZ = 20.6, 27.5                                          # footprint
EAVE, R = 11.4, 2.2                                          # shoulder
TOPY = EAVE + R
GN, GS = 0.4, HZ - 0.4                                       # gable planes
DOOR_N = (7.2, 13.4, Y0, 6.1, 1.3)                           # in local x
DOOR_S = (7.2, 13.4, Y0, 6.1, 1.3)
DOOR_E = (12.2, 21.2, Y0, 6.7, 1.5)                          # in local z
SLOT_Z = (15.6, 17.4)                                        # crane opening over the east door
CRANE_Z, CRANE_Y = 16.5, (8.55, 9.95)
L1 = 4.5


def section(off, z, n=6):
    """Hall outline at local z, grown by `off`: from the west foot over the roof to the east foot."""
    r = R + off
    pts = [(-off, Y0)] + [(R - r * math.cos(t), EAVE + r * math.sin(t)) for t in np.radians(np.linspace(0, 90, n + 1))]
    pts += [(HX - R + r * math.sin(t), EAVE + r * math.cos(t)) for t in np.radians(np.linspace(0, 90, n + 1))] + [(HX + off, Y0)]
    return [F11(x, y, z) for x, y in pts]


def tunnel(mesh, z0, z1, off, mat, flip=False, only=None):
    """The outline carried from z0 to z1; `only` limits the segments drawn."""
    A, B = section(off, z0), section(off, z1)
    c = np.concatenate([[0], np.cumsum([np.linalg.norm(np.subtract(a, b)) for a, b in zip(A, A[1:])])])
    for j in range(len(A) - 1):
        if only and not only(j, len(A) - 1):
            continue
        q = [A[j], B[j], B[j + 1], A[j + 1]]
        uv = [(z0 / 8, c[j] / 8), (z1 / 8, c[j] / 8), (z1 / 8, c[j + 1] / 8), (z0 / 8, c[j + 1] / 8)]
        mesh.face(q[::-1] if flip else q, mat, uv[::-1] if flip else uv, exact=True)


def rib(mesh, z0, z1, o0, o1, mat, only=None):
    """Frame between two offsets of the outline."""
    tunnel(mesh, z0, z1, o1, mat, only=only)
    tunnel(mesh, z0, z1, o0, mat, flip=True, only=only)
    for z, back in ((z0, False), (z1, True)):
        A, B = section(o0, z), section(o1, z)
        for j in range(len(A) - 1):
            if only and not only(j, len(A) - 1):
                continue
            q = [A[j], B[j], B[j + 1], A[j + 1]]             # seen from the north
            mesh.face(q[::-1] if back else q, mat)


def roof_y(x):
    e = min(x, HX - x)
    return TOPY if e >= R else EAVE + math.sqrt(max(0.0, R * R - (R - e) ** 2))


def bridge_axis():
    """Centre line of the bridge: from the pod's west side to the hall's east wall."""
    zc = sum(BRIDGE_Z) / 2
    a = F9(-3.1, 0, zc)
    u = -F9.x
    L = ((HX - 0.3) - F11.local(a)[0]) / float(u @ F11.x)
    return a, u, L, float(F11.local(a + u * L)[2])


def hall_shell(Y):
    M = Y.M
    k = M["black"]
    _, _, _, bz = bridge_axis()
    walls = (lambda j, n: j in (0, n - 1))
    arcs = (lambda j, n: j not in (0, n - 1, n // 2))
    # shoulders outside and inside
    tunnel(Y.skin, -0.7, HZ + 0.7, 0.0, M["w_bone"], only=arcs)
    tunnel(Y.skin, GN, GS, -0.4, M["w_grey"], flip=True, only=arcs)
    # west wall, no openings
    p = F11.plane(Y.skin, "W", 0.0)
    pierced(Y.skin, p, -0.7, HZ + 0.7, Y0, EAVE, [], M["w_dark"])
    pierced(Y.skin, F11.plane(Y.skin, "E", 0.4), -GS, -GN, Y0, EAVE, [], M["w_grey"])
    # east wall: door, crane slot, bridge
    holes = [(-DOOR_E[1], -DOOR_E[0], *DOOR_E[2:]), (-SLOT_Z[1], -SLOT_Z[0], 8.2, 10.4, 0.25), (-bz - 1.35, -bz + 1.35, FLOOR2, 11.15, 0.8)]
    p = F11.plane(Y.skin, "E", HX)
    q = F11.plane(Y.skin, "W", HX - 0.4)
    for z0, z1, mat in ((-0.7, 6.4, "w_acid"), (6.4, 11.9, "w_bone"), (11.9, 21.5, "w_dark"), (21.5, HZ + 0.7, "w_acid")):
        pierced(Y.skin, p, -z1, -z0, Y0, EAVE, holes, M[mat])
    pierced(Y.skin, q, GN, GS, Y0, EAVE, [(-h[1], -h[0], *h[2:]) for h in holes], M["w_bone"])
    ring(Y.gear, p, holes[0], 0.55, 0.34, -0.55, k, lo=Y0)
    ring(Y.light, p, holes[0], 0.07, 0.36, 0.342, M["glow"], lo=Y0, grow=0.55, closed=False)
    ring(Y.gear, p, holes[1], 0.22, 0.12, -0.5, M["orange"])
    ring(Y.gear, p, holes[2], 0.3, 0.3, -0.5, k, lo=FLOOR2)
    # roof with skylights
    sky = [(x0, x1, -z1, -z0, 0.35) for z0, z1 in ((1.6, 5.4), (7.1, 10.9), (12.6, 16.4), (18.1, 21.9), (23.0, 26.2)) for x0, x1 in ((4.3, 7.3), (13.3, 16.3))]
    for y, down, mat in ((TOPY, False, M["w_bone"]), (TOPY - 0.4, True, M["w_dark"])):
        P = F11.floor(Y.skin, y, down)
        H = [(a, b, -d, -c, r) for a, b, c, d, r in sky] if down else sky
        x0, x1 = R, HX - R
        rng = (GN, GS) if down else (-HZ - 0.7, 0.7)
        pierced(Y.skin, P, x0, x1, *rng, H, mat)
    top = F11.floor(Y.gear, TOPY)
    for h in sky:
        ring(Y.gear, top, h, 0.16, 0.2, -0.42, k, grow=0.0)
        x0, x1, v0, v1, _ = h
        P = F11.floor(Y.light, TOPY - 0.12)
        P.rect(x0, v0, x1, v1, M["sky"], 0)
        F11.floor(Y.light, TOPY - 0.2, True).rect(x0, -v1, x1, -v0, M["sky"], 0)
    # gables: north rust, south bone, set back inside the rim
    extra = [R * (1 - math.cos(t)) for t in np.radians(np.arange(0, 90, 11.25))]
    extra = extra + [HX - e for e in extra]
    for face, z, door, mat, inn in (("N", GN, DOOR_N, "w_rust", "w_bone"), ("S", GS, DOOR_S, "w_bone", "w_bone")):
        s = -1 if face == "N" else 1
        P = F11.plane(Y.skin, face, z)
        h = (*sorted((s * door[0], s * door[1])), *door[2:])
        ex = [s * e for e in extra]
        lim = sorted((0.0, s * HX))
        pierced(Y.skin, P, *lim, Y0, lambda v, s=s: roof_y(s * v), [h], M[mat], extra=ex,
                uvbox=(lim[0], Y0 - 1.0, lim[1], TOPY) if face == "N" else None)
        ring(Y.gear, P, h, 0.6, 0.45, -0.75, k, lo=Y0)
        ring(Y.light, P, h, 0.07, 0.47, 0.452, M["glow"], lo=Y0, grow=0.6, closed=False)
        ring(Y.gear, P, (h[0] - 0.95, h[1] + 0.95, h[2], h[3] + 0.95, h[4] + 0.95), 0.35, 0.2, 0.0, M["w_acid"], lo=Y0)
        o = "S" if face == "N" else "N"
        zi = z + 0.4 if face == "N" else z - 0.4
        s2 = -s
        P = F11.plane(Y.skin, o, zi)
        h = (*sorted((s2 * door[0], s2 * door[1])), *door[2:])
        pierced(Y.skin, P, *sorted((s2 * 0.4, s2 * (HX - 0.4))), Y0, lambda v, s2=s2: min(TOPY - 0.4, roof_y(s2 * v) - 0.4), [h], M[inn], extra=[s2 * e for e in extra])
    # rims and ribs: the hall reads as a stack of rounded frames
    for z0, z1 in ((-0.95, -0.45), (HZ + 0.45, HZ + 0.95)):
        rib(Y.gear, z0, z1, -0.5, 0.28, k)
    rib(Y.skin, -0.45, GN, -0.42, -0.02, M["w_acid"])
    rib(Y.skin, GS, HZ + 0.45, -0.42, -0.02, M["w_acid"])
    up = (lambda j, n: 0 < j < n - 1)
    for z in (6.4, 11.9, 21.6):
        rib(Y.gear, z - 0.22, z + 0.22, -0.02, 0.2, k, only=None if z not in (11.9, 21.6) else None)
    for z in (6.4, 11.7, 17.9, 22.6):
        rib(Y.gear, z - 0.18, z + 0.18, -0.72, -0.4, M["w_dark"], only=up if 6 < z < 7 or 11 < z < 18 else None)
    # graphics
    g = F11.plane(Y.plate, "E", HX)
    g.code("11", -26.6, 2.0, 5.2, k, 0.02)
    g.rect(-22.3, 2.0, -21.9, 7.2, k, 0.02)
    g.stripes(-27.4, 8.6, -22.0, 10.4, k, 0.5, 1.05, out=0.02)
    g.code("B11", -5.7, 7.2, 1.9, k, 0.02)
    g.rect(-5.7, 6.5, -0.4, 6.68, k, 0.02)
    g.rect(-5.7, 6.0, -2.8, 6.18, k, 0.02)
    for i in range(3):
        g.chevron(-5.6 + 1.3 * i, 1.6, 1.1, 1.6, k, out=0.02)
    g.slab(-11.4, 1.1, -7.0, 6.6, 0.08, M["w_bone"], k)
    g.stripes(-11.2, 1.3, -10.6, 6.4, k, 0.16, 0.34, 0.6, out=0.1)
    Y.plus(g, -8.6, 4.9, 0.9, 0.38, "teal", 0.1)
    g.code("W", -9.6, 1.5, 1.6, k, 0.1)
    for a, b in ((-21.2, -17.8), (-15.2, -12.2)):            # panes beside the crane slot
        g.slab(a, 8.6, b, 10.3, 0.06, M["pane"], k)
    g = F11.plane(Y.plate, "N", GN)
    for s, y in ((-18.6, 10.6), (-3.0, 10.9), (-18.2, 3.6)):
        Y.plus(g, s, y, 0.75, 0.32, "teal", 0.02)
    for i in range(7):
        for j in range(6):
            g.rect(-5.0 + 0.5 * i, 7.8 - 0.5 * j - 0.7, -4.85 + 0.5 * i, 7.95 - 0.5 * j - 0.7, M["bone"], 0.02)
    g.stripes(-13.2, 9.4, -7.4, 10.4, M["teal"], 0.45, 0.95, out=0.02)
    g.code("W-11", -12.9, 11.0, 1.4, k, 0.02)
    g = F11.plane(Y.plate, "S", GS)
    g.code("11", 1.2, 6.9, 4.0, k, 0.02)
    g.rect(15.4, 1.4, 19.4, 1.7, k, 0.02)
    g.stripes(15.4, 2.1, 19.4, 5.4, k, 0.5, 1.05, out=0.02)
    g.dots(15.4, 7.4, 8, 6, 0.52, 0.18, 0.04, k, out=0.02)
    g = F11.plane(Y.plate, "W", 0.0)
    g.code("B11", 3.0, 4.6, 4.2, M["acid"], 0.02)
    g.stripes(16.0, 4.6, 24.0, 8.8, M["acid"], 0.7, 1.6, out=0.02)
    # pipes: three along the east foot, bundles at the joints, a grey main over the north gable
    foot = Path([xz(F11, HX, HZ), xz(F11, HX, 21.9)], [0, 0])
    Y.three_pipes(foot, 0.1, foot.len - 0.1, (0.95, 1.36), "w_acid", d=0.16, r=0.17)
    foot = Path([xz(F11, HX, 11.6), xz(F11, HX, 0.0)], [0, 0])
    Y.three_pipes(foot, 0.1, foot.len - 0.1, (0.95, 1.36), "w_bone", d=0.16, r=0.17)
    east = Path([xz(F11, HX, HZ), xz(F11, HX, 0.0)], [0, 0])
    Y.bundle(east, HZ - 7.1, 1.8, 11.2, "w_acid", over=2.0)
    Y.bundle(east, HZ - 22.4, 1.8, 11.2, "w_acid", over=2.0)
    line = bend([F11(18.7, -0.5, -0.05), F11(18.7, 7.4, -0.05), F11(15.6, 7.4, -0.05), F11(15.6, 14.4, -0.05), F11(15.6, 14.4, 7.0), F11(15.6, 13.4, 7.0)], 0.9, 6)
    tube(Y.pipe, line, 0.36, M["w_pipe"], 12)
    for y in (1.6, 5.2):
        F11.box(Y.gear, 18.2, 19.2, y, y + 0.22, -0.5, 0.42, M["orange"])
    F11.box(Y.gear, 15.1, 16.1, 9.6, 9.82, -0.5, 0.42, M["orange"])
    # physics: walls in pieces around their openings, roof slab
    B = Y.block
    B(F11, 0.0, 0.4, 0.2, EAVE + 1.4, 0.0, HZ)
    for z0, z1 in ((0.0, bz - 1.35), (bz + 1.35, DOOR_E[0]), (DOOR_E[1], HZ)):
        B(F11, HX - 0.4, HX, 0.2, EAVE + 1.2, z0, z1)
    B(F11, HX - 0.4, HX, 0.2, FLOOR2 - 0.1, bz - 1.35, bz + 1.35)
    B(F11, HX - 0.4, HX, 11.15, EAVE + 1.2, bz - 1.35, bz + 1.35)
    B(F11, HX - 0.4, HX, DOOR_E[3], EAVE + 1.2, DOOR_E[0], DOOR_E[1])
    for z in (GN, GS - 0.4):
        for x0, x1 in ((0.4, DOOR_N[0]), (DOOR_N[1], HX - 0.4)):
            B(F11, x0, x1, 0.2, TOPY - 0.6, z, z + 0.4)
        B(F11, DOOR_N[0], DOOR_N[1], DOOR_N[3], TOPY - 0.2, z, z + 0.4)
    B(F11, 1.0, HX - 1.0, TOPY - 0.4, TOPY, 0.0, HZ)


def hall_floors(Y):
    """Ground floor paint, galleries, stairs, rails and the bridge."""
    M = Y.M
    k, acid, white = M["black"], M["acid"], M["white"]
    _, _, _, bz = bridge_axis()
    flat(Y.floor, [xz(F11, x, z) for x, z in ((-0.4, -0.9), (HX + 0.4, -0.9), (HX + 0.4, HZ + 0.9), (-0.4, HZ + 0.9))], Y0 + 0.02, M["w_grey"])
    Y.deck_box(F11, 0.0, HX, 0.0, HZ, Y0 + 0.02, 0.6)
    g = F11.floor(Y.floor, Y0 + 0.02)

    def r(x0, z0, x1, z1, mat, o=0.012):
        g.rect(x0, -z1, x1, -z0, M[mat], o)
    r(7.0, 0.4, 13.6, 27.1, "w_blue")                          # the north-south lane
    r(13.6, 12.4, 20.4, 21.0, "w_blue")                        # and its branch to the yard
    for x in (7.0, 13.44):
        for z0, z1 in ((0.4, 27.1),) if x < 8 else ((0.4, 12.4), (21.0, 27.1)):
            r(x, z0, x + 0.16, z1, "acid", 0.024)
    for z in (12.4, 20.84):
        r(13.6, z, 20.4, z + 0.16, "acid", 0.024)
    for i in range(7):                                          # dashed centre line, lane arrows
        r(10.2, 1.4 + 3.8 * i, 10.36, 3.4 + 3.8 * i, "white", 0.024)
    for x in (15.2, 17.4):
        g.chevron(x, -17.2, 1.3, 1.4, white, out=0.024)
    g.code("11", 7.7, -26.2, 2.2, white, 0.024)
    g.code("W", 11.2, -4.0, 2.0, white, 0.024)
    r(14.0, 1.2, 19.9, 11.6, "teal")                            # work bays: teal border, red line, white plates
    r(14.25, 1.45, 19.65, 11.35, "red", 0.018)
    r(14.4, 1.6, 19.5, 11.2, "w_bone", 0.024)
    r(14.0, 21.7, 19.9, 26.8, "teal")
    r(14.25, 21.95, 19.65, 26.55, "red", 0.018)
    r(14.4, 22.1, 19.5, 26.4, "w_perf", 0.024)
    for i in range(5):
        r(4.6, 5.0 + 1.75 * i, 6.7, 6.6 + 1.75 * i, "w_perf", 0.014)
    Y.d.band("hazard", F11(7.2, Y0 + 0.05, 0.75), F11.x, -F11.z, 6.2, 0.4)
    Y.d.band("hazard", F11(7.2, Y0 + 0.05, HZ - 0.75), F11.x, -F11.z, 6.2, 0.4)

    def deck(x0, x1, z0, z1, top, sides="NSEW", trim="w_acid"):
        F11.box(Y.deck, x0, x1, top - 0.06, top, z0, z1, M["w_perfdark"], faces=("top",))
        F11.box(Y.deck, x0, x1, top - 0.3, top - 0.05, z0, z1, M["w_dark"], faces=("bottom",))
        for f, (a, b, c, d) in {"N": (x0, x1, z0, z0), "S": (x0, x1, z1, z1), "W": (x0, x0, z0, z1), "E": (x1, x1, z0, z1)}.items():
            if f in sides:
                w = 0.05
                F11.box(Y.deck, a - (w if f == "W" else 0), b + (w if f == "E" else 0), top - 0.36, top + 0.02, c - (w if f == "N" else 0), d + (w if f == "S" else 0), M[trim])
        Y.deck_box(F11, x0, x1, z0, z1, top)
    # level 1 along the west wall, level 2 along the north wall with an east bay where the bridge lands
    e1 = bz + 2.0
    deck(0.4, 4.4, 4.7, 26.7, L1, "NSE")
    deck(0.4, HX - 0.4, 0.8, 4.7, FLOOR2, "S")
    deck(15.6, HX - 0.4, 4.7, e1, FLOOR2, "SW")
    for x, zs in ((4.2, (6.0, 12.6, 22.8, 26.4)),):
        for z in zs:                                            # posts of level 1
            F11.box(Y.gear, x - 0.13, x + 0.13, Y0, L1 - 0.3, z - 0.13, z + 0.13, k)
            F11.box(Y.gear, x - 0.16, x + 0.16, Y0, 1.6, z - 0.16, z + 0.16, acid)
            Y.block(F11, x - 0.14, x + 0.14, Y0, L1 - 0.3, z - 0.14, z + 0.14)
    for x, z in ((4.2, 4.5), (15.8, 4.5), (15.8, e1 - 0.2)):    # posts of level 2
        F11.box(Y.gear, x - 0.16, x + 0.16, Y0, FLOOR2 - 0.3, z - 0.16, z + 0.16, k)
        F11.box(Y.gear, x - 0.19, x + 0.19, Y0, 1.9, z - 0.19, z + 0.19, acid)
        Y.block(F11, x - 0.17, x + 0.17, Y0, FLOOR2 - 0.3, z - 0.17, z + 0.17)
    # stairs: ground -> level 1 beside the gallery, level 1 -> level 2 along the wall
    W1, W2 = (4.5, 6.1), (0.5, 2.1)
    za, zb = 13.2, 19.7                                         # flight 1 climbs southwards
    zc, zd = 11.3, 4.75                                         # flight 2 climbs northwards

    def flight(x0, x1, z0, y0, z1, y1):
        n = int(round((y1 - y0) / 0.178))
        d = 1 if z1 > z0 else -1
        for i in range(n):
            y = y0 + (y1 - y0) * (i + 1) / n
            zz = sorted((z0 + (z1 - z0) * i / n, z0 + (z1 - z0) * (i + 1) / n + 0.03 * d))
            F11.box(Y.steps, x0, x1, y - 0.05, y, zz[0], zz[1], M["w_grey"])
            nose = z0 + (z1 - z0) * i / n
            zz = sorted((nose - 0.012 * d, nose + 0.06 * d))
            F11.box(Y.steps, x0, x1, y - 0.052, y + 0.004, zz[0], zz[1], acid)
        for x in (x0 - 0.06, x1):                              # stringers
            a, b = F11(x, y0, z0), F11(x, y1, z1)
            o = F11.x * 0.06
            q = [a - UP * 0.1, b - UP * 0.34, b + UP * 0.06, a + UP * 0.3]
            for pts, m in ((q, k), ([p + o for p in q], k)):
                nn = np.cross(pts[1] - pts[0], pts[2] - pts[0]) @ F11.x
                want = -1 if pts is q else 1
                Y.steps.face(pts if nn * want > 0 else pts[::-1], m)
            Y.steps.face([q[3], q[3] + o, q[2] + o, q[2]] if d < 0 else [q[2], q[2] + o, q[3] + o, q[3]], k)
        W.slope(Y.ramp, F11((x0 + x1) / 2, y0, z0 - 0.05 * d), F11((x0 + x1) / 2, y1, z1), x1 - x0, 0.2, k)
    flight(*W1, za, Y0 + 0.02, zb, L1)
    flight(*W2, zc, L1, zd, FLOOR2)
    deck(4.4, 6.2, zb, zb + 2.1, L1, "SEN")
    F11.box(Y.gear, 5.9, 6.15, Y0, L1 - 0.3, zb + 1.75, zb + 2.0, k)
    Y.block(F11, 5.9, 6.15, Y0, L1 - 0.3, zb + 1.75, zb + 2.0)
    R_ = Y.railing
    P = (lambda x, y, z: F11(x, y, z))
    R_([P(4.42, L1, 4.75), P(4.42, L1, zb)])                    # level 1: open where the landing joins
    R_([P(4.42, L1, zb + 2.1), P(4.42, L1, 26.7), P(0.45, L1, 26.7)])
    R_([P(0.45, L1, 4.75), P(4.42, L1, 4.75)])
    R_([P(6.15, L1, zb), P(6.15, L1, zb + 2.1), P(4.42, L1, zb + 2.1)])
    R_([P(6.15, Y0, za), P(6.15, L1, zb)])
    R_([P(4.46, Y0, za), P(4.46, L1, zb)], solid=False)
    R_([P(2.15, L1, zc), P(2.15, FLOOR2, zd)])
    R_([P(2.15, FLOOR2, 4.68), P(15.55, FLOOR2, 4.68), P(15.55, FLOOR2, e1), P(HX - 0.4, FLOOR2, e1)])
    # light strips under and over
    for z in np.arange(6.0, 26.0, 3.4):
        F11.box(Y.light, 2.2, 2.5, L1 - 0.37, L1 - 0.31, z, z + 1.8, M["lamp"])
    for x in np.arange(1.4, 19.0, 3.4):
        F11.box(Y.light, x, x + 1.8, FLOOR2 - 0.37, FLOOR2 - 0.31, 2.6, 2.9, M["lamp"])
        F11.box(Y.light, x, x + 1.8, TOPY - 0.47, TOPY - 0.4, 2.3, 2.6, M["lamp"])
    for z in (6.4, 9.4):
        F11.box(Y.light, 17.4, 19.0, FLOOR2 - 0.37, FLOOR2 - 0.31, z, z + 0.3, M["lamp"])
    for x in (2.9, 10.3, 17.6):
        for z in (8.2, 13.6, 19.0, 24.2):
            F11.box(Y.gear, x - 0.34, x + 0.34, TOPY - 0.56, TOPY - 0.4, z - 1.35, z + 1.35, k)
            F11.box(Y.light, x - 0.24, x + 0.24, TOPY - 0.6, TOPY - 0.55, z - 1.25, z - 0.05, M["lamp"])
            F11.box(Y.light, x - 0.24, x + 0.24, TOPY - 0.6, TOPY - 0.55, z + 0.05, z + 1.25, M["lamp"])


def bridge(Y):
    """Nested rounded frames between pod and hall, open between them."""
    M = Y.M
    k = M["black"]
    a, u, L, _ = bridge_axis()
    F = Frame((a[0], a[2]), (u[0], u[2]))                       # x towards the hall, z = north side positive?
    w = 1.35
    F.box(Y.deck, 0, L, FLOOR2 - 0.05, FLOOR2, -w, w, M["w_perfdark"], faces=("top",))
    F.box(Y.deck, -0.1, L + 0.1, FLOOR2 - 0.42, FLOOR2 - 0.05, -w - 0.1, w + 0.1, M["w_dark"], faces=("bottom", "pz", "nz"))
    Y.deck_box(F, -0.15, L + 0.35, -w, w, FLOOR2)
    n = int(round(L / 1.55))
    for i in range(n + 1):
        x = L * i / n
        x = min(max(x, 0.1), L - 0.15)
        big = i % 2 == 0
        P = F.plane(Y.gear, "W", x)
        ring(Y.gear, P, (-1.25, 1.25, FLOOR2 - 0.1, 11.1, 0.85), 0.5 if big else 0.3, 0.34 if big else 0.2, -0.34 if big else -0.2, k if big else M["w_grey"], inner=M["w_dark"])
        if big:                                                 # white ticks, as on a gauge
            for f in ("W", "E"):
                q = F.plane(Y.plate, f, x + (-0.34 if f == "W" else 0.34))
                for s, y, a0, b0 in ((-1.62, 9.8, 0.24, 0.05), (1.38, 9.8, 0.24, 0.05), (-0.025, 11.24, 0.05, 0.22)):
                    q.rect(s, y, s + a0, y + b0, M["white"], 0.012)
    for i in range(n):
        x0, x1 = L * i / n + 0.42, L * (i + 1) / n - 0.32
        for z, f in ((-w - 0.05, 0), (w + 0.05, 1)):
            F.box(Y.deck, x0 - 0.2, x1 + 0.2, FLOOR2, 9.5, z - 0.04, z + 0.04, M["w_perf"])
            F.box(Y.deck, x0 - 0.2, x1 + 0.2, 9.5, 9.6, z - 0.07, z + 0.07, M["acid"])
        F.box(Y.deck, x0 - 0.2, x1 + 0.2, 11.2, 11.32, -0.9, 0.9, M["w_acid"])
        F.box(Y.light, x0, x1, 11.13, 11.2, -0.12, 0.12, M["lamp"])
    for z in (-w - 0.05, w + 0.05):
        Y.bar.box(F(L / 2, FLOOR2 + 0.55, z), (L + 0.3, 1.1, 0.1), k, F.yaw)
    F.box(Y.walk, 0, L, 11.2, 11.32, -0.9, 0.9, k)
    for z in (-1.75, 1.75):                                     # service lines outside
        tube(Y.cable, [F(-0.3, 8.35, z), F(L + 0.6, 8.35, z)], 0.13, M["rubber"], 8)
        tube(Y.cable, [F(-0.3, 8.02, z * 0.93), F(L + 0.6, 8.02, z * 0.93)], 0.09, M["hose"] if z < 0 else M["w_acid"], 7)


def beam(mesh, a, b, w, d, mat):
    """Rectangular strut between two points: w along the wider side in the vertical plane, d across."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = (b - a) / np.linalg.norm(b - a)
    s = np.cross(t, UP)
    s = s / np.linalg.norm(s) if np.linalg.norm(s) > 1e-3 else np.array([1.0, 0, 0])
    v = np.cross(s, t)
    c = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    A, B = ([p + s * i * d / 2 + v * j * w / 2 for i, j in c] for p in (a, b))
    for i in range(4):
        j = (i + 1) % 4
        mesh.face([A[i], A[j], B[j], B[i]][::-1], mat)
    mesh.face(A, mat)
    mesh.face(B[::-1], mat)


# ------------------------------------------------------------------ inside the hall
def rack(Y, x, z, num):
    """Hanging rack: dark eight-sided frame with two columns of white vessels and their red hoses."""
    M = Y.M
    k = M["w_dark"]
    y0, y1, hw, t = 1.55, 7.35, 1.28, 0.3
    out = [(-0.45, y0 - 0.45), (0.45, y0 - 0.45), (0.45, y0 - 0.15), (hw, y0 + 0.55), (hw, y1 - 0.55), (0.5, y1 + 0.1), (0.5, y1 + 0.5), (-0.5, y1 + 0.5), (-0.5, y1 + 0.1), (-hw, y1 - 0.55), (-hw, y0 + 0.55), (-0.45, y0 - 0.15)]
    hx, hy0, hy1 = 1.0, y0 + 0.62, y1 - 0.62
    P = {s: F11.plane(Y.gear, s, x + (t if s == "E" else -t), z) for s in "EW"}
    for s, p in P.items():
        for poly in ([(-hw, y0 + 0.55), (hw, y0 + 0.55), (hw, hy0), (-hw, hy0)], [(-hw, hy0), (-hx, hy0), (-hx, hy1), (-hw, hy1)], [(hx, hy0), (hw, hy0), (hw, hy1), (hx, hy1)],
                     [(-hw, hy1), (hw, hy1), (hw, y1 - 0.55), (-hw, y1 - 0.55)], [(-0.45, y0 - 0.45), (0.45, y0 - 0.45), (0.45, y0 - 0.15), (-0.45, y0 - 0.15)],
                     [(-0.45, y0 - 0.15), (0.45, y0 - 0.15), (hw, y0 + 0.55), (-hw, y0 + 0.55)], [(-hw, y1 - 0.55), (hw, y1 - 0.55), (0.5, y1 + 0.1), (-0.5, y1 + 0.1)],
                     [(-0.5, y1 + 0.1), (0.5, y1 + 0.1), (0.5, y1 + 0.5), (-0.5, y1 + 0.5)]):
            p.poly(poly, k, 0)
        p.code(num, 0.62, y1 - 0.98, 0.26, M["white"], 0.012)
        p.slab(-1.24, 3.0, -1.06, 3.36, 0.05, M["acid"])
        p.slab(-1.24, 2.6, -1.06, 2.9, 0.05, M["cobalt"])
    p = P["E"]
    for a, b in zip(out, out[1:] + out[:1]):
        Y.gear.face([p.at(*a, 0), p.at(*a, -2 * t), p.at(*b, -2 * t), p.at(*b, 0)], k)
    hole = [(-hx, hy0), (hx, hy0), (hx, hy1), (-hx, hy1)]
    for a, b in zip(hole, hole[1:] + hole[:1]):
        Y.gear.face([p.at(*b, 0), p.at(*b, -2 * t), p.at(*a, -2 * t), p.at(*a, 0)], k)
    F11.box(Y.gear, x - 0.12, x + 0.12, y1 + 0.5, 11.3, z - 0.12, z + 0.12, M["black"])
    F11.box(Y.gear, x - 0.3, x + 0.3, 11.2, 11.5, z - 0.4, z + 0.4, M["orange"])
    F11.box(Y.gear, x - 0.35, x + 0.35, 0.86, 1.12, z - 0.35, z + 0.35, M["w_pipe"])
    rows = 4
    for i in range(rows):
        y = hy0 + (hy1 - hy0) * (i + 0.5) / rows
        for s in (-0.49, 0.49):
            c = F11(x, y, z + s)
            W.ball(Y.stock, c, 0.475, M["ball"], 8, 14)
            W.lathe(Y.stock, c - UP * 0.03, c + UP * 0.03, [(0, 0.47, None), (0, 0.487, None), (0.06, 0.487, None), (0.06, 0.47, None)], M["w_pipe"], 18)
            F11.box(Y.gear, x - 0.09, x + 0.09, y - 0.05, y + 0.05, *sorted((z + s * 1.93, z + s * 2.06)), M["black"])
            for f in "EW":
                q = F11.plane(Y.stock, f, x + (0.488 if f == "E" else -0.488), z + s)
                for a, b in ((-2, 2), (0, 2), (1, 2), (2, 2), (-2, 1), (0, 1), (2, 1), (-2, 0), (-1, 0), (0, 0), (2, 0), (-1, -2), (1, -2), (2, -2)):   # dot-matrix lot marks
                    q.rect(a * 0.068 - 0.026, b * 0.068 + 0.02, a * 0.068 + 0.026, b * 0.068 + 0.072, M["hose"], 0)
            if i % 2 == 0:
                e = 1 if s > 0 else -1
                for f in (-1, 1):
                    tube(Y.cable, TD._spline([F11(x + f * 0.34, y - 0.25, z + s * 0.8), F11(x + f * 0.52, y - 0.7, z + s * 1.1), F11(x + f * 0.46, (y + 1.6) / 2, z + s * 1.2),
                                              F11(x + f * 0.42, 1.75, z + e * 0.72), F11(x + f * 0.42, 1.25, z + e * 0.42), F11(x + f * 0.3, 0.98, z + e * 0.2)], 6), 0.032, M["hose"], 6)
    Y.block(F11, x - t, x + t, 0.86, y1 + 0.2, z - hw, z + hw, Y.cover)


def shelf(Y, F, x0, x1, z0, z1, y0, h, seed):
    """Open shelving with crates, long side along z."""
    M = Y.M
    k = M["black"]
    r = np.random.default_rng(seed)
    for x in (x0, x1):
        for z in np.linspace(z0, z1, max(2, int(round((z1 - z0) / 1.9)) + 1)):
            F.box(Y.gear, x - 0.04, x + 0.04, y0, y0 + h, z - 0.04, z + 0.04, k)
    n = int(h / 0.95)
    for i in range(n + 1):
        y = y0 + 0.12 + i * (h - 0.2) / n
        F.box(Y.gear, x0, x1, y - 0.05, y, z0, z1, M["w_grey"])
        if i == n:
            break
        z = z0 + 0.1
        while z < z1 - 0.7:
            w, hh = r.uniform(0.55, 1.05), r.uniform(0.35, 0.7)
            if z + w > z1 - 0.05:
                break
            if r.random() < 0.96:
                key = r.choice(["w_acid", "w_acid", "w_acid", "w_dark", "w_bone", "w_blue"])
                F.box(Y.stock, x0 + 0.08, x1 - 0.08, y, y + hh, z, z + w, M[key])
                q = F.plane(Y.stock, "W", x0 + 0.08)
                q.rect(z + 0.08, y + hh * 0.55, z + w * 0.45, y + hh * 0.8, k if key != "w_dark" else M["acid"], 0.012)
                q.rect(z + w * 0.6, y + hh * 0.2, z + w * 0.85, y + hh * 0.3, M["hose"], 0.012)
            z += w + 0.08
    Y.block(F, x0, x1, y0, y0 + h, z0, z1, Y.cover)


def cabinet_row(Y, F, x0, x1, z0, z1, y0, h, face="E"):
    M = Y.M
    k = M["black"]
    n = max(1, int(round((z1 - z0) / 1.15)))
    for i in range(n):
        a, b = z0 + (z1 - z0) * i / n, z0 + (z1 - z0) * (i + 1) / n
        F.box(Y.gear, x0, x1, y0 + 0.1, y0 + h, a + 0.015, b - 0.015, M["w_grey" if i % 3 else "w_dark"])
        p = F.plane(Y.plate, face, x1 if face == "E" else x0)
        s0, s1 = sorted((-a, -b)) if face == "E" else (a, b)
        p.rect(s0 + 0.12, y0 + h * 0.78, s0 + 0.5, y0 + h * 0.84, k, 0.012)
        p.rect(s1 - 0.2, y0 + h * 0.4, s1 - 0.14, y0 + h * 0.62, M["white"], 0.03)
        p.code("+", s0 + 0.14, y0 + h * 0.52, 0.16, M["white"], 0.012)
        if i % 2 == 0:
            p.rect(s0 + 0.3, y0 + h * 0.3, s0 + 0.55, y0 + h * 0.42, M["cobalt"], 0.012)
            p.rect(s0 + 0.14, y0 + 0.24, s0 + 0.3, y0 + 0.4, M["orange"], 0.012)
    F.box(Y.gear, x0 + 0.03, x1 - 0.05, y0, y0 + 0.1, z0, z1, k)
    Y.block(F, x0, x1, y0, y0 + h, z0, z1, Y.cover)


def tyre(Y, c, axis, r=0.62, w=0.42):
    M = Y.M
    a = np.asarray(axis, float) / np.linalg.norm(axis)
    c = np.asarray(c, float)
    k = M["rubber"]
    prof = [(0.06, 0, M["w_grey"]), (0.06, r * 0.42, M["w_grey"]), (0.0, r * 0.5, k), (0.0, r * 0.82, k), (0.09, r, k), (w - 0.09, r, k), (w, r * 0.82, k), (w, r * 0.5, k), (w - 0.06, r * 0.42, M["w_grey"]), (w - 0.06, 0, M["w_grey"])]
    W.lathe(Y.stock, c - a * w / 2, c + a * w / 2, prof, k, 18)
    for i in range(18):                                         # lugs
        t = 2 * math.pi * i / 18
        u = np.cross(a, UP) if abs(a[1]) < 0.9 else np.array([1.0, 0, 0])
        u /= np.linalg.norm(u)
        v = np.cross(a, u)
        n = u * math.cos(t) + v * math.sin(t)
        beam(Y.stock, c + n * (r - 0.03) - a * w * 0.36, c + n * (r - 0.03) + a * w * 0.36, 0.1, 0.12, k)


def crate(Y, F, x, z, y, w, h, d, key, num=None):
    """Transport case with a dark base, corner straps and a number."""
    M = Y.M
    k = M["black"]
    F.box(Y.stock, x - w / 2, x + w / 2, y, y + 0.1, z - d / 2, z + d / 2, k)
    F.box(Y.stock, x - w / 2 + 0.02, x + w / 2 - 0.02, y + 0.1, y + h, z - d / 2 + 0.02, z + d / 2 - 0.02, M[key])
    F.box(Y.stock, x - w / 2, x + w / 2, y + h * 0.62, y + h * 0.7, z - d / 2, z + d / 2, k)
    ink = M["white"] if key in ("w_dark", "w_blue") else k
    for f, at, hw in (("E", x + w / 2 - 0.02, d / 2), ("W", x - w / 2 + 0.02, d / 2), ("N", z - d / 2 + 0.02, w / 2), ("S", z + d / 2 - 0.02, w / 2)):
        p = F.plane(Y.stock, f, at, z if f in "EW" else x)
        if num and hw > 0.35:
            p.code(num, -hw + 0.12, y + h * 0.24, h * 0.27, ink, 0.012)
        p.stripes(hw - 0.42, y + h * 0.76, hw - 0.08, y + h * 0.92, ink, 0.05, 0.1, out=0.012)
    Y.block(F, x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2, Y.cover)


def machine(Y, x, z):
    """Blue tracked hauler under repair: chassis, wheels, boom, white cowl."""
    M = Y.M
    k = M["black"]
    b = (lambda *a, m="w_blue": F11.box(Y.gear, *a, M[m]))
    y = Y0 + 0.024
    b(x - 1.0, x + 1.0, y + 0.55, y + 1.0, z - 1.9, z + 1.9, m="w_dark")
    b(x - 1.15, x + 1.15, y + 1.0, y + 1.75, z - 1.7, z + 0.5)
    b(x - 0.95, x + 0.95, y + 1.75, y + 2.2, z - 1.55, z - 0.1)
    b(x - 0.85, x + 0.85, y + 2.2, y + 2.75, z - 1.4, z - 0.2, m="w_bone")
    b(x - 0.8, x + 0.8, y + 1.0, y + 1.5, z + 0.55, z + 1.85, m="w_teal")
    b(x - 0.5, x + 0.5, y + 1.5, y + 2.0, z + 0.7, z + 1.6, m="w_dark")
    for s in (-1, 1):
        for dz in (-1.3, 1.3):
            tyre(Y, F11(x + s * 1.25, y + 0.62, z + dz), F11.x, 0.62, 0.46)
        F11.box(Y.gear, x + s * 1.16 - 0.03, x + s * 1.16 + 0.03, y + 1.15, y + 1.3, z - 1.6, z + 0.4, M["acid"])
    beam(Y.gear, F11(x, y + 2.0, z + 0.9), F11(x, y + 3.6, z - 0.5), 0.36, 0.42, M["w_blue"])
    beam(Y.gear, F11(x, y + 3.5, z - 0.6), F11(x, y + 3.1, z + 1.7), 0.3, 0.34, M["w_teal"])
    F11.box(Y.gear, x - 0.3, x + 0.3, y + 2.5, y + 3.2, z + 1.55, z + 1.9, k)
    p = F11.plane(Y.plate, "W", x - 1.15)
    p.code("11", z - 1.5, y + 1.15, 0.42, M["white"], 0.015)
    p.stripes(z - 0.5, y + 1.05, z + 0.4, y + 1.35, M["white"], 0.12, 0.25, out=0.015)
    Y.block(F11, x - 1.45, x + 1.45, y, y + 2.4, z - 1.9, z + 1.9, Y.cover)


def hall_inside(Y):
    M = Y.M
    k = M["black"]
    y = Y0 + 0.02
    # racks on a ceiling rail beside the lane
    F11.box(Y.gear, 14.5, 14.9, 11.45, 11.75, 5.2, 26.6, k)
    F11.box(Y.gear, 14.62, 14.78, 11.75, TOPY - 0.4, 6.3, 6.5, k)
    for z in (6.2, 9.0, 11.8, 21.9, 24.7):
        rack(Y, 14.7, z, f"{int(z):02d}")
    # shelves and cabinets
    shelf(Y, F11, 19.2, 20.1, 1.4, 8.6, y, 3.6, 3)
    shelf(Y, F11, 19.2, 20.1, 22.6, 26.6, y, 3.6, 5)
    cabinet_row(Y, F11, 0.45, 1.15, 5.2, 12.0, y, 2.5)
    cabinet_row(Y, F11, 0.45, 1.15, 21.6, 26.4, y, 2.5)
    F11.box(Y.gear, 0.45, 1.35, y + 0.9, y + 1.0, 12.6, 20.8, M["w_bone"])       # long bench
    F11.box(Y.gear, 0.5, 1.2, y, y + 0.9, 12.8, 20.6, M["w_dark"])
    Y.block(F11, 0.45, 1.35, y, y + 1.0, 12.6, 20.8, Y.cover)
    for i, z in enumerate((13.2, 14.6, 16.4, 17.7, 19.4)):
        F11.box(Y.stock, 0.55, 1.1, y + 1.0, y + (1.35, 1.6, 1.3, 1.5, 1.4)[i], z, z + 0.7, M[("w_acid", "w_dark", "w_blue", "w_acid", "w_bone")[i]])
    F11.plane(Y.plate, "E", 0.42).slab(-20.4, 2.4, -13.0, 3.7, 0.06, M["w_dark"], k)
    q = F11.plane(Y.plate, "E", 0.48)
    for i in range(6):
        q.rect(-20.1 + 1.2 * i, 2.6, -19.2 + 1.2 * i, 3.5, M["teal" if i % 2 else "acid"], 0.012)
    # NE bay: dark rounded machine with a white trim; SE bay: hauler
    pod = Path([xz(F11, 15.9, 8.9), xz(F11, 18.3, 8.9), xz(F11, 18.3, 5.4), xz(F11, 15.9, 5.4), xz(F11, 15.9, 8.9)][::-1], [0, 0.45, 0.45, 0.45, 0])
    pod = Path([xz(F11, 17.1, 8.8), xz(F11, 18.4, 8.8), xz(F11, 18.4, 5.4), xz(F11, 16.0, 5.4), xz(F11, 16.0, 8.8), xz(F11, 17.1, 8.8)], [0, 0.45, 0.45, 0.45, 0.45, 0])
    prof = [(-0.1, y), (0, y + 0.1), (0, y + 0.55), (0.04, y + 0.57), (0.04, y + 0.75), (0, y + 0.77), (0, y + 1.7), (-0.12, y + 1.95), (-0.4, y + 2.05)]
    sweep(Y.skin, pod, prof, [M["w_night"], M["w_night"], M["white"], M["white"], M["white"], M["w_night"], M["w_night"], M["w_night"]])
    flat(Y.skin, [tuple(v) for v in pod.ring(-0.4)][:-1], y + 2.05, M["w_night"])
    q = F11.plane(Y.plate, "W", 16.0)
    q.ring(7.1, y + 1.2, 0.4, 0.43, M["white"], step=15, out=0.015)
    q.code("+", 7.0, y + 1.05, 0.3, M["white"], 0.015)
    q.code("W1", 5.95, y + 1.3, 0.34, M["white"], 0.015)
    for z in (6.2, 7.1, 8.0):
        F11.box(Y.gear, 16.5, 17.9, y + 2.05, y + 2.25, z - 0.32, z + 0.32, k)
    Y.block(F11, 16.0, 18.4, y, y + 2.1, 5.4, 8.8, Y.cover)
    machine(Y, 17.4, 24.4)
    # hoses across the floor, from the machine to the racks and out to the lane
    for pts, r, m in (([(16.0, 8.2), (15.2, 10.4), (13.2, 11.6), (12.6, 14.6), (13.6, 17.6), (12.8, 20.4), (13.4, 22.6)], 0.13, "rubber"),
                      ([(16.0, 7.6), (14.9, 10.5), (12.9, 11.2), (12.1, 14.4), (13.1, 17.4), (12.4, 20.9), (13.3, 23.4)], 0.10, "rubber"),
                      ([(1.3, 20.0), (3.4, 20.8), (5.4, 23.6), (4.6, 26.0)], 0.09, "rubber")):
        tube(Y.cable, TD._spline([F11(x, y + r + 0.02, z) for x, z in pts], 7), r, M[m], 8)
    # ceiling: dark duct with an acid belly, cable trays
    for x, w in ((8.6, 0.8), (11.9, 0.6)):
        F11.box(Y.gear, x - w, x + w, TOPY - 1.35, TOPY - 0.6, 5.0, 26.9, M["w_night"])
        F11.box(Y.plate, x - w * 0.8, x + w * 0.8, TOPY - 1.4, TOPY - 1.34, 5.2, 26.7, M["w_acid"] if x < 10 else M["w_blue"])
        for z in np.arange(6.4, 26.0, 2.4):
            F11.box(Y.gear, x - w - 0.05, x + w + 0.05, TOPY - 1.43, TOPY - 0.5, z - 0.07, z + 0.07, k)
    for i in range(3):
        tube(Y.pipe, [F11(HX - 0.75 - 0.28 * i, 7.6 + 0.0 * i, 22.0), F11(HX - 0.75 - 0.28 * i, 7.6, 26.9)], 0.1, M[("hose", "w_acid", "w_pipe")[i]], 8)
    # stores
    for x, z, w, h, d, m, n in ((5.6, 2.6, 1.5, 1.1, 1.2, "w_acid", "04"), (5.4, 23.9, 1.4, 1.2, 1.4, "w_bone", "11"), (5.6, 25.8, 1.2, 0.9, 1.2, "w_acid", "02"),
                                (3.0, 2.3, 1.6, 1.4, 1.4, "w_dark", "08"), (15.4, 2.2, 1.6, 1.15, 1.1, "w_blue", "03"), (17.2, 2.1, 1.2, 0.9, 1.0, "w_acid", "05")):
        crate(Y, F11, x, z, y, w, h, d, m, n)
    crate(Y, F11, 5.35, 23.9, y + 1.2, 1.0, 0.7, 1.0, "w_acid", "06")
    tyre(Y, F11(6.4, y + 0.62, 11.6), F11.x + F11.z * 0.3)
    for i in range(3):
        tyre(Y, F11(3.0, y + 0.21 + 0.42 * i, 24.6), UP)
    Y.block(F11, 2.4, 3.6, y, y + 1.26, 24.0, 25.2, Y.cover)
    # galleries: consoles and lockers
    cabinet_row(Y, F11, 0.45, 1.05, 13.4, 19.0, L1, 2.1)
    crate(Y, F11, 1.2, 24.6, L1, 1.2, 1.0, 1.3, "w_acid", "12")
    crate(Y, F11, 1.1, 22.4, L1, 1.0, 0.8, 1.0, "w_bone", "13")
    for x in (4.2, 7.4, 10.6):
        F11.box(Y.gear, x, x + 2.0, FLOOR2, FLOOR2 + 0.95, 0.85, 1.6, M["w_dark"])
        F11.box(Y.gear, x + 0.1, x + 1.9, FLOOR2 + 0.95, FLOOR2 + 1.7, 0.85, 1.1, M["w_blue"])
        q = F11.plane(Y.light, "S", 1.1)
        q.rect(x + 0.2, FLOOR2 + 1.05, x + 1.0, FLOOR2 + 1.55, M["glow"], 0.012)
        q.rect(x + 1.1, FLOOR2 + 1.05, x + 1.8, FLOOR2 + 1.3, M["lamp"], 0.012)
        Y.block(F11, x, x + 2.0, FLOOR2, FLOOR2 + 1.2, 0.85, 1.6, Y.cover)
    crate(Y, F11, 14.4, 1.7, FLOOR2, 1.3, 1.0, 1.1, "w_acid", "21")


# ------------------------------------------------------------------ crane, yard, roofs
def crane(Y):
    """Run-out crane: orange girder from inside the hall over the yard, dark raked legs, mast, stays."""
    M = Y.M
    k, o = M["black"], M["w_orange"]
    y0, y1 = CRANE_Y
    z = CRANE_Z
    X0, X1 = 2.6, 29.6
    F11.box(Y.gear, X0, X1, y0, y1, z - 0.5, z + 0.5, o)
    F11.box(Y.gear, X0, X1 + 0.3, y0 - 0.26, y0, z - 0.32, z + 0.32, k)
    F11.box(Y.gear, X1 - 0.2, X1 + 1.0, y0 - 0.5, y1 + 0.25, z - 0.72, z + 0.72, M["w_dark"])
    F11.box(Y.gear, 22.6, 27.4, y1, y1 + 0.75, z - 0.42, z + 0.42, o)
    for x in (3.4, 9.2, 15.0, 21.6, 25.2, 28.4):
        F11.box(Y.gear, x - 0.3, x + 0.3, y0 - 0.12, y1 + 0.12, z - 0.62, z + 0.62, M["w_dark"])
    for x in (3.4, 9.2, 15.0):                                  # hangers inside
        for s in (-0.45, 0.45):
            F11.box(Y.gear, x - 0.08, x + 0.08, y1 + 0.1, TOPY - 0.4, z + s - 0.08, z + s + 0.08, k)
    for f, s in (("N", -1), ("S", 1)):
        p = F11.plane(Y.plate, f, z + 0.5 * s)
        e = -1 if f == "N" else 1
        a = (lambda x, w: min(e * x, e * (x + w)))
        p.code("11", a(22.4, 1.4), 8.9, 0.75, k, 0.015)
        p.rect(a(24.0, 0.9), 8.85, a(24.0, 0.9) + 0.9, 8.93, k, 0.015)
        p.rect(a(26.0, 1.6), 9.05, a(26.0, 1.6) + 1.6, 9.55, M["yellow"], 0.015)
        p.stripes(a(26.0, 1.6) + 0.1, 9.12, a(26.0, 1.6) + 1.5, 9.48, k, 0.12, 0.26, out=0.02)
        p.slab(a(17.6, 1.7), 8.75, a(17.6, 1.7) + 1.7, 9.75, 0.05, M["white"])
        p.code("W1", a(17.6, 1.7) + 0.25, 8.98, 0.55, k, 0.065)
        p.slab(a(11.2, 2.0), 8.85, a(11.2, 2.0) + 2.0, 9.7, 0.05, M["w_blue"])
        for x in np.arange(4.6, 21.0, 1.9):
            p.rect(a(x, 0.3), 9.78, a(x, 0.3) + 0.3, 9.84, k, 0.015)
    # trolleys, festoon, hoists
    xs = np.arange(4.6, 28.0, 1.5)
    for i, x in enumerate(xs):
        F11.box(Y.gear, x - 0.12, x + 0.12, y0 - 0.62, y0 - 0.26, z - 0.22, z + 0.22, k)
        if i:
            for dz, r, m in ((-0.12, 0.032, "rubber"), (0.0, 0.028, "w_acid"), (0.12, 0.032, "rubber")):
                tube(Y.cable, sag(F11(xs[i - 1], y0 - 0.6, z + dz), F11(x, y0 - 0.6, z + dz), 0.42 + abs(dz), 7), r, M[m], 5)
    for x, low, load in ((10.3, 6.2, None), (25.4, 5.3, "crates")):
        F11.box(Y.gear, x - 0.7, x + 0.7, y0 - 1.0, y0 - 0.3, z - 0.55, z + 0.55, M["w_dark"])
        F11.box(Y.gear, x - 0.72, x + 0.72, y0 - 0.75, y0 - 0.6, z - 0.57, z + 0.57, M["acid"])
        for dx in (-0.18, 0.18):
            tube(Y.cable, [F11(x + dx, y0 - 1.0, z), F11(x + dx, low, z)], 0.025, k, 5)
        F11.box(Y.gear, x - 0.3, x + 0.3, low - 0.35, low, z - 0.16, z + 0.16, M["w_orange"])
        if load:
            F11.box(Y.gear, x - 1.2, x + 1.2, low - 0.6, low - 0.4, z - 0.7, z + 0.7, k)
            for i in range(3):
                for j in range(2):
                    F11.box(Y.stock, x - 1.15 + 0.78 * i, x - 0.42 + 0.78 * i, low - 1.3, low - 0.62, z - 0.66 + 0.67 * j, z - 0.02 + 0.67 * j, M["w_acid"])
    # raked legs, one on each side of the girder
    top = F11(27.7, y1 + 2.6, z)
    for s in (-1, 1):
        foot, head = F11(26.6, Y0, z + 3.4 * s), F11(27.7, y1 + 2.4, z + 0.75 * s)
        beam(Y.gear, foot, head, 1.0, 0.55, M["w_dark"])
        c = F11.local(foot)
        F11.box(Y.gear, c[0] - 0.95, c[0] + 0.95, Y0, Y0 + 0.4, c[2] - 0.75, c[2] + 0.75, k)
        F11.box(Y.gear, c[0] - 0.8, c[0] + 0.8, Y0 + 0.4, Y0 + 0.62, c[2] - 0.6, c[2] + 0.6, M["w_orange"])
        n = 6
        for i in range(n):
            q = F11.local(foot + (head - foot) * (i + 0.5) / 12)
            Y.block(F11, q[0] - 0.5, q[0] + 0.5, q[1] - 0.55, q[1] + 0.55, q[2] - 0.36, q[2] + 0.36)
        for i in range(5):                                      # white gauge marks up the leg
            q = foot + (head - foot) * (0.16 + 0.08 * i)
            l = F11.local(q)
            for f, dx in (("E", 0.54), ("W", -0.54)):
                p = F11.plane(Y.plate, f, l[0] + dx * 1.0, l[2])
                p.rect(-0.2, l[1], 0.2 if i % 2 else 0.05, l[1] + 0.06, M["white"], 0.03)
    F11.box(Y.gear, 27.0, 28.4, y1 + 1.9, y1 + 2.9, z - 1.25, z + 1.25, M["w_dark"])
    # mast with a white panel and cable bundle
    F11.box(Y.gear, 27.35, 28.05, y1 + 2.9, 21.5, z - 0.35, z + 0.35, M["w_dark"])
    F11.box(Y.gear, 26.95, 27.35, 14.2, 20.6, z - 0.75, z + 0.75, M["w_bone"])
    p = F11.plane(Y.plate, "W", 26.95, z)
    p.rect(-0.03, 14.8, 0.03, 19.9, k, 0.012)
    p.rect(-0.5, 17.6, 0.5, 17.66, k, 0.012)
    p.code("11", -0.55, 15.0, 0.6, k, 0.012)
    p.stripes(0.2, 19.4, 0.65, 20.3, k, 0.08, 0.17, out=0.012)
    for i in range(4):
        dz = -0.36 + 0.24 * i
        pts = [F11(28.25, 21.0, z + dz), F11(28.3, 14.2, z + dz), F11(28.6, 12.0, z + dz * 1.5), F11(27.4, 10.9, z + 0.9 + dz * 0.4), F11(23.2, 10.9, z + 0.62 + dz * 0.3), F11(21.4, 10.0, z + 0.7)]
        tube(Y.cable, TD._spline(pts, 6), 0.1, M["rubber"], 7)
    for y in (20.0, 17.0, 14.0):
        F11.box(Y.gear, 28.0, 28.6, y - 0.22, y + 0.22, z - 0.55, z + 0.55, k)
    tip = F11(27.7, 21.4, z)
    for q in (F11(12.0, TOPY + 0.1, 3.0), F11(12.0, TOPY + 0.1, 25.4), F11(3.0, TOPY - 0.2, z), F9(2.2, 25.0, 13.0), F9(1.8, 25.0, 25.0), FB(22.0, 24.5, 1.5)):
        tube(Y.cable, sag(tip, q, 0.5, 8), 0.035, k, 4)
    # soffit of physics: the girder outside is above every head; nothing to add


def yard(Y):
    """Ground paint and stores around the hall."""
    M = Y.M
    k = M["black"]
    g = F11.floor(Y.floor, Y0)
    o = 0.03

    def r(x0, z0, x1, z1, mat, out=o):
        g.rect(x0, -z1, x1, -z0, M[mat], out)
    r(HX + 0.5, 11.9, 26.0, 21.5, "w_concrete")
    r(HX + 0.5, 11.9, 26.0, 12.1, "acid", o + 0.012)
    r(HX + 0.5, 21.3, 26.0, 21.5, "acid", o + 0.012)
    g.stripes(HX + 0.7, -21.2, HX + 1.9, -12.2, k, 0.4, 0.85, out=o + 0.012)
    for i in range(2):
        g.chevron(23.0 + 1.4 * i, -17.6, 1.2, 1.9, k, out=o + 0.012)
    for z0, z1, s in ((-5.4, -1.0, 1), (HZ + 1.0, HZ + 5.4, -1)):
        r(6.2, z0, 14.4, z1, "w_concrete")
        for x in (6.2, 14.2):
            r(x, z0, x + 0.2, z1, "acid", o + 0.012)
        g.code("11", 7.0, -z1 + 0.8, 2.6, k, o + 0.012)
        g.stripes(10.6, -z1 + 0.8, 13.6, -z1 + 3.4, k, 0.4, 0.85, out=o + 0.012)
    for x, z, w, h, d, m, n in ((23.6, 2.6, 2.4, 1.3, 1.3, "w_acid", "11"), (23.9, 4.2, 1.4, 1.1, 1.3, "w_bone", "07"), (22.6, 25.2, 1.6, 1.3, 1.6, "w_bone", "09"),
                                (24.5, 25.6, 1.4, 1.0, 1.4, "w_acid", "10"), (3.0, -3.4, 2.2, 1.3, 1.3, "w_acid", "01"), (17.0, HZ + 3.2, 2.2, 1.3, 1.4, "w_dark", "02")):
        crate(Y, F11, x, z, Y0, w, h, d, m, n)
    crate(Y, F11, 23.4, 2.6, Y0 + 1.3, 1.3, 0.8, 1.1, "w_bone", "12")
    for i, (x, z) in enumerate(((26.2, 26.6), (27.7, 26.9))):   # cable drums
        a, b = F11(x, Y0 + 0.75, z - 0.45), F11(x, Y0 + 0.75, z + 0.45)
        W.lathe(Y.stock, a, b, [(0, 0, None), (0, 0.75, None), (0.1, 0.75, None), (0.1, 0.42, M["rubber"]), (0.8, 0.42, None), (0.8, 0.75, None), (0.9, 0.75, None), (0.9, 0, None)], M["w_orange" if i else "w_acid"], 16)
        Y.block(F11, x - 0.7, x + 0.7, Y0, Y0 + 1.5, z - 0.45, z + 0.45, Y.cover)


def roofs(Y):
    M = Y.M
    k = M["black"]

    def edge_rail(path, y, d, s0, s1, key):
        q = path.cut(s0, s1)
        pts = [np.array([p[0], y + 0.75, p[1]]) for p in q.ring(d)]
        tube(Y.rail, pts, 0.05, M[key], 6)
        s = s0
        while s < s1:
            a = path.pt(s, y, d)
            Y.rail.cylinder(a, a + UP * 0.75, 0.035, M[key], 6, caps=False)
            s += 2.1
    edge_rail(TOP, 24.6, -0.95, 0.2, TOP.len - 0.2, "w_acid")
    edge_rail(LOW, 13.65, -0.95, 0.4, LOW.len - 0.3, "w_acid")
    for F, items in ((F9, ((3.0, 7.0, 3.6, 1.5, 2.6, "w_acid"), (9.6, 5.0, 3.0, 1.1, 2.0, "w_dark"), (5.0, 16.0, 5.0, 2.2, 3.4, "w_bone"), (8.0, 25.0, 4.0, 1.4, 5.0, "w_dark"), (3.6, 32.0, 3.0, 1.8, 3.0, "w_acid"))),
                     (FB, ((6.0, 7.0, 4.0, 1.6, 3.0, "w_acid"), (15.0, 6.0, 5.0, 2.0, 3.0, "w_bone"), (26.0, 7.0, 3.0, 1.2, 4.0, "w_dark"), (33.0, 5.0, 3.0, 1.6, 2.4, "w_acid")))):
        for x, z, w, h, d, m in items:
            F.box(Y.gear, x - w / 2, x + w / 2, 24.0, 24.35 + h, z - d / 2, z + d / 2, M[m], faces=("top", "px", "nx", "pz", "nz"))
            F.box(Y.gear, x - w / 2 - 0.06, x + w / 2 + 0.06, 24.3 + h * 0.6, 24.42 + h * 0.6, z - d / 2 - 0.06, z + d / 2 + 0.06, k)
            for f, at, hw in (("N", z - d / 2, w / 2), ("W", x - w / 2, d / 2)):
                p = F.plane(Y.plate, f, at, x if f == "N" else z)
                for i in range(4):
                    p.rect(-hw * 0.7, 24.45 + 0.17 * i, hw * 0.1, 24.53 + 0.17 * i, k, 0.015)
    # lattice mast frame on B09: posts, cross beam, insulator stacks, stays
    y0, y1 = 24.0, 34.0
    xs = (1.6, 3.4, 7.2, 9.0)
    for x in xs:
        beam(Y.gear, F9(x, y0, 3.2), F9(x, y1 - abs(x - 5.3) * 0.25, 3.2), 0.13, 0.13, k)
    beam(Y.gear, F9(1.4, y1 - 0.9, 3.2), F9(9.2, y1 - 0.9, 3.2), 0.16, 0.16, k)
    beam(Y.gear, F9(3.4, y1 - 2.0, 3.2), F9(7.2, y1 - 2.0, 3.2), 0.6, 0.12, M["w_grey"])
    beam(Y.gear, F9(1.4, 28.0, 3.2), F9(9.2, 28.0, 3.2), 0.12, 0.12, k)
    for x, h in ((2.5, 5.2), (5.3, 3.8), (8.1, 4.6)):
        prof = [(0, 0.12, None)]
        for i in range(int(h / 0.42)):
            prof += [(0.42 * i + 0.05, 0.2, None), (0.42 * i + 0.24, 0.42, None), (0.42 * i + 0.4, 0.2, None)]
        W.lathe(Y.gear, F9(x, 24.3, 3.2), F9(x, 24.3 + h, 3.2), prof + [(h, 0, None)], M["w_dark"], 8)
    tips = [F9(1.6, y1 - 1.2, 3.2), F9(9.0, y1 - 1.2, 3.2), F9(3.4, y1 - 0.8, 3.2)]
    for a, b in ((0, F11(3.2, TOPY - 0.2, 1.0)), (0, F11(17.0, TOPY + 0.1, 4.0)), (0, (-73.5, 25.0, 60.0)), (1, F9(12.4, 24.6, 9.8)), (1, F9(10.0, 24.2, 24.0)), (2, F9(-0.4, 24.7, -0.2)), (1, F9(13.0, 24.7, 0.2))):
        tube(Y.cable, sag(tips[a], b, 0.8, 9), 0.035, k, 4)
    # hall roof: vents, walk plank, small mast
    for x, z in ((10.3, 3.6), (10.3, 9.0), (10.3, 20.0)):
        F11.box(Y.gear, x - 1.2, x + 1.2, TOPY, TOPY + 0.9, z - 0.9, z + 0.9, M["w_dark"], faces=("top", "px", "nx", "pz", "nz"))
        F11.box(Y.gear, x - 1.26, x + 1.26, TOPY + 0.55, TOPY + 0.68, z - 0.96, z + 0.96, M["acid"])
        W.lathe(Y.gear, F11(x, TOPY + 0.9, z), F11(x, TOPY + 1.25, z), [(0, 0.62, None), (0.3, 0.62, None), (0.35, 0.5, None), (0.35, 0, None)], M["w_grey"], 14)
    F11.box(Y.gear, 9.9, 10.7, TOPY + 0.02, TOPY + 0.1, 0.5, HZ - 0.5, M["w_grey"], faces=("top", "px", "nx", "pz", "nz"))


# ------------------------------------------------------------------ the old gangways' rails, cut at the joints
def gangways(Y):
    y = FLOOR2
    M = Y.M
    G = (lambda *pts: [np.array([x, y, z]) for x, z in pts])
    # landing between the pod's portal and the deck of V40
    F9.box(Y.deck, 13.7, 16.5, y - 0.2, y + 0.015, 0.08, 0.95, M["w_grey"])
    Y.deck_box(F9, 13.65, 16.55, -0.1, 0.95, y)
    e = F9(16.5, 0, 0.8)
    Y.railing(G((-21.95, 34.98), (e[0], e[2])))                                    # north edge up to the portal
    Y.railing(G((-19.98, 35.29), (-20.61, 36.36), (-27.10, 37.46), (-24.36, 48.95), (-20.70, 48.99)))
    Y.railing(G((-25.75, 50.40), (-25.09, 50.57), (-20.80, 50.86)))
    # the slanted deck along B09's east wall was drawn but never carried anybody: give it a floor
    a, b = np.array([-28.08, y, 36.79]), np.array([-25.05, y, 49.78])
    d = b - a
    Y.walk.box((a + b) / 2 - UP * 0.12, (float(np.linalg.norm(d)), 0.24, 1.56), M["black"], math.atan2(-d[2], d[0]))
    for ((x0, x1), (_, y1), _), z, t in zip(WING_CUTS, (0.0, 3.4), (0.42, 0.42)):     # portals in the link wing
        P = FW.plane(Y.gear, "S", z if z else t)
        h = (max(x0, -0.1), x1, y, y1, 0.02)
        ring(Y.gear, P, h, 0.26, 0.1, -t - 0.1, M["black"], lo=y)
        ring(Y.light, P, h, 0.06, 0.115, 0.102, M["glow"], lo=y, grow=0.26, closed=False)
        ring(Y.light, P, h, 0.06, -t - 0.115, -t - 0.102, M["glow"], lo=y, grow=0.26)


def assemble(Y, report):
    made = []

    def add(mesh, role, smooth=True, angle=38.0):
        o = mesh.smooth(f"{PRE}_{role}", Y.c, angle) if smooth else mesh.build(f"{PRE}_{role}", Y.c)
        if o is not None:
            o["lockdown_physics"] = "none"
            made.append(o)
        return o
    wall = add(Y.skin, "车间与教学楼外墙")
    add(Y.plate, "图形与面板贴花", False)
    add(Y.pipe, "管束")
    add(Y.cable, "缆线与软管")
    add(Y.light, "灯带", False)
    deck = add(Y.deck, "二层平台", False)
    rail = add(Y.rail, "车间护栏")
    step = add(Y.steps, "车间楼梯", False)
    add(Y.gear, "钢构与设备")
    stock = add(Y.stock, "车间物料")
    add(Y.floor, "车间地面涂装贴花", False)
    b = Y.d.build(f"{PRE}_警示贴花", Y.c)
    if b is not None:
        b["lockdown_physics"] = "none"
        made.append(b)
    for mesh, o in ((Y.solid, wall), (Y.walk, deck), (Y.bar, rail), (Y.ramp, step), (Y.cover, stock)):
        W.bake(mesh, f"{o.name}·物理源", Y.c, o)
        del o["lockdown_physics"]
    report["objects"], report["triangles"] = {}, 0
    for o in made:
        o["lockdown_recipe"] = o.get("lockdown_recipe") or "hero"
        n = sum(len(f.vertices) - 2 for f in o.data.polygons)
        report["objects"][o.name] = n
        report["triangles"] += n


def shelters():
    """Rain covers: axis boxes inside the turned roofs."""
    out = []
    for F, x0, x1, z0, z1, nx, nz, top, tag in ((F11, 0.0, HX, 0.0, HZ, 3, 4, TOPY, "WW_车间屋面"), (F9, -3.0, 16.6, -3.2, 0.0, 4, 1, 13.6, "WW_舱体屋面")):
        for i in range(nx):
            for j in range(nz):
                a, b = x0 + (x1 - x0) * i / nx, x0 + (x1 - x0) * (i + 1) / nx
                c, d = z0 + (z1 - z0) * j / nz, z0 + (z1 - z0) * (j + 1) / nz
                p = np.array([F(x, 0, z) for x in (a, b) for z in (c, d)])
                lo, hi = np.sort(p[:, 0]), np.sort(p[:, 2])
                out.append({"id": f"{tag}_{i}{j}", "min": [round(float((lo[0] + lo[1]) / 2), 3), 0.1, round(float((hi[0] + hi[1]) / 2), 3)],
                            "max": [round(float((lo[2] + lo[3]) / 2), 3), top, round(float((hi[2] + hi[3]) / 2), 3)], "authoredLight": True})
    return out


def run():
    scene = bpy.context.scene
    TD.GLYPHS["1"] = ONE                                        # tower_district.py has run by now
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
    trim_v39()
    open_wing(report)
    bpy.context.view_layer.update()
    Y = Works(old)
    b09(Y)
    b09_paint(Y, report)
    b09b(Y)
    hall_shell(Y)
    hall_floors(Y)
    hall_inside(Y)
    bridge(Y)
    crane(Y)
    yard(Y)
    roofs(Y)
    gangways(Y)
    assemble(Y, report)
    extra = json.loads(scene.get("lockdown_runtime_extra", "{}"))
    extra["shelters"] = [s for s in extra.get("shelters", []) if not s["id"].startswith("WW_")] + shelters()
    scene["lockdown_runtime_extra"] = json.dumps(extra, ensure_ascii=False)
    log("west works:", json.dumps(report, ensure_ascii=False))
    return report


if __name__ == "__main__":
    args = script_args()
    out = args[args.index("--out") + 1] if "--out" in args else None
    run()
    bpy.ops.wm.save_as_mainfile(filepath=out or str(STYLED_BLEND), compress="--out" not in args)
    log("saved", out or STYLED_BLEND)
