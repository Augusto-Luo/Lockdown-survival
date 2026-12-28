"""E1 control hub, CTRL-07: the teaching block north of the relay tower as the works that run it.

    Blender -b lockdown-marathon.blend --python tools/map/ctrl_works.py [-- --out x.blend]

  hall      main control: a cold white box over a dark belly, a smoked ribbon window to the tower, a mast. Inside,
            five tiers of consoles look south; ways in: tower bridge, east bridge, machine hall, sunken stair
  north     machine hall: swappable cabinets either side of a tall glazed gate, a slotted radome on the roof. Inside,
            racks on the porch level and a gallery along the wall it shares with the control hall
  west      signal lab: a tilted phased array over a white pod
  east      power and cooling: fans, cooling towers, thick pale pipes (the old walk at 8.5 m runs through it)
  under     legs, crimson service cores, trunks, tanks and barriers

Cold white, charcoal, smoked glass, crimson behind it, ice blue pipes, a little lime. Runs after relay_works.py and
can be repeated: it owns collection 98_CTRL and hides the old skins it replaces.
Block frame E: x along the north building (about east), z about south, origin where the hall meets it."""
import json
import math
import os
import re
import sys

import bmesh
import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import OFFSET_X, OFFSET_Y, save_styled, script_args, world_bounds_game, world_matrix  # noqa: E402
import link_works as LW  # noqa: E402
import recipe as RCP  # noqa: E402
import relay_works as RW  # noqa: E402
import style_kit as K  # noqa: E402
import tower_district as TD  # noqa: E402
import west_kit as W  # noqa: E402
import west_works as WW  # noqa: E402
from relay_works import Ax, corners, cross, dots, louvre, plate, target, ticks  # noqa: E402
from west_kit import UP, Y0, Frame, Path, bend, flat, lathe, sag, sweep, tube  # noqa: E402

COLL = "98_CTRL_总控中枢"
PRE = "CW"
E = Frame((30.09, -17.74), (0.9797, -0.2005))
V = Ax(E(0, 0, 0), E.x, UP, E.z)                                # upright: a = height
T = Ax(E(0, 0, 0), E.x, E.z, -UP)                               # lying north-south: a = z, z = -height
H = Ax(E(0, 0, 0), -UP, E.x, E.z)                               # lying east-west: x = -height, a = x
G = TD.GLYPHS
G.setdefault("T", [(0, 4.7, 4, 6), (1.35, 0, 2.65, 4.4)])
G.setdefault("P", [(0, 0, 1.3, 6), (1.6, 4.7, 4, 6), (2.7, 3.65, 4, 4.7), (1.6, 2.35, 4, 3.65)])
G.setdefault("S", [(0, 4.7, 4, 6), (0, 3.65, 1.3, 4.7), (0, 2.35, 4, 3.65), (2.7, 1.3, 4, 2.35), (0, 0, 4, 1.3)])
G.setdefault("D", [(0, 0, 1.3, 6), (1.6, 4.7, 3.3, 6), (1.6, 0, 3.3, 1.3), (2.7, 1.3, 4, 4.7)])

FRONT, BACK = -15.4, -0.4                                       # north building: faces of its dark core
OLD = ("20b_", "20d_", "23a_", "23b_", "23c_", "42_", "43_", "44_", "50_", "56_", "58_", "60_", "61_", "68_", "90_", "91_",
       "PC17_B07", "PC17_S01")
KEEP = re.compile(r"^V33_B07c_酸性绿贴平主体|^V38_B07接口|步梯_B07接口|^V40_B07c_(?!云梯穿越门洞_墙面接口1)|^RCP_|^MASS_连廊_封闭|·物理源$")


def log(*a):
    print("[ctrl]", *a, flush=True)


# ------------------------------------------------------------------ paint
def _shell(n=1024):
    """Cast white skin, 8 m a repeat: large plates, run-off from the joints, pin holes and small chips."""
    r = np.random.default_rng(1307)
    y, x = np.mgrid[0:n, 0:n]
    v = 1.0 - 0.07 * np.clip((W._noise(r, n, n, 4, 5, 5) - 0.42) * 2, 0, 1) - 0.04 * (W._noise(r, n, n, 60, 60, 3) - 0.5)
    streak = np.clip((W._noise(r, n, n, 2, 130, 3) - 0.5) * 3, 0, 1)
    for row in (0, n // 2):                                     # water marks fade below each joint
        d = ((y - row) % n) / (n * 0.42)
        v -= 0.20 * streak * np.clip(1 - d, 0, 1) ** 1.5
    for row, shift in ((0, 0), (n // 2, n // 4)):
        v[row:row + 3] = 0.52
        v[row + 3:row + 5] = 1.0
        for c in (shift, shift + n // 2):
            v[row:row + n // 2, c:c + 3] = 0.58
            for i in (-22, 22):
                for j in (26, n // 2 - 26):
                    m = np.hypot(x - (c + i) % n, y - row - j)
                    v[m < 4] = 0.55
    chip = W._noise(r, n, n, 70, 70, 2) * W._noise(r, n, n, 6, 8, 4)
    v -= 0.3 * np.clip((chip - 0.47) * 16, 0, 1)
    v = np.round(np.clip(v, 0.35, 1) * 40) / 40
    cool = (1 - v)[..., None] * np.array([0.06, 0.02, 0.0])
    return np.concatenate([np.clip(v[..., None] - cool, 0, 1), np.ones((n, n, 1))], 2)[::-1]


def paints(M):
    shell, panel = K._image("CW_shell", _shell()), K._image("RW_panels", RW._panels())
    for key, hexc, rough, metal, image, lift in (
            ("bone", "#dfe7ed", 0.50, 0.04, shell, 1.10), ("grey", "#8b97a3", 0.58, 0.08, shell, 1.10), ("pipe", "#b4d4e4", 0.38, 0.06, shell, 1.06),
            ("dark", "#2b3037", 0.44, 0.22, panel, 1.10), ("night", "#171a1f", 0.52, 0.12, panel, 1.10), ("red", "#c21a30", 0.44, 0.04, panel, 1.12),
            ("wine", "#6d1222", 0.52, 0.05, panel, 1.12), ("acid", "#b9e01a", 0.42, 0.05, panel, 1.10), ("slate", "#5b6672", 0.60, 0.05, panel, 1.10)):
        m = RCP._material(f"CW_{key}", hexc, metal, rough, image, kind="hero")
        m["lockdown_tint"] = [float(min(1.0, v * lift)) for v in RCP._lin(hexc)]
        M["w_" + key] = m
    m = RCP._material("CW_redlit", "#d01c34", 0.0, 0.5, panel, kind="hero")      # walls behind the glass glow a little
    m["lockdown_tint"] = [float(min(1.0, v * 1.1)) for v in RCP._lin("#d01c34")]
    m["lockdown_emit"] = [*(float(v) for v in RCP._lin("#e01830")), 0.55]
    M["redlit"] = m
    m = RCP._material("CW_redroom", "#b8162c", 0.0, 0.5, panel, kind="hero")     # the same walls once you stand among them
    m["lockdown_tint"] = [float(min(1.0, v * 1.1)) for v in RCP._lin("#b8162c")]
    M["redroom"] = m
    M["redlamp"] = K.material("CW_灯带_猩红", "#ff2036", 0.4, emit="#ff2036", strength=6.0)
    M["screen"] = K.material("CW_屏幕_冰蓝", "#12303f", 0.3, emit="#8fd4ff", strength=0.55)
    g = K.material("CW_烟色玻璃", "#0b1016", 0.16, 0.4)
    next(n for n in g.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Alpha"].default_value = 0.42
    M["smoke"] = g
    g = K.material("CW_清透玻璃", "#9fb6c4", 0.12, 0.2)              # skylight and the working rooms' windows
    next(n for n in g.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Alpha"].default_value = 0.16
    M["clear"] = g
    for k in ("redlamp", "screen", "smoke", "clear"):
        M[k]["lockdown_recipe"] = "hero"
    M["ink"] = M["w_night"]


# ------------------------------------------------------------------ the pod: white shell, ribbon window, red room
def loop(x0, x1, z0, z1, r, start):
    xm, zm = (x0 + x1) / 2, (z0 + z1) / 2
    ring = [("S", xm, z1), ("", x1, z1), ("E", x1, zm), ("", x1, z0), ("N", xm, z0), ("", x0, z0), ("W", x0, zm), ("", x0, z1)]
    i = next(k for k, q in enumerate(ring) if q[0] == start)
    ring = ring[i:] + ring[:i]
    pts = [ring[0]] + [q for q in ring if q[0] == ""] + [ring[0]]
    return Path([WW.xz(E, x, z) for _, x, z in pts], [0, r, r, r, r, 0], 30)


def where(path, p):
    best = (1e9, 0)
    for a, b, s0, s1 in zip(path.p, path.p[1:], path.s, path.s[1:]):
        k = float(np.clip((p - a) @ (b - a) / max(1e-9, (b - a) @ (b - a)), 0, 1))
        best = min(best, (float(np.linalg.norm(a + (b - a) * k - p)), float(s0 + (s1 - s0) * k)))
    return best[1]


def on_side(box, side, v):
    x0, x1, z0, z1 = box
    return np.array(WW.xz(E, *{"S": (v, z1), "N": (v, z0), "E": (x1, v), "W": (x0, v)}[side]))


def pod(Y, x0, x1, y0, y1, z0, z1, wins=(), skin="w_bone", start="N", r=0.16, b=0.12, solid=True, bottom="w_dark", mull=3.0, deep=0.34, glass=True, trim=True, doors=(), top_hole=None, pane="smoke"):
    """wins, doors: [(y0, y1, (side, at), (side, at))], left to right for someone walking round the outside."""
    M, box = Y.M, (x0, x1, z0, z1)
    path = loop(x0, x1, z0, z1, r, start)
    spans = [(a, c, where(path, on_side(box, *p)), where(path, on_side(box, *q))) for a, c, p, q in wins]
    gaps = spans + [(a, c, where(path, on_side(box, *p)), where(path, on_side(box, *q))) for a, c, p, q in doors]
    ss = sorted(set(np.round(np.concatenate([path.s, *([s0, s1] for _, _, s0, s1 in gaps)]), 4)))
    at = [path.at(s) for s in ss]
    path.p, path.n, path.s = np.array([v[0] for v in at]), np.array([v[1] for v in at]), np.array(ss)
    ys = sorted({v for w in gaps for v in w[:2]})
    prof = [(-b, y0), (0, y0 + b)] + [(0, v) for v in ys] + [(0, y1 - b), (-b, y1)]

    def hole(j, s):
        m = (prof[j][1] + prof[j + 1][1]) / 2
        return any(a < m < c and s0 < s < s1 for a, c, s0, s1 in gaps)
    sweep(Y.skin, path, prof, M[skin], skip=hole)
    top = [tuple(q) for q in path.ring(-b)][:-1]
    if top_hole is None:
        flat(Y.skin, top, y1, M[skin])
    else:
        holed(Y.skin, y1, (x0 + b, x1 - b, z0 + b, z1 - b), top_hole, M[skin], UP)
    if bottom:
        flat(Y.skin, top, y0, M[bottom], up=False)
    for a, c, s0, s1 in spans:
        q = path.cut(s0, s1)
        k = M["w_night"]
        sweep(Y.gear, q, [(0, a), (-deep, a)], k)
        sweep(Y.gear, q, [(0, c), (-deep, c)], k, flip=True)
        for s, sg in ((s0, 1), (s1, -1)):
            _, _, t = path.at(s)
            LW.quad(Y.gear, [path.pt(s, a), path.pt(s, a, -deep), path.pt(s, c, -deep), path.pt(s, c)], k, np.array([t[0], 0, t[1]]) * sg)
        for v0, v1 in ((a - 0.2, a + 0.03), (c - 0.03, c + 0.2)):          # dark lips, with a run of slashes
            sweep(Y.gear, q, [(0, v0), (0.05, v0 + 0.01), (0.05, v1 - 0.01), (0, v1)], k)
        if glass:
            sweep(Y.glass, q, [(-0.2, a), (-0.2, c)], M[pane])
        i, n = 0, max(1, int(round((s1 - s0) / mull)))
        for i in range(1, n):
            s = s0 + (s1 - s0) * i / n
            _, _, t = path.at(s)
            Y.gear.box(path.pt(s, (a + c) / 2, -0.17), (0.09, c - a, 0.24), k, math.atan2(-t[1], t[0]))
        if trim:
            for i in range(len(q.p) - 1):
                L = q.s[i + 1] - q.s[i]
                if L > 1:
                    P = q.plane(Y.plate, (q.s[i] + q.s[i + 1]) / 2, 0.05)
                    P.stripes(-L / 2 + 0.15, c + 0.02, L / 2 - 0.15, c + 0.15, M["w_grey"], 0.16, 0.42, 1.0, 0.012)
                    P.stripes(-L / 2 + 0.15, a - 0.15, L / 2 - 0.15, a - 0.02, M["w_grey"], 0.16, 0.42, 1.0, 0.012)
    if solid:
        Y.block(E, x0, x1, y0, y1, z0, z1)
    return path


def room(Y, x0, x1, y0, y1, z0, z1, wall="redlit", floor="w_night", ceil="w_night"):
    """Inside of a box, seen from within."""
    M = Y.M
    c = E((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    P = {(i, j, k): E((x0, x1)[i], (y0, y1)[j], (z0, z1)[k]) for i in (0, 1) for j in (0, 1) for k in (0, 1)}
    for ax in range(3):
        for e in (0, 1):
            o = [a for a in range(3) if a != ax]
            q = []
            for u, v in ((0, 0), (1, 0), (1, 1), (0, 1)):
                key = [0, 0, 0]
                key[ax], key[o[0]], key[o[1]] = e, u, v
                q.append(P[tuple(key)])
            LW.quad(Y.inside, q, M[(floor, ceil)[e] if ax == 1 else wall], c - sum(q) / 4)


def holed(mesh, y, box, hole, mat, n):
    """Level sheet with one rectangular opening; boxes are x0, x1, z0, z1."""
    (x0, x1, z0, z1), (a, b, c, d) = box, hole
    for u0, u1, v0, v1 in ((x0, x1, z0, c), (x0, x1, d, z1), (x0, a, c, d), (b, x1, c, d)):
        LW.quad(mesh, [E(u0, y, v0), E(u1, y, v0), E(u1, y, v1), E(u0, y, v1)], mat, n)


def cells(mesh, side, at, a, b, lo, hi, holes, mat):
    """Wall of the block at local `at`, facing `side`, with square openings (a, b, y0, y1)."""
    e = sorted({a, b} | {v for h in holes for v in h[:2] if a < v < b})
    ew = side in "EW"
    out = {"N": -E.z, "S": E.z, "E": E.x, "W": -E.x}[side]
    for s0, s1 in zip(e, e[1:]):
        m, y = (s0 + s1) / 2, lo
        for h in sorted((h for h in holes if h[0] < m < h[1]), key=lambda h: h[2]) + [(0, 0, hi, hi)]:
            if h[2] - y > 0.01:
                q = [(s0, y), (s1, y), (s1, h[2]), (s0, h[2])]
                LW.quad(mesh, [E(at, v, u) if ew else E(u, v, at) for u, v in q], mat, out)
            y = max(y, h[3])


def tunnel(Y, axis, n0, n1, h, side="w_grey", sill="w_slate"):
    """Lining of a doorway: h = (a, b, y0, y1), n0..n1 through the wall along `axis`."""
    M, (a, b, y0, y1) = Y.M, h
    a, b, y1 = a - 0.012, b + 0.012, y1 + 0.012                  # just behind the door frames' own reveals
    p = (lambda n, u, v: E(n, v, u)) if axis == "x" else (lambda n, u, v: E(u, v, n))
    c = p((n0 + n1) / 2, (a + b) / 2, (y0 + y1) / 2)
    for q, key in ((((a, y0), (a, y1)), side), (((b, y0), (b, y1)), side), (((a, y1), (b, y1)), side), (((a, y0), (b, y0)), sill)):
        q = [p(n0, *q[0]), p(n1, *q[0]), p(n1, *q[1]), p(n0, *q[1])]
        LW.quad(Y.inside, q, M[key], c - sum(q) / 4)


def servers(Y, x0, x1, z0, z1, y0, y1, face, pitch=1.3, seed=1):
    """Row of machine cabinets with painted columns; `face` is the side that is seen."""
    M, r = Y.M, np.random.default_rng(seed)
    a, b = (x0, x1) if face in "NS" else (z0, z1)
    n = max(1, int(round((b - a) / pitch)))
    for i in range(n):
        u, v = a + (b - a) * i / n + 0.05, a + (b - a) * (i + 1) / n - 0.05
        h = y1 - (0.5 if r.random() < 0.3 else 0.0)
        q = (u, v, y0, h, z0, z1) if face in "NS" else (x0, x1, y0, h, u, v)
        E.box(Y.inside, *q, M["w_night" if r.random() < 0.7 else "w_wine"])
        P = E.plane(Y.inside, face, {"N": z0, "S": z1, "E": x1, "W": x0}[face])
        s0, s1 = sorted((LW.SIGN[face] * u, LW.SIGN[face] * v))
        P.rect(s1 - 0.2, y0 + 0.3, s1 - 0.14, h - 0.3, M["w_dark"], 0.012)
        if i % 3 == 0:                                          # a tag, not a lamp
            P.rect(s1 - 0.32, h - 0.42, s1 - 0.14, h - 0.24, M["w_acid"], 0.014)
        for y in np.arange(y0 + 0.4, h - 0.5, 0.62):
            if r.random() < 0.6:
                P.rect(s0 + 0.12, y, s1 - 0.36, y + 0.07, M["w_slate" if r.random() < 0.7 else "w_red"], 0.012)


def print_(Y, P, s0, v0, s1, v1, seed=0, ink="ink"):
    """Sparse small print of a cast white wall: crosses, pin marks, a label."""
    r, k = np.random.default_rng(seed), Y.M[ink]
    for _ in range(int((s1 - s0) * (v1 - v0) / 9) + 1):
        s, v, c = r.uniform(s0 + 0.3, s1 - 0.6), r.uniform(v0 + 0.3, v1 - 0.4), r.random()
        if c < 0.4:
            P.stripes(s, v, s + 0.17, v + 0.17, k, 0.035, 0.5, 1.0, 0.014)
            P.stripes(s, v, s + 0.17, v + 0.17, k, 0.035, 0.5, -1.0, 0.014)
        elif c < 0.7:
            P.rect(s, v, s + 0.34, v + 0.05, k, 0.014)
            P.rect(s, v + 0.1, s + 0.2, v + 0.15, k, 0.014)
        else:
            P.rect(s, v, s + 0.1, v + 0.1, k, 0.014)


def collar(Y, a, b, r, w=0.5, mat="w_dark"):
    """Flange round a pipe from a towards b."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    u = (b - a) / np.linalg.norm(b - a)
    lathe(Y.gear, a, a + u * w, [(0, r, None), (0, r + 0.28, None), (w * 0.6, r + 0.28, None), (w, r + 0.1, None), (w, r, None)], Y.M[mat], 20)


def big_pipe(Y, pts, r, reach=2.0, seg=18, n=7, mat="w_pipe"):
    p = bend([E(*q) for q in pts], reach, n)
    tube(Y.pipe, p, r, Y.M[mat], seg)
    for a, b in zip(p, p[1:]):
        d = b - a
        L = float(np.linalg.norm(d))
        if L < 0.05:
            continue
        m = max(1, int(L / 1.6)) if abs(d[1]) > 0.05 * L else 1
        for i in range(m):
            c0, c1 = a + d * i / m, a + d * (i + 1) / m
            c = (c0 + c1) / 2
            flat_ = math.hypot(d[0], d[2]) / m
            Y.solid.box(c, (max(flat_, 1.7 * r), 1.75 * r + abs(d[1]) / m * 0.8, 1.75 * r), Y.M["black"], math.atan2(-d[2], d[0]))
    collar(Y, p[0], p[1], r)
    collar(Y, p[-1], p[-2], r)


def fan(Y, P, s, v, r, depth=0.7, blades=9):
    """Ducted fan standing on a plane."""
    M = Y.M
    c, n = P.at(s, v, 0), P.n
    lathe(Y.skin, c, c + n, [(0, r + 0.35, None), (depth - 0.12, r + 0.35, None), (depth, r + 0.23, None), (depth, r + 0.05, None), (depth - 0.1, r, M["w_night"]), (0.06, r, M["w_night"]), (0.06, 0.01, None)], M["w_bone"], 28)
    lathe(Y.gear, c, c + n, [(0.06, r * 0.22, None), (depth - 0.2, r * 0.22, None), (depth - 0.08, r * 0.12, None), (depth - 0.08, 0.01, None)], M["w_dark"], 14)
    for i in range(blades):
        a = 2 * math.pi * i / blades
        q = [(r * 0.2, a - 0.16, 0.16), (r * 0.95, a - 0.10, 0.2), (r * 0.95, a + 0.22, depth - 0.25), (r * 0.2, a + 0.3, depth - 0.3)]
        LW.quad(Y.gear, [P.at(s + d * math.cos(t), v + d * math.sin(t), o) for d, t, o in q], M["w_grey"], n)
    for t in (0, math.pi / 2):
        u = P.r * math.cos(t) + P.u * math.sin(t)
        WW.beam(Y.gear, c + n * (depth - 0.05) - u * r, c + n * (depth - 0.05) + u * r, 0.09, 0.07, M["black"])


def unit(Y, x0, x1, z0, z1, y, h, code=None, hoop=True):
    """Dark rounded roof machine with a fat duct over its back."""
    M = Y.M
    V.prism(Y.gear, x0 - 0.15, x1 + 0.15, y, y + 0.3, z0 - 0.15, z1 + 0.15, M["w_night"], 0.3, 0.05)
    V.prism(Y.gear, x0, x1, y + 0.25, y + h, z0, z1, M["w_dark"], 0.5, 0.22)
    if hoop:
        xm = x0 + (x1 - x0) * 0.3
        tube(Y.gear, bend([E(xm, y + 0.4, z0 - 0.3), E(xm, y + h + 0.35, z0 - 0.3), E(xm, y + h + 0.35, z1 + 0.3), E(xm, y + 0.4, z1 + 0.3)], 0.9), 0.42, M["w_night"], 12)
    for side, at, c in (("S", z1, (x0 + x1) / 2), ("N", z0, -(x0 + x1) / 2)):
        P = V.plane(Y.plate, side, at)
        w = (x1 - x0) / 2
        P.stripes(c + w * 0.05, y + h * 0.55, c + w * 0.4, y + h * 0.85, M["w_bone"], 0.09, 0.2, 1.0, 0.02)
        P.rect(c + w * 0.45, y + h * 0.6, c + w * 0.8, y + h * 0.82, M["w_acid"], 0.02)
        if code:
            P.code(code, c + w * 0.5, y + h * 0.64, h * 0.12, M["ink"], 0.03)
    Y.block(E, x0, x1, y, y + h, z0, z1)


# ------------------------------------------------------------------ main control hall
HX0, HX1, HZ1 = -0.8, 19.0, 19.8
HY0, HY1 = 5.5, 14.7
WIN = (6.9, 11.0)


FLOOR = 5.8                                                     # front floor of the control hall
WALK = 9.21                                                     # the tower deck's level: bridge and east gallery
TOPT = 9.6                                                      # last tier, and the machine hall's gallery
TIERS = ((6.75, 10.8, 14.0), (7.70, 7.6, 10.8), (8.65, 4.4, 7.6), (TOPT, 0.2, 4.4))        # top, z0, z1
IX0, IX1, IZ0, IZ1, ICE = HX0 + 0.35, HX1 - 0.35, 0.2, HZ1 - 0.35, 14.2
GALX = 15.4                                                     # west edge of the east gallery
PIT = (7.8, 10.2, 4.0)                                          # the sunken stair: x0 x1 and the hole's north end
TDOOR = (14.3, 16.9, WALK, 11.6)                                # to the tower (x), to the east wing (z), to the machine hall (x)
EDOOR = (17.05, 19.25, WALK, 11.6)
SKY = (2.2, 10.4, 5.5, 8.3)                                     # the one skylight, between two roof beams: x0 x1 z0 z1
MDOORS = ((5.0, 7.4, TOPT, 12.0), (14.6, 17.0, TOPT, 12.0))


def console(Y, x, z, y, w, num=None, seed=0):
    """Operators' desk along x, screens to the north; its white back is chest-high cover towards the window."""
    M, a, b = Y.M, x - w / 2, x + w / 2
    r = np.random.default_rng(seed)
    E.box(Y.inside, a, b, y, y + 0.72, z - 0.32, z + 0.32, M["w_night"])
    E.box(Y.inside, a, b, y + 0.1, y + 1.12, z + 0.32, z + 0.44, M["w_bone"])
    E.box(Y.inside, a + 0.04, b - 0.04, y + 0.72, y + 1.3, z + 0.2, z + 0.32, M["w_dark"])
    LW.quad(Y.inside, [E(a, y + 0.725, z - 0.32), E(b, y + 0.725, z - 0.32), E(b, y + 0.9, z + 0.2), E(a, y + 0.9, z + 0.2)], M["w_grey"], UP - E.z)
    P = E.plane(Y.inside, "N", z + 0.2)
    n = max(1, int(w / 0.75))
    for i in range(n):
        s0, s1 = -b + w * i / n + 0.05, -b + w * (i + 1) / n - 0.05
        P.rect(s0, y + 0.94, s1, y + 1.25, M["screen" if r.random() < 0.7 else "redlit"], 0.012)
    Q = E.plane(Y.inside, "S", z + 0.44)
    Q.stripes(a + 0.1, y + 0.16, b - 0.1, y + 0.34, M["ink"], 0.14, 0.32, 1.0, 0.012)
    if num:
        Q.code(num, a + 0.14, y + 0.5, 0.42, M["ink"], 0.012)
    Y.block(E, a, b, y, y + 1.3, z - 0.32, z + 0.44)


def hall(Y):
    M = Y.M
    k, night, dark, lit = M["ink"], M["w_night"], M["w_dark"], M["redroom"]
    # the shell is cut 3 cm wider than the opening, so that its edge stays behind the lining
    door = lambda h, side, back=False: (h[2] - 0.03, h[3] + 0.03, (side, h[1] + 0.03 if back else h[0] - 0.03), (side, h[0] - 0.03 if back else h[1] + 0.03))     # noqa: E731
    pod(Y, HX0, HX1, HY0, HY1, -0.4, HZ1, [(*WIN, ("W", 11.6), ("S", 13.6)), (*WIN, ("E", 16.4), ("E", 11.6))],
        mull=3.3, r=0.2, b=0.14, solid=False, bottom=None, top_hole=SKY, pane="clear", doors=[door(TDOOR, "S"), door(EDOOR, "E", True), *(door(h, "N", True) for h in MDOORS)])
    x0, x1, zp = *PIT[:2], PIT[2]
    for a in ((HX0 + 0.14, x0, -0.26, HZ1 - 0.14), (x1, HX1 - 0.14, -0.26, HZ1 - 0.14), (x0, x1, -0.26, zp), (x0, x1, 8.6, HZ1 - 0.14)):
        LW.quad(Y.skin, [E(x, HY0, z) for x, z in ((a[0], a[2]), (a[1], a[2]), (a[1], a[3]), (a[0], a[3]))], dark, -UP)
    # walls: seen from inside, and what stops a body
    south, east, west = [(IX0, 13.6, *WIN), TDOOR], [EDOOR, (11.6, 16.4, *WIN)], [(11.6, IZ1, *WIN)]
    for side, at, a, b, holes in (("N", IZ1, IX0, IX1, south), ("W", IX1, IZ0, IZ1, east), ("E", IX0, IZ0, IZ1, west), ("S", IZ0, IX0, IX1, MDOORS)):
        cells(Y.inside, side, at, a, b, HY0, ICE, holes, lit)
    holed(Y.inside, ICE, (IX0, IX1, IZ0, IZ1), SKY, M["w_grey"], -UP)
    skylight(Y)
    LW.wall_solid(Y, E, "z", IZ1, HZ1, HX0, HX1, HY0, HY1, [TDOOR])
    LW.wall_solid(Y, E, "z", -0.4, IZ0, HX0, HX1, HY0, HY1, MDOORS)
    LW.wall_solid(Y, E, "x", IX1, HX1, -0.4, HZ1, HY0, HY1, [EDOOR])
    LW.wall_solid(Y, E, "x", HX0, IX0, -0.4, HZ1, HY0, HY1)
    Y.block(E, HX0, HX1, ICE, HY1, -0.4, HZ1)
    for face, at, h in (("S", HZ1, TDOOR), ("E", HX1, EDOOR)):
        LW.frame_hole(Y, E, face, at, (*h, 0.05), 0.28, 0.2, -0.36, "w_night", None, foot=h[2])
    tunnel(Y, "z", IZ1, HZ1, TDOOR)
    tunnel(Y, "x", IX1, HX1, EDOOR)
    tiers(Y)
    gallery(Y)
    sunken_stair(Y)
    dressing(Y)
    # roof: low parapet, machines, hatch
    holed(Y.gear, HY1 + 0.06, (HX0 + 0.5, HX1 - 0.5, 1.0, HZ1 - 0.5), (SKY[0] - 0.2, SKY[1] + 0.2, SKY[2] - 0.2, SKY[3] + 0.2), M["w_dark"], UP)
    unit(Y, 13.2, 17.6, 12.8, 17.2, HY1 + 0.1, 2.7, "07")
    for x in (14.5, 16.2):
        tube(Y.pipe, [E(x, HY1 + 0.9, -0.5), E(x, HY1 + 0.9, 12.9)], 0.32, M["w_pipe"], 12)
    # graphics: south fascia, sill and flanks
    P = E.plane(Y.plate, "S", HZ1)
    P.stripes(7.4, 11.75, 11.6, 14.0, M["w_grey"], 0.75, 1.5, 0.8, 0.012)
    P.code("07", 14.9, 11.9, 2.1, k, 0.014)
    P.code("CTRL", 7.6, 5.85, 0.62, k, 0.014)
    P.stripes(10.4, 5.85, 18.4, 6.25, k, 0.3, 0.75, 1.0, 0.014)
    P.stripes(14.0, 7.3, 17.2, 8.3, k, 0.35, 0.85, 1.0, 0.014)
    print_(Y, P, -0.4, 11.6, 4.2, 14.2, 3)
    for side, at, sg in (("E", HX1, -1), ("W", HX0, 1)):
        Q = E.plane(Y.plate, side, at)
        u = (lambda z: sg * z)
        a, c = sorted((u(1.0), u(5.6)))
        plate(Y.skin, Q, a, 6.6, c, 13.2, M["w_dark"], 0.1, 0.2)
        louvre(Y, Q, a + 0.4, 10.2, c - 0.4, 12.8, body="w_night", n=8)
        Q.code("C7", a + 0.6, 7.2, 1.5, M["w_bone"], 0.115)
        a, c = sorted((u(11.6), u(16.6 if side == "E" else 18.8)))
        Q.stripes(a, 11.55, c, 12.05, k, 0.5, 1.15, 1.0, 0.014)
        print_(Y, Q, a, 12.4, c, 14.3, 5 + sg)
    mast(Y)
    belly(Y)
    tower_bridge(Y)
    east_bridge(Y)
    wing_passage(Y)


def skylight(Y):
    """A glazed curb over the tiers. The roof's solid box stays whole under it: rain, bodies and shots stop there."""
    M, (a, b, c, d), y1 = Y.M, SKY, HY1 + 0.55
    m = E((a + b) / 2, 0, (c + d) / 2)
    for p, q in (((a, c), (b, c)), ((b, c), (b, d)), ((b, d), (a, d)), ((a, d), (a, c))):
        u, v = E(p[0], 0, p[1]), E(q[0], 0, q[1])
        LW.quad(Y.inside, [u + UP * ICE, v + UP * ICE, v + UP * y1, u + UP * y1], M["w_bone"], m - (u + v) / 2)
    for q in ((a - 0.18, b + 0.18, c - 0.18, c), (a - 0.18, b + 0.18, d, d + 0.18), (a - 0.18, a, c, d), (b, b + 0.18, c, d)):
        E.box(Y.skin, *q[:2], HY1 - 0.02, y1 + 0.06, *q[2:], M["w_bone"])
    for x in np.linspace(a, b, 5)[1:-1]:
        E.box(Y.gear, x - 0.05, x + 0.05, y1 - 0.16, y1 + 0.05, c, d, M["w_night"])
    LW.quad(Y.glass, [E(a, y1, c), E(b, y1, c), E(b, y1, d), E(a, y1, d)], M["clear"], UP)
    LW.quad(Y.glass, [E(a, y1 - 0.02, c), E(b, y1 - 0.02, c), E(b, y1 - 0.02, d), E(a, y1 - 0.02, d)], M["clear"], -UP)


def tiers(Y):
    """Front floor and four steps of 0.95 m up to the north; every one has desks on its edge and two short stairs."""
    M = Y.M
    dark, lit = M["w_dark"], M["redroom"]
    x0, x1, zp = PIT

    def slab(a, b, z0, z1, y, base=HY0, faces=("top", "pz")):
        E.box(Y.inside, a, b, base, y, z0, z1, lit, mats={"top": M["w_slate"]}, faces=faces)
        if y - 0.24 - base > 0.02:
            Y.block(E, a, b, base, y - 0.24, z0, z1)
        Y.deck_box(E, a, b, z0, z1, y)
    slab(IX0, IX1, 14.0, IZ1, FLOOR, faces=("top",))
    slab(x0, x1, 8.6, 14.0, FLOOR, faces=("top", "nz"))
    for i, (y, z0, z1) in enumerate(TIERS):
        if i < 2:
            slab(IX0, x0, z0, z1, y, faces=("top", "pz", "px"))
            slab(x1, IX1 if i == 0 else GALX, z0, z1, y, faces=("top", "pz", "nx"))
        elif i == 2:
            slab(IX0, x0, z0, z1, y, faces=("top", "pz", "px"))
            slab(x1, GALX, z0, z1, y, faces=("top", "pz", "nx"))
            slab(x0, x1, z0, z1, y, 8.4, ("top", "pz", "bottom"))
        else:
            slab(IX0, x0, z0, z1, y, faces=("top", "pz", "px"))
            slab(x1, IX1, z0, z1, y, faces=("top", "pz", "nx"))
            slab(x0, x1, z0, zp, y, faces=("top", "pz"))
            slab(x0, x1, zp, z1, y, 8.4, ("top", "pz", "bottom"))
        low = FLOOR if i == 0 else TIERS[i - 1][0]
        for a in (0.4, 10.6):                                   # the short stairs stand on the tier below
            LW.flight(Y, E, a, a + 1.6, z1 + 1.5, low, z1, y)
        for j, x in enumerate((3.4, 6.1, 9.0, 13.8)):
            if j != 2 or i >= 2:
                console(Y, x, z1 - 0.62, y, 2.3, f"{i + 1}{j + 1}", 10 * i + j)
    for x, w, n in ((3.6, 3.0, "01"), (11.6, 3.0, "02")):       # shift desks on the front floor
        console(Y, x, 16.6, FLOOR, w, n, int(x))


def gallery(Y):
    """Along the east wall at the tower deck's level: the two bridges land here."""
    M = Y.M
    dark, lit = M["w_dark"], M["redroom"]
    E.box(Y.inside, GALX, IX1, HY0, WALK, 4.4, 10.8, lit, mats={"top": M["w_slate"]}, faces=("top", "nx", "pz"))
    Y.block(E, GALX, IX1, HY0, WALK - 0.24, 4.4, 10.8)
    E.box(Y.inside, GALX, IX1, WALK - 0.3, WALK, 10.8, IZ1, dark, mats={"top": M["w_slate"], "bottom": M["w_grey"]}, faces=("top", "bottom", "nx"))
    Y.deck_box(E, GALX, IX1, 4.4, IZ1, WALK)
    E.box(Y.gear, GALX + 0.1, GALX + 0.5, FLOOR, WALK - 0.3, 14.3, 14.7, M["w_night"])
    Y.block(E, GALX + 0.1, GALX + 0.5, FLOOR, WALK - 0.3, 14.3, 14.7)
    # half steps to the last two tiers
    E.box(Y.inside, GALX + 0.4, IX1 - 0.3, WALK, 9.405, 4.4, 4.85, M["w_grey"])
    Y.deck_box(E, GALX + 0.4, IX1 - 0.3, 4.4, 4.85, 9.405, 0.19)
    E.box(Y.inside, GALX - 0.55, GALX, 8.65, 8.93, 4.8, 6.4, M["w_grey"])
    Y.deck_box(E, GALX - 0.55, GALX, 4.8, 6.4, 8.93, 0.27)
    # white shields to stand behind, rail between them
    for a, b in ((7.4, 9.6), (12.0, 14.2)):
        plate_wall(Y, GALX + 0.06, a, b, WALK)
    x0, z0 = 13.85, 16.7                                         # landing of the tower bridge
    E.box(Y.inside, x0, GALX, WALK - 0.3, WALK, z0, IZ1, dark, mats={"top": M["w_slate"], "bottom": M["w_grey"]}, faces=("top", "bottom", "nx", "nz"))
    Y.deck_box(E, x0, GALX, z0, IZ1, WALK)
    plate_wall(Y, x0 + 0.08, z0, IZ1, WALK)
    Y.railing([E(x0 + 0.1, WALK, z0 + 0.08), E(GALX, WALK, z0 + 0.08)], paint="w_acid")
    for a, b in ((6.5, 7.4), (9.6, 12.0), (14.2, z0)):
        Y.railing([E(GALX + 0.08, WALK, a), E(GALX + 0.08, WALK, b)], paint="w_acid")


def plate_wall(Y, x, z0, z1, y, h=1.15):
    """Chest-high white shield along z, printed on both sides."""
    M = Y.M
    E.box(Y.inside, x - 0.07, x + 0.07, y, y + h, z0, z1, M["w_bone"])
    E.box(Y.inside, x - 0.09, x + 0.09, y + h - 0.08, y + h + 0.02, z0, z1, M["w_night"])
    for side, at in (("E", x + 0.07), ("W", x - 0.07)):
        a, b = sorted((LW.SIGN[side] * z0, LW.SIGN[side] * z1))
        E.plane(Y.inside, side, at).stripes(a + 0.15, y + 0.2, b - 0.15, y + 0.42, M["ink"], 0.16, 0.36, 1.0, 0.012)
    Y.block(E, x - 0.08, x + 0.08, y, y + h, z0, z1)


def sunken_stair(Y):
    """From the undercroft up through the middle of the tiers, out on the front floor between two parapets."""
    M = Y.M
    x0, x1, zp = PIT
    LW.flight(Y, E, x0 + 0.12, x1 - 0.12, 0.2, Y0, 8.6, FLOOR)
    cells(Y.inside, "S", zp, x0, x1, HY0, 8.4, (), M["redroom"])
    at = lambda z: Y0 + (FLOOR - Y0) * (z - 0.2) / 8.4                                  # noqa: E731
    for x in (x0 + 0.08, x1 - 0.08):
        Y.railing([E(x, at(1.0), 1.0), E(x, at(3.95), 3.95)], paint="w_acid")
    for x, s in ((x0 - 0.06, "E"), (x1 + 0.06, "W")):
        for y, z0, z1 in TIERS[:2]:
            Y.railing([E(x, y, z0 + 0.05), E(x, y, z1 - 0.05)], paint="w_acid")
        P = E.plane(Y.inside, s, x0 if s == "E" else x1)
        c = -1 if s == "W" else 1
        a, b = sorted((LW.SIGN[s] * 8.8, LW.SIGN[s] * 13.6))
        P.stripes(a, FLOOR + 0.08, b, FLOOR + 0.3, M["ink"], 0.2, 0.45, 1.0 * c, 0.014)
    E.box(Y.inside, x0, x1, HY0, FLOOR, 8.58, 8.6, M["w_night"], faces=("nz",))
    TD.Plane(Y.floor, E(0, Y0 + 0.024, 0), E.x, -E.z).chevron(x0 + 0.5, 0.35, 1.4, 1.0, M["w_acid"], None, 0.0)


def dressing(Y):
    """The board, beams, racks on the last tier."""
    M, x0, x1 = Y.M, PIT[0], PIT[1]
    P = E.plane(Y.inside, "S", IZ0)
    P.rect(7.9, 10.3, 14.1, 13.7, M["w_night"], 0.05)
    P.ring(11.0, 12.0, 1.1, 1.22, M["screen"], 0, 360, None, 0.07, 10)
    P.ring(11.0, 12.0, 0.6, 0.66, M["redlamp"], 20, 290, None, 0.07, 10)
    P.rect(10.94, 10.6, 11.06, 13.4, M["w_grey"], 0.065)
    for i, w in enumerate((1.1, 0.7, 1.3, 0.5, 0.9, 1.2)):
        P.rect(8.2, 10.6 + 0.48 * i, 8.2 + w, 10.72 + 0.48 * i, M["screen"], 0.07)
        P.rect(13.8 - w, 10.6 + 0.48 * i, 13.8, 10.72 + 0.48 * i, M["redlamp" if i % 2 else "screen"], 0.07)
    for h in MDOORS:
        P.stripes(h[0] - 0.2, h[3] + 0.15, h[1] + 0.2, h[3] + 0.4, M["ink"], 0.2, 0.45, 1.0, 0.02)
    P.code("CTRL", 1.0, 12.6, 1.0, M["w_night"], 0.02)
    P.code("07", 14.9, 12.7, 1.0, M["w_night"], 0.02)
    for z in (2.4, 6.0, 9.6, 13.2, 16.8):
        E.box(Y.inside, IX0, IX1, 13.75, ICE, z - 1.05, z - 0.75, M["w_night"], faces=("bottom", "pz", "nz"))
    servers(Y, 0.4, 3.2, IZ0, 0.8, TOPT, 12.2, "S", 1.4, 81)
    Y.block(E, 0.4, 3.2, TOPT, 12.2, IZ0, 0.8)
    for x, s in ((IX0, 1), (IX1, -1)):
        for z in (0.75, 3.9, 7.1, 10.95):
            y0 = next((y for y, a, b in TIERS if a <= z < b), FLOOR) if s > 0 or z < 4.4 else WALK
            E.box(Y.inside, *sorted((x, x + s * 0.16)), y0, 13.75, z - 0.18, z + 0.18, M["w_night"])
    P = E.floor(Y.floor, FLOOR + 0.006)
    P.code("07", 7.6, -18.9, 1.5, M["w_bone"], 0.0)
    P.stripes(0.2, -14.45, x0 - 0.1, -14.15, M["w_acid"], 0.3, 0.62, 1.0, 0.0)
    P.stripes(x1 + 0.1, -14.45, 15.2, -14.15, M["w_acid"], 0.3, 0.62, 1.0, 0.0)
    P.stripes(x0 + 0.1, -9.1, x1 - 0.1, -8.7, M["w_acid"], 0.3, 0.62, 1.0, 0.0)
    for i, (y, z0, z1) in enumerate(TIERS):
        P = E.floor(Y.floor, y + 0.006)
        P.rect(2.2, -z0 - 0.62, x0 - 0.3 if i < 2 else 10.4, -z0 - 0.54, M["w_bone"], 0.0)
        P.code(f"{i + 1}", -0.15, -z0 - 1.3, 0.8, M["w_bone"], 0.0)
        P.code(f"{i + 1}", 12.5, -z0 - 1.3, 0.8, M["w_bone"], 0.0)
    P = E.floor(Y.floor, WALK + 0.006)
    P.stripes(GALX + 0.3, -IZ1 + 0.05, GALX + 1.4, -IZ1 + 0.35, M["w_acid"], 0.3, 0.62, 1.0, 0.0)
    P.rect(GALX + 0.35, -16.6, GALX + 0.43, -4.6, M["w_bone"], 0.0)
    P.stripes(IX1 - 0.4, -EDOOR[1], IX1 - 0.08, -EDOOR[0], M["w_acid"], 0.3, 0.62, 1.0, 0.0)
    for side, at, a, b in (("E", IX0, 1.2, 10.8), ("W", IX1, 6.0, 10.6)):          # print on the red walls
        Q = E.plane(Y.inside, side, at)
        s0, s1 = sorted((LW.SIGN[side] * a, LW.SIGN[side] * b))
        Q.stripes(s0, 13.0, s1, 13.5, M["w_wine"], 0.5, 1.1, 1.0, 0.014)
        Q.code("C7", -6.55 if side == "E" else 8.0, 11.2, 1.4, M["w_wine"], 0.014)


def tower_bridge(Y):
    """Short gangway from the gallery's south door to the head platform of the relay tower."""
    M = Y.M
    a, b = TDOOR[0] - 0.05, TDOOR[1] + 0.05
    z0, z1 = HZ1 - 0.1, 23.75
    E.box(Y.deck, a, b, WALK - 0.02, WALK + 0.012, z0, z1, M["w_perfdark"], faces=("top",))
    V.prism(Y.gear, a, b, WALK - 0.5, WALK - 0.02, z0, 23.2, M["w_dark"], 0.15, 0.06)
    Y.deck_box(E, a, b, IZ1 - 0.1, z1, WALK + 0.01)
    for x, s in ((a, -1), (b, 1)):
        z2 = 23.35 if s < 0 else 23.1
        E.box(Y.skin, *sorted((x, x + s * 0.12)), WALK - 0.35, WALK + 1.15, z0, z2, M["w_bone"])
        E.box(Y.gear, *sorted((x - s * 0.03, x + s * 0.15)), WALK + 1.08, WALK + 1.2, z0, z2, M["w_night"])
        Y.block(E, *sorted((x, x + s * 0.12)), WALK - 0.35, WALK + 1.2, z0, z2)
        Q = E.plane(Y.plate, "E" if s > 0 else "W", x + s * 0.12)
        c, d = sorted((-s * 20.3, -s * 22.8))
        Q.stripes(c, WALK + 0.1, d, WALK + 0.55, M["ink"], 0.3, 0.7, 1.0, 0.014)
    P = E.floor(Y.floor, WALK + 0.012)
    P.stripes(a + 0.1, -HZ1 - 0.75, b - 0.1, -HZ1 - 0.15, M["w_acid"], 0.3, 0.6, 1.0, 0.006)


WING = Frame(WW.xz(E, 35.745, 14.2), (E.x * 0.66 - E.z * 0.7514)[[0, 2]])       # the old passage, corner to corner


def wing_passage(Y):
    """Lining for the power wing's passage: x along it, walls at z -1.2 and 1.2, floor 8.5, ceiling 11.1."""
    M, y, F = Y.M, 8.5, WING
    F.box(Y.deck, -5.3, 10.6, y, y + 0.012, -1.16, 1.16, M["w_perfdark"], faces=("top",))
    for z, s, x0, x1 in ((-1.2, 1, -5.5, 13.2), (1.2, -1, -6.0, 10.6)):
        side = "S" if s > 0 else "N"
        n = round((x1 - x0) / 2.4)
        for i in range(n):
            a, b = x0 + (x1 - x0) * i / n + 0.05, x0 + (x1 - x0) * (i + 1) / n - 0.05
            F.box(Y.inside, a, b, y + 0.12, y + 1.15, *sorted((z, z + s * 0.05)), M["w_bone"])
            F.box(Y.inside, a, b, y + 1.25, y + 2.3, *sorted((z, z + s * 0.035)), M["redroom" if (i + (s > 0)) % 3 else "w_night"])
            u, v = sorted((LW.SIGN[side] * a, LW.SIGN[side] * b))
            P = F.plane(Y.inside, side, z + s * 0.05)
            if i % 2:
                P.stripes(u + 0.15, y + 0.2, v - 0.15, y + 0.42, M["ink"], 0.18, 0.4, 1.0, 0.012)
            else:
                P.code("C7", u + 0.2, y + 0.4, 0.45, M["ink"], 0.012)
        tube(Y.pipe, [F(x0, 10.93, z + s * 0.16), F(x1, 10.93, z + s * 0.16)], 0.1, M["w_pipe"], 8)
    F.box(Y.inside, -5.0, 10.6, 11.05, 11.09, -1.16, 1.16, M["w_grey"], faces=("bottom",))
    for x in np.arange(-3.6, 11, 2.9):
        F.box(Y.gear, x - 0.08, x + 0.08, 10.98, 11.1, -1.2, 1.2, M["w_night"])
    LW.frame_hole(Y, E, "E", 43.93, (3.2, 6.75, 8.5, 11.1, 0.05), 0.28, 0.2, -0.3, "w_night", None, foot=8.5)
    E.box(Y.skin, 43.7, 44.08, 8.3, 11.3, 0.7, 2.86, M["w_bone"])                    # over the blind half of the old window
    P = E.plane(Y.plate, "E", 44.08)
    for i in range(7):
        P.rect(-2.6, 8.7 + 0.24 * i, -0.96, 8.8 + 0.24 * i, M["w_night"], 0.012)
    P.stripes(-2.6, 10.65, -0.96, 11.05, M["ink"], 0.2, 0.42, 1.0, 0.012)


def east_bridge(Y):
    """Across the east court to the old doorway of the power wing, 0.71 m lower."""
    M = Y.M
    zc, hw = 18.35, 1.14                                        # the wing's own opening is z 17.6-20.1, at its south-west corner
    pts = [(IX1 - 0.1, WALK), (20.4, WALK), (29.8, 8.5), (31.5, 8.5)]
    for n, ((xa, ya), (xb, yb)) in enumerate(zip(pts, pts[1:])):
        q = [E(xa, ya + 0.012, zc - hw), E(xb, yb + 0.012, zc - hw), E(xb, yb + 0.012, zc + hw), E(xa, ya + 0.012, zc + hw)]
        LW.quad(Y.deck, q, M["w_perfdark"], UP)
        if abs(ya - yb) > 0.01:
            W.slope(Y.ramp, E(xa, ya, zc), E(xb, yb, zc), 2 * hw, 0.24, M["black"])
        else:
            Y.deck_box(E, xa, xb, zc - hw, zc + hw, ya)
        xa, xb = max(xa, HX1), min(xb, 30.75)
        for z, s in ((zc - hw, -1), (zc + hw, 1)):
            o = E.z * s * 0.07
            WW.beam(Y.skin, E(xa, ya + 0.42, z) + o, E(xb, yb + 0.42, z) + o, 1.5, 0.14, M["w_bone"])
            WW.beam(Y.gear, E(xa, ya + 1.18, z) + o, E(xb, yb + 1.18, z) + o, 0.1, 0.2, M["w_night"])
            m = max(1, int((xb - xa) / 1.2))
            for i in range(m):
                a, b = E(xa + (xb - xa) * i / m, ya + (yb - ya) * i / m, z) + o, E(xa + (xb - xa) * (i + 1) / m, ya + (yb - ya) * (i + 1) / m, z) + o
                lo, hi = min(a[1], b[1]) - 0.3, max(a[1], b[1]) + 1.2
                c = (a + b) / 2
                Y.solid.box((c[0], (lo + hi) / 2, c[2]), (float(np.linalg.norm((b - a)[[0, 2]])), hi - lo, 0.14), M["black"], E.yaw)
        WW.beam(Y.gear, E(xa, ya - 0.3, zc), E(xb, yb - 0.3, zc), 0.5, 2 * hw - 0.1, M["w_dark"])
    y = lambda x: float(np.interp(x, [p[0] for p in pts], [p[1] for p in pts]))          # noqa: E731
    LW.frame_hole(Y, E, "W", 30.75, (17.5, 19.95, 8.5, 11.2, 0.05), 0.26, 0.2, -0.45, "w_night", None, foot=8.5)
    for i, x in enumerate((21.0, 25.0, 29.0)):                   # frames over the walk
        for s in (-1, 1):
            z = zc + s * (hw + 0.2)
            E.box(Y.gear, x - 0.12, x + 0.12, y(x) - 0.7, y(x) + 2.95, z - 0.08, z + 0.08, M["w_night"])
        E.box(Y.gear, x - 0.12, x + 0.12, y(x) + 2.7, y(x) + 2.95, zc - hw - 0.28, zc + hw + 0.28, M["w_night"])
    for z in (zc - 0.5, zc + 0.5):
        tube(Y.pipe, [E(HX1, 8.35, z), E(30.6, 7.7, z)], 0.17, M["w_pipe"], 8)
    for side, at in (("N", zc - hw - 0.14), ("S", zc + hw + 0.14)):                      # numbers on the outer skins
        P = E.plane(Y.plate, side, at)
        for x in (22.6, 27.0):
            s = LW.SIGN[side] * x
            P.code("C7", s - 0.5, y(x) + 0.35, 0.6, M["ink"], 0.02)
            P.stripes(s + 0.6, y(x) + 0.35, s + 1.7, y(x) + 0.75, M["ink"], 0.2, 0.42, 1.0, 0.02)


def mast(Y):
    """A blade on the south front that runs from the belly to a red lamp over everything but the tower."""
    M = Y.M
    x, z = 5.6, HZ1 + 0.35
    for y0, y1, w, d0, d1, mat in ((4.6, 16.4, 1.0, -0.6, 1.0, "w_night"), (16.4, 24.0, 0.72, -0.5, 0.7, "w_dark"), (24.0, 38.0, 0.4, -0.4, 0.35, "w_night")):
        V.prism(Y.gear, x - w, x + w, y0, y1, z + d0, z + d1, M[mat], 0.12, 0.05)
        Y.block(E, x - w, x + w, y0, y1, z + d0, z + d1)
    V.prism(Y.gear, x - 1.35, x + 1.35, HY1, HY1 + 1.1, z - 2.6, z + 0.9, M["w_dark"], 0.3, 0.1)
    V.prism(Y.gear, x - 1.0, x + 1.0, HY1 + 1.1, HY1 + 1.8, z - 2.0, z + 0.8, M["w_night"], 0.3, 0.1)
    for s in (-1, 1):
        E.box(Y.gear, *sorted((x + s * 1.02, x + s * 1.1)), HY1 + 1.25, HY1 + 1.65, z - 1.6, z - 0.6, M["w_acid"])
    P = V.plane(Y.plate, "S", z + 0.7)
    P.stripes(x - 0.6, 17.6, x + 0.6, 20.0, M["w_bone"], 0.16, 0.34, 1.0, 0.02)
    P = V.plane(Y.plate, "S", z + 1.0)
    P.code("C", x - 0.55, 12.6, 1.5, M["w_bone"], 0.02)
    P.code("7", x - 0.55, 10.7, 1.5, M["w_bone"], 0.02)
    ticks(P, x - 0.9, 5.6, 10.0, M["w_bone"], 0.4, 0.34)
    P.rect(x + 0.5, 13.0, x + 0.8, 14.1, M["w_acid"], 0.02)
    for y, r in ((38.05, 0.2), (24.1, 0.13)):
        W.ball(Y.light, E(x, y + 0.1, z), r, M["redlamp"], 6, 10)
    for i, y in enumerate(np.arange(25.2, 37, 1.3)):            # rungs of the aerial
        w = 1.5 - 0.09 * i
        E.box(Y.gear, x - w, x + w, y, y + 0.07, z - 0.05, z + 0.05, M["black"])


def belly(Y):
    """Under the hall: a dark hull, highest in the north, with a red coffer and two pipe sockets."""
    M = Y.M
    x0, x1 = HX0 + 0.7, HX1 - 0.7
    V.prism(Y.gear, x0, x1, 4.85, HY0, 10.2, HZ1 - 0.7, M["w_night"], 0.5, 0.12)
    V.prism(Y.gear, x0 + 1.4, x1 - 1.4, 4.25, 4.9, 11.6, HZ1 - 2.2, M["w_dark"], 0.6, 0.2)
    Y.block(E, x0, x1, 4.25, HY0, 10.2, HZ1 - 0.7)
    for x in np.arange(x0 + 0.8, x1, 2.55):                    # ribs of the coffer
        if PIT[0] - 0.2 < x < PIT[1] + 0.2:
            continue
        E.box(Y.gear, x - 0.14, x + 0.14, 5.05, HY0, 0.2, 10.2, M["w_night"])
    for a in ((x0, PIT[0], 0.0, 10.2), (PIT[1], x1, 0.0, 10.2), (*PIT[:2], 0.0, PIT[2]), (*PIT[:2], 8.6, 10.2)):
        E.box(Y.inside, *a[:2], HY0 - 0.02, HY0 - 0.004, *a[2:], M["w_red"], faces=("bottom",))
    P = E.plane(Y.plate, "S", HZ1 - 0.7)
    P.stripes(x0 + 0.6, 4.98, x1 - 0.6, 5.35, M["w_grey"], 0.3, 0.7, 1.0, 0.014)


# ------------------------------------------------------------------ north building
PORCH = 5.32
MX0, MX1, MZ0, MZ1, MCE = 2.7, 22.3, -14.6, -0.9, 16.85         # machine hall
GALZ = -4.4                                                     # north edge of its gallery
GATE = (9.2, 15.8, PORCH, 8.48)                                 # the open bays of the glazing


def rack_row(Y, x0, x1, z0, z1, y, h, seed, base=True):
    """Free-standing cabinets, seen from both sides."""
    M = Y.M
    zm = (z0 + z1) / 2
    servers(Y, x0, x1, z0, zm, y, y + h, "N", 1.45, seed)
    servers(Y, x0, x1, zm, z1, y, y + h, "S", 1.45, seed + 1)
    if base:
        E.box(Y.gear, x0 - 0.06, x1 + 0.06, y, y + 0.16, z0 - 0.06, z1 + 0.06, M["w_dark"])
        for x, s in ((x0, -1), (x1, 1)):                        # white end plates
            E.box(Y.inside, *sorted((x, x + s * 0.1)), y + 0.1, y + h + 0.06, z0 - 0.02, z1 + 0.02, M["w_bone"])
            Q = E.plane(Y.inside, "E" if s > 0 else "W", x + s * 0.1)
            c = -s * zm
            Q.stripes(c - 0.4, y + 0.3, c + 0.4, y + 0.6, M["ink"], 0.12, 0.28, 1.0, 0.012)
    Y.block(E, x0 - 0.1, x1 + 0.1, y, y + h, z0, z1)


def machine_hall(Y):
    M = Y.M
    night, dark, lit = M["w_night"], M["w_dark"], M["redroom"]
    B = PORCH
    E.box(Y.inside, 2.6, 22.4, 5.0, B, FRONT, BACK, night, mats={"top": M["w_slate"]}, faces=("top", "bottom", "nz"))
    Y.deck_box(E, 2.6, 22.4, FRONT + 0.2, BACK, B, 0.32)
    for side, at, a, b, holes in (("S", MZ0 - 0.3, MX0, MX1, [(MX0, MX1, B, MCE)]), ("N", MZ1, MX0, MX1, MDOORS), ("E", MX0, -14.2, MZ1, ()), ("W", MX1, -14.2, MZ1, ())):
        cells(Y.inside, side, at, a, b, B, MCE, holes, lit)
    LW.quad(Y.inside, [E(x, MCE, z) for x, z in ((MX0, FRONT), (MX1, FRONT), (MX1, MZ1), (MX0, MZ1))], M["w_grey"], -UP)
    E.box(Y.inside, MX0, MX1, 16.3, MCE, -2.55, MZ1, night, faces=("bottom", "nz"))      # boxes in the foot of the south pod
    for x in (7.0, 12.5, 18.0):
        E.box(Y.inside, x - 0.35, x + 0.35, MCE - 0.45, MCE, -14.6, MZ1, night, faces=("bottom", "px", "nx"))
    cells(Y.skin, "S", BACK, 2.6, 22.4, B - 0.3, 16.9, [(HX0 - 1, HX1 - 0.1, B - 0.4, HY1 - 0.1)], night)
    LW.wall_solid(Y, E, "z", MZ1, BACK, 2.6, 22.4, B, 16.9, MDOORS)
    for h in MDOORS:
        tunnel(Y, "z", MZ1, IZ0, h)
        LW.frame_hole(Y, E, "N", MZ1, (*h, 0.05), 0.24, 0.12, -0.2, "w_night", None, foot=h[2])
    # glazing with two open bays in the middle
    g0, g1 = GATE[:2]
    for a, b, lo, hi in ((2.6, g0, B, 16.9), (g1, 22.4, B, 16.9), (g0, g1, GATE[3], 16.9)):
        for f, z in (("nz", -14.86), ("pz", -14.84)):
            E.box(Y.glass, a, b, lo, hi, *sorted((z, -14.85)), M["clear"], faces=(f,))
    LW.wall_solid(Y, E, "z", -15.0, -14.75, 2.6, 22.4, B, 16.9, [GATE])
    for x in np.linspace(2.6, 22.4, 7)[1:-1]:
        lo = GATE[3] if g0 + 0.5 < x < g1 - 0.5 else B
        E.box(Y.gear, x - 0.1, x + 0.1, lo, 16.9, -15.15, -14.7, night)
    for y in (8.6, 12.7):
        E.box(Y.gear, 2.6, 22.4, y - 0.12, y + 0.12, -15.05, -14.72, night)
    P = E.plane(Y.plate, "N", -15.15)
    P.stripes(-g1 + 0.1, 8.5, -g0 - 0.1, 8.7, M["w_acid"], 0.2, 0.42, 1.0, 0.01)
    # posts carry the roof
    for x in (7.0, 12.5, 18.0):
        E.box(Y.inside, x - 0.7, x + 0.7, B, MCE, -13.4, -12.2, M["w_red"])
        Y.block(E, x - 0.7, x + 0.7, B, MCE, -13.4, -12.2)
        for side, at in (("N", -13.4), ("S", -12.2)):
            Q = E.plane(Y.inside, side, at)
            c = LW.SIGN[side] * x
            Q.stripes(c - 0.55, B + 0.2, c + 0.55, B + 0.75, M["ink"], 0.2, 0.45, 1.0, 0.014)
    # racks: two tall, two low, the low ones are for shooting over
    rack_row(Y, 7.6, 11.4, -10.4, -9.2, B, 2.6, 11)
    rack_row(Y, 14.2, 20.0, -10.4, -9.2, B, 2.6, 13)
    rack_row(Y, 9.4, 13.8, -7.2, -6.3, B, 1.25, 15)
    rack_row(Y, 16.4, 20.6, -7.2, -6.3, B, 1.25, 17)
    servers(Y, 6.0, 21.6, MZ1 - 0.8, MZ1, B, 8.9, "N", 1.45, 19)
    Y.block(E, 6.0, 21.6, B, 8.9, MZ1 - 0.8, MZ1)
    servers(Y, 3.2, 21.8, MZ1 - 0.5, MZ1, 12.6, 16.2, "N", 1.45, 12)
    for y0, y1 in ((B, 9.0), (9.6, 13.0), (13.3, 16.4)):        # and up both end walls
        servers(Y, MX1 - 0.6, MX1, -14.0, -5.0, y0, y1, "W", 1.45, int(y0) + 21)
        if y0 > 9:
            servers(Y, MX0, MX0 + 0.6, -14.0, -5.0, y0, y1, "E", 1.45, int(y0) + 31)
    Y.block(E, MX1 - 0.6, MX1, B, 16.4, -14.0, -5.0)
    # stair and gallery
    LW.flight(Y, E, 3.0, 5.0, -11.8, B, GALZ, TOPT)
    LW.deck_plate(Y, E, MX0, MX1, GALZ, MZ1, TOPT, sides="N", trim="w_acid")
    at = lambda z: B + (TOPT - B) * (z + 11.8) / (GALZ + 11.8)                           # noqa: E731
    Y.railing([E(5.12, at(-11.6), -11.6), E(5.12, TOPT, GALZ)], paint="w_acid")
    x = 5.12
    for a, b, wall in ((x, 8.6, False), (8.6, 11.2, True), (11.2, 14.2, False), (14.2, 16.8, True), (16.8, MX1, False)):
        if wall:
            E.box(Y.inside, a, b, TOPT, TOPT + 1.15, GALZ + 0.02, GALZ + 0.16, M["w_bone"])
            E.box(Y.inside, a, b, TOPT + 1.07, TOPT + 1.17, GALZ, GALZ + 0.18, night)
            for side, z in (("N", GALZ + 0.02), ("S", GALZ + 0.16)):
                s0, s1 = sorted((LW.SIGN[side] * a, LW.SIGN[side] * b))
                E.plane(Y.inside, side, z).stripes(s0 + 0.15, TOPT + 0.2, s1 - 0.15, TOPT + 0.45, M["ink"], 0.16, 0.36, 1.0, 0.012)
            Y.block(E, a, b, TOPT, TOPT + 1.15, GALZ + 0.02, GALZ + 0.16)
        else:
            Y.railing([E(a, TOPT, GALZ + 0.09), E(b, TOPT, GALZ + 0.09)], paint="w_acid")
    P = E.floor(Y.floor, B + 0.004)
    P.stripes(g0 + 0.2, 14.0, g1 - 0.2, 14.5, M["w_acid"], 0.3, 0.62, 1.0, 0.006)
    P.stripes(6.6, 8.3, 20.6, 8.45, M["w_bone"], 0.5, 1.1, 0.0, 0.006)


def porch(Y):
    """The blade before the gate, with a stair up along the front from the west."""
    M = Y.M
    N = Frame(WW.xz(E, 0, -19.72), (-E.z[0], -E.z[2]))           # its z runs east, its x north
    x0, x1 = 4.6, 12.6
    Y.deck_box(E, 3.4, 21.6, -19.6, FRONT + 0.3, PORCH)
    LW.flight(Y, N, 0.0, 2.1, x0, Y0, x1, PORCH)
    LW.deck_plate(Y, N, -0.15, 2.1, x1, 15.4, PORCH, sides="ENS", trim="w_acid")
    for x in (x1 + 0.4, 15.0):
        LW.post(Y, N, 1.8, x, Y0 - 0.1, PORCH - 0.3, 0.17)
    y = PORCH
    Y.railing([N(2.02, Y0 + 0.1, x0 + 0.1), N(2.02, y, x1), N(2.02, y, 15.32), N(0.06, y, 15.32)], paint="w_acid")
    Y.railing([N(0.06, Y0 + 0.1, x0 + 0.1), N(0.06, y, x1)], paint="w_acid", solid=False)
    for a, b in (((3.55, -14.4), (3.55, -19.5)), ((3.55, -19.5), (x1 - 0.1, -19.5)), ((15.3, -19.5), (21.45, -19.5)), ((21.45, -19.5), (21.45, -14.4))):
        Y.railing([E(a[0], y, a[1]), E(b[0], y, b[1])], paint="w_acid")
    P = E.floor(Y.floor, y)
    P.stripes(x1 + 0.1, 19.0, 15.2, 19.5, M["w_acid"], 0.3, 0.62, 1.0, 0.012)
    P.code("07", 17.2, 16.2, 1.6, M["ink"], 0.012)
    P.stripes(4.4, 15.7, 8.6, 16.1, M["ink"], 0.35, 0.8, 1.0, 0.012)
    for x in (5.4, 19.8):                                        # low white blocks beside the gate
        V.prism(Y.stock, x - 1.0, x + 1.0, y, y + 1.15, -18.4, -17.5, M["w_bone"], 0.12, 0.06)
        Y.block(E, x - 1.0, x + 1.0, y, y + 1.15, -18.4, -17.5, Y.cover)
        for side, z in (("N", -18.4), ("S", -17.5)):
            E.plane(Y.stock, side, z).stripes(LW.SIGN[side] * x - 0.8, y + 0.2, LW.SIGN[side] * x + 0.8, y + 0.5, M["ink"], 0.18, 0.4, 1.0, 0.012)


def north(Y):
    M = Y.M
    k, night, bone = M["ink"], M["w_night"], M["w_bone"]
    B = 5.3
    for a in ((-25.0, -5.8, B, 15.6, FRONT, BACK), (-5.8, 2.6, B, 22.4, FRONT, BACK), (2.6, 22.4, 16.9, 22.4, FRONT, BACK), (22.4, 43.6, B, 22.4, FRONT, BACK)):
        E.box(Y.skin, *a, night)
        Y.block(E, *a)
    machine_hall(Y)
    porch(Y)
    for x0, x1 in ((0.9, 2.7), (22.3, 24.1)):                    # jambs stand on the ground
        V.prism(Y.gear, x0, x1, Y0 - 0.1, 17.2, -17.6, -14.2, M["w_dark"], 0.3, 0.08)
        Y.block(E, x0, x1, Y0 - 0.1, 17.2, -17.6, -14.2)
        P = E.plane(Y.plate, "N", -17.6)
        c = -(x0 + x1) / 2
        P.stripes(c - 0.65, 1.0, c + 0.65, 3.4, bone, 0.24, 0.5, 1.0, 0.016)
        ticks(P, c - 0.65, 6.0, 15.6, bone, 0.6, 0.4, 0.016)
        E.box(Y.light, -c - 0.06, -c + 0.06, 6.0, 15.6, -17.63, -17.6, M["redlamp"])
    # the porch is a blade over the forecourt
    V.prism(Y.skin, 3.4, 21.6, 4.75, PORCH - 0.02, -19.6, -14.6, bone, 0.5, 0.12)
    Y.block(E, 3.4, 21.6, 4.75, PORCH - 0.24, -19.6, -14.6)
    # lintel: the works' name
    pod(Y, 0.2, 24.8, 17.2, 23.3, -18.0, FRONT + 0.1, start="S")
    P = E.plane(Y.plate, "N", -18.0)
    P.code("CTRL", -23.4, 18.5, 3.3, k, 0.014)
    P.code("07", -7.2, 18.5, 3.3, k, 0.014)
    P.stripes(-12.0, 18.5, -8.2, 21.8, M["w_grey"], 0.7, 1.4, 0.7, 0.012)
    P.stripes(-23.4, 22.35, -2.4, 22.75, k, 0.42, 1.0, 1.0, 0.014)
    P.rect(-2.0, 18.5, -1.2, 19.3, M["w_acid"], 0.014)
    # ---- north-east: ribbon pod round the corner, cabinets above
    pod(Y, 24.6, 45.2, 5.1, 11.5, -17.9, -4.0, [(6.9, 9.8, ("E", -6.6), ("N", 27.4))], start="S", mull=2.9)
    E.box(Y.inside, 27.0, 43.62, 6.6, 10.2, FRONT - 0.02, FRONT, M["redlit"], faces=("nz",))
    E.box(Y.inside, 43.6, 43.62, 6.6, 10.2, FRONT, -5.0, M["redlit"], faces=("px",))
    servers(Y, 28.0, 41.0, -16.2, FRONT, 6.6, 9.4, "N", 1.5, 21)
    servers(Y, 43.6, 44.2, -13.5, -7.0, 6.6, 9.2, "E", 1.4, 22)
    P = E.plane(Y.plate, "N", -17.9)
    P.stripes(-44.6, 10.35, -36.0, 10.95, k, 0.5, 1.15, 1.0, 0.014)
    P.code("DC", -27.0, 7.4, 1.6, k, 0.014)
    print_(Y, P, -34, 10.2, -25, 11.2, 8)
    cabs(Y, [(24.95 + 4.0 * i, 24.95 + 4.0 * i + 3.72) for i in range(5)], 11.9, 23.0, (0.9, 2.2, None, 1.2, 0.9), 1)
    # ---- north-west: lower cabinets, corner pod
    cabs(Y, [(-13.6 + 3.55 * i, -13.6 + 3.55 * i + 3.3) for i in range(4)], 5.1, 16.0, (1.3, 0.9, 1.9, 1.3), 6)
    pod(Y, -26.6, -14.0, 5.1, 11.0, -17.9, -5.0, [(6.9, 9.4, ("N", -16.2), ("W", -8.0))], start="S", mull=2.8)
    E.box(Y.inside, -25.02, -14.5, 6.6, 9.8, FRONT - 0.02, FRONT, M["redlit"], faces=("nz",))
    E.box(Y.inside, -25.03, -25.0, 6.6, 9.8, FRONT, -5.6, M["redlit"], faces=("nx",))
    servers(Y, -24.4, -16.0, -16.2, FRONT, 6.6, 9.2, "N", 1.5, 31)
    servers(Y, -25.6, -25.0, -13.4, -9.0, 6.6, 9.0, "W", 1.4, 32)
    P = E.plane(Y.plate, "N", -17.9)
    P.stripes(15.0, 9.95, 26.0, 10.45, k, 0.5, 1.15, 1.0, 0.014)
    for i, y in enumerate((12.3, 13.4, 14.5)):                  # pale mains along the bare core above
        tube(Y.pipe, bend([E(-13.4, y, -14.9), E(-13.4, y, -16.0), E(-25.6, y, -16.0), E(-25.6, y, -3.0), E(-24.6, y, -3.0)], 0.7), 0.36, M["w_pipe"], 12)
    for x in (-24, -20, -16):
        E.box(Y.gear, x - 0.12, x + 0.12, 11.8, 15.0, -16.45, FRONT, k)
    upper_west(Y)
    ends(Y)
    south_side(Y)
    roof(Y)
    for x in np.arange(-24, 43, 3.2):                           # ribs under the core
        E.box(Y.gear, x - 0.15, x + 0.15, 5.02, B, FRONT + 0.3, BACK - 0.3, night)


def cabs(Y, spans, y0, y1, outs, first):
    """Machine cabinets on rails; one bay is empty and shows its red lining."""
    M = Y.M
    k, bone = M["ink"], M["w_bone"]
    for i, ((x0, x1), o) in enumerate(zip(spans, outs)):
        c = -(x0 + x1) / 2
        if o is None:
            E.box(Y.inside, x0 - 0.1, x1 + 0.1, y0, y1, FRONT - 0.06, FRONT, M["redlit"], faces=("nz",))
            E.box(Y.inside, x0 - 0.1, x1 + 0.1, y0 - 0.2, y0, FRONT - 1.0, FRONT, M["w_dark"])
            for x in (x0 + 0.5, x1 - 0.5):
                E.box(Y.gear, x - 0.12, x + 0.12, y0, y1, FRONT - 0.5, FRONT, M["w_night"])
                E.box(Y.light, x - 0.03, x + 0.03, y0 + 0.4, y1 - 0.4, FRONT - 0.53, FRONT - 0.5, M["redlamp"])
            for y in np.arange(y0 + 1.2, y1 - 0.5, 1.7):
                E.box(Y.gear, x0 + 0.5, x1 - 0.5, y - 0.08, y + 0.08, FRONT - 0.42, FRONT, M["w_dark"])
            for j, d in enumerate((-0.7, -0.2, 0.35, 0.8)):
                tube(Y.cable, sag(E(-c + d, y1 - 0.4, FRONT - 0.3), E(-c + d * 0.4, y0 + 2.0 + j * 1.3, FRONT - 0.7), -0.3, 8), 0.07, M["acid" if j == 1 else "black"], 6)
            continue
        z = FRONT - o
        V.prism(Y.skin, x0, x1, y0, y1, z, FRONT + 0.05, bone, 0.18, 0.12)
        Y.block(E, x0, x1, y0, y1, z, FRONT)
        P = E.plane(Y.plate, "N", z)
        w = (x1 - x0) / 2
        plate(Y.gear, P, c - w + 0.3, y0 + 1.0, c - w + 0.95, y1 - 1.0, M["w_night"], 0.05, 0.12)
        for j, y in enumerate(np.arange(y0 + 1.5, y1 - 1.8, 0.5)):
            P.rect(c - w + 0.45, y, c - w + 0.8, y + 0.16, M["screen" if (i + j) % 5 == 0 else "w_grey"], 0.056)
        louvre(Y, P, c - w + 1.25, y0 + 0.9, c + w - 0.35, y0 + 3.3, body="w_dark", n=7)
        P.code(f"{first + i:02d}", c - w + 1.3, y1 - 2.4, 1.35, k, 0.014)
        P.stripes(c - w + 1.25, y0 + 4.0, c + w - 0.35, y0 + 4.45, k, 0.28, 0.62, 1.0, 0.014)
        print_(Y, P, c - w + 1.2, y0 + 4.8, c + w - 0.2, y1 - 2.7, 40 + first + i)
        for y in (y0 + 5.4, y1 - 3.1):                          # grips
            E.box(Y.gear, -c - w + 0.35, -c - w + 1.35, y, y + 0.14, z - 0.2, z - 0.08, k)
            for x in (-c - w + 0.42, -c - w + 1.28):
                E.box(Y.gear, x - 0.05, x + 0.05, y, y + 0.14, z - 0.1, z, k)
        if i % 2:
            P.rect(c + w - 0.75, y1 - 0.95, c + w - 0.35, y1 - 0.55, M["w_acid"], 0.014)


def upper_west(Y):
    """West gable of the tall part, above the low roof."""
    M = Y.M
    P = E.plane(Y.plate, "W", -5.8)
    plate(Y.skin, P, -14.9, 16.2, -8.3, 22.0, M["w_bone"], 0.3, 0.2, b=0.1)
    plate(Y.skin, P, -7.9, 16.2, -1.0, 22.0, M["w_dark"], 0.2, 0.2, b=0.1)
    P.stripes(-14.3, 16.9, -8.9, 18.3, M["ink"], 0.6, 1.3, 1.0, 0.314)
    P.code("07", -13.9, 18.9, 2.4, M["ink"], 0.314)
    louvre(Y, E.plane(Y.plate, "W", -6.0), -7.3, 17.0, -1.6, 21.2, body="w_night", n=9)
    W_ = E.plane(Y.plate, "W", -25.0)
    plate(Y.skin, W_, -4.7, 5.6, -0.7, 15.2, M["w_bone"], 0.25, 0.2, b=0.1)
    W_.code("W7", -4.3, 13.2, 1.3, M["ink"], 0.264)
    pod(Y, -5.6, 0.0, 16.6, 22.9, -16.6, FRONT + 0.1, start="S")
    print_(Y, E.plane(Y.plate, "N", -16.6), 0.2, 17, 5.4, 22.4, 77)


def ends(Y):
    """East gable above the ribbon pod."""
    M = Y.M
    P = E.plane(Y.plate, "E", 43.6)
    plate(Y.skin, P, 1.0, 12.0, 7.6, 22.2, M["w_bone"], 0.3, 0.2, b=0.1)
    plate(Y.skin, P, 8.0, 12.0, 15.2, 22.2, M["w_bone"], 0.3, 0.2, b=0.1)
    P.stripes(1.5, 12.7, 7.1, 14.2, M["ink"], 0.6, 1.3, 1.0, 0.314)
    P.code("E1", 9.4, 18.6, 2.6, M["ink"], 0.314)
    print_(Y, P, 8.6, 12.6, 14.8, 18, 91)
    for i, z in enumerate((-7.2, -6.2)):
        tube(Y.pipe, bend([E(43.4, 21.2 - i, z), E(44.5, 21.2 - i, z), E(44.5, 11.4, z)], 0.7), 0.36, M["w_pipe"], 12)


def south_side(Y):
    """Towards the relay tower: a long ribbon pod over the courts, bare works below it."""
    M = Y.M
    k = M["ink"]
    pod(Y, -7.0, 30.0, 16.4, 23.0, -2.4, 2.0, [(18.3, 20.9, ("W", -1.0), ("S", 26.4))], start="N", mull=3.0)
    E.box(Y.inside, -5.8, 27.4, 18.0, 21.2, BACK, BACK + 0.03, M["redlit"], faces=("pz",))
    servers(Y, -5.0, 26.0, BACK, 0.4, 18.0, 20.5, "S", 1.6, 51)
    P = E.plane(Y.plate, "S", 2.0)
    P.stripes(-6.4, 21.5, 8.0, 22.1, k, 0.55, 1.25, 1.0, 0.014)
    P.code("E1", 27.0, 18.7, 1.5, k, 0.014)
    print_(Y, P, 9.5, 21.4, 29.5, 22.7, 14)
    for x0, x1, n in ((-11.6, -1.2, 0), (19.4, 30.2, 1)):        # the courts' inner walls
        P = E.plane(Y.plate, "S", BACK)
        w = (x1 - x0) / 3
        for i in range(3):
            a = x0 + w * i
            if i == 1:
                louvre(Y, P, a + 0.15, 6.0, a + w - 0.15, 9.4, body="w_dark", n=9)
                plate(Y.skin, P, a + 0.15, 9.8, a + w - 0.15, 15.2, M["w_dark"], 0.2, 0.2)
                P.code(f"0{n + 1}", a + 0.7, 12.4, 1.8, M["w_bone"], 0.215)
            else:
                plate(Y.skin, P, a + 0.15, 5.7, a + w - 0.15, 15.2, M["w_bone"], 0.28, 0.2, b=0.1)
                print_(Y, P, a + 0.4, 6, a + w - 0.4, 15, 60 + i + n)
                P.stripes(a + 0.5, 6.1, a + w - 0.5, 6.6, k, 0.3, 0.7, 1.0, 0.294)
        for i in range(3):
            x = x0 + w + 0.6 + i * 1.05
            tube(Y.pipe, bend([E(x, 5.0, -1.4), E(x, 5.0, 0.35), E(x, 16.6, 0.35)], 0.6), 0.34, M["w_pipe" if i != 1 else "w_dark"], 12)
        E.box(Y.gear, x0 + w + 0.1, x0 + w + 3.2, 7.4, 7.7, BACK, 0.75, k)
        E.box(Y.gear, x0 + w + 0.1, x0 + w + 3.2, 13.4, 13.7, BACK, 0.75, k)


def roof(Y):
    M = Y.M
    k = M["ink"]
    for x0, x1, y in ((-24.8, -6.0, 15.6), (-5.6, 43.4, 22.4)):
        E.box(Y.gear, x0, x1, y, y + 0.06, FRONT + 0.2, BACK - 0.2, M["w_dark"], faces=("top",))
        for a in ((x0, x1, FRONT, FRONT + 0.3), (x0, x1, BACK - 0.3, BACK), (x0 - 0.2, x0 + 0.1, FRONT, BACK), (x1 - 0.1, x1 + 0.2, FRONT, BACK)):
            E.box(Y.skin, *a[:2], y, y + 0.7, *a[2:], M["w_dark"])
    radome(Y, 11.0, -7.9, 22.4)
    unit(Y, 21.5, 26.5, -11.5, -5.5, 22.45, 3.0, "02")
    unit(Y, -3.8, 0.6, -11.0, -6.0, 22.45, 2.4, "03", hoop=False)
    for i in range(3):
        x = 30.2 + i * 4.3
        V.prism(Y.skin, x - 1.95, x + 1.95, 22.45, 24.3, -12.0, -3.4, M["w_bone"], 0.25, 0.12)
        Y.block(E, x - 1.95, x + 1.95, 22.45, 24.3, -12.0, -3.4)
        for z in (-9.8, -5.6):
            fan(Y, E.floor(Y.plate, 24.3), x, -z, 1.45, 0.55, 7)
    unit(Y, -22.5, -18.0, -12.5, -8.0, 15.65, 2.6, "04")
    unit(Y, -14.5, -11.5, -8.0, -4.6, 15.65, 1.8, hoop=False)
    for z in (-10.8, -9.7):
        tube(Y.pipe, bend([E(-18.2, 16.8, z), E(-9.0, 16.8, z), E(-9.0, 19.0, z), E(-5.6, 19.0, z)], 0.9), 0.36, M["w_pipe"], 12)


def radome(Y, x, z, y):
    """Where the planetarium's dome was: a squat drum with slots, a dark band and a shallow cap."""
    M = Y.M
    a = E(x, y, z)
    R = 6.1
    lathe(Y.gear, a, a + UP, [(0, R + 0.9, None), (0.7, R + 0.9, None), (0.9, R + 0.7, None), (0.9, R - 0.4, None)], M["w_dark"], 40)
    lathe(Y.skin, a, a + UP, [(0.9, R, None), (2.5, R, M["w_night"]), (2.55, R - 0.25, M["w_night"]), (3.25, R - 0.25, M["w_night"]), (3.3, R, None), (5.2, R, None), (6.1, R - 0.35, None), (6.9, R - 1.2, None), (7.5, R - 2.6, None), (7.75, R - 4.2, M["w_dark"]),
                              (8.1, R - 4.3, M["w_dark"]), (8.1, 0.01, None)], M["w_bone"], 40)
    for i in range(20):                                         # slots of the aerial, every other bay
        t = 2 * math.pi * i / 20
        n = E.x * math.cos(t) + E.z * math.sin(t)
        c = a + n * (R + 0.02) + UP * 4.25
        yaw = math.atan2(-n[2], n[0])
        if i % 5:
            Y.gear.box(c, (0.14, 1.35, 0.42), M["w_night"], yaw)
        if i % 4 == 0:
            Y.gear.box(a + n * (R + 0.06) + UP * 1.7, (0.3, 1.6, 0.5), M["w_dark"], yaw)
    tube(Y.light, [a + (E.x * math.cos(t) + E.z * math.sin(t)) * (R - 0.2) + UP * 2.9 for t in np.linspace(0, 2 * math.pi, 41)], 0.07, M["redlamp"], 5)
    tube(Y.gear, [a + UP * 8, a + UP * 11.5], 0.09, M["black"], 6)
    W.ball(Y.light, a + UP * 11.6, 0.16, M["redlamp"], 6, 8)
    for s in (-1, 1):
        Y.block(E, x - R, x + R, y, y + 5.4, z - R * 0.5, z + R * 0.5) if s < 0 else Y.block(E, x - R * 0.5, x + R * 0.5, y, y + 5.4, z - R, z + R)
    Y.block(E, x - R * 0.7, x + R * 0.7, y, y + 7.6, z - R * 0.7, z + R * 0.7)


# ------------------------------------------------------------------ west wing: signal lab
def west(Y):
    M = Y.M
    k, night = M["ink"], M["w_night"]
    x0, x1 = -24.0, -12.6
    E.box(Y.skin, x0, x1, 5.3, 12.2, BACK, 17.4, night)
    Y.block(E, x0, x1, 5.3, 12.2, BACK, 17.4)
    pod(Y, -25.2, -11.4, 5.1, 11.4, 3.4, 19.2, [(6.9, 9.7, ("W", 11.0), ("E", 8.0))], start="N", mull=2.9)
    for face, a in (("pz", (x0, x1, 6.6, 10.1, 17.4, 17.42)), ("nx", (x0 - 0.02, x0, 6.6, 10.1, 9.8, 17.4)), ("px", (x1, x1 + 0.02, 6.6, 10.1, 7, 17.4))):
        E.box(Y.inside, *a, M["redlit"], faces=(face,))
    servers(Y, x0 + 0.6, x1 - 0.6, 17.4, 18.0, 6.6, 9.2, "S", 1.4, 71)
    servers(Y, x0 - 0.4, x0, 11.4, 15.6, 6.6, 9.0, "W", 1.4, 72)
    servers(Y, x1, x1 + 0.4, 9.0, 15.0, 6.6, 9.2, "E", 1.4, 73)
    P = E.plane(Y.plate, "S", 19.2)
    P.stripes(-24.6, 10.3, -18.0, 10.9, k, 0.5, 1.15, 1.0, 0.014)
    P.code("S7", -14.4, 5.45, 0.85, k, 0.014)
    print_(Y, P, -17.6, 10.1, -11.8, 11.2, 23)
    # the wedge that carries the array
    lo, hi = (17.8, 11.7), (4.6, 24.6)                          # (z, y) of the foot and the ridge
    back = (2.2, 11.7)
    for x, s in ((x0 + 0.2, -1), (x1 - 0.2, 1)):
        tri = [E(x, y, z) for z, y in (lo, hi, (hi[0] - 0.7, hi[1]), back)]
        LW.quad(Y.skin, tri, M["w_bone"], E.x * s)
        Q = E.plane(Y.plate, "E" if s > 0 else "W", x)
        c = -s * 7.6
        Q.code("S7", c - 1.4, 13.0, 2.4, k, 0.014)
        Q.stripes(c - 3.0, 12.1, c + 3.0, 12.6, k, 0.4, 0.95, 1.0, 0.014)
        target(Q, -s * 5.6, 18.4, 0.8, k)
    LW.quad(Y.skin, [E(x, y, z) for x, (z, y) in ((x0 + 0.2, back), (x1 - 0.2, back), (x1 - 0.2, (hi[0] - 0.7, hi[1])), (x0 + 0.2, (hi[0] - 0.7, hi[1])))], M["w_dark"], -E.z)
    LW.quad(Y.skin, [E(x, hi[1], z) for x, z in ((x0 + 0.2, hi[0]), (x1 - 0.2, hi[0]), (x1 - 0.2, hi[0] - 0.7), (x0 + 0.2, hi[0] - 0.7))], M["w_dark"], UP)
    u = (E(0, hi[1], hi[0]) - E(0, lo[1], lo[0]))
    L = float(np.linalg.norm(u))
    u /= L
    A = TD.Plane(Y.gear, E(0, lo[1], lo[0]), E.x, u)
    A.rect(x0 + 0.2, 0, x1 - 0.2, L, night, 0)
    cols, rows = 3, 5
    w, h = (x1 - x0 - 0.8) / cols, (L - 0.5) / rows
    for i in range(cols):
        for j in range(rows):
            a, b = x0 + 0.4 + w * i + 0.12, 0.25 + h * j + 0.12
            out = 0.3 + (0.35 if (i, j) in ((1, 2), (0, 4)) else 0.0)
            pale = (i, j) in ((2, 0), (0, 3))
            plate(Y.skin, TD.Plane(Y.skin, A.o, A.r, A.u), a, b, a + w - 0.24, b + h - 0.24, M["w_bone"], out, 0.2, b=0.07)
            Q = TD.Plane(Y.plate, A.o, A.r, A.u, base=out)
            if pale:
                Q.stripes(a + 0.4, b + 0.4, a + w - 0.64, b + 1.0, k, 0.3, 0.65, 1.0, 0.014)
                Q.code(f"{j}{i}", a + 0.4, b + 1.4, 0.8, k, 0.014)
                continue
            Q.rect(a + 0.22, b + 0.22, a + w - 0.46, b + h - 0.46, night, 0.014)
            nx, ny = int((w - 0.9) / 0.42), int((h - 0.9) / 0.37)
            dots(Q, a + 0.45, b + 0.45, nx, ny, 0.42, 0.13, M["w_grey" if (i + j) % 4 else "w_red"], 0.028)
    for i in range(6):                                          # what the wedge weighs, in steps
        t0, t1 = i / 6, (i + 1) / 6
        z = lo[0] + (hi[0] - lo[0]) * t0
        Y.block(E, x0 + 0.2, x1 - 0.2, lo[1] + (hi[1] - lo[1]) * t0, lo[1] + (hi[1] - lo[1]) * t1, back[0] + (hi[0] - 0.7 - back[0]) * t1, z)
    for x in (-20.5, -16.0):                                    # stays behind the array
        tube(Y.gear, [E(x, 22.4, 3.6), E(x, 15.7, -2.2)], 0.2, M["black"], 8)
    unit(Y, -23.2, -20.2, -0.2, 1.9, 12.2, 1.9, hoop=False)
    for s, x in ((-1, x0), (1, x1)):                             # flanks north of the pod
        P = E.plane(Y.plate, "W" if s < 0 else "E", x)
        a, b = sorted((LW.SIGN["W" if s < 0 else "E"] * 0.2, LW.SIGN["W" if s < 0 else "E"] * 3.2))
        louvre(Y, P, a, 5.9, b, 11.4, body="w_dark", n=12)


# ------------------------------------------------------------------ east wing: power and cooling
def east(Y):
    M = Y.M
    k, night = M["ink"], M["w_night"]
    # lower band under the walk, upper band over it; the doorways stay clear
    for side, at, spans in (("S", 20.3, ((31.4, 44.0),)), ("W", 30.5, ((0.6, 7.4), (7.7, 14.2))), ("E", 44.1, ((8.6, 13.6), (13.9, 19.4)))):
        P = E.plane(Y.plate, side, at)
        for n, (a, b) in enumerate(spans):
            s0, s1 = sorted((LW.SIGN[side] * a, LW.SIGN[side] * b))
            plate(Y.skin, P, s0, 5.0, s1, 8.0, M["w_bone"], 0.28, 0.2, b=0.1)
            louvre(Y, TD.Plane(Y.plate, P.o, P.r, P.u, base=0.26), s0 + 0.5, 5.5, s0 + (s1 - s0) * 0.55, 7.5, body="w_dark", n=6)
            P.stripes(s0 + (s1 - s0) * 0.62, 5.5, s1 - 0.4, 6.2, k, 0.3, 0.65, 1.0, 0.294)
            P.code("P7", s0 + (s1 - s0) * 0.62, 6.5, 0.9, k, 0.294)
    for side, at, spans in (("W", 30.5, ((-0.4, 6.6, 23.4), (6.9, 13.4, 20.0), (13.7, 19.9, 16.4))), ("E", 44.1, ((-0.4, 6.6, 23.4), (6.9, 13.4, 20.0), (13.7, 19.9, 16.4)))):
        P = E.plane(Y.plate, side, at)
        for n, (a, b, top) in enumerate(spans):
            s0, s1 = sorted((LW.SIGN[side] * a, LW.SIGN[side] * b))
            plate(Y.skin, P, s0, 11.7, s1, top, M["w_bone" if n != 1 else "w_dark"], 0.3, 0.2, b=0.1)
            Q = TD.Plane(Y.plate, P.o, P.r, P.u, base=0.28)
            c = (s0 + s1) / 2
            if n == 0:
                fan(Y, Q, c, 18.6, 2.5, 0.9, 11)
                P.stripes(s0 + 0.5, 12.3, s1 - 0.5, 13.3, k, 0.5, 1.1, 1.0, 0.314)
                P.code("P1", s0 + 0.6, 13.9, 1.2, k, 0.314)
            elif n == 1:
                louvre(Y, Q, s0 + 0.6, 12.5, s1 - 0.6, 16.0, body="w_night", n=9)
                P.code("07", s0 + 0.8, 17.0, 1.7, M["w_bone"], 0.314)
            else:
                P.stripes(s0 + 0.5, 15.2, s1 - 0.5, 15.8, k, 0.4, 0.95, 1.0, 0.314)
                print_(Y, TD.Plane(Y.plate, P.o, P.r, P.u, base=0.3), s0 + 0.3, 12, s1 - 0.3, 15, 101)
    P = E.plane(Y.plate, "S", 20.3)                             # south front, either side of the old link
    for a, b, lo, hi, key in ((31.0, 33.1, 8.5, 16.4, "w_dark"), (39.2, 44.0, 11.7, 16.4, "w_bone"), (33.4, 44.0, 8.5, 11.4, "w_bone")):
        plate(Y.skin, P, a, lo, b, hi, M[key], 0.28, 0.2, b=0.1)
    P.code("P7", 39.8, 13.4, 2.2, k, 0.294)
    P.stripes(39.6, 12.1, 43.6, 12.7, k, 0.4, 0.95, 1.0, 0.294)
    louvre(Y, TD.Plane(Y.plate, P.o, P.r, P.u, base=0.26), 34.0, 9.0, 38.6, 10.9, body="w_dark", n=6)
    print_(Y, TD.Plane(Y.plate, P.o, P.r, P.u, base=0.28), 39.2, 8.8, 43.6, 11.2, 33)
    ticks(P, 31.4, 9.0, 15.8, M["w_bone"], 0.4, 0.5, 0.294)
    # terraces: towers in the south, fans in the middle, machines on top
    for x in (34.0, 40.6):
        a = E(x, 16.8, 16.6)
        lathe(Y.skin, a, a + UP, [(0, 2.75, M["w_dark"]), (0.7, 2.75, M["w_dark"]), (0.75, 2.55, None), (2.6, 2.1, None), (4.2, 2.0, None), (5.6, 2.25, M["w_dark"]), (6.0, 2.35, M["w_dark"]), (6.0, 2.05, M["w_night"]), (4.6, 1.75, M["w_night"]), (4.6, 0.01, None)], M["w_bone"], 28)
        for t in np.arange(0, 2 * math.pi, math.pi / 6):
            n = E.x * math.cos(t) + E.z * math.sin(t)
            Y.gear.box(a + n * 2.76 + UP * 0.35, (0.05, 0.4, 0.8), M["w_grey"], math.atan2(-n[2], n[0]))
        tube(Y.light, [a + (E.x * math.cos(t) + E.z * math.sin(t)) * 2.3 + UP * 5.95 for t in np.linspace(0, 2 * math.pi, 29)], 0.06, M["redlamp"], 5)
        Y.block(E, x - 2.0, x + 2.0, 16.8, 22.6, 14.6, 18.6)
    for x in (33.4, 37.4, 41.4):
        V.prism(Y.skin, x - 1.8, x + 1.8, 20.45, 21.7, 9.0, 12.8, M["w_dark"], 0.25, 0.1)
        fan(Y, E.floor(Y.plate, 21.7), x, -10.9, 1.4, 0.5, 7)
        Y.block(E, x - 1.8, x + 1.8, 20.45, 21.7, 9.0, 12.8)
    unit(Y, 32.0, 36.6, 0.8, 5.8, 23.9, 3.1, "05")
    for i in range(3):
        a = E(39.4 + i * 1.6, 23.8, 3.4)
        lathe(Y.gear, a, a + UP, [(0, 0.75, None), (0.4, 0.6, None), (5.2 - i * 0.8, 0.6, None), (5.2 - i * 0.8, 0.45, None), (4.4 - i * 0.8, 0.45, None), (4.4 - i * 0.8, 0.01, None)], M["w_night" if i != 1 else "w_pipe"], 16)
    # mains across the court, hall to power
    for y, z in ((7.2, 7.2), (9.9, 9.8)):
        big_pipe(Y, [(19.2, y, z), (30.9, y, z)], 0.95)
    for i, z in enumerate((3.0, 4.2)):
        tube(Y.cable, sag(E(19.0, 12.6, z), E(30.4, 13.4, z), 1.5, 12), 0.09, M["black"], 6)


# ------------------------------------------------------------------ under it all
LEGS = [(x, z) for x in (-22.5, -13.2, -3.4, 7.0, 17.6, 28.4, 38.0) for z in (-13.2, -2.6)] + \
       [(0.5, 17.4), (9.0, 17.5), (17.5, 17.5), (0.6, 8.4), (17.6, 8.4), (-12.8, 5.2), (-23.7, 5.2), (-13.3, 17.6), (-24.0, 17.9), (-18.4, 11.5),
        (42.9, 6.3), (31.8, 6.4), (43.1, 18.9), (32.2, 19.2), (37.5, 12.7)]
CORES = [(1.6, 8.6, -10.4, -5.2, "01"), (20.4, 27.0, -10.8, -5.4, "02"), (-20.0, -14.6, -9.6, -4.8, "03")]
WALLS = [(26.4, 41.2, -16.6, -15.9), (43.6, 44.3, -16.8, -7.2), (-21.4, -10.0, 18.4, 19.0), (30.3, 31.0, 2.4, 12.8)]


def under(Y):
    M = Y.M
    k, bone, night = M["ink"], M["w_bone"], M["w_night"]
    for n, (x, z) in enumerate(LEGS):
        top = 4.95 if 0 < x < 18.5 and z > 10 else 5.05 if 2.6 < x < 22.4 and z < BACK else 5.35
        V.prism(Y.gear, x - 0.6, x + 0.6, Y0 - 0.1, top, z - 0.6, z + 0.6, M["w_dark"], 0.2, 0.04)
        V.prism(Y.skin, x - 0.7, x + 0.7, 1.2, 3.1, z - 0.7, z + 0.7, bone, 0.22, 0.06)
        V.prism(Y.gear, x - 0.9, x + 0.9, Y0 - 0.1, 0.8, z - 0.9, z + 0.9, night, 0.25, 0.06)
        Y.block(E, x - 0.7, x + 0.7, Y0 - 0.1, top, z - 0.7, z + 0.7)
        for side, at, c in (("N", z - 0.7, -x), ("S", z + 0.7, x), ("E", x + 0.7, -z), ("W", x - 0.7, z)):
            P = E.plane(Y.plate, side, at)
            P.stripes(c - 0.45, 1.35, c + 0.45, 1.75, k, 0.17, 0.36, 1.0, 0.014)
            if side in "NS":
                P.code(f"{n + 1:02d}", c - 0.4, 2.1, 0.6, k, 0.014)
    for x0, x1, z0, z1, num in CORES:                           # crimson service cores, lit from the edges
        top = 5.32 if x1 < 0 else 5.04
        V.prism(Y.skin, x0, x1, Y0 - 0.1, top, z0, z1, M["redlit"], 0.3, 0.06)
        for a, c in ((x0 - 0.1, 2.6), (22.4, x1 + 0.1)):         # packing up to the solid parts of the building
            if top < 5.3 and x0 < c and a < x1:
                E.box(Y.skin, a, c, 5.0, 5.31, z0 - 0.1, z1 + 0.1, M["w_night"])
        V.prism(Y.gear, x0 - 0.12, x1 + 0.12, Y0 - 0.1, 0.85, z0 - 0.12, z1 + 0.12, night, 0.35, 0.05)
        Y.block(E, x0, x1, Y0 - 0.1, top - 0.04, z0, z1)
        for side, at, a, b in (("N", z0, -x1, -x0), ("S", z1, x0, x1), ("E", x1, -z1, -z0), ("W", x0, z0, z1)):
            P = E.plane(Y.plate, side, at)
            c = (a + b) / 2
            P.code(num, a + 0.5, 2.6, 1.9, M["w_wine"], 0.014)
            plate(Y.gear, P, b - 2.1, 0.95, b - 0.5, 3.4, M["w_wine"], 0.06, 0.12)
            P.rect(b - 0.75, 1.9, b - 0.65, 2.4, M["w_bone"], 0.07)
            P.stripes(a + 0.4, 1.05, b - 2.4, 1.5, night, 0.3, 0.65, 1.0, 0.014)
    for x0, x1, z0, z1 in WALLS:                                # the old bearing walls, now bulkheads
        V.prism(Y.skin, x0, x1, Y0 - 0.1, 5.2, z0, z1, M["w_dark"], 0.12, 0.04)
        Y.block(E, x0, x1, Y0 - 0.1, 5.2, z0, z1)
        long_x = x1 - x0 > z1 - z0
        for side, at in (("N", z0), ("S", z1)) if long_x else (("E", x1), ("W", x0)):
            a, b = sorted((LW.SIGN[side] * (x0 if long_x else z0), LW.SIGN[side] * (x1 if long_x else z1)))
            P = E.plane(Y.plate, side, at)
            n = max(2, int((b - a) / 3.6))
            for i in range(n):
                s0, s1 = a + (b - a) * i / n + 0.15, a + (b - a) * (i + 1) / n - 0.15
                key = ("w_bone", "w_red", "w_grey")[(i + len(side + str(x0))) % 3]
                plate(Y.skin, P, s0, 0.9, s1, 4.7, M[key], 0.1, 0.15)
                P.stripes(s0 + 0.3, 1.15, s1 - 0.3, 1.7, k, 0.3, 0.65, 1.0, 0.114)
                P.code(f"{i + 1}", s0 + 0.35, 3.0, 1.1, k if key != "w_red" else M["w_wine"], 0.114)
    # trunks under the slab
    for z, y, r, key in ((-12.0, 4.55, 0.3, "w_pipe"), (-11.3, 4.6, 0.22, "w_dark"), (-3.9, 4.55, 0.3, "w_pipe"), (-4.6, 4.62, 0.2, "w_red")):
        tube(Y.pipe, [E(-24.5, y, z), E(10, y, z), E(43.2, y, z)], r, M[key], 10)
        for x in np.arange(-23, 43, 6.4):
            E.box(Y.gear, x - 0.1, x + 0.1, y - r - 0.06, 5.3, z - r - 0.06, z + r + 0.06, k)
    # barriers with hatched tops, canisters, pump sets
    for x, z, along, L in ((-7.6, 6.2, "x", 3.6), (-3.6, 12.6, "z", 3.2), (23.6, 5.4, "x", 3.6), (26.0, 13.8, "z", 3.2), (9.2, 11.6, "x", 3.4), (4.8, 3.4, "x", 2.8), (13.4, 3.4, "x", 2.8),
                           (-8.6, -8.4, "z", 3.2), (13.8, -8.4, "z", 3.2), (32.6, -8.0, "z", 3.2), (37.4, 6.0, "x", 3.0), (-18.6, 5.8, "x", 3.0)):
        a, b = (L / 2, 0.42) if along == "x" else (0.42, L / 2)
        V.prism(Y.stock, x - a, x + a, Y0 - 0.05, 1.62, z - b, z + b, M["w_grey"], 0.1, 0.06)
        Y.block(E, x - a, x + a, Y0 - 0.05, 1.62, z - b, z + b, Y.cover)
        for side, at, c, w in ((("N", z - b, -x, a), ("S", z + b, x, a)) if along == "x" else (("E", x + a, -z, b), ("W", x - a, z, b))):
            P = E.plane(Y.stock, side, at)
            P.rect(c - w + 0.12, 1.2, c + w - 0.12, 1.52, k, 0.012)
            P.stripes(c - w + 0.16, 1.24, c + w - 0.16, 1.48, bone, 0.09, 0.2, 1.0, 0.02)
            P.code("C7", c - w + 0.25, 0.68, 0.36, k, 0.012)
    for x, z, key in ((-9.0, 2.6, "w_acid"), (-10.3, 2.6, "w_bone"), (25.6, 3.0, "w_bone"), (24.2, 3.0, "w_acid"), (30.4, -12.6, "w_bone"), (-10.6, -12.8, "w_acid")):
        a = E(x, Y0, z)
        lathe(Y.stock, a, a + UP, [(0, 0.55, M["black"]), (0.14, 0.55, M["black"]), (0.16, 0.6, None), (1.35, 0.6, None), (1.55, 0.45, None), (1.6, 0.25, M["black"]), (1.72, 0.25, M["black"]), (1.72, 0.01, None)], M[key], 18)
        Y.block(E, x - 0.52, x + 0.52, Y0, 2.15, z - 0.52, z + 0.52, Y.cover)
    big_pipe(Y, [(-1.0, 8.3, 8.4), (-3.4, 8.3, 8.4), (-7.6, 1.7, 13.2), (-7.6, 1.7, 14.4)], 1.05, 1.6)
    V.prism(Y.gear, -9.6, -5.6, Y0 - 0.05, 3.1, 14.2, 16.2, M["w_dark"], 0.3, 0.12)
    Y.block(E, -9.6, -5.6, Y0 - 0.05, 3.1, 14.2, 16.2)
    P = E.plane(Y.plate, "S", 16.2)
    P.stripes(-9.2, 2.2, -6.0, 2.7, bone, 0.2, 0.44, 1.0, 0.014)
    P.rect(-9.2, 1.2, -8.5, 1.8, M["w_acid"], 0.014)
    P.code("C7", -7.6, 1.1, 0.8, bone, 0.014)
    # ground paint
    P = E.floor(Y.floor, Y0 + 0.022)
    for x0, x1, z in ((-24, 43, -16.0), (-11, 30, 20.4)):
        P.stripes(x0, -z - 0.25, x1, -z + 0.25, bone, 0.5, 1.1, 1.0, 0.0)
    TD.Plane(Y.floor, E(0, Y0 + 0.022, 0), -E.x, E.z).code("07", -15.2, -18.6, 3.0, bone, 0.0)      # read on the way in
    P.code("C7", -8.6, -4.4, 2.2, bone, 0.0)


# ------------------------------------------------------------------ what gives way
def legacy_drop(colliders):
    """-> (ids, boxes[N,2,3]): faces of the old block that the legacy runtime still draws (the key match missed them)."""
    out = [([3.0, 4.7, -18.5], [23.5, 24.6, 6.6])]                                     # west wing
    for x0, x1, z0, z1 in ((-28, 47.5, -20.5, -10), (-28, 47.5, -12, -0.6), (-2, 20, -1, 10), (-2, 20, 8, 20.3)):
        for x in np.arange(x0, x1 - 5, 3.0):                                         # overlapping boxes along the slant
            p = np.array([E(a, 0, c) for a in (x, min(x + 9.0, x1)) for c in (z0, z1)])
            out.append(([p[:, 0].min(), 4.7, p[:, 2].min()], [p[:, 0].max(), 26.0, p[:, 2].max()]))
    for z in np.arange(-17.0, -1.5, 1.5):                                            # frames of the old long window, east face
        p = np.array([E(x, 0, c) for x in (45.5, 49.3) for c in (z, z + 2.0)])
        out.append(([p[:, 0].min(), 5.2, p[:, 2].min()], [p[:, 0].max(), 26.0, p[:, 2].max()]))
    return {"F05_中央雨棚玻璃", "F05_西侧雨棚玻璃", "F05_东侧雨棚玻璃", "F05_中央雨棚前缘", "F05_西侧雨棚前缘", "F05_东侧雨棚前缘"}, np.array(out)


def shelters():
    """Rain covers, one for each stretch of roof, from the ground up (the undercroft is dry too). The shader holds 64."""
    out = []
    for i, (x0, x1, z0, z1, top) in enumerate(((-25.0, -5.8, FRONT, 0.0, 15.4), (-5.8, 19.0, FRONT, 0.0, 22.0), (19.0, 43.6, FRONT, 0.0, 22.0),
                                               (HX0, HX1, 0.0, HZ1, HY1 - 0.1), (31.0, 43.8, 0.0, 20.0, 16.4))):
        p = np.array([E(x, 0, z) for x in (x0, x1) for z in (z0, z1)])
        lo, hi = p.min(0), p.max(0)
        out.append({"id": f"CW_屋面_{i}", "min": [round(float(lo[0]), 3), 0.1, round(float(lo[2]), 3)],
                    "max": [round(float(hi[0]), 3), top, round(float(hi[2]), 3)], "authoredLight": True})
    return out


def clear(report):
    gone = []
    old = {o.name: o for c in bpy.data.collections if c.name.startswith(OLD) for o in c.objects}       # (o.users_collection is slow)
    for o in old.values():
        if o.type not in ("MESH", "CURVE") or KEEP.search(o.name):
            continue
        lo, hi = world_bounds_game(o)
        c = E.local(np.array([(lo[i] + hi[i]) / 2 for i in range(3)]))
        if (-29 < c[0] < (53 if "B07" in o.name or "三教" in o.name else 46.5) and -22 < c[2] < 20.6 and hi[1] > 0.62 and hi[0] - lo[0] < 80) or o.name.startswith("MASS_连廊_开放_F08_B08b"):
            o.hide_render = o.hide_viewport = True
            gone.append(o.name)
    report["hidden"] = len(gone)
    dead_total = 0
    for o in [o for o in bpy.data.objects if o.type == "MESH" and (o.name.startswith("RCP_E1") and o.name.endswith("贴花") or o.name in ("TD_墙面图形贴花", "TD_警示贴花"))]:
        M = world_matrix(o)
        bm = bmesh.new()
        bm.from_mesh(o.data)
        dead = []
        for f in bm.faces:
            q = E.local(TD._game(M, f.calc_center_median()))
            if q[1] > 0.6 and -27.5 < q[0] < 45.2 and -18.5 < q[2] < 20.6 and not (q[1] > 8 and q[1] < 11.6 and q[0] > 43):
                dead.append(f)
        if dead:
            dead_total += len(dead)
            bmesh.ops.delete(bm, geom=dead, context="FACES")
            bm.to_mesh(o.data)
        bm.free()
    report["decalsRemoved"] = dead_total
    return gone


def recolour(Y):
    """What stays of the old building (the east wing's body with the walk through it, its frames and stair)."""
    M = Y.M
    swap = (("酸性绿", "w_night"), ("石墨", "w_dark"), ("中灰", "w_dark"), ("浅灰", "w_dark"), ("钴蓝", "w_wine"), ("品红", "w_red"), ("信号橙", "w_red"), ("珊瑚红", "w_red"),
            ("青灰暗色窗面", "w_wine"), ("白色面板", "w_bone"))
    for o in bpy.data.objects:
        if o.type != "MESH" or o.hide_render or not re.search(r"^V33_B07c_酸性绿贴平主体$|^V38_B07接口|步梯_B07接口|^V40_B07c_", o.name):
            continue
        for s in o.material_slots:
            for word, key in (("钴蓝", "w_dark"), *swap) if o.name.startswith("V33_") else swap:
                if s.material and word in s.material.name:
                    if o.data.users > 1:
                        o.data = o.data.copy()
                    s.link = "OBJECT"
                    s.material = M[key]
                    break


def assemble(Y, report):
    WW.assemble(Y, report, PRE)
    for mesh, name in ((Y.glass, "烟色窗带"), (Y.inside, "室内可见部分")):
        o = mesh.build(f"{PRE}_{name}", Y.c)
        if o is not None:
            o["lockdown_physics"] = "none"
            o["lockdown_recipe"] = "hero"
            n = sum(len(f.vertices) - 2 for f in o.data.polygons)
            report["objects"][o.name] = n
            report["triangles"] += n


def run():
    scene = bpy.context.scene
    TD.GLYPHS["1"] = WW.ONE
    report = {}
    coll = bpy.data.collections.get(COLL)
    if coll is None:
        coll = bpy.data.collections.new(COLL)
        scene.collection.children.link(coll)
    for o in list(coll.objects):
        me = o.data
        bpy.data.objects.remove(o)
        if me and me.users == 0:
            bpy.data.meshes.remove(me)
    bpy.context.view_layer.update()
    clear(report)
    bpy.context.view_layer.update()
    Y = WW.Works(coll)
    Y.glass, Y.inside = W.Mesh(), W.Mesh()
    paints(Y.M)
    recolour(Y)
    for part in (hall, north, west, east, under):
        part(Y)
    assemble(Y, report)
    extra = json.loads(scene.get("lockdown_runtime_extra", "{}"))
    extra["shelters"] = [s for s in extra.get("shelters", []) if not s["id"].startswith("CW_")] + shelters()
    scene["lockdown_runtime_extra"] = json.dumps(extra, ensure_ascii=False)
    log("ctrl works:", json.dumps(report, ensure_ascii=False))
    return report


if __name__ == "__main__":
    args = script_args()
    out = args[args.index("--out") + 1] if "--out" in args else None
    run()
    log("saved", save_styled(out))
