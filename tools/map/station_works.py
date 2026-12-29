"""N2 research station, second build: three heavy blue arms resting low on short piers round a dark hub, with rooms inside.

    Blender -b lockdown-marathon.blend --python tools/map/station_works.py [-- --out x.blend]

  piers     three stout blocks under the arm roots carry the whole weight; each is a gate with a stair up through it
            to the hall, a dark neck above it and two raking struts take the arm
  hub       charcoal drum with acid-framed windows; inside a hall round the mast root, a gallery at 11 m
  arms      optics (north), samples (east), computing (south-west): long and thin, one level each, entered from
            the gallery; one small pane in either flank
  inside    white over violet-blue: tall blue fields with slanted ends, white equipment boxes, flat blue ribbons on the floor
  masts     two blue slabs and a black one, thin guys to the arms

Runs after shaft_works.py and can be repeated: it owns collection 100_STATION, hides the first station
(HERO_N1_研究站) and moves three pieces of the antenna yard out from under the new arms.
Arm frame: x outwards from the axis, z to its right. Sector frame (between two arms): the same, 60 degrees on."""
import json
import math
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import save_styled, script_args, world_matrix  # noqa: E402
import ctrl_works as CW  # noqa: E402
import link_works as LW  # noqa: E402
import recipe as RCP  # noqa: E402
import relay_works as RW  # noqa: E402
import style_kit as K  # noqa: E402
import tower_district as TD  # noqa: E402
import west_kit as W  # noqa: E402
import west_works as WW  # noqa: E402
import yard_works as YD  # noqa: E402
from relay_works import Ax, corners, cross, dots, louvre, plate, target, ticks  # noqa: E402
from west_kit import UP, Y0, Frame, flat, lathe, sag, tube  # noqa: E402

COLL, PRE = "100_STATION_研究站", "RS"
C = (28.0, -73.5)
BEARINGS = (258.0, 18.0, 138.0)             # north, east, south-west: clear of B07 and of the north yard's freight
NAMES = ("N", "E", "S")


def frame(deg):
    a = math.radians(deg)
    return Frame(C, (math.cos(a), math.sin(a)))


ARMS = [frame(b) for b in BEARINGS]
SECT = [frame(b + 60) for b in BEARINGS]    # sector k lies between arm k and arm k + 1
BASE, FLOOR, CEIL = 6.4, 7.0, 16.2          # the hall: underside, floor, ceiling
LOW, DECK, ACEIL, TOP = 10.3, 11.0, 14.9, 15.6   # an arm: underside, floor (the gallery's level), ceiling, roof
HW, IW = 5.0, 4.4                           # half width of an arm, outside and inside
AW, AE = 3.9, 20.2                          # the stair's bay in the neck under an arm: half width, far end
XR = 14.55                                  # where an arm leaves the hub
R0, R1, TIP = 10.9, 46.2, 52.0              # stair head, the rooms' far wall, the arm's end
WELL = (15.8, 1.7)                          # the stairwell in the arm floor: far end, half width
FOOT = 20.7                                 # stair foot
GATE = (20.8, 23.4, 25.0)                   # the porch: stair foot, posts from..to
PW = 4.4                                    # half width of a pier
BULK = 29.6                                 # the wall between an arm's two rooms
WINS = {1: (37.0, 41.4), -1: (20.0, 24.4)}  # one pane to a flank, by side
PANE = (12.15, 13.75)
G = TD.GLYPHS
G.setdefault("O", G["0"])
G.setdefault("N", [(0, 0, 1.3, 6), (2.7, 0, 4, 6), (1.3, 3.2, 2.0, 5.2), (2.0, 1.2, 2.7, 3.6)])
G.setdefault("A", [(0, 0, 1.3, 4.4), (2.7, 0, 4, 4.4), (0.5, 4.7, 3.5, 6), (1.6, 1.7, 2.4, 2.9)])


def log(*a):
    print("[station]", *a, flush=True)


# ------------------------------------------------------------------ paint
def paints(M):
    image = K._image("RW_panels", RW._panels())
    for key, hexc, rough, metal in (("blue", "#2a3fd6", 0.30, 0.10), ("deep", "#1b2a94", 0.34, 0.12), ("hull", "#272c34", 0.40, 0.25)):
        m = RCP._material(f"RS_{key}", hexc, metal, rough, image, kind="hero")
        m["lockdown_tint"] = [float(min(1.0, v * 1.10)) for v in RCP._lin(hexc)]
        M["s_" + key] = m
    soft = K._image("RS_cast", 1 - (1 - RW._panels()) * 0.34)   # indoors the same joints, only just visible
    for key, hexc, rough in (("white", "#eceef6", 0.55), ("floor", "#d8dae6", 0.42), ("pale", "#a9adc2", 0.5), ("indigo", "#4a4bc0", 0.42)):
        m = RCP._material(f"RS_{key}", hexc, 0.0, rough, soft, kind="hero")
        m["lockdown_tint"] = [float(min(1.0, v * 1.10)) for v in RCP._lin(hexc)]
        M["s_" + key] = m
    m = K.material("RS_端灯", "#36e07a", 0.4, 0.0, emit="#36ff86", strength=3.0)
    m["lockdown_recipe"] = "hero"
    M["s_green"] = m
    M["s_deck"] = M["w_night"]                                  # the dark floor inlays
    M["w_wine"], M["w_red"] = M["s_deep"], M["w_acid"]          # the hub's furniture in this building's colours


INDOORS = {"w_bone": "s_white", "w_grey": "s_pale", "w_slate": "s_floor", "w_dark": "s_indigo", "w_night": "s_white", "w_wine": "s_indigo",
           "w_acid": "s_indigo", "acid": "s_indigo", "w_red": "s_pale", "s_blue": "s_indigo", "s_deep": "s_indigo"}


class indoors:
    """While this lasts, the shared furniture is drawn in the station's own white and blue."""

    def __init__(self, M):
        self.M = M

    def __enter__(self):
        self.keep = dict(self.M)
        self.M.update({k: self.keep[v] for k, v in INDOORS.items()})

    def __exit__(self, *_):
        self.M.update({k: self.keep[k] for k in INDOORS})


# ------------------------------------------------------------------ plan helpers
def xz(F, *pts):
    return [tuple(F(x, 0, z)[[0, 2]]) for x, z in pts]


def slab(mesh, pts, y0, y1, top, under=None, side=None):
    """Prism over a plan polygon."""
    flat(mesh, pts, y1, top)
    flat(mesh, pts, y0, under or top, up=False)
    c = np.mean(np.array(pts), 0)
    for p, q in zip(pts, pts[1:] + pts[:1]):
        m = (np.array(p) + np.array(q)) / 2 - c
        LW.quad(mesh, [(p[0], y0, p[1]), (q[0], y0, q[1]), (q[0], y1, q[1]), (p[0], y1, p[1])], side or top, (m[0], 0, m[1]))


def run(p, q):
    """Frame along a stretch of wall p -> q, and which of its sides looks away from the axis."""
    F = Frame(p, (q[0] - p[0], q[1] - p[1]))
    out = np.array([(p[0] + q[0]) / 2 - C[0], 0, (p[1] + q[1]) / 2 - C[1]])
    return F, math.dist(p, q), 1 if F.z @ out > 0 else -1


def lying(F):
    return Ax(F(0, 0, 0), -UP, F.x, F.z)                        # x = -height, a = along the arm


def upright(F):
    return Ax(F(0, 0, 0), F.x, UP, F.z)


def beam(mesh, F, x0, x1, y0, y1, z0, z1, mat, r=0.3, b=0.1, **k):
    lying(F).prism(mesh, -y1, -y0, x0, x1, z0, z1, mat, r=r, b=b, **k)


def on_frame(F, fn, *a, **k):
    """The control hub's furniture (its functions draw in that building's frame) set down in frame F."""
    keep = CW.E, CW.V
    CW.E, CW.V = F, upright(F)
    try:
        return fn(*a, **k)
    finally:
        CW.E, CW.V = keep


def core_plan():
    """The hall: a middle hexagon between the stair heads, and the three sectors behind it."""
    hexa = [p for F in ARMS for p in xz(F, (R0, -IW), (R0, IW))]
    return hexa, [xz(ARMS[k], (R0, IW), (13.9, IW)) + xz(SECT[k], (12.9, -6), (12.9, 6)) + xz(ARMS[(k + 1) % 3], (13.9, -IW), (R0, -IW)) for k in range(3)]


def hub_plan(grow=0.0, x=13.6, half=6.2, r=14.7):
    """Outline of the drum: a broad face in every sector, running into the arms' flanks."""
    return [p for k in range(3) for p in xz(ARMS[k], (r + grow, HW + 0.02)) + xz(SECT[k], (x + grow, -half), (x + grow, half)) + xz(ARMS[(k + 1) % 3], (r + grow, -HW - 0.02))]


# ------------------------------------------------------------------ piers: what carries it, and the way in
def pier(Y, k):
    F, M = ARMS[k], Y.M
    ink, bone, blue, hull, night, acid = M["ink"], M["w_bone"], M["s_blue"], M["s_hull"], M["w_night"], M["w_acid"]
    for s in (1, -1):
        z0, z1 = sorted((s * WELL[1], s * PW))
        a, b = sorted((s * WELL[1], s * (PW + 0.5)))
        beam(Y.gear, F, 7.5, GATE[0], Y0 - 0.2, 1.45, a, b, night, 0.12, 0.08)
        beam(Y.skin, F, 9.0, GATE[0] - 0.05, 1.35, 5.5, z0, z1, blue, 0.22, 0.12, cuts=(("S" if s > 0 else "N", -3.3),))
        beam(Y.gear, F, 7.5, GATE[0], 5.35, BASE + 0.02, a, b, hull, 0.1, 0.06)
        Y.block(F, 7.5, GATE[0], Y0 - 0.2, BASE, z0, z1)
        # gate posts, with a pad under and a collar over them
        p0, p1 = sorted((s * 3.0, s * PW))
        beam(Y.gear, F, GATE[1] - 0.25, GATE[2] + 0.3, Y0 - 0.2, 1.1, min(p0, p1) - 0.3, max(p0, p1) + 0.3, night, 0.12, 0.08)
        beam(Y.skin, F, GATE[1], GATE[2], 1.0, 4.4, p0, p1, blue, 0.2, 0.08)
        Y.block(F, GATE[1], GATE[2], Y0 - 0.2, 4.4, p0, p1)
        # flanks: hatch, louvres, jacks standing in front of the wall
        side = "S" if s > 0 else "N"
        P = F.plane(Y.plate, side, s * PW)
        u = lambda x: s * x                                      # noqa: E731
        q0, q1 = sorted((u(9.6), u(13.2)))
        plate(Y.skin, P, q0, 1.9, q1, 5.0, hull, 0.1, 0.2)
        P.stripes(q0 + 0.3, 2.1, q1 - 0.3, 2.6, acid, 0.24, 0.52, 1.0, 0.114)
        P.code(f"{NAMES[k]}{1 if s > 0 else 2}", q0 + 0.4, 3.1, 1.3, bone, 0.114)
        q0, q1 = sorted((u(16.4), u(20.2)))
        louvre(Y, P, q0, 2.0, q1, 4.9, body="w_night", n=8)
        for x in (14.1, 15.5):
            c = F(x, 0, s * (PW + 0.42))
            lathe(Y.gear, c + UP * 0.3, c + UP * BASE, [(0, 0.5, None), (1.0, 0.5, None), (1.05, 0.40, M["w_grey"]), (3.2, 0.40, M["w_grey"]), (3.25, 0.24, M["w_pipe"]), (5.6, 0.24, M["w_pipe"]), (5.6, 0.46, None), (6.1, 0.46, None)], night, 14)
            Y.block(F, x - 0.42, x + 0.42, Y0 - 0.2, BASE, *sorted((s * PW, s * (PW + 0.85))))
        # the stair's cheeks: white, with a blue field that climbs along the flight
        a, b = R0, GATE[0]
        LW.quad(Y.inside, [F(a, Y0, s * WELL[1]), F(b, Y0, s * WELL[1]), F(b, BASE, s * WELL[1]), F(a, BASE, s * WELL[1])], M["s_white"], F.z * -s)
        Q = F.plane(Y.inside, "N" if s > 0 else "S", s * WELL[1])
        d = -s
        area(Q, [(d * b, Y0), (d * a, Y0), (d * a, BASE), (d * 13.2, BASE), (d * b, Y0 + 1.5)], M["s_indigo"], 0.014)
        c0, c1 = sorted((d * 18.6, d * 20.5))
        Q.stripes(c0, 5.55, c1, 5.85, M["s_indigo"], 0.2, 0.45, 1.0, 0.014)
        Q.code(f"{NAMES[k]}{k + 1}", c0 + 0.1, 4.0, 1.2, M["s_indigo"], 0.014)
    # head of the gate: beam over posts, saddle that takes the arm
    beam(Y.skin, F, GATE[0] - 0.4, GATE[2] + 0.12, 4.3, 5.6, -PW - 0.1, PW + 0.1, hull, 0.18, 0.1)
    for s in (1, -1):
        a, b = sorted((s * WELL[1], s * (PW + 0.75)))
        beam(Y.gear, F, 7.5, WELL[0] + 0.05, 5.6, BASE + 0.02, a, b, hull, 0.1, 0.06)
    beam(Y.gear, F, WELL[0], GATE[2] + 0.5, 5.6, BASE + 0.02, -PW - 0.75, PW + 0.75, hull, 0.12, 0.08)
    neck(Y, F, k)
    F.box(Y.solid, GATE[0] - 0.4, GATE[2], 4.3, BASE, -PW, PW, M["black"])
    P = F.plane(Y.plate, "E", GATE[2] + 0.12)
    P.stripes(-2.9, 4.5, -0.6, 5.35, acid, 0.34, 0.72, 1.0, 0.014)
    P.code(f"0{k + 1}", 0.2, 4.5, 0.85, bone, 0.014)
    P.code("N1", 2.2, 4.5, 0.85, bone, 0.014)
    # the stair; the pit below its first steps is the ground itself
    a = math.radians(BEARINGS[k])
    S = Frame(C, (math.sin(a), -math.cos(a)))                   # its z runs out along the arm
    with indoors(M):
        LW.flight(Y, S, -WELL[1] + 0.08, WELL[1] - 0.08, FOOT, Y0, R0, FLOOR)
    F.box(Y.inside, R0 - 0.3, R0 - 0.02, Y0, FLOOR - 0.06, -WELL[1], WELL[1], M["s_white"], faces=("px",))
    for s in (1, -1):
        rail = [F(FOOT - 0.4, Y0 + 1.25, s * 1.58), F(R0 + 0.3, FLOOR + 0.8, s * 1.58)]
        tube(Y.rail, rail, 0.035, M["s_indigo"], 6)
    # paint on the ground before the gate
    P = TD.Plane(Y.floor, F(0, Y0 + 0.022, 0), F.z, F.x * -1)
    P.stripes(-3.0, -GATE[2] - 1.6, 3.0, -GATE[2] - 0.9, acid, 0.35, 0.75, 1.0, 0.0)
    P.code(f"N1 0{k + 1}", -2.6, -GATE[2] - 4.0, 1.7, bone, 0.0)


def neck(Y, F, k):
    """From the pier's collar up to the arm's belly: a dark housing over the stair, and struts from the porch out to the arm."""
    M = Y.M
    bone, hull, night, acid, dark, blue = (M[n] for n in ("w_bone", "s_hull", "w_night", "w_acid", "w_dark", "s_blue"))
    x1 = GATE[0] - 0.05
    for s in (1, -1):
        side = "S" if s > 0 else "N"
        LW.panel(Y.skin, F, side, s * PW, 13.4, x1, BASE, LOW + 0.05, [], hull)
        P = F.plane(Y.plate, side, s * PW)
        T = lambda a, y0, b, y1, mat, d=0.12: plate(Y.skin, P, *sorted_box(s, a, y0, b, y1), mat, d, 0.18)   # noqa: E731
        T(14.9, 6.8, 17.4, 9.9, dark)
        checker(P, min(s * 15.3, s * 16.9), 8.3, 4, 3, 0.4, bone, 0.134)
        P.stripes(min(s * 15.2, s * 17.1), 7.1, max(s * 15.2, s * 17.1), 7.6, acid, 0.22, 0.46, 1.0, 0.134)
        louvre(Y, P, *sorted_box(s, 17.9, 7.0, 20.2, 9.7), body="w_night", n=7)
        a, b = sorted((s * 2.5, s * 3.7))
        strut(Y.skin, F, (23.6, BASE - 0.1), (30.6, LOW + 0.1), 0.95, a, b, blue)
        for x, y in ((24.4, BASE - 0.02), (29.7, LOW - 0.35)):   # shoes at both ends
            beam(Y.gear, F, x - 1.15, x + 1.15, y, y + 0.42, a - 0.2, b + 0.2, night, 0.1, 0.06)
    LW.panel(Y.skin, F, "E", x1, -PW, PW, BASE, LOW + 0.05, [], hull)
    P = F.plane(Y.plate, "E", x1)
    plate(Y.skin, P, -1.9, 7.0, 1.9, 9.8, dark, 0.14, 0.25)
    P.code(f"0{k + 1}", -1.15, 7.7, 1.5, bone, 0.154)
    P.stripes(-3.9, 7.1, -2.3, 7.6, acid, 0.22, 0.46, 1.0, 0.014)


def strut(mesh, F, p, q, t, z0, z1, mat):
    """Raking box from p to q (x, y), t thick, between z0 and z1."""
    p, q = np.array(p, float), np.array(q, float)
    d = (q - p) / np.linalg.norm(q - p)
    n = np.array([-d[1], d[0]]) * t / 2
    c = [p - n, q - n, q + n, p + n]
    for z, w in ((z0, -1), (z1, 1)):
        LW.quad(mesh, [F(x, y, z) for x, y in c], mat, F.z * w)
    for a, b, w in ((c[0], c[1], -1), (c[2], c[3], 1)):
        LW.quad(mesh, [F(*a, z0), F(*b, z0), F(*b, z1), F(*a, z1)], mat, (F.x * n[0] + UP * n[1]) * w)


def jack(Y, k):
    """Between two piers, under the hub: a squat levelling block on its own pads."""
    B, M = SECT[k], Y.M
    ink, bone, acid = M["ink"], M["w_bone"], M["w_acid"]
    for z in (-2.9, 2.9):
        beam(Y.gear, B, 6.5, 13.9, Y0 - 0.2, 1.3, z - 1.1, z + 1.1, M["w_night"], 0.2, 0.1)
    beam(Y.skin, B, 7.0, 13.2, 1.5, 4.1, -3.9, 3.9, M["s_blue"], 0.45, 0.16, cuts=(("N", 11.0),))
    beam(Y.gear, B, 6.5, 12.4, 3.95, 5.8, -3.2, 3.2, M["s_hull"], 0.2, 0.1)
    Y.block(B, 6.5, 13.4, Y0 - 0.2, 5.6, -3.9, 3.9)
    P = B.plane(Y.plate, "E", 13.2)
    louvre(Y, P, -3.3, 1.9, -0.3, 3.6, body="w_night", n=5)
    plate(Y.skin, P, 0.4, 1.9, 3.4, 3.6, M["s_hull"], 0.08, 0.15)
    P.stripes(0.6, 2.05, 3.2, 2.4, acid, 0.2, 0.42, 1.0, 0.094)
    P.code(f"J{k + 1}"[1:], 0.7, 2.6, 0.8, bone, 0.094)
    dots(P, 1.7, 2.75, 5, 3, 0.26, 0.07, bone, 0.094)
    for z in (-3.55, 3.55):
        c = B(12.9, 0, z)
        lathe(Y.gear, c + UP * 3.9, c + UP * 6.0, [(0, 0.42, None), (0.5, 0.42, None), (0.55, 0.26, M["w_pipe"]), (1.7, 0.26, M["w_pipe"]), (1.7, 0.5, None), (2.1, 0.5, None)], M["w_night"], 14)


# ------------------------------------------------------------------ hub, outside
def hub(Y):
    M = Y.M
    ink, bone, acid, hull, night = M["ink"], M["w_bone"], M["w_acid"], M["s_hull"], M["w_night"]
    plan = hub_plan()
    n = len(plan)
    centre = np.array(C)
    root = [tuple(p) for F in SECT for p in xz(F, (8.4, -5.0), (8.4, 5.0))]
    slab(Y.gear, root, Y0 - 0.2, BASE, night)                    # plinth the masts stand on
    slab(Y.solid, root, Y0 - 0.2, BASE - 0.1, M["black"])
    low = hub_plan(-0.9)
    slab(Y.gear, low, 5.55, BASE + 0.05, hull, night)
    # walls between the arms; the broad face of every sector carries the framed window
    for i in range(n):
        p, q = plan[i], plan[(i + 1) % n]
        if i % 4 == 3:
            A = ARMS[(i // 4 + 1) % 3]                          # an arm and its neck are attached here
            w, x = HW + 0.02, 14.7
            for a, b, lo, hi in ((-w, w, TOP - 0.6, 17.2), (-w, -PW, BASE - 0.6, LOW + 0.5), (PW, w, BASE - 0.6, LOW + 0.5)):
                LW.panel(Y.skin, A, "E", x, a, b, lo, hi, [], hull)
            continue
        F, L, s = run(p, q)
        face, broad = ("S" if s > 0 else "N"), i % 4 == 1
        holes = [(L / 2 - 3.2, L / 2 + 3.2, *v, 0.3) for v in ((8.1, 10.2), (11.7, 15.0))] if broad else []
        LW.panel(Y.skin, F, face, 0, 0, L, BASE - 0.6, 17.2, holes, hull)
        if not broad:
            P = F.plane(Y.plate, face, 0)
            c = LW.SIGN[face] * L / 2
            louvre(Y, P, c - 1.1, 12.2, c + 1.1, 15.6, body="w_night", n=9)
            plate(Y.skin, P, c - 1.1, 7.6, c + 1.1, 11.4, M["w_dark"], 0.1, 0.2)
            P.stripes(c - 0.8, 7.9, c + 0.8, 8.5, bone, 0.22, 0.46, 1.0, 0.114)
            ticks(P, c - 0.8, 9.0, 11.0, bone, 0.33, 0.4, 0.114)
            continue
        P = F.plane(Y.plate, face, 0)
        c = LW.SIGN[face] * L / 2
        # an acid hatch round the upper panes, thick and cut at the corners; the lower ones sit in a dark slot
        for v0, v1 in ((11.0, 11.55), (15.15, 15.75)):
            plate(Y.skin, P, c - 4.2, v0, c + 4.2, v1, acid, 0.36, 0.2, b=0.08)
        plate(Y.skin, P, c - 4.6, 10.34, c + 4.6, 10.94, night, 0.3, 0.12, b=0.06)
        plate(Y.skin, P, c - 4.6, 7.3, c + 4.6, 7.96, night, 0.42, 0.12, b=0.06)
        for e in (-1, 1):
            a, b = sorted((c + e * 3.36, c + e * 4.2))
            plate(Y.skin, P, a, 11.3, b, 15.4, acid, 0.36, 0.2, b=0.08)
            P.stripes(a + 0.14, 12.0, b - 0.14, 12.9, ink, 0.22, 0.46, 1.0, 0.374)
            P.rect(a + 0.2, 13.4, b - 0.2, 13.48, ink, 0.374)
            target(P, (a + b) / 2, 14.4, 0.26, ink, 0.374)
            a, b = sorted((c + e * 3.36, c + e * 4.6))
            plate(Y.skin, P, a, 7.8, b, 10.5, M["w_dark"], 0.3, 0.12, b=0.06)
            P.rect(a + 0.25, 9.9, b - 0.25, 10.1, M["screen"], 0.314)
            checker(P, a + 0.3, 8.3, 3, 4, 0.2, bone, 0.314)
            a, b = sorted((c + e * 4.75, c + e * 5.95))
            plate(Y.skin, P, a, 7.4, b, 12.6, M["w_dark"], 0.16, 0.2)
            plate(Y.skin, P, a, 12.8, b, 16.4, hull, 0.24, 0.3, b=0.1)
            target(P, (a + b) / 2, 15.5, 0.4, bone, 0.254)
            checker(P, a + 0.22, 13.1, 4, 7, 0.19, bone, 0.254)
            P.rect(a + 0.2, 7.8, b - 0.2, 8.3, bone, 0.174)
            dots(P, a + 0.3, 9.2, 3, 7, 0.36, 0.07, bone, 0.174)
        plate(Y.skin, P, c - 3.6, 16.0, c + 3.6, 16.9, M["w_dark"], 0.22, 0.25, b=0.1)
        ticks(P, c - 0.6, 16.2, 16.75, bone, 0.3, 0.4, 0.234)
        P.code(f"N1-0{k_of(i)}", c - 3.0, 10.44, 0.4, bone, 0.314)
        P.stripes(c + 0.9, 10.46, c + 3.1, 10.82, acid, 0.2, 0.44, 1.0, 0.314)
        for h in holes:
            frame_window(Y, F, face, 0, h, 0.7)
    # shoulders: two steps up to the mast collar
    slab(Y.gear, hub_plan(0.12, 13.6, 6.25, 14.6), 17.0, 17.35, night)
    body = [tuple(centre + (np.array(p) - centre) * 0.80) for p in plan]
    slab(Y.skin, body, 17.3, 19.0, hull)
    slab(Y.gear, [tuple(centre + (np.array(p) - centre) * 0.62) for p in plan], 18.9, 20.4, night, side=M["w_dark"])
    slab(Y.solid, plan, 16.7, 17.2, M["black"])
    for k in range(3):
        B = SECT[k]
        beam(Y.skin, B, 8.6, 11.4, 17.3, 18.8, -2.6, 2.6, M["w_dark"], 0.3, 0.12)
        P = B.plane(Y.plate, "E", 11.4)
        louvre(Y, P, -2.2, 17.55, 0.3, 18.6, body="w_night", n=4)
        P.rect(0.7, 17.6, 2.1, 18.5, acid, 0.03)
        P.code(f"0{k + 1}", 0.85, 17.75, 0.6, ink, 0.045)
        for z in (-4.6, 4.9):
            whip(Y, B(9.8, 17.3, z), 5.2 if z < 0 else 3.6)


def checker(P, s, v, nx, ny, q, mat, out=0.02):
    """Tracking mark: a chequered field."""
    for i in range(nx):
        for j in range(ny):
            if (i + j) % 2 == 0:
                P.rect(s + i * q, v + j * q, s + (i + 1) * q, v + (j + 1) * q, mat, out)


def glyph(P, s, v, n, q, mat, out=0.02, seed=0):
    """Made-up block sign, mirrored left to right: means nothing, reads as a unit's mark."""
    r = np.random.default_rng(seed)
    for j in range(n):
        for i in range((n + 1) // 2):
            if r.random() < 0.62:
                for x in {i, n - 1 - i}:
                    P.rect(s + x * q, v + j * q, s + (x + 0.9) * q, v + (j + 0.9) * q, mat, out)


def k_of(i):
    return i // 4 + 1


def frame_window(Y, F, face, at, h, deep):
    """Dark lining of an opening through a wall `deep` thick, a rim on its inner side, two panes in the middle."""
    LW.frame_hole(Y, F, face, at, h, 0.14, 0.1, -deep, "w_night", None)
    LW.frame_hole(Y, F, {"N": "S", "S": "N"}[face], at - deep * (1 if face == "S" else -1), h, 0.16, 0.07, -0.03, "w_night", None)
    a, b, lo, hi = h[:4]
    n = F.z if face == "S" else -F.z
    for d, s in ((0.3, 1), (0.33, -1)):
        o = -n * d + F.z * at
        LW.quad(Y.glass, [F(x, y, 0) + o for x, y in ((a, lo), (b, lo), (b, hi), (a, hi))], Y.M["clear"], n * s)
    m = max(1, int(round((b - a) / 2.1))) if b - a > 5 else 1
    for i in range(1, m):
        x = a + (b - a) * i / m
        Y.gear.box(F(x, (lo + hi) / 2, 0) - n * 0.3 + F.z * at, (0.1, hi - lo, 0.2), Y.M["w_night"], F.yaw)


def whip(Y, p, h, bars=2):
    """Thin aerial with cross bars."""
    M = Y.M["black"]
    tube(Y.cable, [p, p + UP * h], 0.045, M, 5)
    for i in range(bars):
        d = np.array([math.cos(i * 1.3 + p[0]), 0, math.sin(i * 1.3 + p[0])]) * (0.8 - 0.2 * i)
        q = p + UP * h * (0.75 - 0.22 * i)
        tube(Y.cable, [q - d, q + d], 0.03, M, 4)


# ------------------------------------------------------------------ masts
def masts(Y):
    M = Y.M
    V = upright(ARMS[0])                                        # broad faces look along the east-west run
    ink, bone, night = M["ink"], M["w_bone"], M["w_night"]
    V.prism(Y.gear, -4.6, 4.6, 20.0, 22.4, -5.6, 5.6, M["s_hull"], 0.9, 0.2)
    V.prism(Y.gear, -3.4, 3.4, 22.2, 24.0, -5.0, 5.0, night, 0.7, 0.2)
    slabs = ((-2.3, 2.3, -4.4, -2.5, 94.0, "s_blue"), (-2.3, 2.3, 2.5, 4.4, 84.0, "s_blue"), (-1.0, 1.0, -0.75, 0.75, 97.0, "w_night"))
    for i, (x0, x1, z0, z1, tip, key) in enumerate(slabs):
        ys = [23.6, 40.0, 54.0, 68.0, 80.0, tip] if tip > 82 else [23.6, tip]
        for y0, y1 in zip(ys, ys[1:]):
            V.prism(Y.skin, x0, x1, y0 + 0.04, y1 - 0.04, z0, z1, M[key], 0.18, 0.08)
        V.prism(Y.gear, x0 + 0.1, x1 - 0.1, 23.0, tip - 0.4, z0 + 0.1, z1 - 0.1, night, 0.1, 0.02)
        V.prism(Y.gear, x0 - 0.25, x1 + 0.25, tip - 0.5, tip + 0.5, z0 - 0.25, z1 + 0.25, night, 0.2, 0.1)
        for y in np.arange(29.0, tip - 2, 3.1):                 # pin lights up two edges
            for x, z in ((x0 + 0.12, z0), (x1 - 0.12, z1)):
                s = -1 if z == z0 else 1
                ARMS[0].box(Y.light, x - 0.06, x + 0.06, y, y + 0.16, *sorted((z, z + s * 0.04)), M["lamp"])
        whip(Y, V(0, tip + 0.4, (z0 + z1) / 2), 6.0 if i == 2 else 3.4, 3)
        if key == "s_blue":
            for side, at in (("N", z0), ("S", z1)):
                P = V.plane(Y.plate, side, at)
                P.code("OSRC"[:2], -1.6, 44.0, 1.9, bone, 0.02)
                P.code("OSRC"[2:], -1.6, 41.4, 1.9, bone, 0.02)
                P.code("N1", -1.3, 71.0, 1.5, bone, 0.02)
                for y in (29.0, 46.8, 58.0, 78.0):
                    P.rect(-1.9, y - 0.1, -0.1, y + 2.4, ink, 0.012)
                    checker(P, -1.8, y, 4, 6, 0.4, bone, 0.02)
                for y in (33.0, 49.0, 62.0, 75.0):
                    target(P, 1.2, y, 0.4, bone)
                    dots(P, -1.6, y - 0.6, 3, 4, 0.36, 0.06, ink)
                ticks(P, -2.0, 55.0, 60.0, bone, 0.4, 0.4)
    for y in (39.7, 53.7, 67.7):                                # ties between the three
        V.prism(Y.gear, -1.5, 1.5, y, y + 0.6, -4.7, 4.7, night, 0.2, 0.08)
    for x0, x1, y, h, z0, z1 in ((-3.6, 2.8, 25.2, 0.7, -5.0, -1.6), (-2.8, 4.2, 30.4, 0.5, 1.8, 5.2), (-4.4, 2.6, 32.6, 0.4, 2.0, 4.9), (-2.7, 3.4, 35.0, 0.6, -4.9, -2.0)):
        V.prism(Y.gear, x0, x1, y, y + h, z0, z1, M["s_hull"], 0.2, 0.1)   # clamps standing out from the roots
    for k, F in enumerate(ARMS):                                # guys: thin black lines, as every mast has
        for r, z, h in ((47.5, 3.7, 64.0), (47.5, -3.7, 64.0), (30.0, 0.0, 47.0)):
            a, b = F(1.6, h, z * 0.3), F(r, TOP + 0.35, z)
            tube(Y.cable, sag(a, b, 1.6, 10), 0.05, M["black"], 5)
            F.box(Y.gear, r - 0.35, r + 0.35, TOP - 0.02, TOP + 0.42, z - 0.35, z + 0.35, night)


# ------------------------------------------------------------------ arms, outside
def arm(Y, k):
    F, M = ARMS[k], Y.M
    blue, hull = M["s_blue"], M["s_hull"]
    c = 0.4                                                     # chamfer
    x0, x1 = XR, TIP - 1.4
    for s in (1, -1):
        face = "S" if s > 0 else "N"
        LW.panel(Y.skin, F, face, s * HW, x0, x1, LOW + c, TOP - c, arm_windows(s), blue, extra=())
        for (y, z), (y2, z2) in (((TOP - c, HW), (TOP, HW - c)), ((LOW, HW - c), (LOW + c, HW))):
            LW.quad(Y.skin, [F(x0, y, s * z), F(x1, y, s * z), F(x1, y2, s * z2), F(x0, y2, s * z2)], blue if y > 12 else hull, F.z * s + UP * (1 if y > 12 else -1))
        for h in arm_windows(s):
            frame_window(Y, F, face, s * HW, h, HW - IW)
    out = xz(F, (x0, -HW + c), (x1, -HW + c), (x1, HW - c), (x0, HW - c))
    flat(Y.skin, out, TOP, blue)
    flat(Y.skin, out, LOW, hull, up=False)
    flanks(Y, k)
    belly(Y, F)
    roof(Y, F, k)
    tip(Y, F, k)


def arm_windows(s):
    return [(*WINS[s], *PANE, 0.3)]


def flanks(Y, k):
    """Long quiet sides: one dashed line end to end, the name, few plates."""
    F, M = ARMS[k], Y.M
    ink, bone, deep, hull, night, acid, blue = (M[n] for n in ("ink", "w_bone", "s_deep", "s_hull", "w_night", "w_acid", "s_blue"))
    for s in (1, -1):
        face = "S" if s > 0 else "N"
        P = F.plane(Y.plate, face, s * HW)

        def R(a, y0, b, y1, mat, out=0.02):
            p, _, q, _ = sorted_box(s, a, 0, b, 0)
            P.rect(p, y0, q, y1, mat, out)

        def T(a, y0, b, y1, mat, depth=0.08, r=0.2):
            plate(Y.skin, P, *sorted_box(s, a, y0, b, y1), mat, depth, r)
        for x in (18.6, 26.6, 35.2, 43.6):                      # joints between the sections
            R(x - 0.03, LOW + 0.4, x + 0.03, TOP - 0.4, night)
        y = 14.55
        R(18.8, y + 0.2, 50.3, y + 0.235, bone)
        for x in np.arange(18.9, 50.2, 0.62):
            R(x, y - 0.05, x + 0.34, y + 0.08, bone)
        a, b = WINS[s]                                          # dark surround of the one pane
        lo, hi = PANE
        for y0, y1 in ((lo - 0.5, lo - 0.14), (hi + 0.14, hi + 0.42)):
            T(a - 0.45, y0, b + 0.45, y1, night, 0.09, 0.1)
        for e in (a - 0.45, b + 0.13):
            T(e, lo - 0.12, e + 0.32, hi + 0.12, night, 0.09, 0.08)
        # acid panel where the arm leaves the hub
        T(15.0, 11.2, 18.0, 14.7, acid, 0.16, 0.25)
        a = min(s * 15.3, s * 17.7)
        checker(P, a, 11.55, 4, 7, 0.24, ink, 0.174)
        P.stripes(a + 1.25, 11.55, a + 2.4, 12.0, ink, 0.18, 0.4, 1.0, 0.174)
        P.code(f"{k + 1}", a + 1.5, 12.5, 1.1, ink, 0.174)
        P.rect(a, 14.2, a + 2.4, 14.28, ink, 0.174)
        # name and number
        P.code("OSRC", min(s * 27.4, s * 34.0), 11.55, 2.1, bone, 0.02)
        far = s < 0                                             # what sits in the section without a pane
        x = 37.2 if far else 20.2
        glyph(P, min(s * x, s * (x + 2.1)), 11.75, 5, 0.42, bone, 0.02, 7 * k + s + 2)
        a = min(s * (x + 2.7), s * (x + 5.6))
        P.code(f"N1 0{k + 1}", a, 12.95, 0.75, bone, 0.02)
        P.stripes(a, 12.4, a + 3.0, 12.65, bone, 0.14, 0.32, 1.0, 0.02)
        ticks(P, a, 11.75, 12.2, bone, 0.33, 0.36)
        # black corner of the instrument head
        T(44.2, 10.85, 50.3, 12.7, night, 0.12, 0.2)
        a = min(s * 44.7, s * 49.8)
        P.code("ARC", a, 11.85, 0.55, bone, 0.134)
        P.code(f"0{k + 1}", a + 2.6, 11.85, 0.55, acid, 0.134)
        for i in range(3):
            P.rect(a, 11.12 + i * 0.18, a + (4.8, 3.6, 5.0)[i], 11.19 + i * 0.18, bone, 0.134)
        for i, x in enumerate((44.4, 47.2)):
            T(x, 13.2, x + 2.3, 14.15, night, 0.09, 0.12)
            cross(P, s * (x + 0.55), 13.68, 0.26, bone, 0.08, 0.104)
            dots(P, s * (x + 1.1) - (0 if s > 0 else 0.9), 13.42, 4, 3, 0.24, 0.05, acid if i else bone, 0.104)


def sorted_box(s, a, y0, b, y1):
    p, q = sorted((s * a, s * b))
    return p, y0, q, y1


def belly(Y, F):
    """Underside: trays with a chequer field, pipes along the edges. Seen by everyone who walks below."""
    M = Y.M
    bone, night, acid = M["w_bone"], M["w_night"], M["w_acid"]
    P = F.floor(Y.plate, LOW, down=True)
    for a, b in ((31.8, 40.4), (41.0, 49.8)):
        plate(Y.gear, P, a, -3.5, b, 3.5, night, 0.16, 0.3, b=0.06)
        r = np.random.default_rng(int(a * 10))
        for i in range(int((b - a - 1.2) / 0.62)):
            for j in range(4):
                if r.random() < 0.5:
                    s, v = a + 0.6 + i * 0.62, -1.24 + j * 0.62
                    P.rect(s, v, s + (0.5 if (i + j) % 2 else 0.3), v + 0.3, bone if r.random() < 0.8 else acid, 0.175)
        for v in (-3.1, 2.8):
            P.stripes(a + 0.4, v, b - 0.4, v + 0.3, acid, 0.22, 0.6, 1.0, 0.175)
    for z in (-4.25, 4.2):
        tube(Y.pipe, [F(GATE[0], LOW - 0.26, z), F(49.0, LOW - 0.26, z)], 0.13, M["w_grey" if z > 0 else "w_dark"], 8)
        for x in np.arange(22.5, 49.0, 5.2):
            F.box(Y.gear, x - 0.12, x + 0.12, LOW - 0.43, LOW, z - 0.2, z + 0.2, M["black"])


def roof(Y, F, k):
    M = Y.M
    bone, night, hull, acid, deep = M["w_bone"], M["w_night"], M["s_hull"], M["w_acid"], M["s_deep"]
    P = F.floor(Y.plate, TOP)
    plate(Y.skin, P, 18.0, -3.6, 26.0, 0.4, deep, 0.1, 0.3)
    plate(Y.skin, P, 28.0, -0.6, 37.0, 3.6, deep, 0.1, 0.3)
    P.code("N1", 28.9, 0.4, 2.2, bone, 0.114)
    P.stripes(32.6, 0.4, 36.2, 2.6, bone, 0.5, 1.1, 1.0, 0.114)
    P.stripes(40.0, -4.2, 50.0, -3.8, acid, 0.35, 0.8, 1.0, 0.02)
    for x, z, w, d, h, key in ((20.0, 2.6, 2.6, 1.6, 0.9, hull), (31.0, 2.4, 3.4, 1.4, 0.7, night), (41.4, -2.0, 2.2, 3.0, 1.1, hull), (45.8, 2.6, 1.8, 1.8, 0.8, night)):
        beam(Y.gear, F, x - w / 2, x + w / 2, TOP - 0.05, TOP + h, z - d / 2, z + d / 2, key, 0.18, 0.1)
    for x, z, h in ((24.0, 4.1, 3.6), (35.0, -4.0, 4.6), (43.0, 4.0, 3.0), (49.0, 0.0, 5.2)):
        whip(Y, F(x, TOP, z), h)
    for a, b in ((15.4, 27.0), (28.4, 44.0)):                   # a cable tray along one edge
        F.box(Y.gear, a, b, TOP - 0.02, TOP + 0.16, -4.4, -4.0, M["black"])
    for z in (-4.4, 4.4):
        for x in (30.0, 49.6):
            F.box(Y.light, x - 0.12, x + 0.12, TOP + 0.02, TOP + 0.2, z - 0.12, z + 0.12, M["redlamp"])


def tip(Y, F, k):
    """The instrument head: a thick rim round a field of dark cushioned sensors."""
    M = Y.M
    bone, night, hull, blue, acid = M["w_bone"], M["w_night"], M["s_hull"], M["s_blue"], M["w_acid"]
    a, b, w = TIP - 1.5, TIP, HW + 0.1
    for y0, y1, mat in ((TOP - 0.7, TOP + 0.1, blue), (LOW - 0.1, LOW + 0.55, hull)):
        beam(Y.skin, F, a, b, y0, y1, -w, w, mat, 0.22, 0.1)
    for z0, z1 in ((-w, -HW + 0.75), (HW - 0.75, w)):
        beam(Y.skin, F, a, b, LOW + 0.35, TOP - 0.45, z0, z1, blue, 0.22, 0.1)
    x = TIP - 1.1
    LW.quad(Y.gear, [F(x, y, z) for y, z in ((LOW, -HW), (LOW, HW), (TOP, HW), (TOP, -HW))], night, F.x)
    P = F.plane(Y.plate, "E", x)
    r = np.random.default_rng(40 + k)
    lo, hi, w = LOW + 0.65, TOP - 0.8, HW - 0.85
    rows, cols = 3, 6
    for i in range(rows):
        for j in range(cols):
            s0, s1 = -w + 2 * w * j / cols, -w + 2 * w * (j + 1) / cols
            v0, v1 = lo + (hi - lo) * i / rows, lo + (hi - lo) * (i + 1) / rows
            d = 0.45 + 0.7 * r.random()
            plate(Y.gear, P, s0 + 0.05, v0 + 0.05, s1 - 0.05, v1 - 0.05, night if r.random() < 0.6 else hull, d, 0.38, b=0.18)
            e = r.random()
            if e < 0.18:
                target(P, (s0 + s1) / 2, (v0 + v1) / 2, 0.32, bone, d + 0.014)
            elif e < 0.34:
                P.rect(s0 + 0.35, v0 + 0.5, s0 + 0.9, v0 + 0.57, bone, d + 0.014)
                P.rect(s0 + 0.35, v0 + 0.68, s0 + 0.7, v0 + 0.75, bone, d + 0.014)
            elif e < 0.42:
                P.stripes(s0 + 0.3, v0 + 0.4, s1 - 0.3, v0 + 0.65, acid, 0.13, 0.3, 1.0, d + 0.014)
    for y in (LOW + 0.9, TOP - 1.0):                            # green position lamps on the rim
        for z in (-HW + 0.32, HW - 0.32):
            F.box(Y.light, TIP + 0.01, TIP + 0.08, y - 0.11, y + 0.11, z - 0.11, z + 0.11, M["s_green"])
    P = F.plane(Y.plate, "E", TIP)
    P.code(f"N1 0{k + 1}", -4.2, TOP - 0.52, 0.38, bone, 0.02)
    P.stripes(1.2, TOP - 0.5, 4.0, TOP - 0.18, bone, 0.16, 0.36, 1.0, 0.02)


# ------------------------------------------------------------------ inside
def area(P, pts, mat, out=0.02):
    """Any convex outline on a wall plane, in either winding."""
    a = sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]))
    P.poly(pts if a > 0 else pts[::-1], mat, out)


def modules(Y, P, s0, s1, rows, seed=0):
    """Rows of white equipment boxes screwed to a wall: slots, small squares, now and then a pair instead of one."""
    M, r = Y.M, np.random.default_rng(seed)
    ink = M["ink"]
    for v, h in rows:
        n = 1 if r.random() < 0.6 else (2 if s1 - s0 < 1.3 else 3)
        w = (s1 - s0) / n
        for i in range(n):
            a, b, d = s0 + w * i + 0.02, s0 + w * (i + 1) - 0.02, 0.16 + 0.08 * r.random()
            plate(Y.inside, P, a, v, b, v + h, M["s_white"], d, 0.05, b=0.025)
            o = d + 0.006
            if n == 1 and r.random() < 0.6:
                c = a + (b - a) * 0.55
                P.rect(c, v + 0.02, c + 0.09, v + h - 0.02, ink, o)
            P.rect(a + 0.08, v + 0.07, a + 0.3, v + 0.11, ink, o)
            for t in range(2):
                P.rect(b - 0.18 - t * 0.2, v + h - 0.16, b - 0.11 - t * 0.2, v + h - 0.09, M["s_indigo"] if t else ink, o)


def spline(pts, n=9):
    """Catmull-Rom through plan points."""
    p = np.array([pts[0], *pts, pts[-1]], float)
    out = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for t in np.arange(n) / n:
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(out + [p[-1]])


def ribbon(Y, F, pts, y, w=0.52, wall=None, mat="s_indigo", t=0.035):
    """Flat supply band lying on the floor through plan points; `wall` = height at which it comes down a wall first.
    It is as thick as a mat, so it is only seen, never stepped over."""
    M, q = Y.M, spline(pts)
    P = [F(x, y + t, z) for x, z in q]
    N = [UP] * len(P)
    if wall is not None:                                        # the first two points give the way out of the wall
        d = P[1] - P[0]
        d = d / np.linalg.norm(d)
        k, r = P[0], 0.5
        bend = [(k + d * r * (1 - math.sin(a)) + UP * r * (1 - math.cos(a)), UP * math.cos(a) + d * math.sin(a)) for a in np.linspace(math.pi / 2, 0, 7)]
        P = [k + UP * (wall - y), *(b[0] for b in bend), *[p for p in P if (p - k) @ d > r + 0.05 or np.linalg.norm(p - k) > 1.5]]
        N = [d, *(b[1] for b in bend)] + [UP] * (len(P) - 8)
    P, N = np.array(P), np.array(N)
    T = np.gradient(P, axis=0)
    S = np.cross(N, T)
    S /= np.linalg.norm(S, axis=1)[:, None]
    a, b = P - S * w / 2, P + S * w / 2
    a2, b2 = a - S * 0.03 - N * t, b + S * 0.03 - N * t
    m = M[mat]
    for i in range(len(P) - 1):
        LW.quad(Y.inside, [a[i], a[i + 1], b[i + 1], b[i]], m, N[i])
        LW.quad(Y.inside, [a[i], a[i + 1], a2[i + 1], a2[i]], m, -S[i])
        LW.quad(Y.inside, [b[i], b[i + 1], b2[i + 1], b2[i]], m, S[i])
    for i in range(12, len(P) - 3, 17):                         # small white print across it
        u = T[i] / np.linalg.norm(T[i])
        for e in (-0.12, 0.0, 0.12):
            c = P[i] + S[i] * e + N[i] * 0.006
            LW.quad(Y.inside, [c - S[i] * 0.03 - u * 0.09, c + S[i] * 0.03 - u * 0.09, c + S[i] * 0.03 + u * 0.09, c - S[i] * 0.03 + u * 0.09], M["s_white"], N[i])


def rising(P, s, v, n, w, mat, out=0.02):
    """Column of arrow heads pointing up."""
    for i in range(n):
        y = v + i * w * 0.62
        for e in (-1, 1):
            area(P, [(s, y + w * 0.5), (s, y + w * 0.78), (s + e * w / 2, y + w * 0.28), (s + e * w / 2, y)], mat, out)


def lockers(Y, P, s0, n, v0, v1, w=0.62):
    """Tall blue doors set side by side."""
    for i in range(n):
        a = s0 + i * w
        plate(Y.inside, P, a + 0.015, v0, a + w - 0.015, v1, Y.M["s_indigo"], 0.09, 0.05, b=0.025)
        P.rect(a + w - 0.13, (v0 + v1) / 2 - 0.16, a + w - 0.09, (v0 + v1) / 2 + 0.16, Y.M["s_white"], 0.097)
        P.rect(a + 0.12, v1 - 0.3, a + 0.34, v1 - 0.26, Y.M["s_white"], 0.097)


def gauge(Y, P, c, v0, v1, w):
    """The framed board at an arm's far end: grey plates, a hatched head, the name over a dark slot."""
    M = Y.M
    ink, blue, pale, white = M["ink"], M["s_indigo"], M["s_pale"], M["s_white"]
    plate(Y.inside, P, c - w / 2, v0, c + w / 2, v1, pale, 0.05, 0.12)
    for a, b, lo, hi in ((c - w / 2, c + w / 2, v1 - 0.12, v1 + 0.02), (c - w / 2, c + w / 2, v0 - 0.02, v0 + 0.12)):
        plate(Y.inside, P, a, lo, b, hi, white, 0.14, 0.04, b=0.02)
    P.stripes(c - w * 0.34, v1 - 0.42, c + w * 0.34, v1 - 0.2, blue, 0.13, 0.3, 1.0, 0.056)
    P.code("OSRC", c - 0.95, v0 + (v1 - v0) * 0.52, 0.58, blue, 0.056)
    plate(Y.inside, P, c - 0.95, v0 + 0.42, c + 0.95, v0 + 0.98, ink, 0.09, 0.05, b=0.02)
    for e in (-1, 1):
        dots(P, c + e * w * 0.38 - 0.1, v0 + 0.4, 2, 9, 0.17, 0.035, ink, 0.056)
        P.rect(c + e * w * 0.27 - 0.1, v0 + 0.55, c + e * w * 0.27 + 0.1, v0 + 0.62, blue, 0.056)
        cross(P, c + e * w * 0.27, v0 + 1.35, 0.12, blue, 0.05, 0.056)


def shell(Y):
    """Floors, walls and ceilings of the hall and the arms, and the hidden boxes that go with them."""
    M = Y.M
    bone, grey, slate, dark, night = M["w_bone"], M["w_grey"], M["w_slate"], M["w_dark"], M["w_night"]
    hexa, sect = core_plan()
    for p in [hexa, *sect]:
        flat(Y.deck, p, FLOOR, slate)
        flat(Y.inside, p, CEIL, grey, up=False)
        slab(Y.walk, p, BASE, FLOOR, M["black"])
        slab(Y.walk, p, CEIL, CEIL + 0.5, M["black"])
    j0, a1 = 13.9, R1                                           # where the hall ends and an arm begins
    for k, F in enumerate(ARMS):
        x, h = WELL
        rect = lambda a, b, c, d: xz(F, (a, c), (b, c), (b, d), (a, d))                      # noqa: E731, B023
        # the stair's bay: hall floor round the well, then on into the neck
        for box in ((R0, j0, -IW, -h), (R0, j0, h, IW), (j0, x, -AW, -h), (j0, x, h, AW), (x, AE, -AW, AW)):
            flat(Y.deck, rect(*box), FLOOR, slate)
            Y.deck_box(F, *box, FLOOR, FLOOR - BASE)
        for s in (1, -1):                                       # lining of the well
            LW.quad(Y.inside, [F(R0, BASE, s * h), F(x, BASE, s * h), F(x, FLOOR, s * h), F(R0, FLOOR, s * h)], dark, F.z * -s)
        LW.quad(Y.inside, [F(x, BASE, -h), F(x, BASE, h), F(x, FLOOR, h), F(x, FLOOR, -h)], dark, -F.x)
        Y.railing([F(R0 + 0.35, FLOOR, h + 0.09), F(x + 0.09, FLOOR, h + 0.09), F(x + 0.09, FLOOR, -h - 0.09), F(R0 + 0.35, FLOOR, -h - 0.09)], paint="w_acid")
        flat(Y.inside, rect(j0, AE, -AW, AW), LOW - 0.1, grey, up=False)
        F.box(Y.inside, AE, AE + 0.05, FLOOR, LOW, -AW, AW, bone, faces=("nx",))
        P = F.plane(Y.inside, "W", AE)
        P.rect(-AW, FLOOR, AW, 8.5, M["s_blue"], 0.03)
        P.code(f"{k + 1}", -0.7, 8.75, 1.2, M["s_blue"], 0.02)
        lockers(Y, P, -3.6, 4, 7.1, 9.6)
        modules(Y, P, 1.2, 2.6, ((8.8, 0.4), (9.25, 0.4)), 60 + k)
        Y.block(F, AE, AE + 0.4, BASE, LOW, -PW, PW)
        LW.quad(Y.inside, [F(j0, LOW - 0.1, -IW), F(j0, LOW - 0.1, IW), F(j0, DECK - 0.3, IW), F(j0, DECK - 0.3, -IW)], night, -F.x)
        for s in (1, -1):
            face = "N" if s > 0 else "S"
            LW.panel(Y.inside, F, face, s * AW, j0, AE, FLOOR, LOW, [], bone)
            P = F.plane(Y.inside, face, s * AW)
            d = LW.SIGN[face]
            area(P, [(d * j0, FLOOR), (d * AE, FLOOR), (d * AE, 8.5), (d * 17.2, 8.5), (d * 16.2, LOW - 0.1), (d * j0, LOW - 0.1)], M["s_blue"], 0.03)
            P.code(f"N1 0{k + 1}", min(d * 17.6, d * 20.0), 9.0, 0.5, M["s_blue"], 0.02)
            rising(P, d * 19.4, 7.4, 3, 0.36, bone, 0.045)
            LW.quad(Y.inside, [F(j0, FLOOR, s * AW), F(j0, FLOOR, s * IW), F(j0, LOW, s * IW), F(j0, LOW, s * AW)], bone, -F.x)
            Y.block(F, j0, AE, BASE, LOW, *sorted((s * AW, s * PW)))
        # the arm: one long room on the gallery's level
        deck_face(Y, F, R0, a1, -IW, IW)
        flat(Y.inside, rect(R0, j0, -IW, IW), CEIL, grey, up=False)
        flat(Y.inside, rect(j0, a1, -IW, IW), ACEIL, grey, up=False)
        Y.deck_box(F, R0, j0, -IW, IW, CEIL + 0.5, 0.5)
        Y.deck_box(F, j0, a1, -IW, IW, ACEIL + 0.5, 0.5)
        LW.quad(Y.inside, [F(j0, ACEIL, -IW), F(j0, ACEIL, IW), F(j0, CEIL, IW), F(j0, CEIL, -IW)], night, -F.x)
        for s in (1, -1):
            face = "N" if s > 0 else "S"
            LW.panel(Y.inside, F, face, s * IW, j0, a1, DECK, ACEIL, arm_windows(s), bone)
            P = F.plane(Y.inside, face, s * IW)
            d, blue = LW.SIGN[face], M["s_blue"]
            LW.panel(Y.inside, F, face, s * (IW - 0.02), j0, a1, DECK, 12.0, [], blue)
            for a, b, e in (((j0, 19.2, 1.1), (43.0, a1, -1.1)) if s > 0 else ((26.0, 34.6, 1.1), (j0, 17.0, 1.1))):      # full-height fields
                q = [(d * (a - (e if a > j0 else 0)), 12.0), (d * (b + (e if b < a1 else 0)), 12.0), (d * b, ACEIL), (d * a, ACEIL)]
                area(P, q, blue, 0.02)
            if s > 0:
                P.code("OSRC", min(d * 21.4, d * 28.0), 12.5, 2.0, blue, 0.016)
            a, b = sorted((d * (30.5 if s > 0 else 36.0), d * (36.0 if s > 0 else 45.5)))
            CW.print_(Y, P, a, 12.2, b, 14.6, 5 * k + s + 3)
            x = 42.2 if s > 0 else 25.4
            P.rect(d * x - 0.2, 13.9, d * x + 0.2, 14.3, blue, 0.024)
            cross(P, d * x, 14.1, 0.13, bone, 0.05, 0.03)
            Y.block(F, j0, a1, DECK - 0.7, ACEIL, *sorted((s * IW, s * (IW + 0.3))))
            for x in np.arange(15.6, a1, 3.95):                 # ribs
                if not WINS[s][0] - 0.4 < x < WINS[s][1] + 0.4 and not (s > 0 and 20 < x < 28.5):
                    F.box(Y.inside, x - 0.14, x + 0.14, DECK, ACEIL, *sorted((s * IW, s * (IW - 0.2))), bone)
        F.box(Y.inside, a1, a1 + 0.05, DECK, ACEIL, -IW, IW, bone, faces=("nx",))
        Y.block(F, a1, a1 + 0.3, DECK - 0.7, ACEIL, -IW, IW)
        P = F.plane(Y.inside, "W", a1)
        P.rect(-IW, DECK, IW, 11.7, M["s_blue"], 0.02)
        gauge(Y, P, 0, 11.9, 14.4, 5.6)
        for e in (-3.6, 3.6):
            rising(P, e, 12.0, 4, 0.42, M["s_blue"], 0.02)
        ribbon(Y, F, [(14.4, 3.1), (17, 2.3), (20, 2.9), (23, 2.2), (26, 3.0), (28.6, 2.5), (31.2, 2.5), (33.8, 0.2), (36.5, -2.1), (39.5, 0.2), (42.6, 2.4), (45.9, 0.7)], DECK)
        ribbon(Y, F, [(14.4, -2.4), (17, -3.0), (20.5, -2.1), (24, -2.9), (28.6, -2.5), (31.2, -2.5), (34.0, -2.7), (36.4, 0.7), (39.4, -2.7), (43, -1.4), (45.9, -0.4)], DECK, 0.42)
        for x in np.arange(15.6, a1 - 1, 3.95):                 # ceiling beams stand on the ribs
            F.box(Y.inside, x - 0.16, x + 0.16, ACEIL - 0.32, ACEIL, -IW, IW, bone, faces=("bottom", "px", "nx"))
    # the hall's walls
    for k in range(3):
        p = sect[k][1:5]
        for i, (a, b) in enumerate(zip(p, p[1:])):
            S, L, s = run(a, b)
            face = "N" if s > 0 else "S"
            holes = [(L / 2 - 3.2, L / 2 + 3.2, *v, 0.3) for v in ((8.1, 10.2), (11.7, 15.0))] if i == 1 else []
            LW.panel(Y.inside, S, face, 0, 0, L, FLOOR, CEIL, holes, bone)
            P, d, blue = S.plane(Y.inside, face, 0), LW.SIGN[face], M["s_blue"]
            if i != 1:                                          # narrow walls: blue to half their height, lockers and boxes
                for v0, v1 in ((FLOOR, DECK - 0.3), (DECK, 13.6)):
                    P.rect(min(0, d * L), v0, max(0, d * L), v1, blue, 0.02)
                c = d * L / 2
                lockers(Y, P, c - 0.93, 3, 7.1, 9.7)
                modules(Y, P, c - 0.8, c + 0.8, ((11.9, 0.42), (12.4, 0.42), (12.9, 0.42), (14.2, 0.36), (14.62, 0.36)), 70 + 3 * k + i)
                continue
            c = d * L / 2
            P.rect(c - L / 2, FLOOR, c + L / 2, 7.75, blue, 0.02)
            P.rect(c - L / 2, DECK, c + L / 2, 11.35, blue, 0.02)
            e = 1 if k % 2 else -1                              # one side of the windows blue, the other white
            area(P, [(c + e * L / 2, 7.75), (c + e * 3.5, 7.75), (c + e * 3.9, DECK - 0.3), (c + e * L / 2, DECK - 0.3)], blue, 0.02)
            area(P, [(c + e * L / 2, 11.35), (c + e * 3.5, 11.35), (c + e * 4.6, CEIL), (c + e * L / 2, CEIL)], blue, 0.02)
            P.code(f"{k + 1}", c - e * 4.7 - 0.8, 12.6, 2.4, blue, 0.02)
            P.stripes(c - e * 4.7 - 0.8, 12.0, c - e * 4.7 + 0.8, 12.3, blue, 0.15, 0.34, 1.0, 0.02)
            rising(P, c - e * 4.7, 8.2, 4, 0.5, blue, 0.02)
            Y.block(S, 0, L, BASE, CEIL, *sorted((0, s * 0.3)))


def deck_face(Y, F, x0, x1, z0, z1, edge=()):
    """Upper floor: slab, soffit and an acid line on its open edges."""
    M = Y.M
    F.box(Y.inside, x0, x1, DECK - 0.3, DECK, z0, z1, M["w_dark"], mats={"top": M["w_slate"], "bottom": M["w_grey"]})
    for e in edge:
        F.box(Y.inside, *{"n": (x0, x1), "s": (x0, x1), "w": (x0 - 0.02, x0), "e": (x1, x1 + 0.02)}[e], DECK - 0.2, DECK - 0.08,
              *{"n": (z0 - 0.02, z0), "s": (z1, z1 + 0.02), "w": (z0, z1), "e": (z0, z1)}[e], M["w_acid"])
    Y.deck_box(F, x0, x1, z0, z1, DECK, 0.3)


def gallery(Y):
    """The ring at 11 m round the hall, two stairs up to it, and the root of the masts in the middle."""
    M = Y.M
    bone, dark, night, blue, acid, ink = (M[n] for n in ("w_bone", "w_dark", "w_night", "s_blue", "w_acid", "ink"))
    _, sect = core_plan()
    for k in range(3):
        B, F = SECT[k], ARMS[k]
        p = sect[k]
        slab(Y.inside, p, DECK - 0.3, DECK, M["w_slate"], M["w_grey"], dark)
        slab(Y.walk, p, DECK - 0.3, DECK, M["black"])
        edge = B.local(np.array([p[0][0], 0, p[0][1]]))
        x, z = edge[0] - 0.08, abs(edge[2])
        stair = k != 1
        if stair:
            LW.flight(Y, B, x - 1.75, x - 0.15, -4.4, FLOOR, 1.8, DECK)
            B.box(Y.inside, x - 1.85, x + 0.06, DECK - 0.3, DECK, 1.8, 3.6, dark, mats={"top": M["w_slate"], "bottom": M["w_grey"]})
            Y.deck_box(B, x - 1.85, x + 0.1, 1.8, 3.6, DECK, 0.3)
            Y.railing([B(x - 1.8, FLOOR, -4.3), B(x - 1.8, DECK, 1.8), B(x - 1.8, DECK, 3.55), B(x, DECK, 3.55), B(x, DECK, z)], paint="w_acid")
            Y.railing([B(x, DECK, -z), B(x, DECK, 1.75)], paint="w_acid")
            for z0, z1, top, key in ((-3.3, -2.1, 7.5, night), (-2.1, -0.8, 8.1, dark), (-0.8, 0.5, 8.9, night)):
                B.box(Y.inside, x - 1.7, x + 0.06, FLOOR, top, z0, z1 - 0.04, key)      # cabinets close the low end under it
                Q = B.plane(Y.inside, "W", x - 1.7)
                Q.rect(z0 + 0.2, top - 0.28, z1 - 0.24, top - 0.2, ink, 0.014)
                Y.block(B, x - 1.7, x + 0.06, FLOOR, top, z0, z1)
            for q in (B(x - 1.7, 0, 3.4), B(x - 0.1, 0, 3.4)):
                Y.gear.box(q + UP * (FLOOR + DECK - 0.3) / 2, (0.22, DECK - 0.3 - FLOOR, 0.22), night, B.yaw)
        else:
            Y.railing([B(x, DECK, -z), B(x, DECK, z)], paint="w_acid")
            on_frame(Frame(C, (B.z[0], B.z[2])), CW.console, Y, 0.0, -(x - 1.2), FLOOR, 5.0, "01", 5)
        Y.railing([F(R0 + 0.02, DECK, -IW), F(R0 + 0.02, DECK, IW)], paint="w_acid")
        for s in (-1, 1):                                       # columns under the ring at the arms' mouths
            z = sorted((s * (IW - 0.1), s * (IW - 0.4)))
            F.box(Y.inside, R0 + 0.1, R0 + 0.4, FLOOR, DECK - 0.3, *z, night)
            Y.block(F, R0 + 0.1, R0 + 0.4, FLOOR, DECK - 0.3, *z)
        P = F.plane(Y.inside, "W", 13.9)                        # each arm is numbered over its mouth
        P.code(f"N1 0{k + 1}", -3.6, ACEIL + 0.3, 0.7, blue, 0.02)
        P.stripes(0.6, ACEIL + 0.3, 3.6, ACEIL + 1.0, acid, 0.24, 0.52, 1.0, 0.02)
    # mast root: a white shaft hung with equipment, bands running down it and out over the floor
    V = upright(ARMS[0])
    V.prism(Y.inside, -2.7, 2.7, FLOOR, CEIL, -3.4, 3.4, bone, 0.6, 0.05)
    V.prism(Y.inside, -2.8, 2.8, FLOOR, FLOOR + 0.4, -3.5, 3.5, blue, 0.62, 0.05)
    V.prism(Y.inside, -2.85, 2.85, 15.2, CEIL, -3.55, 3.55, blue, 0.62, 0.06)
    ARMS[0].box(Y.solid, -2.8, 2.8, FLOOR - 0.3, CEIL, -3.5, 3.5, M["black"])
    rows = ((7.75, 0.62), (8.42, 0.36), (8.82, 0.36), (9.7, 0.42), (10.6, 0.42), (11.06, 0.42), (11.52, 0.42), (12.5, 0.36), (13.4, 0.42), (13.86, 0.42))
    for i, (side, at, half) in enumerate((("N", -3.4, 2.0), ("S", 3.4, 2.0), ("E", 2.7, 2.7), ("W", -2.7, 2.7))):
        P = V.plane(Y.inside, side, at)
        for e in (-1, 1):
            a, b = sorted((e * 0.85, e * half))
            modules(Y, P, a, b, rows, 90 + 2 * i + e)
            dots(P, a + 0.2, 9.34, 5, 2, 0.13, 0.035, ink)
            dots(P, a + 0.2, 13.02, 7, 2, 0.13, 0.035, ink)
            P.rect(a + 0.1, 14.5, a + 0.42, 14.8, ink)
            dots(P, a + 0.18, 14.58, 3, 2, 0.08, 0.02, bone, 0.026)
        for x in (-0.5, -0.17, 0.2, 0.52):                      # thin leads
            tube(Y.inside, [P.at(x, 10.55, 0.05), P.at(x + 0.05, 11.6, 0.09), P.at(x - 0.04, 12.8, 0.09), P.at(x, 14.1 - abs(x), 0.05)], 0.022, bone, 5)
        for e in (-1, 1):
            plate(Y.inside, P, e * 0.36 - 0.32, 10.2, e * 0.36 + 0.32, 10.45, ink, 0.12, 0.04, b=0.02)
    A = ARMS[0]
    for path in ([(2.72, 0.36), (3.4, 0.36), (5.0, 0.6), (6.4, 2.4), (5.0, 4.7), (6.6, 7.2), (6.2, 10.9)],
                 [(2.72, -0.36), (3.4, -0.36), (4.8, -0.6), (6.3, -2.6), (4.7, -5.0), (6.6, -7.2), (6.3, -10.9)],
                 [(0.36, 3.42), (0.36, 4.1), (0.8, 5.6), (3.0, 6.9), (2.2, 8.8), (-0.8, 8.6), (-3.2, 9.6)],
                 [(-0.36, 3.42), (-0.36, 4.1), (-1.2, 5.6), (-3.4, 6.0), (-4.7, 4.0), (-7.2, 5.0), (-8.6, 2.6), (-12.2, 1.6)],
                 [(0.36, -3.42), (0.36, -4.1), (0.9, -5.4), (3.0, -6.6), (3.6, -8.8), (0.6, -9.4), (-2.6, -8.4)],
                 [(-0.36, -3.42), (-0.36, -4.1), (-1.4, -5.6), (-3.6, -6.2), (-5.0, -4.2), (-7.6, -4.6), (-8.4, -2.0), (-12.2, -1.6)],
                 [(-2.72, 0.36), (-3.4, 0.36), (-5.2, 0.5), (-6.8, -0.9), (-8.8, 0.4), (-12.2, 0.0)]):
        ribbon(Y, A, path, FLOOR, wall=10.3)
    for B in SECT:                                              # dark inlays with a blue border under the ring
        P = B.floor(Y.floor, FLOOR + 0.006)
        P.rect(9.5, -5.2, 12.3, 5.2, blue, 0.0)
        P.rect(9.75, -4.95, 12.05, 4.95, M["s_deck"], 0.006)
        P.stripes(9.52, -5.6, 12.3, -5.32, blue, 0.2, 0.44, 1.0, 0.0)
        P = B.floor(Y.floor, DECK + 0.006)
        P.rect(9.9, -4.6, 10.02, 4.6, blue, 0.0)
        for z in (-5.2, 5.2):
            P.rect(11.0, z - 0.2, 11.4, z + 0.2, blue, 0.0)
            cross(P, 11.2, z, 0.13, bone, 0.05, 0.005)


def rooms(Y):
    for k, F in enumerate(ARMS):
        upper(Y, F, k)
        (optics, samples, computing)[k](Y, F)


def upper(Y, F, k):
    """What every arm has: a wall with two doors between its rooms, a stripe down the floor."""
    M = Y.M
    bone, acid, blue = (M[n] for n in ("w_bone", "w_acid", "s_blue"))
    holes = [(-3.7, -1.3, DECK, 13.4), (1.3, 3.7, DECK, 13.4)]
    for side, at in (("W", BULK - 0.18), ("E", BULK + 0.18)):
        LW.panel(Y.inside, F, side, at, -IW, IW, DECK, ACEIL, [(*h, 0.12) for h in holes], bone)
        for h in holes:
            LW.frame_hole(Y, F, side, at, (*h, 0.12), 0.18, 0.07, -0.18, "w_dark", None, foot=h[2])
        P = F.plane(Y.inside, side, at)
        P.code(f"{k + 1}{'AB'[side == 'W']}", -0.6, 12.4, 0.8, blue, 0.014)
        P.stripes(-0.9, 11.5, 0.9, 11.85, acid, 0.2, 0.44, 1.0, 0.014)
    LW.wall_solid(Y, F, "x", BULK - 0.18, BULK + 0.18, -IW, IW, DECK, ACEIL, holes)
    P = F.floor(Y.floor, DECK + 0.006)
    for a, b in ((14.3, 14.75), (BULK + 0.3, BULK + 0.7)):
        P.stripes(a, -4.2, b, 4.2, acid, 0.3, 0.62, 1.0, 0.0)
    P.code(f"0{k + 1}", BULK + 1.3, -0.6, 1.2, blue, 0.0)
    for s in (-1, 1):                                           # borders of the walk, a dark inlay in the far room
        for a, b in ((j, j + 6.5) for j in (15.0, 22.0, 31.0, 38.6)):
            P.rect(a, s * 3.42 - 0.05, b, s * 3.42 + 0.05, blue, 0.0)
    P.rect(37.6, -2.5, 43.2, 2.5, blue, 0.0)
    P.rect(37.85, -2.25, 42.95, 2.25, M["s_deck"], 0.006)


def bench(Y, F, x0, x1, z0, z1, y=DECK, h=0.95, key="w_bone"):
    """Laboratory bench: white top on a dark carcass, waist-high cover."""
    M = Y.M
    F.box(Y.inside, x0 + 0.06, x1 - 0.06, y, y + h - 0.1, z0 + 0.06, z1 - 0.06, M["w_dark"])
    F.box(Y.inside, x0, x1, y + h - 0.1, y + h, z0, z1, M[key])
    n = max(1, int((x1 - x0) / 0.9))
    for side, at in (("S", z1 - 0.06), ("N", z0 + 0.06)):
        P = F.plane(Y.inside, side, at)
        for i in range(n):
            a = LW.SIGN[side] * (x0 + (x1 - x0) * (i + 0.5) / n)
            P.rect(a - 0.34, y + 0.12, a + 0.34, y + h - 0.2, M["w_grey"], 0.012)
            P.rect(a - 0.12, y + h - 0.34, a + 0.12, y + h - 0.29, M["ink"], 0.024)
    Y.block(F, x0, x1, y, y + h, z0, z1)


def racks(Y, F, x0, x1, z0, z1, y0, y1, face, seed):
    on_frame(F, CW.servers, Y, x0, x1, z0, z1, y0, y1, face, 1.3, seed)
    Y.block(F, x0, x1, y0, y1, z0, z1)


def optics(Y, F):
    """North arm: the long telescope down the middle of the first room, mirrors in the second."""
    M = Y.M
    bone, dark, night, acid, blue, ink = (M[n] for n in ("w_bone", "w_dark", "w_night", "w_acid", "s_blue", "ink"))
    y = 12.65
    lathe(Y.inside, F(18.0, y, 0), F(27.0, y, 0), [(0, 0.01, ink), (0, 0.8, ink), (0.02, 0.98, bone), (2.3, 0.98, None), (2.3, 1.1, acid), (2.6, 1.1, acid), (2.6, 0.98, blue), (5.7, 0.98, blue), (5.7, 1.12, dark), (6.1, 1.12, dark),
                                                  (6.1, 0.84, bone), (8.5, 0.84, None), (8.5, 0.96, night), (9.0, 0.96, night), (9.0, 0.01, None)], bone, 24)
    for x in (19.4, 22.8, 25.8):
        F.box(Y.inside, x - 0.3, x + 0.3, DECK, y - 0.6, -0.8, 0.8, night)
        F.box(Y.inside, x - 0.4, x + 0.4, DECK, DECK + 0.2, -1.05, 1.05, acid)
    Y.block(F, 18.0, 27.0, DECK, y + 1.0, -1.0, 1.0)
    for x, z in ((33.6, 1.7), (40.4, -1.7)):
        c = F(x, 12.75, z)
        lathe(Y.inside, c - F.x * 0.14, c + F.x * 0.14, [(0, 0.01, dark), (0, 1.25, dark), (0.05, 1.36, night), (0.23, 1.36, night), (0.28, 1.26, M["tank"]), (0.23, 0.7, M["tank"]), (0.21, 0.01, None)], night, 26)
        F.box(Y.inside, x - 0.45, x + 0.45, DECK, DECK + 0.25, z - 1.1, z + 1.1, acid)
        for e in (-1.42, 1.42):
            F.box(Y.inside, x - 0.1, x + 0.1, DECK, 13.0, z + e - 0.08, z + e + 0.08, night)
        Y.block(F, x - 0.3, x + 0.3, DECK, 14.1, z - 1.45, z + 1.45)
    bench(Y, F, 34.6, 37.6, -4.3, -3.4)
    bench(Y, F, 41.8, 44.8, 3.4, 4.3)
    racks(Y, F, 19.0, 27.4, 3.75, IW, DECK, 12.25, "N", 11)


def tank(Y, F, x, z, y=DECK, h=2.6, r=0.66, fill="tank"):
    """Upright sample tank: white foot and head, pale glass between, three blue staves."""
    M, k = Y.M, min(1.0, h / 2.2)
    a, e = F(x, y, z), 0.16 * k
    lo, hi = 0.42 * k, h - 0.42 * k
    lathe(Y.inside, a, a + UP, [(0, r + e, None), (lo, r + e, None), (lo + 0.08 * k, r, None), (lo + 0.08 * k, r - 0.05 * k, M[fill]), (hi - 0.13 * k, r - 0.05 * k, M[fill]), (hi - 0.13 * k, r, None),
                               (hi, r + e * 0.75, None), (h, r + e * 0.75, None), (h + 0.1 * k, r * 0.7, None), (h + 0.1 * k, 0.01, None)], M["w_night"], 18)
    for t in range(3):
        n = F.x * math.cos(t * 2.094) + F.z * math.sin(t * 2.094)
        Y.inside.box(a + n * r + UP * h / 2, (0.12 * k, h - 0.8 * k, 0.12 * k), M["w_dark"], F.yaw)
    Y.block(F, x - r, x + r, y, y + h, z - r, z + r)


def samples(Y, F):
    """East arm: two staggered rows of sample tanks, then the sorting benches."""
    M = Y.M
    for i, x in enumerate((17.8, 20.4, 23.0, 25.6, 27.6)):
        tank(Y, F, x, -1.5 if i % 2 else 1.5)
    bench(Y, F, 33.0, 36.8, -0.55, 0.55)
    for x in (33.8, 35.0, 36.1):
        tank(Y, F, x, 0, DECK + 0.95, 1.0, 0.3)
    racks(Y, F, 32.0, 40.0, -IW, -3.75, DECK, 13.1, "S", 22)
    for x in (40.6, 42.4):
        tank(Y, F, x, 3.3, h=2.3, r=0.45)


def computing(Y, F):
    """South-west arm: machine islands with an aisle on either side, then the watch room with its plotting table."""
    M = Y.M
    for i, (a, b) in enumerate(((17.6, 21.6), (23.4, 27.4))):
        racks(Y, F, a, b, 0.0, 0.8, DECK, 13.4, "S", 31 + i)
        racks(Y, F, a, b, -0.8, 0.0, DECK, 13.4, "N", 33 + i)
    for z in (-2.2, 2.2):
        on_frame(F, CW.console, Y, 34.0, z, DECK, 2.6, None, int(40 + z * 3))
    x, z = 40.0, 0.0                                            # plotting table
    F.box(Y.inside, x - 1.7, x + 1.7, DECK, DECK + 0.8, z - 1.1, z + 1.1, M["w_night"])
    F.box(Y.inside, x - 1.8, x + 1.8, DECK + 0.8, DECK + 0.95, z - 1.2, z + 1.2, M["w_bone"])
    P = F.floor(Y.inside, DECK + 0.95)
    P.rect(x - 1.55, -z - 0.95, x + 1.55, -z + 0.95, M["screen"], 0.006)
    for b in BEARINGS:
        t = math.radians(b)
        P.stripes(x + 0.5 * math.cos(t) - 0.35, -z - 0.5 * math.sin(t) - 0.2, x + 0.5 * math.cos(t) + 0.35, -z - 0.5 * math.sin(t) + 0.2, M["s_blue"], 0.12, 0.2, 1.0, 0.012)
    Y.block(F, x - 1.8, x + 1.8, DECK, DECK + 0.95, z - 1.2, z + 1.2)
    racks(Y, F, 37.0, 44.0, -IW, -3.75, DECK, 13.2, "S", 36)


# ------------------------------------------------------------------ cover under the arms
def under(Y):
    M = Y.M
    ink, bone, acid = M["ink"], M["w_bone"], M["w_acid"]
    for k, F in enumerate(ARMS):
        for x, z, along, L in ((31.0, -3.2, "x", 3.6), (36.5, 3.0, "z", 3.0), (44.0, -1.6, "z", 3.4)):
            a, b = (L / 2, 0.42) if along == "x" else (0.42, L / 2)
            beam(Y.stock, F, x - a, x + a, Y0 - 0.05, 1.62, z - b, z + b, M["w_grey"], 0.1, 0.06)
            Y.block(F, x - a, x + a, Y0 - 0.05, 1.62, z - b, z + b, Y.cover)
            for side, at, c, w in ((("N", z - b, -x, a), ("S", z + b, x, a)) if along == "x" else (("E", x + a, -z, b), ("W", x - a, z, b))):
                P = F.plane(Y.stock, side, at)
                P.rect(c - w + 0.12, 1.2, c + w - 0.12, 1.52, ink, 0.012)
                P.stripes(c - w + 0.16, 1.24, c + w - 0.16, 1.48, bone, 0.09, 0.2, 1.0, 0.02)
                P.code("N1", c - w + 0.25, 0.68, 0.36, ink, 0.012)
        for x, z, key in ((38.6, -3.4, "w_acid"), (39.9, -3.4, "w_bone"), (46.6, 3.0, "w_bone")):
            a = F(x, Y0, z)
            lathe(Y.stock, a, a + UP, [(0, 0.55, M["black"]), (0.14, 0.55, M["black"]), (0.16, 0.6, None), (1.35, 0.6, None), (1.55, 0.45, None), (1.6, 0.25, M["black"]), (1.72, 0.25, M["black"]), (1.72, 0.01, None)], M[key], 18)
            Y.block(F, x - 0.52, x + 0.52, Y0, 2.15, z - 0.52, z + 0.52, Y.cover)


# ------------------------------------------------------------------ what gives way
MOVES = (((41.5, 50.5, -76.0, -68.0), (0.5, -11.5)),            # x0 x1 z0 z1 of a piece of the antenna yard -> its shift
         ((75.0, 80.5, -58.0, -53.0), (3.5, 6.5)),
         ((0.5, 9.0, -69.5, -51.0), (5.5, -16.5)))


def clear(report):
    gone = [o for o in bpy.data.objects if o.name.startswith("HERO_N1_研究站")]
    for o in gone:
        o.hide_render = o.hide_viewport = True
    report["hidden"], report["moved"] = len(gone), 0
    import heroes as H
    for o in [o for o in bpy.data.objects if o.name.startswith("MX_N2_天线场") and not o.get("station_moved")]:
        Mw = world_matrix(o)
        inv = np.linalg.inv(np.array(Mw))
        co, parts = H._loose_parts(o.data)
        R = np.array(Mw)
        w = H.b2g(co @ R[:3, :3].T + R[:3, 3])
        for _, vs in parts:
            c = (w[vs].min(0) + w[vs].max(0)) / 2
            for (x0, x1, z0, z1), d in MOVES:
                if x0 < c[0] < x1 and z0 < c[2] < z1:
                    w[vs] += np.array([d[0], 0, d[1]])
                    report["moved"] += 1
                    break
        b = H.g2b(w)
        o.data.vertices.foreach_set("co", (b @ inv[:3, :3].T + inv[:3, 3]).reshape(-1))
        o.data.update()
        o["station_moved"] = 1


def shelters():
    """Rain covers under the roofs: axis boxes, three to an arm. The shader holds 64 for the whole map."""
    out = [{"id": f"{PRE}_大厅", "min": [C[0] - 13, 0.1, C[1] - 13], "max": [C[0] + 13, 18.2, C[1] + 13], "authoredLight": True}]
    for k, F in enumerate(ARMS):
        for i in range(3):
            a, b = 12.5 + (R1 - 12.5) * i / 3, 12.5 + (R1 - 12.5) * (i + 1) / 3
            p = np.array([F(x, 0, z) for x in (a, b) for z in (-IW, IW)])
            lo, hi = p.min(0), p.max(0)
            out.append({"id": f"{PRE}_机臂{NAMES[k]}_{i}", "min": [round(float(lo[0]), 3), 0.1, round(float(lo[2]), 3)],
                        "max": [round(float(hi[0]), 3), TOP - 0.1, round(float(hi[2]), 3)], "authoredLight": True})
    return out


def assemble(Y, report):
    for seen, body in ((Y.skin, Y.solid), (Y.deck, Y.walk), (Y.rail, Y.bar), (Y.steps, Y.ramp), (Y.stock, Y.cover)):
        assert not (seen.empty() and not body.empty()), "hidden boxes need a visible mesh to belong to"
    WW.assemble(Y, report, PRE)
    for mesh, name in ((Y.glass, "窗玻璃"), (Y.inside, "室内可见部分")):
        o = mesh.build(f"{PRE}_{name}", Y.c)
        if o is not None:
            o["lockdown_physics"], o["lockdown_recipe"] = "none", "hero"
            n = sum(len(f.vertices) - 2 for f in o.data.polygons)
            report["objects"][o.name] = n
            report["triangles"] += n


def build():
    scene = bpy.context.scene
    report = {}
    coll = YD.collection(COLL)
    clear(report)
    bpy.context.view_layer.update()
    TD.GLYPHS["1"] = WW.ONE
    Y = WW.Works(coll)
    Y.glass, Y.inside = W.Mesh(), W.Mesh()
    CW.paints(Y.M)
    paints(Y.M)
    m = K.material("RS_样本罐", "#bfe4e6", 0.18, 0.05, emit="#9fd8dc", strength=0.12)
    m["lockdown_recipe"] = "hero"
    Y.M["tank"] = m
    for k in range(3):
        pier(Y, k)
        jack(Y, k)
        arm(Y, k)
    for part in (hub, masts, under):
        part(Y)
    with indoors(Y.M):
        for part in (shell, gallery, rooms):
            part(Y)
    assemble(Y, report)
    extra = json.loads(scene.get("lockdown_runtime_extra", "{}"))
    extra["shelters"] = [s for s in extra.get("shelters", []) if not s["id"].startswith(PRE + "_")] + shelters()
    scene["lockdown_runtime_extra"] = json.dumps(extra, ensure_ascii=False)
    log("station works:", json.dumps(report, ensure_ascii=False))
    return report


if __name__ == "__main__":
    args = script_args()
    out = args[args.index("--out") + 1] if "--out" in args else None
    build()
    log("saved", save_styled(out))
