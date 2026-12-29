"""N2 research station, third build: three heavy blue arms that meet in a hub hardly larger than their crossing, low on small dark piers.

    Blender -b lockdown-marathon.blend --python tools/map/station_works.py [-- --out x.blend]

  piers     three low dark feet under the arm roots, half as wide as an arm; each is a gate with one stair that runs
            up through it into the root of its arm. A recessed neck over the gate and two raking struts take the arm
  hub       only the gusset between the arms: three dark faces of 7 m with an acid-framed window; inside, one level
            with the arms, a ring 5 m wide round the mast root
  arms      optics (north), samples (east), computing (south-west): long, 12 m wide and 6.4 m deep, one level each,
            entered from the ring on either side of the stairwell; closed walls all round, no windows
  inside    white over violet-blue: tall blue fields with slanted ends, white equipment boxes, flat blue ribbons on the floor
  masts     two blue slabs and a black one, thin guys to the arms

Runs after shaft_works.py and can be repeated: it owns collection 100_STATION, hides the first station
(HERO_N1_研究站) and moves three pieces of the antenna yard out from under the new arms.
Hub, arms and masts are drawn at the heights below and then set down by DROP (settle); piers, stairs and
cover are drawn where they stand.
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
LOW, DECK, ACEIL, TOP = 10.1, 11.0, 15.4, 16.5   # underside, floor, ceiling and roof of the arms and of the ring between them
HW, IW = 6.0, 5.4                           # half width of an arm, outside and inside
DROP = 4.3                                  # how far all that is set down in the end, and where that leaves it:
BELLY, HALL = LOW - DROP, DECK - DROP       # the belly clears the stacked freight under the north arm (5.5) by a hand
UNDER = 3.4                                 # top of a pier
LIFT = 1.3                                  # the masts are drawn this much higher than they stand on the hub
XR, J0 = 7.4, 7.05                          # where an arm leaves the hub, outside and inside
R0, R1, TIP = 7.8, 46.2, 52.0               # stair head, the rooms' far wall, the arm's end
WELL = 1.5                                  # half width of the stairwell; in the arm's floor it runs from R0 to AE
AE = 12.75
LINED = 1.58                                # where the structure round the stair begins, behind its white lining
FOOT = 17.25                                # stair foot
STEP = 16.35                                # from here out the ceiling over the stair comes down from the belly to the pier's top
PIER = (7.0, 19.4)                          # a pier from..to
SILL = 17.2                                 # from here out the gate's lintel hangs over the way in
PW, NW = 2.6, 2.2                           # half width of a pier and of the neck on it
SASH = (-2.2, 2.2, 12.0, 14.6)              # the hub's window in each sector: along the wall from its middle, and up
BULK = 29.6                                 # the wall between an arm's two rooms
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


def hub_plan(k=1.0, inside=False):
    """The hub is the hexagon between the arms' mouths: twelve metres of arm, seven of wall, in turn. `k` scales it."""
    x, w = (J0, IW) if inside else (XR, HW)
    c = np.array(C)
    return [tuple(c + (np.array(p) - c) * k) for F in ARMS for p in xz(F, (x, -w), (x, w))]


def sector_wall(k, inside=False):
    """The wall between arm k and the next: its frame, length and the side that is seen."""
    p = hub_plan(1.0, inside)
    F, L, s = run(p[2 * k + 1], p[(2 * k + 2) % 6])
    return F, L, "NS"[(s > 0) != inside]


# ------------------------------------------------------------------ piers: what carries it, and the way in
def pier(Y, k):
    """A low dark foot with a blue shield on either flank; the stair runs up through the middle of it."""
    F, M = ARMS[k], Y.M
    ink, bone, blue, hull, night, acid, white = (M[n] for n in ("ink", "w_bone", "s_blue", "s_hull", "w_night", "w_acid", "s_white"))
    x0, x1 = PIER
    for s in (1, -1):
        v0, v1 = sorted((s * LINED, s * PW))                    # what is seen keeps behind the white cheeks
        a, b = sorted((s * LINED, s * (PW + 0.3)))
        beam(Y.gear, F, x0 - 0.3, x1 + 0.25, Y0 - 0.2, 0.62, a, b, night, 0.12, 0.08)
        beam(Y.skin, F, x0, x1, 0.55, 3.0, v0, v1, hull, 0.2, 0.1, cuts=(("S" if s > 0 else "N", -13.4),))
        beam(Y.gear, F, x0 - 0.15, x1 + 0.08, 2.95, UNDER + 0.02, *sorted((s * LINED, s * (PW + 0.12))), night, 0.1, 0.06)
        Y.block(F, x0, x1, Y0 - 0.2, UNDER, *sorted((s * WELL, s * PW)))
        # flank: shield, louvres, a jack between them
        P = F.plane(Y.plate, "S" if s > 0 else "N", s * PW)
        box = lambda p, y0, q, y1: sorted_box(s, p, y0, q, y1)   # noqa: E731, B023
        plate(Y.skin, P, *box(14.9, 0.85, 19.15, 3.12), blue, 0.3, 0.22, b=0.09)
        q = min(s * 15.2, s * 18.85)
        P.code(f"{NAMES[k]}{1 if s > 0 else 2}", q, 1.75, 0.95, bone, 0.314)
        P.stripes(q, 1.15, q + 3.65, 1.42, acid, 0.18, 0.4, 1.0, 0.314)
        checker(P, q + 2.4, 1.8, 5, 4, 0.22, bone, 0.314)
        louvre(Y, P, *box(9.2, 1.0, 12.9, 2.75), body="w_night", n=6)
        c = F(13.9, 0, s * (PW + 0.3))
        lathe(Y.gear, c + UP * 0.3, c + UP * UNDER, [(0, 0.34, None), (0.6, 0.34, None), (0.64, 0.27, M["w_grey"]), (1.7, 0.27, M["w_grey"]), (1.74, 0.17, M["w_pipe"]), (2.7, 0.17, M["w_pipe"]), (2.7, 0.32, None), (3.1, 0.32, None)], night, 14)
        Y.block(F, 13.6, 14.2, Y0 - 0.2, UNDER, *sorted((s * PW, s * (PW + 0.6))))
        # the stair's cheeks: white, with a blue field that climbs along the flight
        for a, b, lo, hi in ((R0, x1, Y0, UNDER), (R0, STEP, UNDER, BELLY)):
            LW.quad(Y.inside, [F(a, lo, s * WELL), F(b, lo, s * WELL), F(b, hi, s * WELL), F(a, hi, s * WELL)], white, F.z * -s)
        Q, d = F.plane(Y.inside, "N" if s > 0 else "S", s * WELL), -s
        area(Q, [(d * x1, Y0), (d * R0, Y0), (d * R0, BELLY), (d * 9.6, BELLY), (d * x1, Y0 + 0.7)], M["s_indigo"], 0.014)
        c0 = min(d * 17.0, d * 18.7)
        Q.stripes(c0, 2.5, c0 + 1.7, 2.74, M["s_indigo"], 0.17, 0.38, 1.0, 0.014)
        Q.code(f"{NAMES[k]}{k + 1}", c0, 1.45, 0.85, M["s_indigo"], 0.014)
    # lintel over the way in, white on the side that is seen from the stair
    beam(Y.skin, F, SILL, x1 + 0.12, 3.0, 3.8, -PW - 0.16, PW + 0.16, hull, 0.16, 0.08)
    F.box(Y.solid, SILL, x1, 3.0, 3.8, -PW, PW, M["black"])
    F.box(Y.inside, SILL - 0.03, x1 - 0.05, 2.97, 3.4, -WELL, WELL, white, faces=("bottom", "nx"))
    F.box(Y.inside, STEP, SILL, UNDER - 0.03, UNDER + 0.05, -WELL, WELL, white, faces=("bottom",))
    F.box(Y.inside, STEP - 0.03, STEP, UNDER - 0.03, BELLY, -WELL, WELL, white, faces=("nx",))
    F.box(Y.inside, AE, STEP, BELLY - 0.03, BELLY, -WELL, WELL, white, faces=("bottom",))
    P = F.plane(Y.plate, "E", x1 + 0.12)
    P.stripes(-2.3, 3.16, -0.5, 3.64, acid, 0.26, 0.56, 1.0, 0.014)
    P.code(f"N1 0{k + 1}", -0.1, 3.18, 0.45, bone, 0.014)
    neck(Y, F, k)
    # the stair; the pit below its first steps is the ground itself
    a = math.radians(BEARINGS[k])
    S = Frame(C, (math.sin(a), -math.cos(a)))                   # its z runs out along the arm
    with indoors(M):
        LW.flight(Y, S, -WELL + 0.08, WELL - 0.08, FOOT, Y0, R0, HALL)
    F.box(Y.inside, R0 - 0.3, R0 - 0.02, Y0, HALL - 0.06, -WELL, WELL, white, faces=("px",))
    for s in (1, -1):
        tube(Y.rail, [F(FOOT - 0.3, Y0 + 1.15, s * (WELL - 0.12)), F(R0 + 0.3, HALL + 0.8, s * (WELL - 0.12))], 0.035, M["s_indigo"], 6)
    # paint on the ground before the gate
    P = TD.Plane(Y.floor, F(0, Y0 + 0.022, 0), F.z, F.x * -1)
    P.stripes(-2.0, -x1 - 1.5, 2.0, -x1 - 0.9, acid, 0.32, 0.7, 1.0, 0.0)
    P.code(f"N1 0{k + 1}", -1.9, -x1 - 3.4, 1.25, bone, 0.0)
    P.rect(-WELL, -x1 - 0.25, WELL, -R0, M["s_floor"], 0.0)     # a pale floor through the gate and under the flight


def neck(Y, F, k):
    """What the arm rests on: a dark block set back over the gate, the stair inside it, and two struts from the gate out to the belly."""
    M = Y.M
    bone, hull, night, acid, dark, blue = (M[n] for n in ("w_bone", "s_hull", "w_night", "w_acid", "w_dark", "s_blue"))
    a, b, lo, hi = R0 - 0.35, 18.9, UNDER - 0.02, BELLY + 0.05
    LW.panel(Y.skin, F, "W", a, -NW, NW, lo, hi, [], hull)
    LW.panel(Y.skin, F, "E", b, -NW, NW, lo, hi, [], hull)
    F.box(Y.solid, STEP, b, UNDER + 0.02, BELLY, -NW, NW, M["black"])
    F.box(Y.solid, a, R0 - 0.05, Y0, BELLY, -NW, NW, M["black"])
    for s in (1, -1):
        face = "S" if s > 0 else "N"
        LW.panel(Y.skin, F, face, s * NW, a, b, lo, hi, [], hull)
        Y.block(F, a, STEP, UNDER, BELLY, *sorted((s * WELL, s * NW)))
        beam(Y.gear, F, a - 0.3, b + 0.5, BELLY - 0.4, BELLY + 0.03, *sorted((s * LINED, s * (NW + 0.55))), night, 0.16, 0.08)
        P = F.plane(Y.plate, face, s * NW)
        box = lambda p, y0, q, y1: sorted_box(s, p, y0, q, y1)   # noqa: E731, B023
        p, y0, q, y1 = box(16.4, 3.62, 18.6, 5.24)
        plate(Y.skin, P, p, y0, q, y1, dark, 0.1, 0.16)
        checker(P, p + 0.3, 4.2, 5, 3, 0.3, bone, 0.114)
        P.stripes(p + 0.3, 3.8, q - 0.3, 4.05, acid, 0.18, 0.38, 1.0, 0.114)
        louvre(Y, P, *box(8.2, 3.7, 11.6, 5.2), body="w_night", n=6)
        plate(Y.skin, P, *box(12.1, 3.62, 15.9, 5.24), dark, 0.08, 0.16)
        z0, z1 = sorted((s * 1.3, s * 2.3))
        strut(Y.skin, F, (18.2, 3.5), (23.4, BELLY + 0.15), 0.9, z0, z1, blue)
        beam(Y.gear, F, 21.9, 24.4, BELLY - 0.3, BELLY + 0.04, z0 - 0.2, z1 + 0.2, night, 0.1, 0.06)
    beam(Y.gear, F, b - 0.3, b + 0.5, BELLY - 0.4, BELLY + 0.03, -NW - 0.55, NW + 0.55, night, 0.16, 0.08)
    P = F.plane(Y.plate, "E", b)
    P.code(f"0{k + 1}", -0.8, 4.1, 1.05, bone, 0.014)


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
    """Between two piers, under the hub: a small levelling block on its own pads."""
    B, M = SECT[k], Y.M
    bone, acid = M["w_bone"], M["w_acid"]
    for z in (-1.7, 1.7):
        beam(Y.gear, B, 4.0, 8.5, Y0 - 0.2, 0.7, z - 0.75, z + 0.75, M["w_night"], 0.16, 0.08)
    beam(Y.skin, B, 4.4, 8.1, 0.8, 2.25, -2.3, 2.3, M["s_blue"], 0.3, 0.12, cuts=(("N", 6.4),))
    beam(Y.gear, B, 3.6, 7.2, 2.2, BELLY - 0.2, -1.6, 1.6, M["s_hull"], 0.16, 0.08)
    Y.block(B, 3.6, 8.2, Y0 - 0.2, 2.3, -2.3, 2.3)
    Y.block(B, 3.6, 7.2, 2.3, BELLY - 0.2, -1.6, 1.6)
    P = B.plane(Y.plate, "E", 8.1)
    louvre(Y, P, -1.95, 1.0, -0.2, 2.02, body="w_night", n=4)
    plate(Y.skin, P, 0.15, 1.0, 1.95, 2.02, M["s_hull"], 0.08, 0.12)
    P.stripes(0.3, 1.08, 1.8, 1.26, acid, 0.14, 0.3, 1.0, 0.094)
    P.code(f"{k + 1}", 0.32, 1.38, 0.5, bone, 0.094)
    dots(P, 0.95, 1.45, 4, 2, 0.22, 0.05, bone, 0.094)
    P = B.plane(Y.plate, "E", 7.2)
    louvre(Y, P, -1.3, 2.7, 1.3, 5.2, body="w_night", n=9)
    h = BELLY - 2.05
    for z in (-2.05, 2.05):
        c = B(7.75, 0, z)
        lathe(Y.gear, c + UP * 2.1, c + UP * (2.1 + h), [(0, 0.28, None), (0.35, 0.28, None), (0.38, 0.17, M["w_pipe"]), (h - 0.6, 0.17, M["w_pipe"]), (h - 0.6, 0.32, None), (h, 0.32, None)], M["w_night"], 14)


# ------------------------------------------------------------------ hub, outside
def hub(Y):
    """Three dark faces between the arms, and two steps up to the masts."""
    M = Y.M
    ink, bone, acid, hull, night, dark = M["ink"], M["w_bone"], M["w_acid"], M["s_hull"], M["w_night"], M["w_dark"]
    lo, hi = LOW - 0.3, TOP + 0.5
    root = [p for F in SECT for p in xz(F, (4.2, -2.4), (4.2, 2.4))]
    slab(Y.gear, root, Y0 + DROP - 0.2, LOW, night)              # plinth the masts stand on, down to the ground
    slab(Y.solid, root, Y0 + DROP - 0.2, LOW - 0.1, M["black"])
    slab(Y.gear, hub_plan(), lo, LOW + 0.05, hull, night)
    for k, A in enumerate(ARMS):
        for a, b in ((TOP - 0.1, hi), (lo, LOW + 0.05)):
            LW.panel(Y.skin, A, "E", XR, -HW, HW, a, b, [], hull)
        F, L, face = sector_wall(k)
        m = L / 2
        h = (m + SASH[0], m + SASH[1], *SASH[2:], 0.25)
        LW.panel(Y.skin, F, face, 0, 0, L, lo, hi, [h], hull)
        P, c = F.plane(Y.plate, face, 0), LW.SIGN[face] * m
        for v0, v1 in ((11.3, 11.86), (14.74, 15.34)):           # an acid hatch round the panes, thick and cut at the corners
            plate(Y.skin, P, c - 3.05, v0, c + 3.05, v1, acid, 0.34, 0.2, b=0.08)
        for e in (-1, 1):
            a, b = sorted((c + e * 2.34, c + e * 3.05))
            plate(Y.skin, P, a, 11.6, b, 15.0, acid, 0.34, 0.2, b=0.08)
            P.stripes(a + 0.12, 12.2, b - 0.12, 13.0, ink, 0.2, 0.42, 1.0, 0.354)
            P.rect(a + 0.16, 13.4, b - 0.16, 13.48, ink, 0.354)
            target(P, (a + b) / 2, 14.2, 0.22, ink, 0.354)
        louvre(Y, P, c - 2.95, 10.05, c - 0.2, 11.1, body="w_night", n=5)
        plate(Y.skin, P, c + 0.1, 10.05, c + 2.95, 11.1, dark, 0.12, 0.14)
        P.code(f"N1-0{k + 1}", c + 0.35, 10.4, 0.42, bone, 0.134)
        checker(P, c + 2.1, 10.3, 3, 3, 0.2, bone, 0.134)
        plate(Y.skin, P, c - 2.95, 15.6, c + 2.95, 16.7, dark, 0.14, 0.2)
        ticks(P, c - 2.6, 15.85, 16.45, bone, 0.3, 0.4, 0.154)
        P.stripes(c + 0.7, 15.9, c + 2.6, 16.4, acid, 0.24, 0.52, 1.0, 0.154)
        frame_window(Y, F, face, 0, h, 0.7)
    slab(Y.gear, hub_plan(1.012), hi - 0.02, hi + 0.3, night)
    slab(Y.skin, hub_plan(0.86), hi + 0.25, hi + 1.2, hull)
    slab(Y.gear, hub_plan(0.7), hi + 1.1, hi + 2.1, night, side=dark)
    slab(Y.solid, hub_plan(), TOP - 0.2, hi + 0.2, M["black"])
    for k, B in enumerate(SECT):
        beam(Y.skin, B, 5.4, 7.95, hi + 0.25, hi + 1.05, -1.9, 1.9, dark, 0.24, 0.1)
        P = B.plane(Y.plate, "E", 7.95)
        louvre(Y, P, -1.6, hi + 0.4, 0.3, hi + 0.92, body="w_night", n=3)
        P.rect(0.6, hi + 0.38, 1.6, hi + 0.92, acid, 0.03)
        P.code(f"0{k + 1}", 0.7, hi + 0.46, 0.38, ink, 0.045)
        for z in (-2.7, 2.8):
            whip(Y, B(6.6, hi + 0.25, z), 4.6 if z < 0 else 3.2)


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
    V.prism(Y.gear, -3.5, 3.5, 20.0, 22.0, -5.3, 5.3, M["s_hull"], 0.8, 0.2)
    V.prism(Y.gear, -2.9, 2.9, 21.8, 24.0, -4.9, 4.9, night, 0.6, 0.2)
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
        for r, z, h in ((47.5, 4.6, 64.0), (47.5, -4.6, 64.0), (30.0, 0.0, 47.0)):
            a, b = F(1.6, h, z * 0.3), F(r, TOP + LIFT + 0.35, z)
            tube(Y.cable, sag(a, b, 1.6, 10), 0.05, M["black"], 5)
            F.box(Y.gear, r - 0.35, r + 0.35, TOP + LIFT - 0.02, TOP + LIFT + 0.42, z - 0.35, z + 0.35, night)


# ------------------------------------------------------------------ arms, outside
def arm(Y, k):
    F, M = ARMS[k], Y.M
    blue, hull = M["s_blue"], M["s_hull"]
    c = 0.55                                                    # chamfer
    x0, x1 = XR, TIP - 1.4
    for s in (1, -1):
        face = "S" if s > 0 else "N"
        LW.panel(Y.skin, F, face, s * HW, x0, x1, LOW + c, TOP - c, [], blue, extra=())
        for (y, z), (y2, z2) in (((TOP - c, HW), (TOP, HW - c)), ((LOW, HW - c), (LOW + c, HW))):
            LW.quad(Y.skin, [F(x0, y, s * z), F(x1, y, s * z), F(x1, y2, s * z2), F(x0, y2, s * z2)], blue if y > 12 else hull, F.z * s + UP * (1 if y > 12 else -1))
    out = xz(F, (x0, -HW + c), (x1, -HW + c), (x1, HW - c), (x0, HW - c))
    flat(Y.skin, out, TOP, blue)
    w, e = HW - c, AE + 0.3
    for a, b, z0, z1 in ((x0, R0 - 0.3, -w, w), (R0 - 0.3, e, -w, -LINED), (R0 - 0.3, e, LINED, w), (e, x1, -w, w)):   # the belly, open over the stair
        flat(Y.skin, xz(F, (a, z0), (b, z0), (b, z1), (a, z1)), LOW, hull, up=False)
    flanks(Y, k)
    belly(Y, F)
    roof(Y, F, k)
    tip(Y, F, k)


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
        joints = (11.9, 18.6, 26.6, 35.2, 43.6)
        for x in joints[1:-1]:                                  # joints between the sections
            R(x - 0.03, LOW + 0.55, x + 0.03, TOP - 0.55, night)
        for a, b in zip(joints, joints[1:]):                    # a heavy sill along the foot of the wall
            T(a + 0.06, LOW + 0.5, b - 0.06, LOW + 1.05, hull, 0.16, 0.12)
        y = 15.4
        R(12.2, y + 0.2, 43.4, y + 0.24, bone)
        for x in np.arange(12.3, 43.2, 0.62):
            R(x, y - 0.05, x + 0.34, y + 0.09, bone)
        # acid panel where the arm leaves the hub
        T(8.0, 10.9, 11.6, 15.7, acid, 0.18, 0.28)
        a = min(s * 8.35, s * 11.25)
        checker(P, a, 11.3, 4, 8, 0.29, ink, 0.194)
        P.stripes(a + 1.5, 11.3, a + 2.9, 11.9, ink, 0.2, 0.44, 1.0, 0.194)
        P.code(f"{k + 1}", a + 1.75, 12.5, 1.6, ink, 0.194)
        P.rect(a, 15.1, a + 2.9, 15.2, ink, 0.194)
        # name and number
        P.code("OSRC", min(s * 27.0, s * 34.9), 11.75, 2.5, bone, 0.02)
        far = s < 0                                             # the mark sits at opposite ends of the two flanks
        x = 36.3 if far else 19.5
        glyph(P, min(s * x, s * (x + 2.5)), 11.75, 5, 0.5, bone, 0.02, 7 * k + s + 2)
        a = min(s * (x + 3.0), s * (x + 6.4))
        P.code(f"N1 0{k + 1}", a, 13.3, 0.9, bone, 0.02)
        P.stripes(a, 12.55, a + 3.4, 12.85, bone, 0.16, 0.36, 1.0, 0.02)
        ticks(P, a, 11.75, 12.25, bone, 0.36, 0.36)
        # the instrument head: a sleeve standing out from the arm, its lower half black
        o = 0.26
        T(43.75, LOW + 0.5, 50.55, TOP - 0.5, blue, o, 0.35)
        T(44.1, 10.75, 50.25, 13.1, night, o + 0.12, 0.2)
        a = min(s * 44.7, s * 49.8)
        P.code("ARC", a, 12.0, 0.68, bone, o + 0.134)
        P.code(f"0{k + 1}", a + 3.1, 12.0, 0.68, acid, o + 0.134)
        for i in range(3):
            P.rect(a, 11.1 + i * 0.22, a + (4.8, 3.6, 5.0)[i], 11.19 + i * 0.22, bone, o + 0.134)
        for i, x in enumerate((44.4, 47.5)):
            T(x, 13.7, x + 2.5, 15.3, night, o + 0.09, 0.14)
            cross(P, s * (x + 0.65), 14.5, 0.32, bone, 0.09, o + 0.104)
            dots(P, s * (x + 1.25) - (0 if s > 0 else 0.9), 14.14, 4, 4, 0.24, 0.05, acid if i else bone, o + 0.104)


def sorted_box(s, a, y0, b, y1):
    p, q = sorted((s * a, s * b))
    return p, y0, q, y1


def belly(Y, F):
    """Underside: trays with a chequer field, pipes along the edges. Seen by everyone who walks below."""
    M = Y.M
    bone, night, acid = M["w_bone"], M["w_night"], M["w_acid"]
    P = F.floor(Y.plate, LOW, down=True)
    for a, b in ((31.8, 40.4), (41.0, 49.8)):
        plate(Y.gear, P, a, -4.4, b, 4.4, night, 0.16, 0.3, b=0.06)
        r = np.random.default_rng(int(a * 10))
        for i in range(int((b - a - 1.2) / 0.62)):
            for j in range(6):
                if r.random() < 0.5:
                    s, v = a + 0.6 + i * 0.62, -1.86 + j * 0.62
                    P.rect(s, v, s + (0.5 if (i + j) % 2 else 0.3), v + 0.3, bone if r.random() < 0.8 else acid, 0.175)
        for v in (-4.0, 3.7):
            P.stripes(a + 0.4, v, b - 0.4, v + 0.3, acid, 0.22, 0.6, 1.0, 0.175)
    for z in (-5.05, 5.0):
        tube(Y.pipe, [F(XR, LOW - 0.26, z), F(45.0, LOW - 0.26, z)], 0.13, M["w_grey" if z > 0 else "w_dark"], 8)
        for x in np.arange(12.1, 45.0, 5.2):
            F.box(Y.gear, x - 0.12, x + 0.12, LOW - 0.43, LOW, z - 0.2, z + 0.2, M["black"])


def roof(Y, F, k):
    M = Y.M
    bone, night, hull, acid, deep = M["w_bone"], M["w_night"], M["s_hull"], M["w_acid"], M["s_deep"]
    P = F.floor(Y.plate, TOP)
    plate(Y.skin, P, 17.0, -4.6, 26.0, 0.4, deep, 0.1, 0.3)
    plate(Y.skin, P, 28.0, -0.6, 38.0, 4.6, deep, 0.1, 0.3)
    P.code("N1", 28.9, 0.6, 2.8, bone, 0.114)
    P.stripes(33.4, 0.6, 37.2, 3.4, bone, 0.5, 1.1, 1.0, 0.114)
    P.stripes(40.0, -5.1, 50.0, -4.7, acid, 0.35, 0.8, 1.0, 0.02)
    for x, z, w, d, h, key in ((12.4, 0.0, 3.6, 3.0, 0.8, night), (20.0, 3.2, 3.2, 2.0, 1.0, hull), (31.0, 3.0, 3.8, 1.8, 0.8, night), (41.4, -2.4, 2.6, 3.6, 1.2, hull), (45.8, 3.2, 2.2, 2.2, 0.9, night)):
        beam(Y.gear, F, x - w / 2, x + w / 2, TOP - 0.05, TOP + h, z - d / 2, z + d / 2, key, 0.18, 0.1)
    for x, z, h in ((24.0, 5.0, 3.6), (35.0, -4.9, 4.6), (43.0, 4.9, 3.0), (49.0, 0.0, 5.2)):
        whip(Y, F(x, TOP, z), h)
    for a, b in ((8.4, 27.0), (28.4, 44.0)):                    # a cable tray along one edge
        F.box(Y.gear, a, b, TOP - 0.02, TOP + 0.16, -5.3, -4.8, M["black"])
    for z in (-5.3, 5.3):
        for x in (30.0, 49.6):
            F.box(Y.light, x - 0.12, x + 0.12, TOP + 0.02, TOP + 0.2, z - 0.12, z + 0.12, M["redlamp"])


def tip(Y, F, k):
    """The instrument head: a thick rim round a field of dark cushioned sensors."""
    M = Y.M
    bone, night, hull, blue, acid = M["w_bone"], M["w_night"], M["s_hull"], M["s_blue"], M["w_acid"]
    a, b, w = TIP - 1.5, TIP, HW + 0.3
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
    P.code(f"N1 0{k + 1}", -5.2, TOP - 0.52, 0.38, bone, 0.02)
    P.stripes(2.0, TOP - 0.5, 5.0, TOP - 0.18, bone, 0.16, 0.36, 1.0, 0.02)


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
    """Floors, walls and ceilings of the ring and the arms, and the hidden boxes that go with them."""
    M = Y.M
    bone, grey, slate, dark, blue = M["w_bone"], M["w_grey"], M["w_slate"], M["w_dark"], M["s_blue"]
    ring = hub_plan(1.0, True)
    flat(Y.deck, ring, DECK, slate)
    flat(Y.inside, ring, ACEIL, grey, up=False)
    slab(Y.walk, ring, LOW, DECK, M["black"])
    slab(Y.walk, ring, ACEIL, ACEIL + 0.5, M["black"])
    j0, a1 = J0, R1                                             # where the ring ends and an arm begins; the arm's far wall
    for k, F in enumerate(ARMS):
        x, h = AE, WELL
        for box in ((j0, R0, -IW, IW), (R0, x, -IW, -h), (R0, x, h, IW), (x, a1, -IW, IW)):      # floor round the stairwell
            deck_face(Y, F, *box)
        e = DECK - 0.3                                          # lining of the well, up to the floor's own blue edge
        for s in (1, -1):
            LW.quad(Y.inside, [F(R0, LOW, s * h), F(x, LOW, s * h), F(x, e, s * h), F(R0, e, s * h)], bone, F.z * -s)
        LW.quad(Y.inside, [F(x, LOW, -h), F(x, LOW, h), F(x, e, h), F(x, e, -h)], bone, -F.x)
        Y.block(F, x, x + 0.3, LOW, e, -h, h)
        o = h + 0.09
        Y.railing([F(R0 + 0.35, DECK, o), F(x + 0.09, DECK, o), F(x + 0.09, DECK, -o), F(R0 + 0.35, DECK, -o)], paint="w_acid")
        flat(Y.inside, xz(F, (j0, -IW), (a1, -IW), (a1, IW), (j0, IW)), ACEIL, grey, up=False)
        Y.deck_box(F, j0, a1, -IW, IW, ACEIL + 0.5, 0.5)
        # the arm's mouth: a deep beam with its number
        F.box(Y.inside, j0, j0 + 0.4, ACEIL - 0.95, ACEIL, -IW, IW, bone, faces=("bottom", "px", "nx"))
        P = F.plane(Y.inside, "W", j0)
        P.code(f"N1 0{k + 1}", -2.9, ACEIL - 0.78, 0.6, blue, 0.02)
        P.stripes(0.6, ACEIL - 0.78, 2.9, ACEIL - 0.18, blue, 0.22, 0.48, 1.0, 0.02)
        for s in (1, -1):
            face = "N" if s > 0 else "S"
            LW.panel(Y.inside, F, face, s * IW, j0, a1, DECK, ACEIL, [], bone)
            P = F.plane(Y.inside, face, s * IW)
            d = LW.SIGN[face]
            LW.panel(Y.inside, F, face, s * (IW - 0.02), j0, a1, DECK, 12.0, [], blue)
            for a, b, e in (((j0, 19.2, 1.1), (43.0, a1, -1.1)) if s > 0 else ((26.0, 34.6, 1.1), (j0, 17.0, 1.1))):      # full-height fields
                q = [(d * (a - (e if a > j0 else 0)), 12.0), (d * (b + (e if b < a1 else 0)), 12.0), (d * b, ACEIL), (d * a, ACEIL)]
                area(P, q, blue, 0.02)
            c = min(d * 8.2, d * 10.7)                          # beside the well: lockers on one wall, boxes on the other
            if s > 0:
                P.code("OSRC", min(d * 21.4, d * 28.0), 12.6, 2.0, blue, 0.016)
                lockers(Y, P, c, 4, DECK + 0.1, 13.6)
            else:
                modules(Y, P, c, c + 2.5, ((12.3, 0.42), (12.78, 0.42), (13.26, 0.42), (13.74, 0.42)), 60 + k)
            a, b = sorted((d * (30.5 if s > 0 else 36.0), d * (36.0 if s > 0 else 45.5)))
            CW.print_(Y, P, a, 12.2, b, 15.0, 5 * k + s + 3)
            x = 42.2 if s > 0 else 25.4
            P.rect(d * x - 0.2, 14.2, d * x + 0.2, 14.6, blue, 0.024)
            cross(P, d * x, 14.4, 0.13, bone, 0.05, 0.03)
            Y.block(F, j0, a1, DECK - 0.7, ACEIL, *sorted((s * IW, s * (IW + 0.3))))
            for x in np.arange(11.65, a1, 3.95):                # ribs
                if not (s > 0 and 20 < x < 28.5):
                    F.box(Y.inside, x - 0.16, x + 0.16, DECK, ACEIL, *sorted((s * IW, s * (IW - 0.26))), bone)
        F.box(Y.inside, a1, a1 + 0.05, DECK, ACEIL, -IW, IW, bone, faces=("nx",))
        Y.block(F, a1, a1 + 0.3, DECK - 0.7, ACEIL, -IW, IW)
        P = F.plane(Y.inside, "W", a1)
        P.rect(-IW, DECK, IW, 11.7, blue, 0.02)
        gauge(Y, P, 0, 11.9, 14.7, 6.2)
        for e in (-4.2, 4.2):
            rising(P, e, 12.1, 4, 0.5, blue, 0.02)
        ribbon(Y, F, [(3.0, 1.0), (5.2, 1.7), (7.0, 3.3), (10.4, 3.7), (14.4, 3.2), (17, 2.9), (20, 3.6), (23, 2.8), (26, 3.6), (28.6, 3.0), (31.2, 3.0), (33.8, 0.2), (36.5, -2.5), (39.5, 0.2), (42.6, 2.8), (45.9, 0.7)], DECK)
        ribbon(Y, F, [(3.0, -1.0), (5.4, -2.4), (7.4, -3.8), (10.6, -3.3), (14.4, -3.0), (17, -3.6), (20.5, -2.8), (24, -3.6), (28.6, -3.0), (31.2, -3.0), (34.0, -3.2), (36.4, 0.7), (39.4, -3.2), (43, -1.4), (45.9, -0.4)], DECK, 0.42)
        for x in np.arange(11.65, a1 - 1, 3.95):                # ceiling beams stand on the ribs
            F.box(Y.inside, x - 0.18, x + 0.18, ACEIL - 0.4, ACEIL, -IW, IW, bone, faces=("bottom", "px", "nx"))
    for k in range(3):                                          # the ring's walls, a window in each
        S, L, face = sector_wall(k, True)
        m = L / 2
        LW.panel(Y.inside, S, face, 0, 0, L, DECK, ACEIL, [(m + SASH[0], m + SASH[1], *SASH[2:], 0.25)], bone)
        P, c, e = S.plane(Y.inside, face, 0), LW.SIGN[face] * m, 1 if k % 2 else -1
        P.rect(c - m, DECK, c + m, 11.75, blue, 0.02)
        area(P, [(c + e * m, 11.75), (c + e * 2.45, 11.75), (c + e * 2.8, ACEIL), (c + e * m, ACEIL)], blue, 0.02)      # one side blue, the other white
        rising(P, c - e * 2.9, 12.2, 4, 0.5, blue, 0.02)
        Y.block(S, 0, L, LOW, ACEIL, *sorted((0, (0.3 if face == "N" else -0.3))))


def deck_face(Y, F, x0, x1, z0, z1):
    """A piece of floor: slab and soffit."""
    M = Y.M
    F.box(Y.inside, x0, x1, DECK - 0.3, DECK, z0, z1, M["w_dark"], mats={"top": M["w_slate"], "bottom": M["w_grey"]})
    Y.deck_box(F, x0, x1, z0, z1, DECK, 0.3)


def core(Y):
    """The root of the masts in the middle of the ring: a white shaft hung with equipment, bands running down it to the walls."""
    M = Y.M
    bone, blue, ink = (M[n] for n in ("w_bone", "s_blue", "ink"))
    V = upright(ARMS[0])
    V.prism(Y.inside, -2.7, 2.7, DECK, ACEIL, -3.4, 3.4, bone, 0.6, 0.05)
    V.prism(Y.inside, -2.8, 2.8, DECK, DECK + 0.4, -3.5, 3.5, blue, 0.62, 0.05)
    V.prism(Y.inside, -2.85, 2.85, ACEIL - 0.7, ACEIL, -3.55, 3.55, blue, 0.62, 0.06)
    ARMS[0].box(Y.solid, -2.8, 2.8, DECK - 0.3, ACEIL, -3.5, 3.5, M["black"])
    rows = ((11.75, 0.62), (12.42, 0.36), (12.82, 0.36), (13.6, 0.42), (14.06, 0.42))
    for i, (side, at, half) in enumerate((("N", -3.4, 2.0), ("S", 3.4, 2.0), ("E", 2.7, 2.7), ("W", -2.7, 2.7))):
        P = V.plane(Y.inside, side, at)
        for e in (-1, 1):
            a, b = sorted((e * 0.85, e * half))
            modules(Y, P, a, b, rows, 90 + 2 * i + e)
            dots(P, a + 0.2, 13.3, 7, 2, 0.13, 0.035, ink)
        for x in (-0.5, -0.17, 0.2, 0.52):                      # thin leads
            tube(Y.inside, [P.at(x, 12.9, 0.05), P.at(x + 0.05, 13.4, 0.09), P.at(x - 0.04, 14.0, 0.09), P.at(x, 14.6 - abs(x) * 0.4, 0.05)], 0.022, bone, 5)
        for e in (-1, 1):
            plate(Y.inside, P, e * 0.36 - 0.32, 12.6, e * 0.36 + 0.32, 12.85, ink, 0.12, 0.04, b=0.02)
    for path in ([(0.0, 3.42), (0.0, 4.1), (1.4, 5.1), (2.6, 5.5), (4.0, 6.9)], [(0.0, -3.42), (0.0, -4.1), (1.4, -5.1), (2.6, -5.5), (4.0, -6.9)],
                 [(-2.72, 0.0), (-3.4, 0.0), (-5.0, 0.6), (-6.5, -0.4), (-8.1, 0.0)]):
        ribbon(Y, ARMS[0], path, DECK, wall=14.0)
    for B in SECT:                                              # a bench under each window
        bench(Y, B, 7.15, 8.0, -1.9, 1.9)


def rooms(Y):
    for k, F in enumerate(ARMS):
        upper(Y, F, k)
        (optics, samples, computing)[k](Y, F)


def upper(Y, F, k):
    """What every arm has: a wall with two doors between its rooms, a stripe down the floor."""
    M = Y.M
    bone, acid, blue = (M[n] for n in ("w_bone", "w_acid", "s_blue"))
    holes = [(-4.5, -1.6, DECK, 13.7), (1.6, 4.5, DECK, 13.7)]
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
        P.stripes(a, -5.2, b, 5.2, acid, 0.3, 0.62, 1.0, 0.0)
    P.code(f"0{k + 1}", BULK + 1.3, -0.6, 1.2, blue, 0.0)
    for s in (-1, 1):                                           # borders of the walk, a dark inlay in the far room
        for a, b in ((j, j + 6.5) for j in (15.0, 22.0, 31.0, 38.6)):
            P.rect(a, s * 4.3 - 0.05, b, s * 4.3 + 0.05, blue, 0.0)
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
    for x, z in ((33.6, 2.1), (40.4, -2.1)):
        c = F(x, 12.75, z)
        lathe(Y.inside, c - F.x * 0.14, c + F.x * 0.14, [(0, 0.01, dark), (0, 1.25, dark), (0.05, 1.36, night), (0.23, 1.36, night), (0.28, 1.26, M["tank"]), (0.23, 0.7, M["tank"]), (0.21, 0.01, None)], night, 26)
        F.box(Y.inside, x - 0.45, x + 0.45, DECK, DECK + 0.25, z - 1.1, z + 1.1, acid)
        for e in (-1.42, 1.42):
            F.box(Y.inside, x - 0.1, x + 0.1, DECK, 13.0, z + e - 0.08, z + e + 0.08, night)
        Y.block(F, x - 0.3, x + 0.3, DECK, 14.1, z - 1.45, z + 1.45)
    bench(Y, F, 34.6, 37.6, -5.1, -4.2)
    bench(Y, F, 41.8, 44.8, 4.2, 5.1)
    racks(Y, F, 19.0, 27.4, IW - 0.65, IW, DECK, 12.25, "N", 11)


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
        tank(Y, F, x, -1.9 if i % 2 else 1.9, h=3.0, r=0.8)
    bench(Y, F, 33.0, 36.8, -0.55, 0.55)
    for x in (33.8, 35.0, 36.1):
        tank(Y, F, x, 0, DECK + 0.95, 1.0, 0.3)
    racks(Y, F, 32.0, 40.0, -IW, 0.65 - IW, DECK, 13.1, "S", 22)
    for x in (40.6, 42.4):
        tank(Y, F, x, 4.2, h=2.3, r=0.45)


def computing(Y, F):
    """South-west arm: machine islands with an aisle on either side, then the watch room with its plotting table."""
    M = Y.M
    for i, (a, b) in enumerate(((17.6, 21.6), (23.4, 27.4))):
        racks(Y, F, a, b, 0.0, 0.8, DECK, 13.4, "S", 31 + i)
        racks(Y, F, a, b, -0.8, 0.0, DECK, 13.4, "N", 33 + i)
    for z in (-2.8, 2.8):
        on_frame(F, CW.console, Y, 34.0, z, DECK, 2.6, None, int(40 + (6 if z > 0 else -6)))
    x, z = 40.0, 0.0                                            # plotting table
    F.box(Y.inside, x - 1.7, x + 1.7, DECK, DECK + 0.8, z - 1.1, z + 1.1, M["w_night"])
    F.box(Y.inside, x - 1.8, x + 1.8, DECK + 0.8, DECK + 0.95, z - 1.2, z + 1.2, M["w_bone"])
    P = F.floor(Y.inside, DECK + 0.95)
    P.rect(x - 1.55, -z - 0.95, x + 1.55, -z + 0.95, M["screen"], 0.006)
    for b in BEARINGS:
        t = math.radians(b)
        P.stripes(x + 0.5 * math.cos(t) - 0.35, -z - 0.5 * math.sin(t) - 0.2, x + 0.5 * math.cos(t) + 0.35, -z - 0.5 * math.sin(t) + 0.2, M["s_blue"], 0.12, 0.2, 1.0, 0.012)
    Y.block(F, x - 1.8, x + 1.8, DECK, DECK + 0.95, z - 1.2, z + 1.2)
    racks(Y, F, 37.0, 44.0, -IW, 0.65 - IW, DECK, 13.2, "S", 36)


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
         ((0.5, 9.0, -69.5, -51.0), (3.6, -17.1)))
MOVED = {0: ((0.0, 0.0),) * 3, 1: ((0.5, -11.5), (3.5, 6.5), (5.5, -16.5))}   # by an object's `station_moved` mark: how far its pieces stand already
MARK = 2                                                        # the mark for the shifts above; a new set of shifts gets a new one


def clear(report):
    gone = [o for o in bpy.data.objects if o.name.startswith("HERO_N1_研究站")]
    for o in gone:
        o.hide_render = o.hide_viewport = True
    report["hidden"], report["moved"] = len(gone), 0
    import heroes as H
    for o in [o for o in bpy.data.objects if o.name.startswith("MX_N2_天线场") and o.get("station_moved", 0) != MARK]:
        before = MOVED[o.get("station_moved", 0)]
        Mw = world_matrix(o)
        inv = np.linalg.inv(np.array(Mw))
        co, parts = H._loose_parts(o.data)
        R = np.array(Mw)
        w = H.b2g(co @ R[:3, :3].T + R[:3, 3])
        for _, vs in parts:
            c = (w[vs].min(0) + w[vs].max(0)) / 2
            for ((x0, x1, z0, z1), d), e in zip(MOVES, before):
                if x0 < c[0] - e[0] < x1 and z0 < c[2] - e[1] < z1:
                    w[vs] += np.array([d[0] - e[0], 0, d[1] - e[1]])
                    report["moved"] += 1
                    break
        b = H.g2b(w)
        o.data.vertices.foreach_set("co", (b @ inv[:3, :3].T + inv[:3, 3]).reshape(-1))
        o.data.update()
        o["station_moved"] = MARK


def shelters():
    """Rain covers under the roofs: axis boxes, three to an arm. The shader holds 64 for the whole map."""
    out = [{"id": f"{PRE}_大厅", "min": [C[0] - 9, 0.1, C[1] - 9], "max": [C[0] + 9, round(TOP + 0.4 - DROP, 3), C[1] + 9], "authoredLight": True}]
    for k, F in enumerate(ARMS):
        for i in range(3):
            a, b = J0 + (R1 - J0) * i / 3, J0 + (R1 - J0) * (i + 1) / 3
            p = np.array([F(x, 0, z) for x in (a, b) for z in (-IW, IW)])
            lo, hi = p.min(0), p.max(0)
            out.append({"id": f"{PRE}_机臂{NAMES[k]}_{i}", "min": [round(float(lo[0]), 3), 0.1, round(float(lo[2]), 3)],
                        "max": [round(float(hi[0]), 3), round(TOP - DROP - 0.1, 3), round(float(hi[2]), 3)], "authoredLight": True})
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


def settle(Y, by):
    """Set everything drawn so far down."""
    for m in vars(Y).values():
        if isinstance(m, K.Mesh):
            for v in m.verts:
                v[1] -= by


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
    masts(Y)
    settle(Y, LIFT)
    for k in range(3):
        arm(Y, k)
    hub(Y)
    with indoors(Y.M):
        for part in (shell, core, rooms):
            part(Y)
    settle(Y, DROP)
    for k in range(3):
        pier(Y, k)
        jack(Y, k)
    under(Y)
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
