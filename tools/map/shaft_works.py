"""The bunker's ways down: four entrances (E1 E2 in the yard, W1 W2 in the west cliff) instead of eight.

    Blender -b lockdown-marathon.blend --python tools/map/shaft_works.py [-- --out x.blend]

UG01, UG04, WG02 and WG03 stay, UG02, UG03, WG01 and WG04 go: pit, stairs, rails, head and corridor; their
openings are closed with plant panels. In a shaft that stays the stair leads to the gate and one landing past it.
There the old stair is blocked with wreckage and a rope hangs in a closed chute down to the hall's corridor, so
neither end sees the other: the surface and the hall are never drawn together.
Dark on purpose: few large panels, one lamp each at gate, rope and foot. Positions the game relies on (street doors,
gates, hall openings) are the old ones. Runs after yard_works.py, can be repeated: owns collection 99_SHAFT.
East frame: local x down the first flight (about north), z across it (about east). West frame: x north, z into the
cliff. y is the game's."""
import json
import os
import re
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import save_styled, script_args  # noqa: E402
import link_works as LW  # noqa: E402
import recipe as RCP  # noqa: E402
import relay_works as RW  # noqa: E402
import style_kit as K  # noqa: E402
import west_kit as W  # noqa: E402
import west_works as WW  # noqa: E402
import yard_works as YD  # noqa: E402
from relay_works import corners, target  # noqa: E402
from west_kit import UP, Y0, Frame, bend, lathe, sag, tube  # noqa: E402
from west_works import beam  # noqa: E402

COLL, PRE = YD.SHAFTS, "SW"
A = (-0.23061, -0.97305)                                          # down the first flight of an east shaft
STEP = (-5.688, -24.0)
EAST = [("E1", 0), ("E2", 3)]
WEST = [("W1", (-102.67, -9.04)), ("W2", (-109.8, -36.13))]
CLOSED_EAST, CLOSED_WEST = (1, 2), ((-95.57, 18.05), (-116.94, -63.21))
# bits of paving that filled the gaps round the old stair heads
FILL = ("MASS_地面找平_补洞_铺地", "GL_MASS_地面找平_补洞_铺地")
# (the cutters that open the site slab for the shafts stay as they are: touching one would re-cut the slab)
GONE = re.compile(r"^(?!GL_)(?!.*(布尔|辅助|净空)).*([UW]G0[1-4])(?!.*低台地入口接驳)")
FOOT = -13.6
LIFT = 0.012                                                      # over the hall's slab, which runs under these floors


def east(n):
    return Frame((-33.4 + n * STEP[0], 3.5 + n * STEP[1]), A)


def west(o):
    return Frame(o, (-0.23098, -0.97296))


def paints(M):
    image = K._image("RW_panels", RW._panels())
    for key, hexc, rough, metal in (("wall", "#262c33", 0.62, 0.10), ("wall2", "#3a424b", 0.60, 0.08), ("tread", "#30353b", 0.74, 0.05), ("figure", "#a9bccb", 0.6, 0.0), ("rope", "#b9e01a", 0.8, 0.0)):
        m = RCP._material(f"SW_{key}", hexc, metal, rough, image, kind="hero")
        m["lockdown_tint"] = [float(v) for v in RCP._lin(hexc)]
        M["s_" + key] = m
    M["asphalt"] = bpy.data.materials["M37_近黑沥青步道"]


# ------------------------------------------------------------------ pieces
OPPOSITE = {"N": "S", "S": "N", "E": "W", "W": "E"}


def wall(Y, F, face, at, a, b, lo, hi, holes=(), mat="s_wall", solid=0.24):
    """Inner wall whose painted side looks to `face`; a..b along the other axis; holes (a, b, lo, hi)."""
    p, e = F.plane(Y.skin, face, at), LW.SIGN[face]
    cut = sorted({a, b} | {v for h in holes for v in h[:2] if a < v < b})
    for s0, s1 in zip(cut, cut[1:]):
        m, y = (s0 + s1) / 2, lo
        for h in sorted((h for h in holes if h[0] < m < h[1]), key=lambda h: h[2]) + [(0, 0, hi, hi)]:
            if h[2] - y > 0.02:
                q = sorted((e * s0, e * s1))
                p.rect(q[0], y, q[1], h[2], Y.M[mat], 0.0)
            y = max(y, h[3])
    if solid:
        d = -solid if face in "SE" else solid
        n0, n1 = sorted((at, at + d))
        LW.wall_solid(Y, F, "z" if face in "NS" else "x", n0, n1, a, b, lo, hi, holes)
    return p


def ground(Y, F, x0, x1, z0, z1, y, mat="s_tread", solid=True):
    F.box(Y.deck, x0, x1, y - 0.05, y, z0, z1, Y.M[mat], faces=("top",))
    if solid:
        Y.deck_box(F, x0, x1, z0, z1, y, 0.26)


def lid(Y, F, x0, x1, z0, z1, y, mat="s_wall", solid=True):
    F.box(Y.skin, x0, x1, y, y + 0.05, z0, z1, Y.M[mat], faces=("bottom",))
    if solid:
        Y.block(F, x0, x1, y, y + 0.2, z0, z1)


def stairs(Y, F, z0, z1, xa, ya, xb, yb, n):
    """Flight along F's x with a dark tread and a pale nose, solid underneath."""
    k, t = Y.M["w_night"], Y.M["s_tread"]
    for i in range(n):
        y = ya + (yb - ya) * (i + 1) / n
        a, b = xa + (xb - xa) * i / n, xa + (xb - xa) * (i + 1) / n
        lo, hi = min(y, y - (yb - ya) / n), max(y, y - (yb - ya) / n)
        d = 1 if b > a else -1
        F.box(Y.steps, min(a, b), max(a, b), lo - 0.01, lo + (0.0 if i == n - 1 and yb < ya else 0.01), z0, z1, t, faces=("top",))   # the last one meets the floor
        LW.quad(Y.steps, [F(a, lo, z0), F(a, lo, z1), F(a, hi, z1), F(a, hi, z0)], k, F.x * d)
        F.box(Y.steps, a - 0.05 if d > 0 else a, a if d > 0 else a + 0.05, hi + 0.002, hi + 0.012, z0, z1, Y.M["acid" if i in (0, n - 1) else "s_figure"], faces=("top",))
    m = (z0 + z1) / 2
    W.slope(Y.ramp, F(xa, ya, m), F(xb, yb, m), z1 - z0, 0.5, k)   # deep enough that its underside is no ceiling to the floor ahead


def under(Y, F, z0, z1, xa, ya, xb, yb, thick=0.34):
    q = [F(xa, ya - thick, z0), F(xb, yb - thick, z0), F(xb, yb - thick, z1), F(xa, ya - thick, z1)]
    LW.quad(Y.steps, q, Y.M["w_night"], -UP)


def lamp(Y, F, x, y, z, face="x"):
    """Small caged wall lamp."""
    d = (0.05, 0.16) if face == "x" else (0.16, 0.05)
    F.box(Y.gear, x - d[0] - 0.03, x + d[0] + 0.03, y - 0.14, y + 0.14, z - d[1] - 0.03, z + d[1] + 0.03, Y.M["w_night"])
    F.box(Y.light, x - d[0] - 0.05, x + d[0] + 0.05, y - 0.05, y + 0.05, z - d[1], z + d[1], Y.M["glow"])


def rail(Y, a, b):
    """One bent handrail on brackets."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    tube(Y.rail, [a, b], 0.035, Y.M["w_grey"], 6)


def wreck(Y, F, x0, x1, z0, z1, y, seed, ceiling, top=2.0):
    """What blocks the old stair: fallen beams, broken cases, a warning barrier in front (toward -x of F)."""
    M, r = Y.M, np.random.default_rng(seed)
    w = z1 - z0
    for x, z, a, h, s, key in ((0.42, 0.28, 12, 0.0, 1.05, "w_dark"), (0.55, 0.74, -18, 0.0, 0.9, "w_grey"), (0.62, 0.45, 31, 0.86, 0.85, "w_orange"), (0.80, 0.2, -8, 0.2, 1.0, "s_wall2")):
        G = YD.sub(F, x0 + (x1 - x0) * x, z0 + w * z, a)
        q = y + h
        G.box(Y.stock, -s / 2, s / 2, q, q + s * 0.78, -s * 0.42, s * 0.42, M[key])
        G.box(Y.stock, -s / 2 - 0.02, s / 2 + 0.02, q + s * 0.3, q + s * 0.38, -s * 0.42 - 0.02, s * 0.42 + 0.02, M["black"])
    for i in range(5):
        a = F(x0 + (x1 - x0) * r.uniform(0.35, 0.7), y + r.uniform(0.0, 0.3), z0 + w * r.uniform(0.05, 0.95))
        b = F(x0 + (x1 - x0) * r.uniform(0.45, 0.95), y + top * r.uniform(0.75, 1.1), z0 + w * r.uniform(0.05, 0.95))
        beam(Y.stock, a, b, 0.16, 0.22, M[("w_dark", "w_rust", "w_grey")[i % 3]])
    for i in range(3):
        a = F(x0 + (x1 - x0) * 0.5, y + top * 1.25, z0 + w * (0.2 + 0.3 * i))
        tube(Y.cable, sag(a, F(x0 + (x1 - x0) * 0.34, y + 0.7 + 0.35 * i, z0 + w * (0.35 + 0.2 * i)), 0.3, 6), 0.03, M["rubber"], 5)
    F.box(Y.stock, x0 + 0.05, x0 + 0.13, y + 0.55, y + 0.95, z0 + 0.06, z1 - 0.06, M["w_acid"])
    F.box(Y.stock, x0 + 0.03, x0 + 0.15, y, y + 1.02, z0 + 0.1, z0 + 0.2, M["black"])
    F.box(Y.stock, x0 + 0.03, x0 + 0.15, y, y + 1.02, z1 - 0.2, z1 - 0.1, M["black"])
    p = F.plane(Y.stock, "W", x0 + 0.05)
    p.stripes(z0 + 0.12, y + 0.57, z1 - 0.12, y + 0.93, M["black"], 0.2, 0.42, 1.0, 0.008)
    Y.block(F, x0, x1, y - 0.1, ceiling, z0, z1, Y.cover)


def chute(Y, F, x0, x1, z0, z1, lip, top, tip, side, seed):
    """Rope chute between two levels. lip: the upper floor; top: its ceiling; tip: ceiling of the room below;
    side: the way (+1 / -1 along x) the rope's landing lies. Returns the rope's x and z."""
    M = Y.M
    mx, mz = (x0 + x1) / 2 + 0.25 * side, (z0 + z1) / 2
    k = M["black"]
    # winch frame on the ceiling, the drum and the rope
    F.box(Y.gear, x0 + 0.1, x1 - 0.1, top - 0.5, top - 0.28, mz - 0.55, mz - 0.38, M["w_orange"])
    F.box(Y.gear, x0 + 0.1, x1 - 0.1, top - 0.5, top - 0.28, mz + 0.38, mz + 0.55, M["w_orange"])
    lathe(Y.gear, F(mx - 0.42 * side, top - 0.55, mz - 0.34), F(mx - 0.42 * side, top - 0.55, mz + 0.34), [(0, 0, None), (0, 0.4, None), (0.08, 0.4, None), (0.08, 0.27, M["s_rope"]), (0.6, 0.27, None), (0.6, 0.4, None), (0.68, 0.4, None), (0.68, 0, None)], M["w_dark"], 14)
    tube(Y.cable, [F(mx - 0.15 * side, top - 0.55, mz), F(mx, top - 0.8, mz), F(mx, FOOT + 0.14, mz)], 0.035, M["s_rope"], 6)
    for y in np.arange(FOOT + 1.2, top - 1.4, 1.5):               # grips along it
        F.box(Y.gear, mx - 0.07, mx + 0.07, y, y + 0.1, mz - 0.07, mz + 0.07, k)
    lathe(Y.gear, F(mx, FOOT + 0.5, mz), F(mx, FOOT + 0.05, mz), [(0, 0.03, None), (0.1, 0.13, None), (0.32, 0.13, None), (0.45, 0.05, None), (0.45, 0, None)], M["w_orange"], 10)
    # guide rails down the chute
    for x in (x0 + 0.12, x1 - 0.12):
        F.box(Y.gear, x - 0.06, x + 0.06, tip - 0.3, top - 0.3, z1 - 0.2, z1 - 0.02, M["w_grey"])
    for y in np.arange(tip + 0.6, lip - 0.4, 2.0):
        F.box(Y.gear, x0 + 0.04, x1 - 0.04, y, y + 0.14, z1 - 0.16, z1 - 0.02, M["w_dark"])
    # collar where the chute opens below, landing pad on the floor
    for a, b, c, d in ((x0 - 0.1, x1 + 0.1, z0 - 0.1, z0 + 0.12), (x0 - 0.1, x1 + 0.1, z1 - 0.12, z1), (x0 - 0.1, x0 + 0.12, z0, z1), (x1 - 0.12, x1 + 0.1, z0, z1)):
        F.box(Y.gear, a, b, tip - 0.24, tip + 0.1, c, d, M["w_acid"])
    g = F.floor(Y.floor, FOOT)
    g.rect(x0 + 0.2, -z1 + 0.2, x1 - 0.2, -z0 - 0.2, M["w_night"], 0.02)
    g.ring(mx, -mz, 0.85, 1.05, M["w_acid"], step=15, out=0.03)
    g.ring(mx, -mz, 0.3, 0.38, M["s_figure"], step=20, out=0.03)
    # guard round the opening above: a frame with a gap you clip on through
    ex = x1 if side > 0 else x0
    pts = [F(ex + 0.06 * side, lip, z0 + 0.04), F(ex + 0.06 * side, lip, mz - 0.62)], [F(ex + 0.06 * side, lip, mz + 0.62), F(ex + 0.06 * side, lip, z1 - 0.04)]
    for q in pts:
        Y.railing(q, 1.05, "acid", solid=False, pitch=1.2)
    F.box(Y.gear, min(ex, ex + 0.12 * side), max(ex, ex + 0.12 * side), lip + 0.95, lip + 1.05, mz - 0.62, mz + 0.62, M["w_orange"])
    F.box(Y.gear, min(ex, ex + 0.1 * side), max(ex, ex + 0.1 * side), lip - 0.3, lip + 0.02, z0, z1, M["w_acid"])
    Y.block(F, min(ex, ex + 0.12 * side), max(ex, ex + 0.12 * side), lip, lip + 1.1, z0, z1, Y.bar)
    return mx, mz


def figure(Y, F, face, at, c, y, h, text, mat="s_figure"):
    F.plane(Y.plate, face, at).code(text, LW.SIGN[face] * c - 0.42 * h * len(text), y, h, Y.M[mat], 0.012)


# ------------------------------------------------------------------ east: street head, stair, gate room, chute, foot
def east_shaft(Y, F, tag, seed):
    M = Y.M
    k, night, dark, bone, acid = M["black"], M["w_night"], M["w_dark"], M["w_bone"], M["w_acid"]
    z0, z1 = -0.14, 3.28
    # street head: two white cheeks, a dark spine between them, a machine block behind
    side = YD.fillet([(-7.6, 0.25), (2.4, 0.25), (2.4, 3.3), (0.9, 4.25), (-6.5, 4.25), (-7.6, 3.2)], [0.05, 0.05, 0.3, 0.5, 0.7, 0.4], 4)
    for a, b in ((-1.15, z0 - 0.02), (z1 + 0.02, 4.3)):
        YD.extrude(Y.skin, F, side, a, b, bone, 0.12)
        Y.block(F, -7.6, 2.4, 0.25, 4.2, a, b)
    YD.extrude(Y.skin, F, YD.fillet([(-7.1, 2.95), (2.3, 2.95), (2.3, 3.2), (0.8, 4.0), (-6.4, 4.0), (-7.1, 3.4)], 0.15, 3), z0 - 0.1, z1 + 0.1, night, 0.02)
    Y.block(F, -7.1, 2.4, 2.95, 4.0, z0, z1)
    YD.extrude(Y.gear, F, YD.fillet([(2.0, 0.2), (7.4, 0.2), (7.4, 1.5), (6.6, 2.3), (2.0, 2.3)], [0, 0, 0.2, 0.2, 0], 3), -0.85, 4.0, dark, 0.1)
    Y.block(F, 2.0, 7.4, 0.2, 2.3, -0.85, 4.0)
    for f, at in (("S", 4.0), ("N", -0.85)):
        p, e = F.plane(Y.gear, f, at), LW.SIGN[f]
        q = sorted((e * 3.0, e * 6.4))
        YD.LW_louvre(Y, p, q[0], 0.6, q[1], 1.8)
    for z in (0.5, 0.95):
        tube(Y.pipe, bend([F(6.9, 0.4, z), F(6.9, 2.75, z), F(3.0, 2.75, z), F(3.0, 3.3, z), F(1.4, 3.3, z)], 0.3, 3), 0.14, M["w_pipe"], 8)
    F.box(Y.gear, 4.2, 5.6, 2.3, 2.9, 1.9, 3.3, M["w_orange"])
    Y.block(F, 4.2, 5.6, 2.3, 2.9, 1.9, 3.3)
    for f, at in (("S", 4.3), ("N", -1.15)):
        p, e = F.plane(Y.plate, f, at), LW.SIGN[f]
        s0, s1 = sorted((e * -7.4, e * 2.2))
        p.code(tag, s0 + 1.0, 1.35, 1.9, k, 0.014)
        p.rect(s0 + 1.0, 1.08, s1 - 1.2, 1.14, k, 0.014)
        p.stripes(s1 - 3.2, 0.5, s1 - 0.5, 0.9, k, 0.24, 0.5, 1.0, 0.014)
        target(p, s1 - 1.5, 2.6, 0.42, k, 0.014, 0.05)
        corners(p, s0 + 0.5, 0.6, s1 - 0.5, 3.6, k, 0.014, 0.4)
        YD.specks(p, s0 + 4.6, 1.5, s1 - 2.4, 3.2, k, 9, seed, 0.014)
    LW.frame_hole(Y, F, "W", -7.1, (0.0, 3.14, Y0, 2.75, 0.1), w=0.2, front=0.3, back=-0.3, mat="w_acid", glow=None)
    p = F.plane(Y.plate, "W", -7.1)
    p.code(tag, 0.3, 3.12, 0.5, M["s_figure"], 0.02)
    p.stripes(1.6, 3.14, 3.0, 3.56, acid, 0.18, 0.38, 1.0, 0.02)
    # inside: walls of the first two flights, ceiling that follows them down
    for f, at in (("S", z0), ("N", z1)):
        wall(Y, F, f, at, -7.1, 6.44, -3.86, 0.3, solid=0.24)
        wall(Y, F, f, at, -7.1, 2.4, 0.3, 2.96, solid=0)
        p, e = F.plane(Y.plate, f, at), LW.SIGN[f]
        c = [(-5.26, 0.4), (-1.66, -1.6), (-0.16, -1.6), (3.44, -3.6)]
        for (xa, ya), (xb, yb) in zip(c, c[1:]):                  # pale skirting that runs down with the steps
            q = [p.at(e * xa, ya + 0.12, 0.012), p.at(e * xb, yb + 0.12, 0.012), p.at(e * xb, yb + 0.3, 0.012), p.at(e * xa, ya + 0.3, 0.012)]
            LW.quad(Y.plate, q, M["s_wall2"], F.z * (1 if f == "S" else -1))
        off = 0.1 * (1 if f == "S" else -1)
        for (xa, ya), (xb, yb) in zip(c, c[1:]):
            rail(Y, F(xa, ya + 0.95, at + off), F(xb, yb + 0.95, at + off))
        s0 = min(e * -4.4, e * -1.4)
        p.code(tag, s0, 0.4, 1.5, M["s_figure"], 0.012)
    pts = [(-7.1, 2.94), (-1.4, 2.94), (3.4, -0.45), (6.44, -0.62)]
    for (xa, ya), (xb, yb) in zip(pts, pts[1:]):
        LW.quad(Y.skin, [F(xa, ya, z0), F(xb, yb, z0), F(xb, yb, z1), F(xa, ya, z1)], M["s_wall"], -UP)
        F_ = [F(xa, ya, 1.57), F(xb, yb, 1.57)]
        W.slope(Y.solid, F_[0] + UP * 0.2, F_[1] + UP * 0.2, z1 - z0, 0.2, k)
    ground(Y, F, -7.1, -5.26, z0, z1, Y0 + 0.012, "w_dark")
    stairs(Y, F, z0, z1, -5.26, 0.4, -1.66, -1.6, 12)
    ground(Y, F, -1.66, -0.16, z0, z1, -1.6)
    stairs(Y, F, z0, z1, -0.16, -1.6, 3.44, -3.6, 12)
    ground(Y, F, 3.44, 6.44, z0, z1, -3.6)
    lamp(Y, F, -0.9, 0.9, z1 - 0.08, "z")
    # gate room at -3.6
    X1, Z0, Z1 = 10.07, -0.18, 7.08
    ground(Y, F, 6.44, X1, Z0, Z1, -3.6)
    lid(Y, F, 6.0, X1, Z0, Z1, -0.45)
    wall(Y, F, "W", X1, Z0, Z1, -3.86, -0.45, mat="s_wall2")
    wall(Y, F, "S", Z0, 6.44, X1, -3.86, -0.45)
    wall(Y, F, "N", Z1, -2.6, X1, FOOT - 0.2, -0.3)
    F.box(Y.skin, 6.24, 6.5, -3.7, -0.4, z1, 3.52, M["w_acid"])
    figure(Y, F, "W", X1, 3.5, -2.9, 1.7, tag)
    p = F.plane(Y.plate, "W", X1)
    p.stripes(Z0 + 0.1, -3.55, Z1 - 0.1, -3.2, acid, 0.3, 0.64, 1.0, 0.012)
    for z in (0.35, 0.75):
        tube(Y.pipe, bend([F(6.6, -0.8, z), F(9.7, -0.8, z), F(9.7, -3.55, z)], 0.3, 3), 0.13, M["w_pipe"], 7)
    lamp(Y, F, X1 - 0.08, -1.3, 1.6)
    lamp(Y, F, X1 - 0.08, -1.3, 5.4)
    # past the gate: the short flight, a landing, the blocked stair, the chute
    stairs(Y, F, 3.52, Z1, 6.64, -3.6, 3.04, -5.6, 12)
    ground(Y, F, 0.6, 3.04, 3.52, Z1, -5.6)
    low = -3.72                                                 # the street stair runs over the alcove
    old = (0.6, 3.0, -5.6, low)
    wall(Y, F, "S", 3.52, -2.6, 6.24, -5.9, -0.3, [old])
    lid(Y, F, -2.6, 6.24, 3.52, Z1, -0.3)
    wall(Y, F, "E", -2.6, 3.52, Z1, FOOT - 0.2, -0.3)
    wall(Y, F, "W", 0.6, 3.52, Z1, -10.2, -5.84)
    wall(Y, F, "S", 3.52, -2.6, 0.6, -10.2, -5.9)
    LW.frame_hole(Y, F, "S", 3.52, (*old, 0.1), w=0.16, front=0.08, back=-0.2, mat="w_orange", glow=None)
    G = Frame(tuple(F(0, 0, 3.4)[[0, 2]]), (-F.z[0], -F.z[2]))     # the alcove: x away from the landing, z along F's x
    wall(Y, G, "S", 0.6, 0, 3.4, -5.9, low, solid=0)
    wall(Y, G, "N", 3.0, 0, 3.4, -5.9, low, solid=0)
    wall(Y, G, "W", 3.4, 0.6, 3.0, -5.9, low, mat="w_night", solid=0)
    lid(Y, G, 0, 3.4, 0.6, 3.0, low, "w_night", False)
    ground(Y, G, 0, 3.4, 0.6, 3.0, -5.6)
    wreck(Y, G, 0.0, 2.8, 0.6, 3.0, -5.6, seed, low, 1.4)
    # chute and the room at its foot
    mx, mz = chute(Y, F, -2.6, 0.6, 3.52, Z1, -5.6, -0.3, -10.2, 1, seed)
    figure(Y, F, "E", -2.6, 5.3, -4.6, 1.5, "-1")
    figure(Y, F, "N", Z1, -1.0, -9.0, 1.4, "-2")
    lamp(Y, F, 1.9, -3.4, Z1 - 0.08, "z")
    foot(Y, F, (-2.6, 5.6, Z0, Z1), (-2.6, 0.6, 3.52, Z1), ("S", Z0, 1.54, 4.84), tag)
    x0, x1 = 1.54, 4.84
    ground(Y, F, x0, x1, -3.456, Z0, FOOT + LIFT)
    lid(Y, F, x0, x1, -3.4, Z0, -10.6)
    wall(Y, F, "E", x0, -3.4, Z0, FOOT, -10.6)
    wall(Y, F, "W", x1, -3.4, Z0, FOOT, -10.6)
    door(Y, F, "N", -3.456, x0, x1, tag)
    return {"top": F(1.75, -5.6, mz), "foot": F(mx + 1.9, FOOT, mz - 0.4), "rope": F(mx, 0, mz)}


def foot(Y, F, box, hole, way, tag):
    """Room under the chute: x0 x1 z0 z1, the chute's opening in its ceiling, the way out (face, at, a, b)."""
    M = Y.M
    x0, x1, z0, z1 = box
    hx0, hx1, hz0, hz1 = hole
    tip = -10.2
    ground(Y, F, x0, x1, z0, z1, FOOT + LIFT)
    for a, b, c, d in ((x0, hx0, z0, z1), (hx1, x1, z0, z1), (hx0, hx1, z0, hz0), (hx0, hx1, hz1, z1)):
        if b - a > 0.05 and d - c > 0.05:
            lid(Y, F, a, b, c, d, tip)
    f, at, a, b = way
    for face, s, lo, hi in (("S", z0, x0, x1), ("N", z1, x0, x1), ("E", x0, z0, z1), ("W", x1, z0, z1)):
        wall(Y, F, face, s, lo, hi, FOOT - 0.2, tip, [(a, b, FOOT - 0.2, -10.6)] if (face, s) == (f, at) else (), mat="s_wall2" if face in "EW" else "s_wall")
    LW.frame_hole(Y, F, f, at, (a, b, FOOT, -10.6, 0.1), w=0.18, front=0.1, back=-0.1, mat="w_acid", glow=None)
    far = "W" if abs(hx0 - x0) < 0.1 else "E"
    m = (z0 + z1) / 2
    figure(Y, F, far, x1 if far == "W" else x0, m, -12.9, 1.7, tag)
    p = F.plane(Y.plate, far, x1 if far == "W" else x0)
    q = sorted((LW.SIGN[far] * (z0 + 0.1), LW.SIGN[far] * (z1 - 0.1)))
    p.stripes(q[0], FOOT + 0.05, q[1], FOOT + 0.35, M["w_acid"], 0.3, 0.64, 1.0, 0.012)
    back = OPPOSITE[f]
    c = z1 if back == "N" else z0
    n = -1 if back == "N" else 1
    for i, r in enumerate((0.2, 0.13, 0.13)):                     # pipes across the back wall
        y = -11.0 - 0.42 * i
        tube(Y.pipe, [F(x0 + 0.05, y, c + n * (r + 0.05)), F(x1 - 0.05, y, c + n * (r + 0.05))], r, M["w_pipe" if i else "w_slate"], 8)
    lamp(Y, F, (a + b) / 2, -10.4, at + (0.08 if f == "S" else -0.08), "z")
    # spare gear, clear of the pad and the door
    X = x1 - 0.8 if far == "W" else x0 + 0.7
    Z = z1 - 0.9 if f == "S" else z0 + 0.8
    F.box(Y.stock, X - 0.55, X + 0.45, FOOT, FOOT + 0.9, Z - 0.4, Z + 0.4, M["w_dark"])
    F.box(Y.stock, X - 0.57, X + 0.47, FOOT + 0.38, FOOT + 0.46, Z - 0.42, Z + 0.42, M["w_acid"])
    Y.block(F, X - 0.55, X + 0.45, FOOT, FOOT + 0.9, Z - 0.4, Z + 0.4, Y.cover)


def door(Y, F, face, at, x0, x1, tag):
    """The way into the shaft as the hall sees it: dark jambs, one lit sign."""
    M = Y.M
    p, e = F.plane(Y.gear, face, at), LW.SIGN[face]
    s0, s1 = sorted((e * x0, e * x1))
    d = -1 if face == "N" else 1
    for a, b, lo, hi in ((x0 - 0.5, x0, FOOT, -10.1), (x1, x1 + 0.5, FOOT, -10.1), (x0, x1, -10.6, -10.1)):
        q = sorted((at - 0.05 * d, at + 0.14 * d))
        F.box(Y.gear, a, b, lo, hi, q[0], q[1], M["w_dark"])
    p = F.plane(Y.plate, face, at + 0.14 * d)
    m = (s0 + s1) / 2
    p.code(tag, m - 0.42, -10.5, 0.34, M["w_bone"], 0.012)
    p.stripes(s0, -10.55, m - 0.7, -10.15, M["w_acid"], 0.16, 0.34, 1.0, 0.012)
    p.stripes(m + 0.7, -10.55, s1, -10.15, M["w_acid"], 0.16, 0.34, 1.0, 0.012)
    for a, b in ((s0 - 0.42, s0 - 0.08), (s1 + 0.08, s1 + 0.42)):
        p.stripes(a, FOOT + 0.1, b, FOOT + 1.6, M["w_acid"], 0.16, 0.34, 1.0, 0.012)
    F.box(Y.light, (x0 + x1) / 2 - 0.7, (x0 + x1) / 2 + 0.7, -10.08, -10.02, *sorted((at + 0.02 * d, at + 0.2 * d)), M["glow"])


# ------------------------------------------------------------------ west: cliff door, landing, chute, foot
def west_shaft(Y, F, tag, seed):
    M = Y.M
    k, acid = M["black"], M["w_acid"]
    lo, hi = -2.72, -0.14
    # portal on the cliff
    for a, b in ((-2.3, -1.27), (1.27, 2.3)):
        F.box(Y.skin, a, b, lo - 0.1, 0.42, -0.62, 0.05, M["w_bone"])
        Y.block(F, a, b, lo - 0.1, 0.42, -0.62, 0.05)
        p = F.plane(Y.plate, "N", -0.62)
        p.stripes(-b + 0.12, lo + 0.1, -a - 0.12, lo + 0.95, k, 0.2, 0.42, 1.0, 0.014)
    F.box(Y.skin, -1.27, 1.27, hi - 0.03, 0.42, -0.62, 0.05, M["w_night"])
    Y.block(F, -1.32, 1.32, hi, 0.42, -0.62, 0.05)
    p = F.plane(Y.plate, "N", -0.62)
    p.code(tag, 1.46, -1.4, 0.44, k, 0.014)
    p.code(tag, -0.42, -0.06, 0.38, M["w_bone"], 0.014)
    p.stripes(-1.25, -0.08, -0.6, 0.34, acid, 0.16, 0.34, 1.0, 0.014)
    p.stripes(0.6, -0.08, 1.25, 0.34, acid, 0.16, 0.34, 1.0, 0.014)
    for s in (-2.08, 2.08):
        tube(Y.pipe, bend([F(s, 0.36, -0.75), F(s, -1.75, -0.75), F(s * 1.22, -1.75, -0.75), F(s * 1.22, -1.75, 0.0)], 0.2, 3), 0.1, M["w_pipe"], 7)
    # passage and landing
    ground(Y, F, -1.27, 1.27, -0.6, 1.45, lo)
    lid(Y, F, -1.27, 1.27, 0.05, 1.45, hi - 0.03)
    wall(Y, F, "E", -1.27, 0.05, 1.45, lo, hi)
    wall(Y, F, "W", 1.27, 0.05, 1.45, lo, hi)
    x0, x1, z0, z1, tip = -1.46, 4.7, 1.45, 6.32, -10.2      # just inside the pit cut for the old shaft
    ground(Y, F, x0, 1.5, z0, z1, lo)
    lid(Y, F, x0, x1, z0, z1, -0.3)
    wall(Y, F, "S", z0, x0, x1, lo - 0.2, -0.3, [(-1.27, 1.27, lo - 0.2, hi - 0.16)])
    wall(Y, F, "E", x0, z0, z1, lo - 0.2, -0.3, mat="s_wall2")
    wall(Y, F, "N", z1, x0, x1, tip, -0.3)
    wall(Y, F, "W", x1, 3.72, z1, tip, -0.3)
    wall(Y, F, "E", 1.5, 3.72, z1, tip, lo - 0.24)
    wall(Y, F, "S", 3.72, 1.5, x1, tip, -0.3)
    # the old stair's lane, blocked
    wall(Y, F, "N", 3.6, 1.5, x1, lo - 0.2, -0.3, solid=0)
    F.box(Y.skin, 1.44, 1.62, lo - 0.1, -0.3, 3.56, 3.76, acid)
    wall(Y, F, "W", x1, z0, 3.6, lo - 0.2, -0.3, mat="w_night", solid=0)
    ground(Y, F, 1.5, x1, z0, 3.6, lo)
    wreck(Y, F, 1.55, x1 - 0.1, z0, 3.6, lo, seed, -0.3, 1.8)
    figure(Y, F, "E", x0, 3.9, -2.0, 1.3, tag)
    p = F.plane(Y.plate, "E", x0)
    p.stripes(-z1 + 0.1, lo + 0.05, -z0 - 0.1, lo + 0.35, acid, 0.3, 0.64, 1.0, 0.012)
    for x in (-0.9, -0.5):
        tube(Y.pipe, bend([F(x, -0.55, z0 + 0.1), F(x, -0.55, z1 - 0.2), F(x, -2.7, z1 - 0.2)], 0.3, 3), 0.12, M["w_pipe"], 7)
    lamp(Y, F, 0.6, -1.0, z1 - 0.08, "z")
    mx, mz = chute(Y, F, 1.5, x1, 3.72, z1, lo, -0.3, tip, -1, seed)
    figure(Y, F, "W", x1, mz, -5.6, 1.4, "-1")
    figure(Y, F, "W", x1, mz, -9.4, 1.4, "-2")
    foot(Y, F, (x0, 5.5, z0, z1), (1.5, x1, 3.72, z1), ("N", z1, -1.2, 1.2), tag)
    a, b = -1.2, 4.2                                              # corridor, shifted along the hall wall
    ground(Y, F, a, b, z1, 9.17, FOOT + LIFT)
    lid(Y, F, a, b, z1, 9.15, -10.6)
    wall(Y, F, "E", a, z1, 9.15, FOOT, -10.6)
    wall(Y, F, "W", b, z1, 9.15, FOOT, -10.6)
    wall(Y, F, "S", z1 + 0.24, 1.2, b, FOOT, -10.6, solid=0)
    door(Y, F, "S", 9.17, a, b, tag)
    return {"top": F(0.3, lo, mz), "foot": F(mx - 1.9, FOOT, mz - 0.5), "rope": F(mx, 0, mz)}


# ------------------------------------------------------------------ the four that are gone
def plug(Y, F, face, at, x0, x1, lo, hi, thick, num, mat="w_dark"):
    """Closes an old opening: a plant panel with louvres, set a little proud of the wall."""
    M = Y.M
    d = -1 if face in "NW" else 1
    q = sorted((at + 0.1 * d, at - thick * d))
    F.box(Y.gear, x0 - 0.15, x1 + 0.15, lo - 0.1, hi + 0.12, q[0], q[1], M[mat])
    Y.block(F, x0 - 0.15, x1 + 0.15, lo - 0.1, hi + 0.12, q[0], q[1])
    p, e = F.plane(Y.plate, face, at + 0.1 * d), LW.SIGN[face]
    s0, s1 = sorted((e * x0, e * x1))
    m = s0 + (s1 - s0) * 0.62
    YD.LW_louvre(Y, F.plane(Y.gear, face, at + 0.1 * d), s0 + 0.15, lo + 0.5, m, hi - 0.25)
    p.code(num, m + 0.12, hi - 0.95, min(0.6, (s1 - m) * 0.5), M["s_figure"], 0.014)
    p.stripes(m + 0.12, lo + 0.5, s1 - 0.15, lo + 0.9, M["w_acid"], 0.16, 0.34, 1.0, 0.014)
    for z in (0.3, 0.62):
        x = F.plane(Y.plate, face, at)
        tube(Y.pipe, bend([F((s1 - z) * e, hi + 0.4, at + 0.28 * d), F((s1 - z) * e, lo + 1.35, at + 0.28 * d), F((s1 - z) * e, lo + 1.35, at)], 0.16, 3), 0.09, M["w_pipe"], 7)


def closed(Y):
    M = Y.M
    for i, n in enumerate(CLOSED_EAST):
        F = east(n)
        F.box(Y.deck, -6.95, 6.85, 0.2, 0.474, -0.5, 4.42, M["asphalt"])
        Y.deck_box(F, -6.95, 6.85, -0.5, 4.42, 0.474, 0.4)
        plug(Y, F, "N", -3.456, 1.54, 4.84, FOOT, -10.6, 0.7, f"P{i + 5}")
    for i, o in enumerate(CLOSED_WEST):
        F = west(o)
        plug(Y, F, "N", -0.42, -1.35, 1.35, -2.72, -0.1, 0.9, f"P{i + 7}")
        plug(Y, F, "S", 9.17, -1.2, 4.2, FOOT, -10.6, 0.7, f"P{i + 7}")


def aprons(Y):
    """Ground in front of the two street heads."""
    M = Y.M
    for tag, n in EAST:
        F = east(n)
        g = F.floor(Y.floor, Y0)
        g.rect(-12.2, -3.6, -7.75, 0.3, M["w_grey"], 0.03)
        g.stripes(-12.2, -4.1, -7.75, -3.65, M["w_acid"], 0.4, 0.86, 1.0, 0.034)
        g.stripes(-12.2, 0.35, -7.75, 0.8, M["w_acid"], 0.4, 0.86, 1.0, 0.034)
        for x in (-11.6, -10.2, -8.8):
            LW.quad(Y.floor, [F(x, Y0 + 0.045, 0.6), F(x + 0.9, Y0 + 0.045, 1.57), F(x, Y0 + 0.045, 2.54), F(x + 0.3, Y0 + 0.045, 1.57)], M["w_night"], UP)


def clear(report):
    gone = []
    for o in bpy.data.objects:
        if o.type in ("MESH", "CURVE", "FONT") and (GONE.match(o.name) or o.name in FILL):
            YD._hide(o, gone)
    report["hidden"] = len(gone)
    bpy.data.collections[COLL]["lockdown_hidden"] = json.dumps(gone, ensure_ascii=False)


def shelters():
    out = []
    for tag, n in EAST:
        F = east(n)
        for i, (x0, x1) in enumerate(((-7.0, -2.2), (-2.4, 2.4))):
            p = np.array([F(x, 0, z) for x in (x0, x1) for z in (-0.6, 3.8)])
            lo, hi = p.min(0) + 0.45, p.max(0) - 0.45
            out.append({"id": f"{PRE}_{tag}_{i}", "min": [round(float(lo[0]), 3), -14.0, round(float(lo[2]), 3)], "max": [round(float(hi[0]), 3), 4.0, round(float(hi[2]), 3)]})
    for tag, F, box, top in [(t, east(n), (-2.6, 10.1, -0.2, 7.1), 0.3) for t, n in EAST] + [(t, west(o), (-1.5, 5.5, 0.0, 6.4), 0.3) for t, o in WEST]:
        p = np.array([F(x, 0, z) for x in box[:2] for z in box[2:]])
        lo, hi = p.min(0), p.max(0)
        out.append({"id": f"{PRE}_{tag}_井", "min": [round(float(lo[0]), 3), -14.0, round(float(lo[2]), 3)], "max": [round(float(hi[0]), 3), top, round(float(hi[2]), 3)]})
    return out


def run():
    scene = bpy.context.scene
    report = {}
    coll = YD.collection(COLL)
    clear(report)
    bpy.context.view_layer.update()
    Y = YD.works(coll)
    paints(Y.M)
    ropes = {}
    for i, (tag, n) in enumerate(EAST):
        ropes[tag] = east_shaft(Y, east(n), tag, 11 + i)
    for i, (tag, o) in enumerate(WEST):
        ropes[tag] = west_shaft(Y, west(o), tag, 21 + i)
    closed(Y)
    aprons(Y)
    WW.assemble(Y, report, PRE)
    extra = json.loads(scene.get("lockdown_runtime_extra", "{}"))
    extra["shelters"] = [s for s in extra.get("shelters", []) if not s["id"].startswith(PRE + "_")] + shelters()
    scene["lockdown_runtime_extra"] = json.dumps(extra, ensure_ascii=False)
    report["ropes"] = {k: {p: [round(float(c), 2) for c in v] for p, v in r.items()} for k, r in ropes.items()}
    YD.log("shaft works:", json.dumps(report, ensure_ascii=False))
    return report


if __name__ == "__main__":
    args = script_args()
    out = args[args.index("--out") + 1] if "--out" in args else None
    run()
    YD.log("saved", save_styled(out))
