"""W1 loading yard: the old array field as the place where freight changes hands.

    Blender -b lockdown-marathon.blend --python tools/map/yard_works.py [-- --out x.blend]

  hoist     the high ring (R05) carries a gantry crane: its walks are wider, runway beams beside them, thick legs
            below. Centre lines, height (9.6) and every way up stay
  freight   container rows south of it, a loading canopy, lanes between
  scrap     haulers, a compactor, bins and walled heaps to the north, where the small sorting sheds stood
  drones    two quadcopters with cargo pods on pads along the east lane. Nothing here moves

Cold white, charcoal and lime; the crane's orange is the district's own. Runs after ctrl_works.py and before
shaft_works.py, can be repeated: it owns collection 99_YARD and hides the old skins it replaces.
Yard frame Q: x inward from the west cliff (about east), z along it (about south), origin at the west door WG02.
World frame N: game x and z, which the ring and the four towers P01-P04 follow."""
import json
import math
import os
import re
import sys

import bmesh
import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import save_styled, script_args, world_matrix  # noqa: E402
import ctrl_works as CW  # noqa: E402
import link_works as LW  # noqa: E402
import relay_works as RW  # noqa: E402
import tower_district as TD  # noqa: E402
import west_works as WW  # noqa: E402
from relay_works import Ax, corners, cross, plate, target  # noqa: E402
from west_kit import UP, Y0, Frame, bend, lathe, sag, tube  # noqa: E402
from west_works import beam  # noqa: E402

COLL, PRE = "99_YARD_装卸区", "YW"
SHAFTS = "99_SHAFT_地堡入口"                                        # shaft_works.py
Q = Frame((-102.67, -9.04), (0.97298, -0.2309))
N = Frame((0, 0), (1, 0))
DECK = 9.6
EAST_RUNG = re.compile(r"^UpperDeck_R05_东直梯_直梯踏棍")
GONE = re.compile(r"^(V45_|V44_|Lowrise_?|LOWRISE|UpperDeck_R05_(?!.*直梯|接驳落地|.*接驳_平台|转接梯|原平台|梯顶悬臂))")
DRESS = re.compile(r"^P0[1-4]_.*(侧柱|前门|长窗|门框|屋顶设备|顶标|标牌|灯|编号对象)|^V40_P0[1-4]_[单双]层模块_|^V\d+_P0[1-4]_屋顶信号节点|^MX_F00[45]_(灯带|立面构件)")


def log(*a):
    print("[yard]", *a, flush=True)


# ------------------------------------------------------------------ profile solids
def fillet(pts, r, n=4):
    """Closed (x, y) outline with rounded corners; r is one radius or one for each corner."""
    P, out = [np.array(p, float) for p in pts], []
    for i, b in enumerate(P):
        k = r[i] if isinstance(r, (list, tuple)) else r
        a, c = P[i - 1], P[(i + 1) % len(P)]
        if k <= 0:
            out.append(b)
            continue
        u, v = a - b, c - b
        k = min(k, np.linalg.norm(u) / 2.02, np.linalg.norm(v) / 2.02)
        p, q = b + u / np.linalg.norm(u) * k, b + v / np.linalg.norm(v) * k
        out += [(1 - t) ** 2 * p + 2 * t * (1 - t) * b + t * t * q for t in np.linspace(0, 1, n)]
    return out


def extrude(mesh, F, pts, z0, z1, mat, b=0.06, side=None, y=0.0):
    """Side profile (x, y) carried across F's z, with bevelled edges of width b."""
    P = [np.array(p, float) for p in pts]
    if sum(a[0] * c[1] - c[0] * a[1] for a, c in zip(P, P[1:] + P[:1])) < 0:
        P = P[::-1]
    I = []
    for i, p in enumerate(P):
        u, v = p - P[i - 1], P[(i + 1) % len(P)] - p
        n = [np.array([w[1], -w[0]]) / max(1e-9, np.linalg.norm(w)) for w in (u, v)]
        m = n[0] + n[1]
        I.append(p - m / max(0.6, float(m @ m) / 2) * b)
    at = (lambda p, z: F(p[0], p[1] + y, z))
    rows = [(I, z0), (P, z0 + b), (P, z1 - b), (I, z1)]
    for (R0, a), (R1, c) in zip(rows, rows[1:]):
        for i in range(len(P)):
            j = (i + 1) % len(P)
            if np.linalg.norm(R0[i] - R0[j]) > 1e-4 or np.linalg.norm(R1[i] - R1[j]) > 1e-4:
                mesh.face([at(R0[i], a), at(R0[j], a), at(R1[j], c), at(R1[i], c)], mat)
    mesh.face([at(p, z1) for p in I], side or mat)
    mesh.face([at(p, z0) for p in I[::-1]], side or mat)


def up(F):
    return Ax(F(0, 0, 0), F.x, UP, F.z)


def sub(F, x, z, deg=0.0):
    """Frame standing at a point of another one, turned by deg."""
    p, a = F(x, 0, z), math.radians(deg)
    e = F.x * math.cos(a) + F.z * math.sin(a)
    return Frame((p[0], p[2]), (e[0], e[2]))


def specks(P, s0, v0, s1, v1, mat, n, seed, out=0.012):
    """A few small black marks, as left by a stencil."""
    r = np.random.default_rng(seed)
    for _ in range(n):
        s, v = r.uniform(s0, s1), r.uniform(v0, v1)
        P.rect(s, v, s + r.choice([0.03, 0.05, 0.12]), v + 0.03, mat, out)


# ------------------------------------------------------------------ hoist: the ring as a crane runway
RING = (-92.6, -55.0, -47.2, -20.5)
WALKS = [(-92.6, -55.0, -47.2, -44.6), (-92.6, -55.0, -23.2, -20.5), (-92.6, -89.2, -44.6, -23.2), (-56.8, -55.0, -44.6, -23.2), (-89.2, -56.8, -34.4, -32.6)]
RUN_N, RUN_S = -47.85, -23.85                                    # centre lines of the two runway beams
CRANE = -80.2


def hoist(Y):
    M = Y.M
    k, o, bone, dark = M["black"], M["w_orange"], M["w_bone"], M["w_dark"]
    V = up(N)
    for x0, x1, z0, z1 in WALKS:
        N.box(Y.deck, x0, x1, DECK - 0.05, DECK, z0, z1, M["w_perfdark"], faces=("top",))
        N.box(Y.gear, x0, x1, DECK - 0.42, DECK - 0.05, z0, z1, dark, faces=("bottom",))
        Y.deck_box(N, x0, x1, z0, z1, DECK, 0.4)
    # edge plates: white outside, dark round the openings
    x0, x1, z0, z1 = RING
    N.box(Y.skin, x0 - 0.1, x0, DECK - 0.5, DECK + 0.05, z0, z1 + 0.1, bone)
    N.box(Y.skin, x1, x1 + 0.1, DECK - 0.5, DECK + 0.05, z0, -40.0, bone)
    N.box(Y.skin, x1, x1 + 0.1, DECK - 0.5, DECK + 0.05, -38.5, z1 + 0.1, bone)
    N.box(Y.skin, x0, -79.15, DECK - 0.5, DECK + 0.05, z1, z1 + 0.1, bone)
    N.box(Y.skin, -77.85, x1, DECK - 0.5, DECK + 0.05, z1, z1 + 0.1, bone)
    for a, b, c, d in ((-89.2, -76.1, -44.7, -44.6), (-74.3, -56.8, -44.7, -44.6), (-89.2, -56.8, -34.45, -34.4), (-89.2, -56.8, -32.6, -32.55)):
        N.box(Y.gear, a, b, DECK - 0.45, DECK + 0.04, *((c, d) if c > -44 else (d, d + 0.08)), k)
    for a in (-89.2, -56.88):
        for c, d in ((-44.6, -34.4), (-32.6, -23.2)):
            N.box(Y.gear, a, a + 0.08, DECK - 0.45, DECK + 0.04, c, d, k)
    p = N.plane(Y.plate, "S", z1 + 0.1)
    for a in np.arange(x0 + 0.6, x1 - 3, 6.2):
        if not -81 < a < -76:
            p.stripes(a, DECK - 0.42, a + 2.2, DECK - 0.06, k, 0.22, 0.46, 1.0, 0.012)
            p.rect(a + 2.5, DECK - 0.3, a + 3.9, DECK - 0.24, k, 0.012)
    p = N.plane(Y.plate, "W", x0 - 0.1)
    for a in np.arange(z0 + 0.8, z1 - 3, 6.2):
        p.stripes(a, DECK - 0.42, a + 2.2, DECK - 0.06, k, 0.22, 0.46, 1.0, 0.012)
    # rails
    h = (lambda *q: Y.railing([N(a, DECK, b) for a, b in q], 1.1, "acid"))
    h((x0, z1), (x0, z0), (x1, z0), (x1, -39.9))
    h((x1, -38.6), (x1, z1), (-77.9, z1))
    h((-79.1, z1), (x0, z1))
    h((-76.1, -44.6), (-89.2, -44.6), (-89.2, -34.4), (-56.8, -34.4), (-56.8, -44.6), (-74.3, -44.6))
    h((-89.2, -32.6), (-56.8, -32.6), (-56.8, -23.2), (-89.2, -23.2), (-89.2, -32.6))
    # runway beams, each a deep orange box with stiffeners and a rail
    for z, a, b, s in ((RUN_N, -92.6, -55.4, -1), (RUN_S, -89.0, -57.0, 1)):
        N.box(Y.gear, a, b, 8.3, 9.55, z - 0.36, z + 0.36, o)
        N.box(Y.gear, a, b, 9.55, 9.66, z - 0.5, z + 0.5, dark)
        N.box(Y.gear, a, b, 8.2, 8.3, z - 0.5, z + 0.5, dark)
        N.box(Y.gear, a, b, 9.66, 9.8, z - 0.07, z + 0.07, M["w_grey"])
        for x in np.arange(a + 0.2, b, 3.4):
            N.box(Y.gear, x - 0.07, x + 0.07, 8.3, 9.55, z - 0.48, z + 0.48, dark)
        for f, at in (("N", z - 0.36), ("S", z + 0.36)):
            p, e = N.plane(Y.plate, f, at), LW.SIGN[f]
            for i, x in enumerate(np.arange(a + 1.0, b - 3, 10.2)):
                s0 = min(e * x, e * (x + 2.2))
                p.code("W1", s0 + 0.2, 8.6, 0.62, k, 0.014) if i % 2 == 0 else p.stripes(s0, 8.5, s0 + 2.0, 9.35, k, 0.24, 0.5, 1.0, 0.014)
        Y.block(N, a, b, 8.2, 9.75, z - 0.5, z + 0.5)
        for x in (a, b):
            N.box(Y.gear, x - 0.16, x + 0.16, 8.2, 10.5, z - 0.5, z + 0.5, M["w_night"])
    for x in np.arange(-91.6, -56, 5.8):                          # brackets that tie the walk to the beam
        N.box(Y.gear, x - 0.12, x + 0.12, 8.75, DECK - 0.42, -47.4, -44.7, dark)
    # legs
    for i, (x, z, w, d) in enumerate(((-91.2, RUN_N, 1.0, 0.8), (-80.6, RUN_N, 1.0, 0.8), (-70.0, RUN_N, 1.0, 0.8), (-57.4, RUN_N, 0.9, 0.7), (-88.2, RUN_S, 1.0, 0.8), (-78.0, RUN_S, 1.0, 0.8),
                                      (-67.6, RUN_S, 1.0, 0.8), (-57.6, RUN_S, 0.8, 0.7), (-91.6, -34.6, 0.9, 0.9), (-81.0, -33.5, 0.7, 0.7), (-59.0, -33.5, 0.4, 0.4), (-56.0, -21.3, 0.6, 0.6))):
        top = 8.25 if z in (RUN_N, RUN_S) else DECK - 0.4
        V.prism(Y.gear, x - w / 2, x + w / 2, Y0 - 0.1, top, z - d / 2, z + d / 2, dark, 0.14, 0.04)
        if w > 0.5:
            V.prism(Y.skin, x - w / 2 - 0.1, x + w / 2 + 0.1, 1.5, 4.3, z - d / 2 - 0.1, z + d / 2 + 0.1, o if i % 3 == 0 else bone, 0.18, 0.05)
            V.prism(Y.gear, x - w / 2 - 0.35, x + w / 2 + 0.35, Y0 - 0.1, 0.95, z - d / 2 - 0.35, z + d / 2 + 0.35, M["w_night"], 0.2, 0.06)
            for f, at, c in (("S", z + d / 2 + 0.1, x), ("N", z - d / 2 - 0.1, -x)):
                p = N.plane(Y.plate, f, at)
                p.code(f"{i + 1:02d}", c - 0.36, 3.2, 0.58, k, 0.014)
                p.stripes(c - 0.45, 1.65, c + 0.45, 2.1, k, 0.16, 0.34, 1.0, 0.014)
        if w > 0.85:
            for s in (-1, 1):                                     # knee braces along the beam
                beam(Y.gear, N(x + s * 0.4, 6.4, z), N(x + s * 2.0, top + 0.02, z), 0.34, 0.34, dark)
        e = 0.35 if w > 0.5 else 0.0
        Y.block(N, x - w / 2 - 0.1, x + w / 2 + 0.1, Y0 - 0.1, top, z - d / 2 - 0.1, z + d / 2 + 0.1)
        if e:
            Y.block(N, x - w / 2 - e, x + w / 2 + e, Y0 - 0.1, 0.95, z - d / 2 - e, z + d / 2 + e)
    # the bridge: two girders over both walks, legs on the rails, trolley, hook block and a box on it
    x = CRANE
    for z, s in ((RUN_N, -1), (RUN_S, 1)):
        V.prism(Y.gear, x - 3.1, x + 3.1, 9.82, 10.55, z - 0.42, z + 0.42, M["w_night"], 0.2, 0.08)
        for dx in (-2.2, 2.2):
            wheel_ = N(x + dx, 9.98, z)
            lathe(Y.gear, wheel_ - N.z * 0.2, wheel_ + N.z * 0.2, [(0, 0, None), (0, 0.24, None), (0.4, 0.24, None), (0.4, 0, None)], M["w_grey"], 14)
        for dx in (-1.3, 1.3):
            beam(Y.gear, N(x + dx * 1.5, 10.5, z), N(x + dx, 12.5, z), 0.62, 0.5, o)
    for dx in (-1.3, 1.3):
        N.box(Y.gear, x + dx - 0.42, x + dx + 0.42, 12.4, 13.7, RUN_N - 1.0, RUN_S + 1.0, o)
        N.box(Y.gear, x + dx - 0.5, x + dx + 0.5, 13.7, 13.82, RUN_N - 1.05, RUN_S + 1.05, dark)
        N.box(Y.gear, x + dx - 0.5, x + dx + 0.5, 12.3, 12.4, RUN_N - 1.05, RUN_S + 1.05, dark)
        for z in np.arange(RUN_N + 0.6, RUN_S, 3.0):
            N.box(Y.gear, x + dx - 0.48, x + dx + 0.48, 12.4, 13.7, z - 0.06, z + 0.06, dark)
        for f, at in (("W", x + dx - 0.42), ("E", x + dx + 0.42)):
            p, e = N.plane(Y.plate, f, at), LW.SIGN[f]
            c = e * -36.0
            p.slab(c - 3.2, 12.55, c + 3.2, 13.55, 0.05, bone)
            p.code("W1-04", c - 2.6, 12.72, 0.66, k, 0.064)
            for q in (-45.2, -26.4):
                p.stripes(e * q - 1.0, 12.6, e * q + 1.0, 13.5, k, 0.3, 0.62, 1.0, 0.014)
    for z in (RUN_N - 0.6, RUN_S + 0.6):
        N.box(Y.gear, x - 1.8, x + 1.8, 12.45, 13.65, z - 0.4, z + 0.4, dark)
    V.prism(Y.skin, x - 0.95, x + 2.6, 13.8, 15.3, -46.4, -43.8, bone, 0.3, 0.12)                  # cab and winch house
    p = N.plane(Y.plate, "S", -43.8)
    p.rect(x - 0.7, 14.25, x + 2.35, 15.0, M["pane"], 0.014)
    z = -28.2                                                     # trolley over the south bay
    V.prism(Y.gear, x - 2.0, x + 2.0, 13.85, 14.35, z - 1.3, z + 1.3, M["w_night"], 0.2, 0.08)
    V.prism(Y.skin, x - 1.2, x + 1.2, 14.3, 15.2, z - 0.9, z + 0.9, M["w_acid"], 0.3, 0.12)
    lathe(Y.gear, N(x - 0.7, 13.5, z), N(x + 0.7, 13.5, z), [(0, 0, None), (0, 0.55, None), (0.12, 0.55, None), (0.12, 0.34, None), (1.28, 0.34, None), (1.28, 0.55, None), (1.4, 0.55, None), (1.4, 0, None)], dark, 16)
    for dx in (-0.6, 0.6):
        for dz in (-0.35, 0.35):
            tube(Y.cable, [N(x + dx, 13.3, z + dz), N(x + dx * 1.6, 8.3, z + dz)], 0.03, k, 5)
    V.prism(Y.gear, x - 1.6, x + 1.6, 7.95, 8.4, z - 0.5, z + 0.5, o, 0.15, 0.06)
    for dx in (-2.7, 2.7):
        beam(Y.gear, N(x + dx * 0.5, 8.1, z), N(x + dx, 7.45, z), 0.2, 0.3, dark)
        N.box(Y.gear, x + dx - 0.12, x + dx + 0.12, 7.2, 7.5, z - 1.25, z + 1.25, dark)
    LW.container(Y, N, x, z, "w_orange", "17", y=4.7)
    pts = [N(x + 2.2, 13.3, c) for c in np.linspace(-43.6, z, 7)]
    for a, b in zip(pts, pts[1:]):                                # festoon
        tube(Y.cable, sag(a, b, 0.55, 6), 0.045, M["rubber"], 5)
    # the bay below: where the box comes down, and two more waiting
    g = N.floor(Y.floor, Y0)
    g.rect(-87.2, 24.9, -69.6, 32.2, M["w_grey"], 0.03)
    g.rect(-87.2, 35.0, -69.6, 43.6, M["w_grey"], 0.03)
    g.stripes(-84.0, 26.0, -76.4, 30.4, M["w_acid"], 0.5, 1.1, 1.0, 0.042)
    g.rect(-83.5, 26.45, -76.9, 29.95, M["w_dark"], 0.05)
    target(g, x, 28.2, 1.2, M["w_bone"], 0.06, 0.12)
    g.code("04", -74.6, 25.6, 2.6, M["w_night"], 0.042)
    g.code("W1", -74.9, 36.0, 2.2, M["w_night"], 0.042)
    LW.container(Y, N, -84.0, -36.9, "w_bone", "21")
    LW.container(Y, N, -84.6, -41.8, "w_dark", "22")
    LW.container(Y, N, -84.6, -41.8, "w_acid", "23", y=Y0 + 2.5)


# ------------------------------------------------------------------ the four towers under the ring's east end
TOWERS = {"P01": (-65.0, -59.0, -31.5, -26.5, 0.9, 3.7), "P02": (-56.1, -49.9, -31.6, -26.4, 0.9, 6.5), "P03": (-65.0, -59.0, -46.5, -41.5, 0.9, 7.1), "P04": (-56.0, -50.0, -46.5, -41.5, 0.9, 4.1)}


def towers(Y):
    """New skins on the free walls; bodies, roofs and door frames of the walks stay where they are."""
    M = Y.M
    k = M["black"]
    for n, (key, (x0, x1, z0, z1, y0, y1)) in enumerate(TOWERS.items()):
        for f, at, a, b in (("S", z1, x0, x1), ("N", z0, x0, x1), ("W", x0, z0, z1), ("E", x1, z0, z1)):
            if (key, f) in (("P01", "E"), ("P02", "W"), ("P03", "E"), ("P04", "W"), ("P02", "N"), ("P03", "S")):      # walks dock here
                hi = {"P01": 3.4, "P02": 3.6, "P03": 4.6, "P04": 3.6}[key]
            else:
                hi = y1
            p, e = N.plane(Y.plate, f, at + (0.02 if f in "SE" else -0.02)), LW.SIGN[f]
            s0, s1 = sorted((e * a, e * b))
            main = ("w_bone", "w_dark", "w_bone", "w_orange")[n]
            m = s0 + (s1 - s0) * 0.62
            plate(Y.skin, p, s0 + 0.12, y0 + 0.1, m - 0.05, hi - 0.1, M[main], 0.1, 0.22)
            plate(Y.skin, p, m + 0.05, y0 + 0.1, s1 - 0.12, y0 + (hi - y0) * 0.55, M["w_grey"], 0.1, 0.16)
            plate(Y.gear, p, m + 0.05, y0 + (hi - y0) * 0.55 + 0.1, s1 - 0.12, hi - 0.1, M["w_night"], 0.1, 0.16)
            ink = M["w_bone"] if main == "w_dark" else k
            p.code(str(n + 1), s0 + 0.45, y0 + 0.5, min(1.7, (hi - y0) * 0.5), ink, 0.114)
            p.stripes(m + 0.2, y0 + 0.3, s1 - 0.3, y0 + 0.75, k, 0.16, 0.34, 1.0, 0.114)
            corners(p, s0 + 0.3, y0 + 0.3, m - 0.25, hi - 0.3, ink, 0.114, 0.35)
            specks(p, s0 + 0.4, hi - 1.0, m - 0.3, hi - 0.35, ink, 5, n * 7 + ord(f), 0.114)
    for key, x, z in (("P01", -60.6, -27.6), ("P02", -51.2, -27.5), ("P04", -51.4, -45.4)):          # roof gear, clear of the stairs
        y = TOWERS[key][5] + 0.3
        V = up(N)
        V.prism(Y.gear, x - 0.8, x + 0.8, y, y + 0.75, z - 0.6, z + 0.6, M["w_dark"], 0.18, 0.08)
        Y.block(N, x - 0.8, x + 0.8, y, y + 0.75, z - 0.6, z + 0.6)


# ------------------------------------------------------------------ freight
def stack(Y, F, x, z, keys, nums):
    for i, (c, n) in enumerate(zip(keys, nums)):
        LW.container(Y, F, x + (0.0, 0.12, -0.08)[i % 3], z, c, n, y=Y0 + 2.5 * i)


def freight(Y):
    M = Y.M
    k = M["black"]
    T = sub(Q, 0, 0, 90.0)                                        # long side north-south: local x = Q's z, z = -Q's x
    a, b, d, o, u = "w_acid", "w_bone", "w_dark", "w_orange", "w_blue"
    for x, z, keys, nums in ((8.0, 14.6, (b, d), ("31", "32")), (8.0, 17.2, (a, b, d), ("33", "34", "35")), (27.0, 14.6, (d, a, b), ("36", "37", "38")), (27.6, 17.2, (b,), ("39",)),
                             (7.4, 49.4, (d, b), ("41", "42")), (7.4, 52.0, (b, a, b), ("43", "44", "45")), (26.4, 50.4, (a, d, b), ("46", "47", "48")), (27.0, 53.0, (o, b), ("49", "50"))):
        stack(Y, T, x, -z, keys, nums)
    for x, z, keys, nums in ((16.2, 17.6, (b, o), ("51", "52")), (30.2, 24.0, (d, b), ("53", "54")), (36.6, 24.0, (b, u, a), ("55", "56", "57")), (30.6, 30.2, (a, b, d), ("58", "59", "60")),
                             (37.4, 30.2, (d, b), ("61", "62")), (50.6, 17.4, (b, d), ("63", "64"))):
        stack(Y, Q, x, z, keys, nums)
    # west of the ring, along the cliff
    for x, z, keys, nums in ((-20.0, 12.4, (b, d), ("65", "66")), (-26.6, 12.4, (a,), ("67",))):
        stack(Y, T, x, -z, keys, nums)
    # bays and lanes
    g = Q.floor(Y.floor, Y0)
    for x0, x1, z0, z1 in ((12.6, 21.6, 3.6, 31.6), (26.2, 41.4, 21.4, 33.0), (47.4, 55.0, 3.2, 31.6), (24.8, 43.4, 5.2, 19.0)):
        g.rect(x0, -z1, x1, -z0, M["w_grey"], 0.024)
        g.stripes(x0, -z1, x1, -z1 + 0.4, k, 0.45, 0.95, 1.0, 0.034)
        g.stripes(x0, -z0 - 0.4, x1, -z0, k, 0.45, 0.95, 1.0, 0.034)
    for x in (23.9, 45.4):
        g.rect(x - 0.08, -33.0, x + 0.08, -4.0, M["w_bone"], 0.034)
        for z in (30.0, 12.0):
            g.chevron(x - 1.1, -z, 2.2, 2.0, M["w_acid"], out=0.036)
    g.code("W1", 22.4, -40.4, 4.0, M["w_bone"], 0.034)
    crate_(Y, Q, (22.4, 6.0, 1.8, 1.3, 1.6, a, "71"), (22.7, 25.4, 1.6, 1.2, 1.6, b, "72"), (43.8, 27.0, 1.9, 1.3, 1.6, d, "73"), (47.0, 21.0, 1.7, 1.2, 1.5, a, "74"), (56.4, 24.0, 2.0, 1.3, 1.6, b, "75"),
           (24.4, 33.6, 1.8, 1.3, 1.6, o, "76"), (56.2, 7.0, 1.7, 1.2, 1.5, d, "77"))
    LW.drum(Y, Q, 44.6, 33.2, "w_orange")
    LW.drum(Y, Q, 20.4, 33.4, "w_acid")


def crate_(Y, F, *rows, y=Y0):
    for x, z, w, h, d, key, num in rows:
        WW.crate(Y, F, x, z, y, w, h, d, key, num)


CANOPY = (26.0, 42.4, 6.2, 17.8)


def canopy(Y):
    """Loading canopy: a thin white roof with an orange nose on six thick columns, open all round."""
    M = Y.M
    k, bone, dark, o = M["black"], M["w_bone"], M["w_dark"], M["w_orange"]
    x0, x1, z0, z1 = CANOPY
    F, V = Q, up(Q)
    prof = fillet([(x0, 6.0), (x1 + 0.6, 5.7), (x1 + 0.6, 6.7), (x1 - 1.6, 7.3), (x0 + 1.2, 7.0), (x0, 6.6)], [0.1, 0.25, 0.5, 0.6, 0.5, 0.2])
    extrude(Y.skin, F, prof, z0, z1, bone, 0.14)
    for x in np.arange(x0 + 2.4, x1, 2.7):                        # joists
        F.box(Y.gear, x - 0.12, x + 0.12, 5.55, 5.98, z0 + 0.4, z1 - 0.4, dark, faces=("px", "nx", "bottom"))
    for f, at in (("S", z1), ("N", z0)):
        p, e = F.plane(Y.plate, f, at), LW.SIGN[f]
        s0, s1 = sorted((e * x0, e * x1))
        plate(Y.skin, p, s0 + 0.5, 5.95, s0 + 5.6, 6.75, o, 0.09, 0.14)
        p.code("W1-D2" if f == "S" else "W1-D1", s0 + 0.8, 6.08, 0.54, k, 0.1)
        p.stripes(s1 - 5.0, 6.1, s1 - 0.8, 6.6, k, 0.24, 0.5, 1.0, 0.014)
        specks(p, s0 + 6.0, 6.1, s1 - 5.5, 6.7, k, 8, 31)
    for i, x in enumerate((x0 + 1.5, (x0 + x1) / 2, x1 - 1.5)):
        for z in (z0 + 1.1, z1 - 1.1):
            V.prism(Y.gear, x - 0.3, x + 0.3, Y0 - 0.1, 5.95, z - 0.3, z + 0.3, dark, 0.1, 0.03)
            V.prism(Y.skin, x - 0.42, x + 0.42, Y0 - 0.1, 1.7, z - 0.42, z + 0.42, M["w_acid"], 0.14, 0.05)
            for s in (-1, 1):
                beam(Y.gear, F(x + 0.25 * s, 4.7, z), F(x + 1.5 * s, 5.7, z), 0.2, 0.24, dark)
            p = F.plane(Y.plate, "S", z + 0.42)
            p.code(str(i + 1), x - 0.2, 0.95, 0.5, k, 0.014)
            Y.block(F, x - 0.42, x + 0.42, Y0 - 0.1, 5.7, z - 0.42, z + 0.42)
    Y.block(F, x0, x1 + 0.6, 5.75, 7.2, z0, z1)
    LW.conveyor(Y, F, 29.0, 37.4, 8.6, 9.8, Y0, 0.8, 41)
    WW.shelf(Y, F, 40.4, 41.3, 8.6, 15.8, Y0, 3.2, 42)
    crate_(Y, F, (28.6, 14.6, 2.0, 1.3, 1.6, "w_acid", "81"), (30.8, 15.0, 1.5, 1.1, 1.5, "w_bone", "82"), (36.0, 14.4, 2.0, 1.3, 1.6, "w_dark", "83"), (38.0, 14.8, 1.3, 1.0, 1.3, "w_orange", "84"))
    crate_(Y, F, (28.6, 14.6, 1.2, 0.8, 1.1, "w_dark", "85"), (36.0, 14.4, 1.2, 0.8, 1.1, "w_bone", "86"), y=Y0 + 1.3)
    for x, z in ((33.4, 15.2), (34.2, 14.6), (33.6, 14.2)):
        LW.canister(Y, F, x, z, Y0)
    g = F.floor(Y.floor, Y0)
    g.rect(25.4, -13.2, 43.0, -10.8, M["w_dark"], 0.034)
    for i in range(4):
        g.chevron(28.0 + 3.8 * i, -12.0, 1.2, 1.5, M["w_acid"], out=0.044)


# ------------------------------------------------------------------ scrap
def wheel(Y, c, axis, r=0.62, w=0.44):
    """Fat black tyre with chevron tread, flat dark disc and a thin white cross on the outside (+axis)."""
    M = Y.M
    a, c = np.asarray(axis, float), np.asarray(c, float)
    lathe(Y.stock, c - a * w / 2, c + a * w / 2, [(0.05, 0, None), (0.05, r * 0.7, None), (0.0, r * 0.84, M["rubber"]), (0.08, r * 0.96, M["rubber"]), (w - 0.08, r * 0.96, M["rubber"]), (w, r * 0.84, M["rubber"]),
                                                  (w + 0.02, r * 0.8, M["w_night"]), (w - 0.03, r * 0.74, M["w_night"]), (w - 0.03, 0, None)], M["w_night"], 22)
    u, v = np.cross(a, UP), UP
    n = 15
    for i in range(n):
        for s in (-1, 1):
            q = []
            for t, e in ((0.0, 0.0), (0.16, 0.0), (0.16 + 0.17, 1.0), (0.17, 1.0)):
                t = 2 * math.pi * (i + t) / n
                q.append(c + (u * math.cos(t) + v * math.sin(t)) * (r + 0.015 - 0.03 * e) + a * s * e * w * 0.40)
            LW.quad(Y.stock, q, M["w_dark"], sum(q) / 4 - c)
    o = c + a * (w / 2 - 0.022)
    for d, e in ((u, v), (v, u)):
        L, t = r * 0.44, 0.012
        LW.quad(Y.stock, [o - d * L - e * t, o + d * L - e * t, o + d * L + e * t, o - d * L + e * t], M["w_bone"], a)


def hauler(Y, F, x, z, deg, tank="w_green", num="W1", y=Y0):
    """Scrap hauler, 3.9 x 2.2 x 2.3 m, nose along +x: white shells over dark axles, one long coloured tank."""
    M = Y.M
    G = sub(F, x, z, deg)
    bone, night, dark, acid, k = M["w_bone"], M["w_night"], M["w_dark"], M["w_acid"], M["black"]
    m = Y.stock
    for wx in (-1.28, 1.28):
        for s in (-1, 1):
            wheel(Y, G(wx, y + 0.62, s * 0.86), G.z * s)
            lathe(m, G(wx, y + 0.62, s * 0.62), G(wx, y + 0.62, s * 0.4), [(0, 0.27, None), (0.05, 0.27, None), (0.05, 0.2, dark), (0.22, 0.2, dark)], acid, 14)
        G.box(m, wx - 0.2, wx + 0.2, y + 0.46, y + 0.8, -0.62, 0.62, dark)
    G.box(m, -1.7, 1.55, y + 0.5, y + 0.95, -0.42, 0.42, night)                      # chassis
    G.box(m, -1.95, -1.45, y + 0.75, y + 1.9, -0.55, 0.5, M["w_grey"])               # tail cabinet
    G.box(m, -0.75, 0.6, y + 0.9, y + 1.5, -0.7, 0.55, night)
    extrude(m, G, fillet([(0.75, 0.95), (1.05, 1.2), (1.95, 1.2), (1.95, 1.72), (1.9, 1.78), (0.82, 1.78), (0.6, 1.62), (0.52, 1.0)], [0, 0.1, 0.05, 0.05, 0.05, 0.08, 0.05, 0]), -0.98, 0.98, bone, 0.05, y=y)
    extrude(m, G, [(0.5, 0.42), (1.05, 1.22), (0.62, 1.55), (0.42, 0.92), (-0.62, 0.92), (-0.62, 0.42)], 0.55, 1.0, bone, 0.03, y=y)           # sill box
    extrude(m, G, [(0.5, 0.42), (1.05, 1.22), (0.62, 1.55), (0.42, 0.92), (-0.62, 0.92), (-0.62, 0.42)], -1.0, -0.55, bone, 0.03, y=y)
    cowl = fillet([(-1.86, 1.32), (-0.42, 1.32), (0.1, 1.3), (0.12, 1.62), (-0.5, 2.32), (-1.74, 2.32), (-1.86, 2.2)], [0.04, 0, 0.03, 0.12, 0.2, 0.12, 0.05], 5)
    extrude(m, G, cowl, -0.42, 1.04, bone, 0.09, y=y)
    extrude(m, G, fillet([(-1.55, 1.32), (-1.4, 1.02), (-0.72, 1.02), (-0.6, 1.32)], 0.04), 0.5, 1.02, bone, 0.04, y=y)
    extrude(m, G, fillet([(-1.5, 1.72), (1.86, 1.72), (1.92, 2.26), (-1.5, 2.34)], [0.05, 0.12, 0.16, 0.05]), -1.06, -0.46, M[tank], 0.09, y=y)
    G.box(m, 0.12, 0.62, y + 0.95, y + 1.56, -0.2, 0.62, acid)                       # control block, hoses, drum
    lathe(m, G(-0.18, y + 1.13, 0.4), G(-0.18, y + 1.13, 0.86), [(0, 0.3, None), (0.36, 0.3, None), (0.4, 0.25, None), (0.4, 0.2, M["w_grey"]), (0.42, 0, M["w_grey"])], night, 18)
    for dz, r in ((0.5, 0.075), (0.3, 0.085)):
        tube(m, bend([G(0.42, y + 1.5, dz), G(0.38, y + 1.72, dz), G(-0.1, y + 1.66, dz + 0.12), G(0.12, y + 1.3, dz + 0.24), G(-0.3, y + 1.24, dz + 0.1)], 0.16, 4), r, M["rubber"], 8)
    p = G.plane(m, "S", 1.04)
    p.code(num, -1.5, y + 1.62, 0.42, k, 0.012)
    p.rect(-1.5, y + 1.5, -0.62, y + 1.525, k, 0.012)
    for i in range(2):
        for j in range(2):
            corners(p, -0.36 + 0.2 * i, y + 1.4 + 0.2 * j, -0.22 + 0.2 * i, y + 1.54 + 0.2 * j, M["w_grey"], 0.012, 0.045)
    specks(p, -1.7, y + 2.05, -0.6, y + 2.25, k, 5, int(num[-1]) + 3)
    q = G.plane(m, "S", 1.0)
    q.rect(-0.36, y + 0.52, 0.2, y + 0.535, k, 0.01)
    q.rect(-0.36, y + 0.8, 0.2, y + 0.815, k, 0.01)
    q.rect(-0.55, y + 0.58, -0.47, y + 0.78, acid, 0.03)
    n = G.plane(m, "S", 0.98)
    n.stripes(1.05, y + 1.38, 1.5, y + 1.46, M["w_grey"], 0.08, 0.13, 0.0, 0.012)
    e = G.plane(m, "E", 1.95)
    for i in range(4):
        for j in range(3):
            if (i + j) % 2 == 0:
                e.rect(-0.62 + 0.1 * i, y + 1.36 + 0.09 * j, -0.52 + 0.1 * i, y + 1.45 + 0.09 * j, k, 0.012)
    t = G.floor(m, y + 1.78)
    specks(t, 0.85, -0.4, 1.8, 0.9, k, 5, 9)
    t = G.floor(m, y + 2.32)
    specks(t, -1.6, -0.9, -0.6, 0.3, k, 6, 11)
    Y.block(G, -1.95, 1.95, y, y + 1.78, -1.06, 1.06, Y.cover)
    Y.block(G, -1.86, -0.1, y + 1.7, y + 2.3, -1.06, 1.04, Y.cover)


def cube(Y, F, x, z, y, s=1.1, seed=0):
    """Pressed bale of scrap."""
    M, r = Y.M, np.random.default_rng(seed)
    G = sub(F, x, z, float(r.uniform(-9, 9)))
    G.box(Y.stock, -s / 2, s / 2, y, y + s * 0.82, -s / 2, s / 2, M[str(r.choice(["w_grey", "w_dark", "w_red", "w_rust", "w_slate"]))])
    for _ in range(7):
        a, b, h = r.uniform(-0.45, 0.2) * s, r.uniform(-0.45, 0.2) * s, r.uniform(0.05, 0.6) * s
        w, d = r.uniform(0.2, 0.5) * s, r.uniform(0.06, 0.2) * s
        key = str(r.choice(["w_bone", "w_dark", "w_acid", "w_orange", "w_blue", "w_pipe", "w_night"]))
        G.box(Y.stock, a, min(a + w, s / 2 + 0.04), y + h, y + h + d, -s / 2 - 0.03, s / 2 + 0.03, M[key], faces=("pz", "nz", "top"))
        G.box(Y.stock, -s / 2 - 0.03, s / 2 + 0.03, y + h, y + h + d, b, min(b + w, s / 2 + 0.04), M[key], faces=("px", "nx", "top"))
    for t in (-0.28, 0.28):
        G.box(Y.stock, t * s - 0.03, t * s + 0.03, y - 0.0, y + s * 0.82 + 0.02, -s / 2 - 0.045, s / 2 + 0.045, M["black"])
    Y.block(G, -s / 2, s / 2, y, y + s * 0.82, -s / 2, s / 2, Y.cover)


def heap(Y, F, x0, x1, z0, z1, h, seed):
    """Pile against the back wall (z0): a coarse faceted slope with plates and bars sticking out."""
    M, r = Y.M, np.random.default_rng(seed)
    nx, nz = 9, 7
    P = {}
    for i in range(nx + 1):
        for j in range(nz + 1):
            u, v = i / nx, j / nz
            top = h * (1 - v) ** 0.8 * (0.55 + 0.45 * math.sin(math.pi * min(1, max(0, u))) ** 0.5)
            P[i, j] = F(x0 + (x1 - x0) * u, Y0 + max(0.02, top + (r.uniform(-0.28, 0.28) if 0 < j < nz else 0)), z0 + (z1 - z0) * (v + (r.uniform(-0.05, 0.05) if 0 < j < nz else 0)))
    keys = ["w_dark", "w_night", "w_grey", "w_slate", "w_rust", "w_dark", "w_night", "w_wine"]
    for i in range(nx):
        for j in range(nz):
            for t in ((P[i, j], P[i, j + 1], P[i + 1, j + 1]), (P[i, j], P[i + 1, j + 1], P[i + 1, j])):
                Y.stock.face(list(t), M[str(r.choice(keys))])
    for _ in range(26):
        u, v = r.uniform(0.08, 0.92), r.uniform(0.05, 0.85)
        c = F.local(P[int(u * nx), int(v * nz)])
        a = F(c[0], c[1] - 0.2, c[2])
        d = np.array([r.uniform(-1, 1), r.uniform(0.1, 0.9), r.uniform(-1, 1)])
        d /= np.linalg.norm(d)
        L, w = r.uniform(0.6, 1.7), r.choice([0.1, 0.14, 0.5, 0.8])
        beam(Y.stock, a, a + d * L, w, 0.07 if w > 0.3 else w, M[str(r.choice(["w_bone", "w_orange", "w_acid", "w_pipe", "w_blue", "w_grey", "w_red"]))])
    for j in range(4):                                            # solid steps under it
        a, b = z0 + (z1 - z0) * j / 4, z0 + (z1 - z0) * (j + 1) / 4
        Y.block(F, x0, x1, Y0, Y0 + h * (1 - (j + 0.55) / 4), a, b, Y.cover)


def bay_walls(Y, F, x0, x1, z0, z1, h=2.6, num="1"):
    M, V = Y.M, up(F)
    n = int(round((x1 - x0) / 1.6))
    for i in range(n):
        a, b = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n
        V.prism(Y.skin, a + 0.02, b - 0.02, Y0 - 0.05, Y0 + h, z0 - 0.5, z0, M["w_concrete" if i % 3 else "w_grey"], 0.06, 0.05, step=45)
    m = int(round((z1 - z0) / 1.6))
    for i in range(m):
        a, b = z0 + (z1 - z0) * i / m, z0 + (z1 - z0) * (i + 1) / m
        for x, s in ((x0, -0.5), (x1, 0.5)):
            q = sorted((x, x + s))
            V.prism(Y.skin, q[0], q[1], Y0 - 0.05, Y0 + h - (0.8 if i == m - 1 else 0), a + 0.02, b - 0.02, M["w_concrete" if (i + (s > 0)) % 3 else "w_grey"], 0.06, 0.05, step=45)
    Y.block(F, x0 - 0.5, x1 + 0.5, Y0 - 0.05, Y0 + h, z0 - 0.5, z0)
    for a, b in ((x0 - 0.5, x0), (x1, x1 + 0.5)):
        Y.block(F, a, b, Y0 - 0.05, Y0 + h, z0, z1 - 1.6)
        Y.block(F, a, b, Y0 - 0.05, Y0 + h - 0.8, z1 - 1.6, z1)
    p = F.plane(Y.plate, "N", z0 - 0.5)
    p.code("S" + num, -x1 + 0.6, 0.95, 1.5, M["w_night"], 0.014)
    p.stripes(-x0 - 3.4, 0.9, -x0 - 0.4, 1.5, M["w_night"], 0.3, 0.64, 1.0, 0.014)
    for f, at, s in (("W", x0 - 0.5, 1), ("E", x1 + 0.5, -1)):
        p = F.plane(Y.plate, f, at)
        c = s * (z0 + z1) / 2
        p.code("S" + num, c - 1.0, 1.0, 1.0, M["w_night"], 0.014)


def skip(Y, F, x, z, deg, key, num):
    """Open scrap bin with sloping ends, filled."""
    M = Y.M
    G, k = sub(F, x, z, deg), M["black"]
    side = [(-2.3, 0.25), (1.9, 0.25), (2.75, 1.75), (-2.75, 1.75)]
    for a, b in ((-1.05, -0.95), (0.95, 1.05)):
        extrude(Y.stock, G, side, a, b, M[key], 0.01, y=Y0)
    for p0, p1 in ((side[0], side[3]), (side[1], side[2])):
        beam(Y.stock, G(p0[0], Y0 + p0[1], 0), G(p1[0], Y0 + p1[1], 0), 0.08, 1.96, M[key])
    G.box(Y.stock, -2.2, 1.9, Y0 + 0.25, Y0 + 1.25, -0.95, 0.95, M["w_night"])
    for a, b in ((-1.12, -0.95), (0.95, 1.12)):
        G.box(Y.stock, -2.8, 2.8, Y0 + 1.68, Y0 + 1.82, a, b, k)
    for t in (-1.3, 0.0, 1.3):
        for a, b in ((-1.13, -1.05), (1.05, 1.13)):
            G.box(Y.stock, t - 0.07, t + 0.07, Y0 + 0.25, Y0 + 1.7, a, b, M["w_dark"])
    G.box(Y.stock, -1.9, 1.7, Y0, Y0 + 0.25, -0.8, 0.8, k)
    r = np.random.default_rng(int(num))
    for _ in range(16):
        a = G(r.uniform(-2.0, 1.8), Y0 + 1.1, r.uniform(-0.7, 0.7))
        d = np.array([r.uniform(-1, 1), r.uniform(0.2, 0.8), r.uniform(-0.6, 0.6)])
        beam(Y.stock, a, a + d / np.linalg.norm(d) * r.uniform(0.5, 1.1), float(r.choice([0.12, 0.4, 0.7])), 0.1, M[str(r.choice(["w_bone", "w_dark", "w_acid", "w_red", "w_grey", "w_pipe"]))])
    for f, s in (("S", 1.05), ("N", -1.05)):
        G.plane(Y.stock, f, s).code(num, -0.5, Y0 + 0.65, 0.62, k, 0.012)
    Y.block(G, -2.5, 2.4, Y0, Y0 + 1.75, -1.08, 1.08, Y.cover)


def compactor(Y, F, x, z):
    """Baling press: dark bed, orange ram house, white hopper, a bale on its way out."""
    M = Y.M
    G, V = sub(F, x, z), up(sub(F, x, z))
    k, bone, dark, night, o, y = M["black"], M["w_bone"], M["w_dark"], M["w_night"], M["w_orange"], Y0
    V.prism(Y.gear, -4.6, 5.2, y - 0.1, y + 0.55, -1.9, 1.9, night, 0.3, 0.06)
    V.prism(Y.gear, -4.4, 1.6, y + 0.5, y + 2.3, -1.5, 1.5, dark, 0.3, 0.12)
    V.prism(Y.skin, -4.7, -2.2, y + 0.9, y + 3.2, -1.75, 1.75, o, 0.45, 0.18)
    extrude(Y.skin, G, fillet([(-1.9, 2.3), (1.3, 2.3), (2.1, 4.5), (-2.2, 4.5)], 0.12), -1.65, 1.65, bone, 0.1, y=y)
    G.box(Y.gear, -1.95, 1.85, y + 4.42, y + 4.53, -1.4, 1.4, night)
    G.box(Y.gear, 1.6, 2.0, y + 0.5, y + 2.7, -1.7, -0.95, bone)                 # gate frame at the outlet
    G.box(Y.gear, 1.6, 2.0, y + 0.5, y + 2.7, 0.95, 1.7, bone)
    G.box(Y.gear, 1.6, 2.0, y + 2.1, y + 2.9, -1.7, 1.7, bone)
    G.box(Y.gear, 1.55, 1.62, y + 0.55, y + 2.1, -0.95, 0.95, k)
    for s in (-0.7, 0.7):
        tube(Y.pipe, bend([G(-3.6, y + 3.1, s), G(-3.6, y + 3.9, s), G(-2.6, y + 3.9, s), G(-2.4, y + 2.2, s * 2.3), G(-1.0, y + 1.6, s * 2.25)], 0.5), 0.13, M["rubber"], 8)
    for f, at in (("S", 1.75), ("N", -1.75)):
        p, e = G.plane(Y.plate, f, at), LW.SIGN[f]
        s = min(e * -4.7, e * -2.2)
        p.code("P4", s + 0.35, y + 1.9, 0.9, k, 0.014)
        p.stripes(s + 0.3, y + 1.15, s + 2.2, y + 1.6, k, 0.22, 0.46, 1.0, 0.014)
        p = G.plane(Y.plate, f, 1.65 if f == "S" else -1.65)
        s = min(e * -1.6, e * 1.4)
        target(p, s + 0.8, y + 3.5, 0.45, k, 0.014, 0.05)
        p.rect(s + 1.6, y + 3.1, s + 2.8, y + 3.16, k, 0.014)
        p.stripes(s + 1.6, y + 3.3, s + 2.8, y + 3.7, k, 0.12, 0.26, 1.0, 0.014)
        p = G.plane(Y.gear, f, 1.5 if f == "S" else -1.5)
        LW_louvre(Y, p, min(e * -1.9, e * 1.3), y + 0.8, min(e * -1.9, e * 1.3) + 3.2, y + 2.0)
    cube(Y, G, 3.4, 0.0, y + 0.55, 1.5, 3)
    Y.block(G, -4.7, 2.0, y, y + 3.0, -1.75, 1.75)
    Y.block(G, -2.2, 2.0, y + 2.3, y + 4.5, -1.65, 1.65)
    Y.block(G, 1.9, 5.2, y - 0.1, y + 0.55, -1.9, 1.9, Y.cover)


def LW_louvre(Y, P, s0, v0, s1, v1):
    M = Y.M
    P.rect(s0, v0, s1, v1, M["w_night"], 0.012)
    n = 5
    for i in range(n):
        v = v0 + (v1 - v0) * (i + 0.25) / n
        P.rect(s0 + 0.12, v, s1 - 0.12, v + (v1 - v0) / n * 0.5, M["w_grey"], 0.03)


def scrap(Y):
    M = Y.M
    k = M["black"]
    compactor(Y, Q, 32.0, -51.0)
    for i, (x, z, y) in enumerate(((39.4, -50.2, 0), (39.5, -51.5, 0), (40.8, -50.6, 0), (39.6, -50.8, 0.9), (41.0, -52.0, 0), (24.4, -48.2, 0), (24.6, -49.6, 0))):
        cube(Y, Q, x, z, Y0 + y, 1.12, 20 + i)
    for i, (x0, x1, z0, z1) in enumerate(((44.8, 52.4, -61.4, -55.4), (32.6, 40.6, -63.2, -57.4))):
        bay_walls(Y, Q, x0, x1, z0, z1, 2.6, str(i + 1))
        heap(Y, Q, x0 + 0.02, x1 - 0.02, z0 + 0.02, z1 - 0.4, 2.7, 71 + i)
    skip(Y, Q, 18.6, -46.4, 0, "w_acid", "12")
    skip(Y, Q, 18.2, -52.4, 8, "w_bone", "14")
    skip(Y, Q, 24.6, -58.6, -82, "w_dark", "16")
    hauler(Y, Q, 27.4, -43.2, -24, "w_green", "S1")
    hauler(Y, Q, 46.2, -45.4, 160, "w_red", "S2")
    hauler(Y, Q, 9.6, -7.0, 78, "w_green", "S3")
    T = sub(Q, 0, 0, 90.0)
    stack(Y, T, -48.0, -11.6, ("w_dark", "w_bone"), ("91", "92"))
    stack(Y, T, -56.0, -11.8, ("w_orange",), ("93",))
    stack(Y, Q, 53.8, -36.4, ("w_bone", "w_dark"), ("94", "95"))
    stack(Y, Q, 40.2, -40.6, ("w_acid",), ("96",))
    crate_(Y, Q, (15.4, -39.8, 1.9, 1.3, 1.6, "w_dark", "97"), (35.6, -44.6, 1.8, 1.3, 1.6, "w_bone", "98"), (49.4, -50.6, 1.8, 1.2, 1.6, "w_acid", "99"))
    LW.drum(Y, Q, 22.0, -41.0, "w_orange")
    LW.drum(Y, Q, 50.4, -42.0, "w_acid")
    g = Q.floor(Y.floor, Y0)
    for x0, x1, z0, z1 in ((14.6, 22.0, -55.0, -43.6), (26.4, 43.2, -54.2, -47.8), (23.4, 31.4, -45.8, -40.6), (43.0, 49.6, -48.0, -42.8)):
        g.rect(x0, -z1, x1, -z0, M["w_grey"], 0.024)
        g.stripes(x0, -z1, x1, -z1 + 0.4, k, 0.45, 0.95, 1.0, 0.034)
        g.stripes(x0, -z0 - 0.4, x1, -z0, k, 0.45, 0.95, 1.0, 0.034)
    g.code("S1", 24.0, 41.2, 1.8, M["w_night"], 0.036)
    g.code("S2", 46.6, 43.4, 1.8, M["w_night"], 0.036)


# ------------------------------------------------------------------ cargo drones
def drone(Y, F, x, z, deg, pod="w_orange", num="W1"):
    """Static quadcopter, about 9 m over the ducts, standing on four legs over a cargo pod."""
    M = Y.M
    G, V = sub(F, x, z, deg), up(sub(F, x, z, deg))
    k, bone, dark, night, acid = M["black"], M["w_bone"], M["w_dark"], M["w_night"], M["w_acid"]
    y, m = Y0, Y.stock
    body = fillet([(-3.0, 2.75), (-2.2, 2.35), (2.3, 2.35), (3.3, 2.75), (3.35, 3.05), (2.2, 3.75), (0.6, 4.0), (-2.4, 4.0), (-3.1, 3.5)], [0.2, 0.2, 0.3, 0.15, 0.2, 0.5, 0.4, 0.4, 0.2])
    extrude(m, G, body, -0.95, 0.95, bone, 0.22, y=y)
    extrude(m, G, fillet([(-2.6, 2.7), (2.4, 2.7), (2.0, 3.4), (-2.4, 3.4)], 0.15), -1.18, 1.18, dark, 0.12, y=y)
    G.box(m, 2.62, 3.36, y + 2.86, y + 3.02, -0.7, 0.7, M["pane"])                    # sensor slit
    extrude(m, G, fillet([(-3.9, 3.7), (-2.2, 3.6), (-2.2, 4.1), (-3.5, 4.9), (-4.0, 4.9)], 0.1), -0.09, 0.09, M["w_orange"], 0.03, y=y)
    for sx in (-1, 1):
        for sz in (-1, 1):
            c = G(sx * 3.0, y + 3.55, sz * 3.0)
            beam(m, G(sx * 1.5, y + 3.1, sz * 0.9), G(sx * 2.0, y + 3.4, sz * 1.75), 0.5, 0.62, dark)
            beam(m, G(sx * 1.9, y + 3.38, sz * 1.65), G(sx * 3.0, y + 3.45, sz * 3.0), 0.26, 0.4, bone)
            R = 1.62
            lathe(m, c - UP * 0.34, c + UP * 0.34, [(0, R - 0.02, dark), (0.0, R + 0.1, dark), (0.14, R + 0.2, None), (0.52, R + 0.2, None), (0.68, R + 0.08, None), (0.68, R - 0.02, night), (0.0, R - 0.02, night)],
                  acid if sx > 0 else bone, 28)
            for q in (0, 1, 2):                                   # stator bars, hub and blades
                t = math.pi * q / 3 + 0.4
                e = np.array([math.cos(t), 0, math.sin(t)])
                beam(m, c - e * R - UP * 0.2, c + e * R - UP * 0.2, 0.08, 0.06, night)
            lathe(m, c - UP * 0.36, c + UP * 0.3, [(0, 0, None), (0, 0.2, None), (0.5, 0.24, None), (0.66, 0.1, None), (0.68, 0, None)], dark, 14)
            for q in range(3):
                t = 2 * math.pi * q / 3 + sx + sz * 0.6
                e, w = np.array([math.cos(t), 0, math.sin(t)]), np.array([-math.sin(t), 0, math.cos(t)])
                b = [c + e * 0.2 - w * 0.09 + UP * 0.12, c + e * (R - 0.08) - w * 0.05 + UP * 0.1, c + e * (R - 0.08) + w * 0.1 + UP * 0.14, c + e * 0.5 + w * 0.17 + UP * 0.2]
                m.face(b, M["w_grey"])
                m.face([v - UP * 0.015 for v in b[::-1]], M["w_grey"])
            foot = G(sx * 2.0, y + 0.1, sz * 1.9)                  # legs
            beam(m, G(sx * 1.7, y + 2.95, sz * 1.05), foot, 0.2, 0.16, night)
            V.prism(m, sx * 2.0 - 0.42, sx * 2.0 + 0.42, y, y + 0.12, sz * 1.9 - 0.2, sz * 1.9 + 0.2, M["rubber"], 0.12, 0.03)
            Y.block(G, sx * 1.85 - 0.15, sx * 1.85 + 0.15, y, y + 2.5, sz * 1.5 - 0.42, sz * 1.5 + 0.42, Y.cover)
            Y.block(G, sx * 3.0 - 1.3, sx * 3.0 + 1.3, y + 3.2, y + 3.9, sz * 3.0 - 1.3, sz * 3.0 + 1.3, Y.cover)
            G.box(Y.light, sx * 3.0 - 0.07, sx * 3.0 + 0.07, y + 3.5, y + 3.6, *sorted((sz * 4.83, sz * 4.86)), M["glow" if sx > 0 else "redlamp"])
    V.prism(m, -1.9, 1.9, y + 0.35, y + 2.2, -0.98, 0.98, M[pod], 0.22, 0.12)
    V.prism(m, -1.96, 1.96, y + 0.3, y + 0.62, -1.02, 1.02, night, 0.24, 0.05)
    for a in (-1.2, 1.2):
        G.box(m, a - 0.12, a + 0.12, y + 0.3, y + 2.45, -1.04, 1.04, night)
    for f, at in (("S", 0.98), ("N", -0.98)):
        p = G.plane(m, f, at)
        p.code(num, -0.95, y + 1.1, 0.72, k, 0.014)
        p = G.plane(m, f, 0.95 if f == "S" else -0.95)
        p.code("4X", 0.3 if f == "S" else -1.5, y + 3.48, 0.32, k, 0.014) if "X" in TD.GLYPHS else None
        p = G.plane(m, f, 1.18 if f == "S" else -1.18)
        p.stripes(-2.1, y + 2.85, -0.3, y + 3.2, M["w_acid"], 0.14, 0.3, 1.0, 0.014)
    t = G.floor(m, y + 4.0)
    cross(t, -1.0, 0.0, 0.3, k, 0.05, 0.012)
    specks(t, -2.0, -0.6, 0.4, 0.6, k, 8, 5)
    Y.block(G, -1.96, 1.96, y, y + 2.3, -1.04, 1.04, Y.cover)
    Y.block(G, -3.0, 3.1, y + 2.35, y + 4.0, -1.1, 1.1, Y.cover)


PADS = ((-35.4, -20.6, 104.0, "w_orange", "D1"), (-38.6, -54.4, 62.0, "w_acid", "D2"))


def drones(Y):
    M = Y.M
    k = M["black"]
    for x, z, deg, pod, num in PADS:
        G = sub(N, x, z, -13.35)
        V = up(G)
        g = G.floor(Y.floor, Y0)
        g.rect(-6.2, -6.2, 6.2, 6.2, M["w_dark"], 0.024)
        g.ring(0, 0, 5.3, 5.75, M["w_acid"], step=9, out=0.036)
        g.ring(0, 0, 4.9, 5.0, M["w_bone"], step=9, out=0.036)
        g.stripes(-6.2, -6.2, 6.2, -5.85, M["w_bone"], 0.4, 0.86, 1.0, 0.036)
        g.stripes(-6.2, 5.85, 6.2, 6.2, M["w_bone"], 0.4, 0.86, 1.0, 0.036)
        for s in (-1, 1):
            cross(g, s * 5.5, 5.2, 0.3, M["w_bone"], 0.08, 0.036)
            cross(g, s * 5.5, -5.2, 0.3, M["w_bone"], 0.08, 0.036)
        g.code(num, -5.9, -5.6, 1.3, M["w_bone"], 0.04)
        for sx in (-1, 1):
            for sz in (-1, 1):
                V.prism(Y.gear, sx * 6.0 - 0.16, sx * 6.0 + 0.16, Y0, 0.85, sz * 6.0 - 0.16, sz * 6.0 + 0.16, M["w_acid"], 0.08, 0.03)
                G.box(Y.light, sx * 6.0 - 0.08, sx * 6.0 + 0.08, 0.85, 0.9, sz * 6.0 - 0.08, sz * 6.0 + 0.08, M["glow"])
        drone(Y, N, x, z, deg, pod, num)
        # charger beside the pad
        V.prism(Y.gear, 7.0, 8.0, Y0 - 0.05, 2.3, -3.2, -1.6, M["w_dark"], 0.18, 0.08)
        V.prism(Y.skin, 6.94, 7.5, 0.9, 2.1, -3.1, -1.7, M["w_bone"], 0.12, 0.05)
        p = G.plane(Y.plate, "W", 6.94)
        p.code(num, -2.95, 1.35, 0.42, k, 0.014)
        p.rect(-2.95, 1.1, -2.0, 1.14, k, 0.014)
        tube(Y.cable, bend([G(7.1, 0.7, -2.0), G(6.2, 0.52, -1.6), G(3.6, 0.52, -0.6), G(1.8, 1.0, -0.4)], 0.6), 0.07, M["rubber"], 7)
        Y.block(G, 6.94, 8.0, Y0 - 0.05, 2.3, -3.2, -1.6)
    # the lane itself: a long arrow line past both pads
    g = Q.floor(Y.floor, Y0)
    for z0, z1 in ((-34.0, -18.4), (6.0, 19.0)):
        for x in (59.0, 64.6):
            g.rect(x, -z1, x + 0.16, -z0, M["w_bone"], 0.03)
    g.code("W1", 60.0, -14.0, 3.0, M["w_bone"], 0.03)


# ------------------------------------------------------------------ what gives way
def _hide(o, gone):
    o.hide_render = o.hide_viewport = True
    gone.append(o.name)


def clear(report):
    gone = []
    for o in bpy.data.objects:
        if o.type in ("MESH", "CURVE", "FONT") and (GONE.match(o.name) or DRESS.match(o.name)):
            _hide(o, gone)
    report["hidden"] = len(gone)
    report["decals"] = 0                                          # old lettering that hung on what is gone
    for o in [o for o in bpy.data.objects if o.name.startswith("RCP_") and o.name.endswith(("立面贴花", "文字贴花"))]:
        T, bm = world_matrix(o), bmesh.new()
        bm.from_mesh(o.data)
        dead = []
        for f in bm.faces:
            x, _, z = Q.local(TD._game(T, f.calc_center_median()))
            if 0 < x < 72 and -65 < z < (42 if x > 56 else 38):
                dead.append(f)
        if dead:
            report["decals"] += len(dead)
            bmesh.ops.delete(bm, geom=dead, context="FACES")
            bm.to_mesh(o.data)
        bm.free()
    bpy.data.collections[COLL]["lockdown_hidden"] = json.dumps(gone, ensure_ascii=False)


def recolour(Y):
    """The towers' bodies and the ring's short stair take the yard's paints."""
    M = Y.M
    # rungs and safety marks of the two ladders, and the walks' coral red, in the yard's colours; still the old bodies
    for o in bpy.data.objects:
        if o.type == "MESH" and not o.hide_render and re.match(r"^(UpperDeck_R05_西直梯_直梯踏棍|V(39|40|41)_)", o.name):
            for s in o.material_slots:
                key = {"LOWRISE2_玫红设备涂层": "w_acid", "M24_珊瑚红服务设施": "w_orange"}.get(s.material.name if s.material else "")
                if key:
                    s.link = "OBJECT"
                    s.material = M[key]
                    o["lockdown_physics"] = o.get("lockdown_physics") or "legacy"
        elif EAST_RUNG.match(o.name):                              # an earlier run painted these
            for s in o.material_slots:
                s.link = "DATA"
            if o.get("lockdown_physics") == "legacy":
                del o["lockdown_physics"]
    # The game's east ladder stands 0.75 m north of the one in the blend (scripts/adapt-upperdeck.py): the old
    # rungs are cut from the legacy model there (legacy_drop) and drawn again in place.
    for i in range(29):
        tube(Y.cable, [N(-54.68, 0.56 + 0.32 * i, -39.7), N(-54.68, 0.56 + 0.32 * i, -38.8)], 0.035, M["w_acid"], 6)
    swap = {"主体": "w_grey", "深灰屋顶": "w_dark", "深色底座": "w_night"}
    for o in bpy.data.objects:
        if o.type != "MESH" or o.hide_render or not re.match(r"^P0[1-4]_", o.name):
            continue
        for word, key in swap.items():
            if o.name.endswith(word):
                for s in o.material_slots:
                    s.link = "OBJECT"
                    s.material = M[key]


def legacy_boxes(names, FP, limit=14.0):
    """-> (ids, boxes[N,2,3]) for hidden objects whose faces the export's key match cannot find in the legacy model."""
    # a whole railing is one collider in the legacy map, named like its bars up to "_护栏"
    ids, out = {n.split("_护栏")[0] for n in names if "_护栏" in n}, []
    for n in names:
        f = FP.get(n)
        if f is None or f["match"] >= 0.97:
            continue
        ids.add(n)
        lo, hi = np.array(f["min"]), np.array(f["max"])
        if (hi - lo).max() < limit:
            out.append((lo - 0.03, hi + 0.03))
    return ids, np.array(out).reshape(-1, 2, 3)


def legacy_drop(FP, coll=COLL):
    c = bpy.data.collections.get(coll)
    names = json.loads(c.get("lockdown_hidden", "[]")) if c else []
    if c and coll == SHAFTS:                                       # lettering of the old end doors: not in the blend any more
        names += [n for n in FP if re.match(r"V51_UG0\d_末端关闭标识", n)]
    ids, boxes = legacy_boxes(names, FP)
    if coll == COLL:
        off = np.array([0, 0, -0.75])
        rungs = [(np.array(f["min"]) + off - 0.03, np.array(f["max"]) + off + 0.03) for n, f in FP.items() if EAST_RUNG.match(n)]
        boxes = np.concatenate([boxes, np.array(rungs).reshape(-1, 2, 3)])
    return ids, boxes


def shelters():
    out = []
    boxes = [("雨棚", Q, CANOPY[0], CANOPY[1], CANOPY[2], CANOPY[3], 6.0)] + [(f"环廊_{i}", N, *w, DECK - 0.2) for i, w in enumerate(WALKS)]
    for tag, F, x0, x1, z0, z1, top in boxes:
        p = np.array([F(x, 0, z) for x in (x0, x1) for z in (z0, z1)])
        lo, hi = p.min(0), p.max(0)
        if tag == "雨棚":                                           # the turned roof's middle, not its box
            lo, hi = lo + 1.4, hi - 1.4
        out.append({"id": f"{PRE}_{tag}", "min": [round(float(lo[0]), 3), 0.1, round(float(lo[2]), 3)], "max": [round(float(hi[0]), 3), top, round(float(hi[2]), 3)]})
    return out


def collection(name):
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(c)
    for o in list(c.objects):
        me = o.data
        bpy.data.objects.remove(o)
        if me and me.users == 0:
            bpy.data.meshes.remove(me)
    return c


def works(coll):
    TD.GLYPHS["1"] = WW.ONE
    Y = WW.Works(coll)
    orange, green = Y.M["w_orange"], Y.M["w_green"]
    CW.paints(Y.M)
    Y.M["w_orange"], Y.M["w_green"] = orange, green
    return Y


def run():
    scene = bpy.context.scene
    report = {}
    coll = collection(COLL)
    clear(report)
    bpy.context.view_layer.update()
    Y = works(coll)
    recolour(Y)
    for part in (hoist, towers, freight, canopy, scrap, drones):
        part(Y)
    WW.assemble(Y, report, PRE)
    extra = json.loads(scene.get("lockdown_runtime_extra", "{}"))
    extra["shelters"] = [s for s in extra.get("shelters", []) if not s["id"].startswith(PRE + "_")] + shelters()
    scene["lockdown_runtime_extra"] = json.dumps(extra, ensure_ascii=False)
    log("yard works:", json.dumps(report, ensure_ascii=False))
    return report


if __name__ == "__main__":
    args = script_args()
    out = args[args.index("--out") + 1] if "--out" in args else None
    run()
    log("saved", save_styled(out))
