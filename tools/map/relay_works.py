"""E2 relay works, second build: the signal tower as a derrick that stands across the whole yard, north to south.

    Blender -b lockdown-marathon.blend --python tools/map/relay_works.py [-- --out x.blend]

Twin clad masts with a lit gap to walk through, a charcoal collar, four box struts (two to the north court, two to
the roof of B08), a boom with its machine house over the north court and the counterweights over B08. The deck
keeps its place, size and height (9.21) with every way onto it; it gains a head platform between the north struts.
Runs after tower_district.py and link_works.py and can be repeated: it owns collection 97_RELAY, hides the first
tower (HERO_E2_中继塔 and its roof struts) and takes tower_district's dressing of it away.
Tower frame: x north, z east, metres from the axis."""
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import OFFSET_X, OFFSET_Y, save_styled, script_args, world_matrix  # noqa: E402
import recipe as RCP  # noqa: E402
import style_kit as K  # noqa: E402
import tower_district as TD  # noqa: E402
import west_kit as W  # noqa: E402
import west_works as WW  # noqa: E402
from west_kit import TILE, UP, Y0, Frame, Path, bend, sag, tube  # noqa: E402

COLL = "97_RELAY_中继塔"
PRE = "RW"
F = Frame((53.53, 35.39), (TD.NORTH[0], TD.NORTH[2]))
HIDE = ("HERO_E2_中继塔", "HERO_E2_斜撑桁架", "HERO_E2_斜撑_屋面底座")
DROP = ("TD_塔身饰面贴花", "TD_塔台护栏", "TD_塔台护栏·物理源")
DX0, DX1, DZ0, DZ1, TOP = TD.DECK
HEAD = (25.0, 33.0, 1.8, 10.2)              # the head platform: x0 x1 z0 z1
MX, MZ = (2.4, 8.0), 3.5                    # a mast: |x| from..to, half depth
G = TD.GLYPHS
G.setdefault("R", [(0, 0, 1.3, 6), (1.6, 4.7, 4, 6), (2.7, 3.65, 4, 4.7), (1.6, 2.35, 4, 3.65), (2.5, 0, 3.8, 2.05)])
G.setdefault("L", [(0, 0, 1.3, 6), (1.6, 0, 4, 1.3)])
G.setdefault("H", [(0, 0, 1.3, 6), (2.7, 0, 4, 6), (1.55, 2.35, 2.45, 3.65)])


def log(*a):
    print("[relay]", *a, flush=True)


# ------------------------------------------------------------------ paint
def _panels(n=1024):
    """Skin of the machine, 8 m a repeat: unequal plates with their joints, fasteners, small inlays, a little
    difference from plate to plate and thin run-off. Close to white, the paints tint it."""
    rng = np.random.default_rng(97)
    v = np.ones((n, n))
    y, x = np.mgrid[0:n, 0:n]
    streak = W._noise(rng, n, n, 3, 120, 3)
    fade = W._noise(rng, n, n, 6, 14, 3)
    todo, done = [(0, 0, n, n)], []
    while todo:                                                 # split until plates are 0.7 to 2.6 m
        a, b, c, d = todo.pop()
        w, h = c - a, d - b
        if max(w, h) < 200 or (max(w, h) < 340 and rng.random() < 0.45):
            done.append((a, b, c, d))
            continue
        k = int(round((0.34 + 0.32 * rng.random()) * max(w, h) / 32)) * 32
        todo += [(a, b, a + k, d), (a + k, b, c, d)] if w >= h else [(a, b, c, b + k), (a, b + k, c, d)]
    for a, b, c, d in done:
        q = v[b:d, a:c]
        q *= 0.90 + 0.10 * rng.random()
        q[:3], q[:, :3] = 0.48, 0.48                            # joint, with a lit edge beside it
        q[3:6, 3:], q[3:, 3:6] = 1.0, 1.0
        w, h = c - a, d - b
        for px in ((14, 14), (w - 12, 14), (14, h - 12), (w - 12, h - 12)):
            m = np.hypot(x[b:d, a:c] - a - px[0], y[b:d, a:c] - b - px[1])
            q[m < 3.4] = 0.6
            q[m < 1.6] = 0.95
        kind = rng.random()
        if min(w, h) < 90:
            continue
        if kind < 0.26:                                         # inlaid hatch
            i, j = int(w * 0.2), int(h * 0.24)
            q[j:h - j, i:w - i] *= 0.93
            for e in (j, h - j - 2):
                q[e:e + 2, i:w - i] = 0.62
            for e in (i, w - i - 2):
                q[j:h - j, e:e + 2] = 0.62
        elif kind < 0.42:                                       # row of slots
            for t in range(int(w * 0.18), int(w * 0.6), 16):
                q[h // 2 - 16:h // 2 + 16, t:t + 6] = 0.5
        elif kind < 0.56:                                       # field of fasteners
            for t in range(24, w - 20, 34):
                q[h - 30:h - 25, t:t + 5] = 0.55
    v -= 0.13 * np.clip((streak - 0.52) * 2.8, 0, 1) * np.clip((fade - 0.4) * 2.2, 0, 1)
    v = np.round(np.clip(v, 0.3, 1.0) * 40) / 40
    warm = (1.0 - v)[..., None] * np.array([0.0, 0.02, 0.05])
    return np.concatenate([np.clip(v[..., None] - warm, 0, 1), np.ones((n, n, 1))], 2)[::-1]


def paints(M):
    """The kit's paints under the machine's own skin: same keys, so every builder uses them."""
    image = K._image("RW_panels", _panels())
    for key, hexc, rough, metal in (("green", "#1c9c49", 0.36, 0.10), ("acid", "#c8de16", 0.42, 0.08), ("bone", "#e2e4e1", 0.46, 0.08),
                                    ("dark", "#30363e", 0.42, 0.22), ("blue", "#2450cc", 0.34, 0.08)):
        m = RCP._material(f"RW_{key}", hexc, metal, rough, image, kind="hero")
        m["lockdown_tint"] = [float(min(1.0, v * 1.10)) for v in RCP._lin(hexc)]
        M["w_" + key] = m


# ------------------------------------------------------------------ rounded solids on any axis
class Ax:
    """Right-handed local axes: section in (x, z), length along a. For upright pieces a is height."""

    def __init__(self, o, x, a, z):
        self.o, self.x, self.a, self.z = (np.asarray(v, float) for v in (o, x, a, z))

    def __call__(self, x, a, z):
        return self.o + self.x * x + self.a * a + self.z * z

    def prism(self, mesh, x0, x1, a0, a1, z0, z1, mat, r=0.5, b=0.1, caps=(True, True), cuts=(), gap=0.09, deep=0.3, step=22.5, ends=None):
        """Rounded box: section corners of radius r, end edges rounded by b. `cuts` = seams across the wall, as
        (side, position) with side S E N W; each leaves an open joint `gap` wide."""
        r = min(r, (x1 - x0) / 2 - 1e-3, (z1 - z0) / 2 - 1e-3)
        m = (x0 + x1) / 2
        path = Path([(m, z1), (x1, z1), (x1, z0), (x0, z0), (x0, z1), (m, z1)], [0, r, r, r, r, 0], step)
        q = np.radians([-90, -45, 0])
        prof = [(-b + b * math.cos(t), a0 + b + b * math.sin(t)) for t in q] + [(-b + b * math.cos(t), a1 - b - b * math.sin(t)) for t in q[::-1]]
        if not caps[0]:
            prof = [(-deep, prof[0][1])] + prof
        if not caps[1]:
            prof = prof + [(-deep, prof[-1][1])]
        pieces = [path]
        if cuts:
            at = sorted(self._s(path, side, v, x0, x1, z0, z1) for side, v in cuts)
            pieces = [path.cut(a + gap / 2, c - gap / 2) for a, c in zip(at, at[1:])]
            if at[0] > gap:
                pieces.append(path.cut(0, at[0] - gap / 2))
            if at[-1] < path.len - gap:
                pieces.append(path.cut(at[-1] + gap / 2, path.len))
        for p in pieces:
            R = [[self(c[0] + n[0] * d, v, c[1] + n[1] * d) for c, n in zip(p.p, p.n)] for d, v in prof]
            for j in range(len(prof) - 1):
                v0, v1 = prof[j][1], prof[j + 1][1]
                for i in range(len(p.p) - 1):
                    quad = [R[j][i], R[j][i + 1], R[j + 1][i + 1], R[j + 1][i]]
                    uv = [(p.s[i] / TILE, v0 / TILE), (p.s[i + 1] / TILE, v0 / TILE), (p.s[i + 1] / TILE, v1 / TILE), (p.s[i] / TILE, v1 / TILE)]
                    keep = [k for k in range(4) if np.linalg.norm(quad[k] - quad[k - 1]) > 1e-4]
                    if len(keep) > 2:
                        mesh.face([quad[k] for k in keep], mat, [uv[k] for k in keep], exact=True)
            if cuts:                                            # the sides of the open joints
                for k in (0, -1):
                    c, n = p.p[k], p.n[k]
                    e = [self(c[0] + n[0] * d, v, c[1] + n[1] * d) for d, v in prof]
                    e += [self(c[0] - n[0] * deep, v, c[1] - n[1] * deep) for v in (prof[-1][1], prof[0][1])]
                    mesh.face(e if k == 0 else e[::-1], mat)
        top = ends or mat
        if caps[1]:
            mesh.face([self(c[0], a1, c[1]) for c in path.ring(-b)[:-1]], top)
        if caps[0]:
            mesh.face([self(c[0], a0, c[1]) for c in path.ring(-b)[:-1]][::-1], top)

    @staticmethod
    def _s(path, side, v, x0, x1, z0, z1):
        """Arc length where the outline passes a position on one side."""
        t = {"S": (v, z1), "N": (v, z0), "E": (x1, v), "W": (x0, v)}[side]
        d = np.linalg.norm(path.p - np.array(t), axis=1)
        best = None
        for i in range(len(path.p) - 1):
            a, b = path.p[i], path.p[i + 1]
            L = b - a
            k = np.clip((np.array(t) - a) @ L / max(1e-9, L @ L), 0, 1)
            e = np.linalg.norm(a + L * k - t)
            if best is None or e < best[0] - 1e-9:
                best = (e, path.s[i] + (path.s[i + 1] - path.s[i]) * k)
        return best[1] if d is not None else 0.0

    def box(self, mesh, x0, x1, a0, a1, z0, z1, mat):
        c = {(i, j, k): self((x0, x1)[i], (a0, a1)[j], (z0, z1)[k]) for i in (0, 1) for j in (0, 1) for k in (0, 1)}
        for q in ([(0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)], [(1, 0, 1), (1, 0, 0), (1, 1, 0), (1, 1, 1)], [(1, 0, 0), (0, 0, 0), (0, 1, 0), (1, 1, 0)],
                  [(0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)], [(0, 1, 1), (1, 1, 1), (1, 1, 0), (0, 1, 0)], [(0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)]):
            mesh.face([c[k] for k in q], mat)

    def plane(self, mesh, side, at):
        """Drawing plane of a side; its v is the length axis, s runs left to right for the viewer:
        S: s = x, N: s = -x, E: s = -z, W: s = z."""
        r, o = {"S": (self.x, self(0, 0, at)), "N": (-self.x, self(0, 0, at)), "E": (-self.z, self(at, 0, 0)), "W": (self.z, self(at, 0, 0))}[side]
        return TD.Plane(mesh, o, r, self.a)


def on(P, out=0.0):
    """Axes for pieces standing on a drawing plane: x along s, length along the normal, z = -v."""
    return Ax(P.o + P.n * out, P.r, P.n, np.cross(P.r, P.n))


def plate(mesh, P, s0, v0, s1, v1, mat, depth=0.07, r=0.18, out=0.0, b=0.035):
    on(P, out).prism(mesh, s0, s1, -0.02, depth, -v1, -v0, mat, r, b, caps=(True, True), step=30)


V = Ax(F(0, 0, 0), F.x, UP, F.z)                                # upright pieces, a = height
H = Ax(F(0, 0, 0), -UP, F.x, F.z)                               # pieces lying north-south: x = -height, a = north
T = Ax(F(0, 0, 0), F.x, F.z, -UP)                               # pieces lying east-west: a = east, z = -height


def lying(mesh, x0, x1, y0, y1, z0, z1, mat, **k):
    H.prism(mesh, -y1, -y0, x0, x1, z0, z1, mat, **k)


def across(mesh, x0, x1, y0, y1, z0, z1, mat, **k):
    T.prism(mesh, x0, x1, z0, z1, -y1, -y0, mat, **k)


# ------------------------------------------------------------------ the works' own small print
def cross(P, s, v, r, mat, w=0.05, out=0.02):
    P.rect(s - r, v - w / 2, s + r, v + w / 2, mat, out)
    P.rect(s - w / 2, v + w / 2, s + w / 2, v + r, mat, out)
    P.rect(s - w / 2, v - r, s + w / 2, v - w / 2, mat, out)


def target(P, s, v, r, mat, out=0.02, w=0.07):
    P.ring(s, v, r - w, r, mat, 0, 360, None, out, 20)
    cross(P, s, v, r * 0.55, mat, w, out)


def ticks(P, s, v0, v1, mat, pitch=0.5, w=0.28, out=0.02, major=4):
    """A levelling scale along the length axis."""
    n = int((v1 - v0) / pitch)
    for i in range(n + 1):
        v = v0 + i * pitch
        P.rect(s, v - 0.025, s + (w if i % major == 0 else w * 0.5), v + 0.025, mat, out)


def dots(P, s, v, nx, ny, pitch, r, mat, out=0.02):
    P.dots(s, v, nx, ny, pitch, r, r, mat, out)


def corners(P, s0, v0, s1, v1, mat, out=0.02, k=0.3):
    for a, i in ((s0, 1), (s1, -1)):
        for c, j in ((v0, 1), (v1, -1)):
            P.rect(min(a, a + i * k), min(c, c + j * 0.045), max(a, a + i * k), max(c, c + j * 0.045), mat, out)
            P.rect(min(a, a + i * 0.045), min(c + j * 0.045, c + j * k), max(a, a + i * 0.045), max(c + j * 0.045, c + j * k), mat, out)


def louvre(Y, P, s0, v0, s1, v1, body="w_dark", slat="w_grey", n=6):
    M = Y.M
    plate(Y.skin, P, s0, v0, s1, v1, M[body], 0.09, 0.16)
    h = (v1 - v0 - 0.3) / n
    for i in range(n):
        v = v0 + 0.15 + i * h
        P.rect(s0 + 0.2, v + h * 0.2, s1 - 0.2, v + h * 0.8, M[slat], 0.095)


# ------------------------------------------------------------------ masts
LEVELS = [(9.25, 13.4, "w_dark"), (13.4, 18.6, "w_green"), (18.6, 24.6, "w_green"), (24.6, 27.0, "w_acid"), (27.0, 33.4, "w_green"), (33.4, 40.6, "w_green"),
          (54.2, 57.6, "w_green"), (57.6, 60.0, "w_dark"), (69.0, 74.6, "w_green"), (74.6, 80.6, "w_green"), (80.6, 83.0, "w_acid"),
          (83.0, 88.6, "w_green"), (88.6, 94.6, "w_green")]
TIP = {1: 94.6, -1: 83.0}                                       # north mast, south mast


def masts(Y):
    M = Y.M
    k, white, acid = M["black"], M["white"], M["acid"]
    for sg in (1, -1):
        x0, x1 = sorted((sg * MX[0], sg * MX[1]))
        tip = TIP[sg]
        V.prism(Y.gear, x0 + 0.28, x1 - 0.28, 2.6, tip - 0.3, -MZ + 0.28, MZ - 0.28, M["w_night"], 0.45, 0.02)
        Y.block(F, x0, x1, 2.6, tip, -MZ, MZ)
        for n, (y0, y1, paint) in enumerate(LEVELS):
            if y1 > tip + 0.01:
                continue
            xm = (x0 + x1) / 2 + (0.9 if n % 2 else -0.9) * sg
            V.prism(Y.skin, x0, x1, y0 + 0.05, y1 - 0.05, -MZ, MZ, M[paint], 0.75, 0.13, caps=(False, False),
                    cuts=(("S", xm), ("N", xm), ("E", 0.0), ("W", 0.0)))
            if y1 - y0 < 3:
                continue
            for side, at in (("N", -MZ), ("S", MZ)):            # the broad faces, west and east
                P = V.plane(Y.plate, side, at)
                d = -1 if side == "N" else 1
                c, a = xm * d, (x0 + x1) / 2 * d
                ink = k if paint != "w_dark" else white
                for s in (c - 0.35, c + 0.35):
                    dots(P, s - 0.03, y0 + 0.6, 1, 5, 0.34, 0.045, ink)
                cross(P, a - 2.0, y1 - 0.7, 0.16, ink)
                cross(P, a + 2.0, y0 + 0.7, 0.16, ink)
                ticks(P, a + 2.05 if (n + (sg > 0)) % 2 else a - 2.3, y0 + 1.2, y1 - 1.4, acid if paint == "w_green" else white, 0.4, 0.26)
                if n % 3 == 1:
                    louvre(Y, P, a - 1.5, y0 + 1.1, a + 0.1, y0 + 2.9)
                    target(P, a + 0.9, y1 - 1.5, 0.42, ink)
                elif n == 2:                                    # the number sits here
                    pass
                elif n % 3 == 2:
                    plate(Y.skin, P, a - 1.7, y1 - 2.8, a + 1.2, y1 - 1.0, M["w_dark"], 0.08)
                    corners(P, a - 1.5, y1 - 2.6, a + 1.0, y1 - 1.2, white, 0.085, 0.24)
                    P.rect(a - 1.2, y1 - 2.3, a + 0.2, y1 - 2.15, acid, 0.085)
                    P.rect(a - 1.2, y1 - 2.0, a - 0.4, y1 - 1.85, white, 0.085)
                else:
                    plate(Y.skin, P, a + 0.5, y0 + 1.4, a + 1.5, y0 + 2.0, M["w_orange"], 0.05, 0.08)
                    if n:
                        P.ring(a - 1.0, y0 + 2.2, 0.62, 0.72, ink, 90, 360, None, 0.02, 15)
        # numbers: one on each broad face, where the court and the deck read them
        for side, at in (("N", -MZ), ("S", MZ)):
            P, a = V.plane(Y.plate, side, at), (x0 + x1) / 2 * (-1 if side == "N" else 1)
            P.code("E2" if sg > 0 else "02", a - 2.25, 19.7, 3.0, white, 0.02)
            P.code("+1" if sg > 0 else "-1", a - 1.4, 34.2, 1.8, k, 0.02)
        P = V.plane(Y.plate, "E" if sg > 0 else "W", sg * MX[1])
        P.code("E2", -2.4, 28.4, 3.2, white, 0.02)
        for v in (14.6, 15.5, 16.4):
            P.chevron(-1.2, v, 1.0, 0.8, k, 0.42, 0.02)
            P.chevron(0.2, v, 1.0, 0.8, k, 0.42, 0.02)
        P.stripes(-2.6, 34.4, 2.6, 35.6, k, 0.4, 0.8, 1.0, 0.02)
        # at eye level on the deck: plates, a vent and a lit line on the end face; a sign on the broad ones
        P = V.plane(Y.plate, "E" if sg > 0 else "W", sg * MX[1])
        plate(Y.skin, P, -2.6, 9.9, -0.3, 12.7, M["w_acid"], 0.07, 0.2)
        P.code("02" if sg < 0 else "01", -2.25, 11.2, 1.05, k, 0.085)
        P.stripes(-2.3, 10.2, -0.6, 10.8, k, 0.22, 0.44, 1.0, 0.085)
        louvre(Y, P, 0.4, 10.4, 2.4, 12.6)
        for side, at in (("N", -MZ), ("S", MZ)):
            P, a = V.plane(Y.plate, side, at), (x0 + x1) / 2 * (-1 if side == "N" else 1)
            P.stripes(a - 2.0, 9.6, a + 2.0, 10.0, acid, 0.22, 0.44, 1.0, 0.02)
            P.code("E2" if sg > 0 else "02", a - 1.9, 11.4, 1.0, white, 0.02)
            F.box(Y.light, x0 + 0.8, x1 - 0.8, 13.02, 13.1, *sorted((at, at + math.copysign(0.03, at))), M["glow"])
        # dark joint rings that stand proud of the cladding
        for y in (13.4, 27.0, 33.4, 57.6, 74.6, 83.0, 88.6):
            if y < tip - 1:
                V.prism(Y.gear, x0 - 0.14, x1 + 0.14, y - 0.2, y + 0.2, -MZ - 0.14, MZ + 0.14, M["w_dark"], 0.8, 0.06)
    gap(Y)


def gap(Y):
    """Between the masts: cross beams, the riser bundle, ladder and light."""
    M, k = Y.M, Y.M["black"]
    w = MX[0]
    for n, y in enumerate((13.4, 18.6, 24.6, 33.4, 40.0, 57.6, 74.6, 80.6)):
        for z in (-2.7, 2.7):
            lying(Y.gear, -w - 0.1, w + 0.1, y - 0.45, y + 0.45, z - 0.35, z + 0.35, M["w_dark"], r=0.16, b=0.02)
        if y < 41 and n:
            low = (13.4, 18.6, 24.6, 33.4, 40.0)[n - 1]
            for z in (-2.7, 2.7):
                for a, b in (((-w, low + 0.5), (w, y - 0.5)), ((w, low + 0.5), (-w, y - 0.5))):
                    tube(Y.gear, [F(a[0], a[1], z), F(b[0], b[1], z)], 0.11, M["w_dark"], 6)
    for i, (x, z, r, key) in enumerate(((-1.35, 0.2, 0.3, "w_dark"), (-0.6, -0.5, 0.24, "acid"), (0.0, 0.3, 0.32, "w_green"), (0.75, -0.4, 0.26, "w_dark"), (1.4, 0.35, 0.22, "w_blue"),
                                        (-0.65, 0.75, 0.16, "acid"), (0.7, 0.8, 0.16, "w_orange"))):
        tube(Y.pipe, [F(x, y, z) for y in (13.4, 24, 41.5)], r, M[key], 8)
        tube(Y.pipe, [F(x, y, z) for y in (54, 60.4)], r, M[key], 8)
        tube(Y.pipe, bend([F(x, 68.8, z), F(x, 81.0 - i * 0.4, z), F(2.7, 82.4 - i * 0.4, z)], 1.0), r, M[key], 8)
    for y in (16.0, 21.6, 29.0, 37.0, 71.8, 77.6):
        F.box(Y.gear, -w, w, y - 0.12, y + 0.12, -0.85, 1.05, k)
    for z in (-3.0, 3.0):                                       # light up both edges of the gap
        for x in (-w + 0.12, w - 0.12):
            F.box(Y.light, x - 0.06, x + 0.06, 13.9, 40.0, z - 0.07, z + 0.07, M["glow"])
    # ceiling of the passage on the deck
    F.box(Y.gear, -w, w, 12.7, 13.0, -MZ + 0.2, MZ - 0.2, k)
    F.box(Y.light, -w + 0.4, w - 0.4, 12.62, 12.7, -0.25, 0.25, M["lamp"])
    Y.block(F, -w, w, 12.7, 41.0, -3.05, 3.05)


def footing(Y):
    """Under the deck: two charcoal footings with a gate between them."""
    M, k, white, acid = Y.M, Y.M["black"], Y.M["white"], Y.M["acid"]
    for sg in (1, -1):
        x0, x1 = sorted((sg * 1.95, sg * 9.2))
        V.prism(Y.skin, x0, x1, Y0 - 0.1, 2.9, -5.0, 5.0, M["w_dark"], 0.9, 0.22, cuts=(("S", (x0 + x1) / 2), ("N", (x0 + x1) / 2)), deep=0.4)
        V.prism(Y.gear, x0 + 0.35, x1 - 0.35, Y0, 2.8, -4.65, 4.65, M["w_night"], 0.6, 0.02)
        V.prism(Y.gear, x0 - 0.1, x1 + 0.1, Y0 - 0.1, 0.78, -5.1, 5.1, M["w_night"], 0.95, 0.06)
        Y.block(F, x0, x1, Y0 - 0.1, 2.9, -5.0, 5.0)
        a0, a1 = sorted((sg * MX[0], sg * MX[1]))
        V.prism(Y.skin, a0, a1, 2.95, 8.05, -MZ, MZ, M["w_green"], 0.75, 0.1, caps=(False, False), cuts=(("E", 0.0), ("W", 0.0)))
        for side, at in (("N", -5.0), ("S", 5.0)):
            P = V.plane(Y.plate, side, at)
            c = (x0 + x1) / 2 * (-1 if side == "N" else 1)
            plate(Y.skin, P, c - 3.1, 1.0, c - 0.25, 2.5, M["w_acid"], 0.06)
            P.code("E2" if sg > 0 else "02", c - 2.75, 1.2, 1.1, k, 0.075)
            P.stripes(c + 0.25, 1.05, c + 3.1, 1.5, acid, 0.3, 0.6, 1.0, 0.02)
            target(P, c + 0.7, 2.05, 0.3, white)
            ticks(P, c + 2.7, 1.7, 2.6, white, 0.15, 0.26)
            dots(P, c + 1.3, 1.8, 8, 3, 0.16, 0.035, white)
            Q = V.plane(Y.plate, side, -MZ if side == "N" else MZ)
            louvre(Y, Q, c * 0.93 - 1.7, 3.6, c * 0.93 + 0.2, 5.4)
            cross(Q, c * 0.93 + 1.4, 5.0, 0.16, k)
        P = V.plane(Y.plate, "E" if sg > 0 else "W", sg * 9.2)
        plate(Y.skin, P, -3.6, 1.0, 0.4, 2.5, M["w_bone"], 0.06)
        P.code("E2-R", -3.35, 1.25, 1.0, k, 0.075)
        P.stripes(0.8, 1.05, 3.8, 2.45, acid, 0.42, 0.84, 1.0, 0.02)
        # the gate's inner walls
        P = V.plane(Y.plate, "W" if sg > 0 else "E", sg * 1.95)
        P.stripes(-3.8, 0.95, 3.8, 1.25, acid, 0.3, 0.6, 1.0, 0.02)
        for z in (-2.6, 0, 2.6):
            F.box(Y.light, *sorted((sg * 1.95, sg * 1.9)), 2.2, 2.3, z - 0.9, z + 0.9, M["glow"])
    V.prism(Y.gear, -2.6, 2.6, 6.4, 8.0, -3.3, 3.3, M["w_dark"], 0.3, 0.05)
    F.box(Y.light, -1.4, 1.4, 6.34, 6.42, -2.4, 2.4, M["lamp"])
    F.box(Y.floor, -1.9, 1.9, Y0 + 0.012, Y0 + 0.02, -5.0, 5.0, M["w_night"], faces=("top",))
    P = F.floor(Y.floor, Y0 + 0.024)
    for z in (-4.6, 3.9):
        P.stripes(-1.8, -z - 0.7, 1.8, -z, acid, 0.35, 0.7, 1.0, 0.0)


# ------------------------------------------------------------------ deck
def deck(Y):
    M, k, white, acid = Y.M, Y.M["black"], Y.M["white"], Y.M["acid"]
    F.box(Y.deck, DX0, DX1, 8.0, TOP, DZ0, DZ1, M["w_night"], mats={"top": M["w_dark"], "bottom": M["w_night"]})
    Y.deck_box(F, DX0, DX1, DZ0, DZ1, TOP, 1.2)
    # floor: plates with open joints, a pale lane round the masts, bay marks
    P = F.floor(Y.floor, TOP + 0.006)
    x = DX0 + 0.5
    while x < DX1 - 1:
        for z in np.arange(DZ0 + 0.5, DZ1 - 1, 3.0):
            a = x + 0.04
            P.rect(a, -min(z + 2.96, DZ1 - 0.5), min(x + 2.96, DX1 - 0.5), -z - 0.04, M["w_perfdark"] if int(round(x + z)) % 3 else M["w_grey"], 0.0)
        x += 3.0
    for z in (-5.6, 6.0):
        P.rect(-14.5, -z - 0.07, 22.5, -z + 0.07, white, 0.006)
        for x in np.arange(-13, 22, 5.0):
            P.chevron(x, -z + 0.2, 0.7, 0.6, acid, 0.3, 0.006)
    P.code("E2", 9.0, -9.6, 1.9, white, 0.006)
    P.code("02", -8.5, 7.0, 1.9, white, 0.006)
    P.stripes(22.6, -9.9, 24.4, -2.1, acid, 0.35, 0.7, 1.0, 0.006)
    # fascia on the plane of the old one
    for side, at, a, b in (("N", DZ0, -DX1, -DX0), ("S", DZ1, DX0, DX1), ("E", DX1, -DZ1, -DZ0), ("W", DX0, DZ0, DZ1)):
        P = V.plane(Y.plate, side, at + (0.0 if side in "SE" else 0.0))
        n = int(round((b - a) / 3.0))
        w = (b - a) / n
        for i in range(n):
            key = ("w_bone", "w_dark", "w_green", "w_dark", "w_acid", "w_dark")[(i + ord(side)) % 6]
            s0, s1 = a + i * w + 0.05, a + (i + 1) * w - 0.05
            plate(Y.deck, P, s0, 8.12, s1, 9.12, M[key], 0.05, 0.12, b=0.03)
            ink = white if key in ("w_dark", "w_green") else k
            if i % 3 == 0:
                P.code(f"{i + 1:02d}", s0 + 0.25, 8.35, 0.52, ink, 0.06)
                P.rect(s0 + 1.35, 8.4, s1 - 0.3, 8.46, ink, 0.06)
            elif i % 3 == 1:
                P.stripes(s0 + 0.2, 8.3, s1 - 0.2, 8.62, ink, 0.2, 0.4, 1.0, 0.06)
            else:
                dots(P, s0 + 0.35, 8.4, 9, 3, 0.2, 0.045, ink, 0.06)
                cross(P, s1 - 0.4, 8.62, 0.16, ink, 0.045, 0.06)
    for x in np.arange(-15.0, 24.5, 4.0):                       # ribs under the slab
        F.box(Y.gear, x - 0.16, x + 0.16, 7.86, 8.0, DZ0 + 0.2, DZ1 - 0.2, M["w_dark"], faces=("px", "nx", "bottom", "pz", "nz"))
    for x, z in TD.PILLARS:
        V.prism(Y.gear, x - 0.7, x + 0.7, Y0, 7.9, z - 0.7, z + 0.7, M["w_dark"], 0.24, 0.04)
        V.prism(Y.skin, x - 0.78, x + 0.78, 1.0, 2.7, z - 0.78, z + 0.78, M["w_acid"], 0.28, 0.06)
        V.prism(Y.skin, x - 0.76, x + 0.76, 4.4, 6.1, z - 0.76, z + 0.76, M["w_green"], 0.28, 0.06)
        V.prism(Y.gear, x - 1.05, x + 1.05, Y0 - 0.1, 0.92, z - 1.05, z + 1.05, M["w_night"], 0.3, 0.08)
        V.prism(Y.gear, x - 1.2, x + 1.2, 7.1, 8.0, z - 1.2, z + 1.2, M["w_night"], 0.35, 0.1)
        Y.block(F, x - 0.7, x + 0.7, Y0, 8.0, z - 0.7, z + 0.7)
        Y.block(F, x - 1.05, x + 1.05, Y0 - 0.1, 0.92, z - 1.05, z + 1.05)
        for side, at in (("N", z - 0.78), ("S", z + 0.78)):
            P = V.plane(Y.plate, side, at)
            s = -x if side == "N" else x
            P.stripes(s - 0.5, 1.15, s + 0.5, 1.65, k, 0.2, 0.4, 1.0, 0.012)
            P.code(f"{TD.PILLARS.index((x, z)) + 1:02d}", s - 0.42, 1.85, 0.6, k, 0.012)
    # lime swags and black lines slung along both sides, clear of heads
    for z in (-9.4, 11.9):
        xs = [23.0, 14.0, 6.0, -6.0, -15.0]
        for i, (a, b) in enumerate(zip(xs, xs[1:])):
            for j, (key, r, drop) in enumerate((("acid", 0.1, 1.7), ("black", 0.12, 1.25), ("w_green", 0.08, 2.0), ("black", 0.07, 0.8))):
                tube(Y.cable, sag(F(a - 0.7, 7.5, z + 0.12 * j - 0.2), F(b + 0.7, 7.5, z + 0.12 * j - 0.2), drop * (0.8 if abs(a - b) < 9 else 1.0), 9), r, M[key], 6)


def rails(Y):
    x0, x1, z0, z1 = HEAD
    gaps = TD.deck_gaps(list(TD.OPENINGS))
    gaps["N"] = sorted(gaps["N"] + [(z0 + 0.3, z1 - 0.3)])
    e = 0.18
    for f, (at, a, b) in {"W": (lambda t: F(t, TOP, DZ0 + e), DX0 + e, DX1 - e), "E": (lambda t: F(t, TOP, DZ1 - e), DX0 + e, DX1 - e),
                          "S": (lambda t: F(DX0 + e, TOP, t), DZ0 + e, DZ1 - e), "N": (lambda t: F(DX1 - e, TOP, t), DZ0 + e, DZ1 - e)}.items():
        s = a
        for g0, g1 in gaps[f] + [(b, b)]:
            if g0 - s > 0.5:
                Y.railing([at(s), at(g0)], paint="acid", pitch=1.9)
            s = g1
    log("rail openings:", {f: [tuple(round(v, 2) for v in g) for g in gs] for f, gs in gaps.items()})


def head_platform(Y):
    """The step out between the north struts, under the machine house, with the string's head in the middle."""
    M, k, white, acid = Y.M, Y.M["black"], Y.M["white"], Y.M["acid"]
    x0, x1, z0, z1 = HEAD
    V.prism(Y.skin, x0 + 0.02, x1, 8.45, TOP - 0.012, z0, z1, M["w_dark"], 1.1, 0.12)
    V.prism(Y.gear, x0 + 0.02, x1 - 1.0, 8.0, 8.5, z0 + 0.8, z1 - 0.8, M["w_night"], 0.8, 0.1)
    Y.deck_box(F, x0 - 0.3, x1 - 0.32, z0, z1, TOP, 0.7)
    Y.deck_box(F, x1 - 0.4, x1, z0 + 0.8, z1 - 0.8, TOP, 0.7)
    P = F.floor(Y.floor, TOP)
    P.rect(x0 + 0.3, -z1 + 0.5, x1 - 1.1, -z0 - 0.5, M["w_perfdark"], 0.004)
    c, m = (x0 + x1) / 2 + 0.6, (z0 + z1) / 2
    P.ring(c, -m, 2.1, 2.3, acid, 0, 360, None, 0.012, 15)
    P.stripes(x0 + 0.05, -z1 + 0.4, x0 + 0.85, -z0 - 0.4, acid, 0.35, 0.7, 1.0, 0.012)
    r = 0.24
    g0, g1 = 4.62, 7.42                                         # the bridge to the control hall (ctrl_works.py) lands here
    Y.railing([F(x0 + 0.1, TOP, z0 + r), F(x1 - 1.1, TOP, z0 + r), F(x1 - r, TOP, z0 + 1.1), F(x1 - r, TOP, g0)], paint="acid")
    Y.railing([F(x1 - r, TOP, g1), F(x1 - r, TOP, z1 - 1.1), F(x1 - 1.1, TOP, z1 - r), F(x0 + 0.1, TOP, z1 - r)], paint="acid")
    # head of the string: cover to stand behind
    V.prism(Y.skin, c - 1.15, c + 1.15, TOP, TOP + 1.3, m - 1.15, m + 1.15, M["w_acid"], 0.45, 0.1)
    V.prism(Y.gear, c - 0.95, c + 0.95, TOP + 1.3, TOP + 1.75, m - 0.95, m + 0.95, M["w_night"], 0.5, 0.06)
    W.lathe(Y.gear, F(c, TOP + 1.7, m), F(c, TOP + 6, m), [(0, 0.8, None), (0.5, 0.8, None), (0.62, 0.55, None), (1.6, 0.55, None), (1.7, 0.75, None), (2.1, 0.75, None), (2.2, 0.0, None)], M["w_dark"], 16)
    Y.block(F, c - 1.15, c + 1.15, TOP, TOP + 1.75, m - 1.15, m + 1.15)
    Y.block(F, c - 0.6, c + 0.6, TOP + 1.7, TOP + 3.9, m - 0.6, m + 0.6)
    for side, at in (("N", m - 1.15), ("S", m + 1.15), ("E", c + 1.15), ("W", c - 1.15)):
        Q = V.plane(Y.plate, side, at)
        s = {"N": -c, "S": c, "E": -m, "W": m}[side]
        Q.stripes(s - 0.6, TOP + 0.2, s + 0.6, TOP + 0.6, k, 0.2, 0.4, 1.0, 0.012)
        Q.code("H2", s - 0.42, TOP + 0.72, 0.42, k, 0.012)
    lathe = [(0, 0.34, None)]
    for i in range(9):                                          # jointed pipe up to the machine house
        lathe += [(4.6 * i + 0.3, 0.34, None), (4.6 * i + 0.4, 0.5, None), (4.6 * i + 1.2, 0.5, None), (4.6 * i + 1.3, 0.34, None)]
    lathe.append((46.0, 0.34, None))
    W.lathe(Y.pipe, F(c, TOP + 3.8, m), F(c, TOP + 50, m), lathe, M["w_pipe"], 10)
    for x, z in ((x1 - 1.2, z0 + 0.6), (x1 - 1.2, z1 - 0.6)):   # hangers
        tube(Y.gear, [F(x, TOP, z), F(x + 1.6, 58.4, m + (z - m) * 0.8)], 0.07, k, 6)
        V.prism(Y.gear, x - 0.2, x + 0.2, TOP, TOP + 0.9, z - 0.2, z + 0.2, M["w_blue"], 0.1, 0.03)
    for z in np.linspace(z0 + 1.6, z1 - 1.6, 3):
        Y.downlight(F(x0 + 3.4, 8.0, z), F, 0.4)


# ------------------------------------------------------------------ cabins and cabinets on the deck, all inside the old outlines
def cabinet(Y, x0, x1, z0, z1, h, paint, num, y=TOP, r=0.3, base="w_night"):
    M = Y.M
    V.prism(Y.gear, x0 + 0.08, x1 - 0.08, y, y + 0.22, z0 + 0.08, z1 - 0.08, M[base], r, 0.02)
    split = y + h * 0.36
    V.prism(Y.skin, x0, x1, y + 0.2, split - 0.03, z0, z1, M["w_dark"], r, 0.07, caps=(False, False))
    V.prism(Y.skin, x0, x1, split + 0.03, y + h, z0, z1, M[paint], r, 0.12, caps=(False, True))
    V.prism(Y.gear, x0 + 0.2, x1 - 0.2, y + 0.2, y + h - 0.2, z0 + 0.2, z1 - 0.2, M["w_night"], r, 0.02)
    Y.block(F, x0, x1, y, y + h, z0, z1)
    ink = Y.M["white"] if paint in ("w_blue", "w_green", "w_dark") else Y.M["black"]
    for side, at in (("N", z0), ("S", z1), ("E", x1), ("W", x0)):
        P = V.plane(Y.plate, side, at)
        a, b = {"N": (-x1, -x0), "S": (x0, x1), "E": (-z1, -z0), "W": (z0, z1)}[side]
        w = b - a
        if w > 1.6:
            louvre(Y, P, b - min(1.6, w * 0.4) - 0.3, split + h * 0.12, b - 0.35, y + h - 0.35, n=4)
            P.code(num, a + 0.4, split + 0.35, min(0.8, h * 0.25), ink, 0.012)
            P.stripes(a + 0.35, y + 0.35, b - 0.35, y + 0.62, Y.M["acid"], 0.2, 0.4, 1.0, 0.012)
            cross(P, a + 0.5, y + h - 0.45, 0.12, ink, 0.04, 0.012)


def on_deck(Y):
    M = Y.M
    for x0, x1, key, num in ((10.6, 21.8, "w_green", "03"), (-15.0, -10.6, "w_green", "04")):     # the winch houses
        z0, z1 = -3.4, 3.8
        cabinet(Y, x0, x1, z0, z1, 3.8, key, num, r=0.7)
        V.prism(Y.skin, x0 + 0.7, x1 - 0.7, 13.0, 13.7, z0 + 0.7, z1 - 0.7, M["w_dark"], 0.5, 0.12)
        P = V.plane(Y.plate, "N", z0)
        Q = V.plane(Y.plate, "S", z1)
        for R, s0, s1 in ((P, -x1, -x0), (Q, x0, x1)):
            plate(Y.skin, R, s0 + 2.4, 10.9, s0 + (3.4 if s1 - s0 < 6 else 6.4), 12.4, M["pane"], 0.05, 0.2)
        F.box(Y.light, x0 + 0.9, x1 - 0.9, 12.93, 12.99, z0 - 0.03, z0, M["glow"])
        F.box(Y.light, x0 + 0.9, x1 - 0.9, 12.93, 12.99, z1, z1 + 0.03, M["glow"])
    for x, w in ((14.0, 1.0), (18.0, 1.0)):                                                      # drums on the north house
        W.lathe(Y.gear, F(x, 14.6, -2.2), F(x, 14.6, 2.6), [(0, 0.0, None), (0, 1.25, None), (0.25, 1.25, None), (0.25, 0.85, M["w_green"]), (4.5, 0.85, None), (4.5, 1.25, None), (4.75, 1.25, None), (4.75, 0, None)], M["w_dark"], 18)
        for z in (-2.5, 2.9):
            F.box(Y.gear, x - 0.5, x + 0.5, 13.6, 14.8, z - 0.18, z + 0.18, M["w_acid"])
        for z in (-0.8, 0.4, 1.4):
            tube(Y.cable, sag(F(x - 0.8, 14.9, z), F(8.6, 41.6 + z, z), 1.2, 8), 0.05, M["black"], 5)
    Y.block(F, 12.7, 19.3, 13.7, 15.8, -2.4, 2.8)
    cabinet(Y, 16.2, 21.8, -9.3, -5.2, 2.7, "w_bone", "05", r=0.45)
    cabinet(Y, 14.2, 19.8, 7.2, 11.3, 2.0, "w_blue", "06", r=0.45)
    cabinet(Y, -13.8, -9.2, 7.7, 11.3, 2.7, "w_blue", "07", r=0.45)
    cabinet(Y, 8.1, 11.9, 10.1, 12.1, 1.6, "w_acid", "08", r=0.3)


# ------------------------------------------------------------------ collars, bars, struts
def band_block(Y, x, y0, y1, z, paint, r, b=0.22, seams=True):
    V.prism(Y.skin, -x, x, y0, y1, -z, z, Y.M[paint], r, b, cuts=(("S", -x * 0.33), ("S", x * 0.33), ("N", -x * 0.33), ("N", x * 0.33), ("E", 0.0), ("W", 0.0)) if seams else (), deep=0.5)
    if seams:
        V.prism(Y.gear, -x + 0.4, x - 0.4, y0 + 0.3, y1 - 0.3, -z + 0.4, z - 0.4, Y.M["w_night"], max(0.2, r - 0.4), 0.02)


def collars(Y):
    M, k, white, acid = Y.M, Y.M["black"], Y.M["white"], Y.M["acid"]
    band_block(Y, 9.2, 40.6, 44.0, 4.5, "w_dark", 1.0)
    band_block(Y, 11.0, 44.1, 51.2, 5.8, "w_dark", 1.5, 0.35)
    band_block(Y, 9.4, 51.3, 54.2, 4.6, "w_dark", 1.0)
    for a in ((9.2, 40.6, 44.0, 4.5), (11.0, 44.0, 51.2, 5.8), (9.4, 51.2, 54.2, 4.6), (9.4, 60.0, 69.0, 4.8)):
        Y.block(F, -a[0], a[0], a[1], a[2], -a[3], a[3])
    for side, at in (("N", -5.8), ("S", 5.8)):
        P = V.plane(Y.plate, side, at)
        plate(Y.skin, P, -3.1, 45.4, 3.1, 49.9, M["w_green"], 0.16, 0.5, b=0.07)
        P.code("E2", -2.35, 46.4, 2.7, white, 0.18)
        corners(P, -2.8, 45.7, 2.8, 49.6, k, 0.18, 0.5)
        for s in (-9.0, 4.3):
            target(P, s + 0.8, 49.4, 0.62, white, w=0.1)
            P.rect(s, 46.0, s + 3.6, 46.12, white, 0.02)
            P.rect(s, 46.3, s + 2.0, 46.42, acid, 0.02)
            dots(P, s + 2.2, 47.2, 7, 4, 0.24, 0.06, white)
        Q = V.plane(Y.plate, side, at * 4.5 / 5.8)
        Q.stripes(-8.2, 41.3, 8.2, 41.9, acid, 0.45, 0.9, 1.0, 0.02)
        for s in (-6.6, -4.4, 3.2, 5.4):
            plate(Y.skin, Q, s, 42.3, s + 1.2, 43.4, M["w_grey"], 0.06, 0.12)
        # cobalt beam ends through the collar
        d = -1 if side == "N" else 1
        for x in (-7.2, 7.2):
            for y in (47.1,):
                a, b = sorted((d * 5.2, d * 10.4))
                across(Y.skin, x - 0.95, x + 0.95, y - 0.8, y + 0.8, a, b, M["w_blue"], r=0.28, b=0.1)
                a, b = sorted((d * 5.7, d * 6.5))
                across(Y.gear, x - 1.25, x + 1.25, y - 1.1, y + 1.1, a, b, M["w_night"], r=0.35, b=0.08)
                Q = TD.Plane(Y.plate, F(x, y, d * 10.4), F.x * d, UP)
                Q.stripes(-0.6, -0.5, 0.6, 0.5, white, 0.18, 0.36, 1.0, 0.015)
    band_block(Y, 9.4, 60.0, 69.0, 4.8, "w_dark", 1.2, 0.3)
    for side, at in (("N", -4.8), ("S", 4.8)):
        P = V.plane(Y.plate, side, at)
        plate(Y.skin, P, -8.0, 62.2, -3.4, 66.9, M["w_acid"], 0.12, 0.45, b=0.06)
        plate(Y.skin, P, 3.4, 62.2, 8.0, 66.9, M["w_acid"], 0.12, 0.45, b=0.06)
        P.code("02" if side == "N" else "E2", 4.0, 63.4, 2.2, k, 0.14)
        P.stripes(-7.6, 62.8, -3.8, 64.0, k, 0.4, 0.8, 1.0, 0.14)
        louvre(Y, P, -2.4, 61.6, 2.4, 67.4, n=9)


#        head on the collar                foot                      stands on
STRUTS = [((9.6, 47.4, -3.5), (34.0, 1.9, -0.6), "ground"), ((9.6, 47.4, 3.5), (32.6, 1.9, 15.8), "ground"),
          ((-9.6, 50.2, 3.5), (-24.6, 25.4, 0.6), "roof"), ((-9.6, 50.2, -3.5), (-24.6, 25.4, -15.4), "roof")]


def strut(Y, n, head, foot, where):
    M, k, white, acid = Y.M, Y.M["black"], Y.M["white"], Y.M["acid"]
    a, b = F(*foot), F(*head)
    L = float(np.linalg.norm(b - a))
    t = (b - a) / L
    side = np.cross(t, UP)
    side /= np.linalg.norm(side)
    A = Ax(a, np.cross(t, side), t, side)                       # x: up-and-out normal of the strut; z: across
    up = 1 if A.x[1] > 0 else -1
    big = L > 40
    j = L * (0.44 if big else 0.42)                             # where the sleeve ends
    # core, sleeve plates, joint, inner arm
    A.prism(Y.gear, -1.3, 1.3, 1.6, j, -1.2, 1.2, M["w_night"], 0.3, 0.02)
    m = 4 if big else 2
    e = np.linspace(1.4, j, m + 1)
    for i, (p, q) in enumerate(zip(e, e[1:])):
        A.prism(Y.skin, -1.55, 1.55, p + 0.05, q - 0.05, -1.45, 1.45, M["w_dark"], 0.42, 0.1, caps=(i == 0, i == m - 1), cuts=() if i in (0, m - 1) else (("E", 0.0), ("W", 0.0)))
    A.prism(Y.gear, -1.85, 1.85, j - 0.3, j + 1.1, -1.75, 1.75, M["w_night"], 0.5, 0.12)
    A.prism(Y.skin, -1.95, 1.95, j + 0.15, j + 0.65, -1.85, 1.85, M["w_acid"], 0.5, 0.08)
    f = np.linspace(j + 1.1, L - 2.4, 4 if big else 3)
    for i, (p, q) in enumerate(zip(f, f[1:])):
        A.prism(Y.skin, -1.15, 1.15, p + 0.03, q - 0.03, -1.05, 1.05, M["w_dark" if i % 2 == 0 else "w_green"], 0.34, 0.08)
    A.prism(Y.gear, -1.5, 1.5, L - 2.6, L + 0.6, -1.4, 1.4, M["w_night"], 0.4, 0.12)
    A.box(Y.solid, -1.55, 1.55, 0.4, j + 1.1, -1.45, 1.45, k)
    A.box(Y.solid, -1.15, 1.15, j + 1.1, L, -1.05, 1.05, k)
    # drawings on its four sides
    for s, at in (("S", 1.45), ("N", -1.45), ("E", 1.55), ("W", -1.55)):
        P = A.plane(Y.plate, s, at)
        P.stripes(-1.05, e[0] + 0.35, 1.05, e[0] + 2.6, acid, 0.34, 0.68, 1.0, 0.012)
        ticks(P, 0.72, e[1] + 0.8, e[-1] - 1.2, white, 0.45, 0.34)
        target(P, -0.45, e[1] + 1.6, 0.5, white, w=0.08)
        P.code(f"{n + 1:02d}", -0.9, e[-2] + 1.2, 1.0, white, 0.012)
        P.rect(-0.95, e[-2] + 2.7, -0.88, e[-1] - 1.0, white, 0.012)
        dots(P, -0.6, e[-1] - 2.4, 5, 4, 0.2, 0.05, white, 0.012)
        for v in np.arange(e[1] + 3.0, e[-2], 3.2):
            cross(P, -0.4, v, 0.17, white, 0.05, 0.012)
        Q = A.plane(Y.plate, s, at * (1.05 / 1.45 if s in "SN" else 1.15 / 1.55))
        ticks(Q, -0.85, f[0] + 0.8, f[-1] - 0.8, acid, 0.5, 0.3)
        for v in np.arange(f[0] + 2.0, f[-1] - 1, 4.0):
            cross(Q, 0.45, v, 0.15, white, 0.045, 0.012)
    # rams along the upper side and a black feed clipped to it
    for z in (-0.75, 0.75):
        tube(Y.pipe, [A(up * 1.95, j * 0.35, z), A(up * 1.95, j + 0.2, z)], 0.2, M["w_pipe"], 9, caps=True)
        tube(Y.pipe, [A(up * 1.95, j + 0.2, z), A(up * 1.65, f[1], z)], 0.12, M["w_bone"], 8, caps=True)
        A.box(Y.gear, *sorted((up * 1.4, up * 2.2)), j * 0.35 - 0.3, j * 0.35 + 0.3, z - 0.3, z + 0.3, M["w_blue"])
    A.box(Y.gear, *sorted((up * 1.0, up * 1.95)), f[1] - 0.35, f[1] + 0.35, -1.0, 1.0, M["w_night"])
    for z, r, key in ((-0.3, 0.1, "acid"), (0.0, 0.13, "black"), (0.32, 0.1, "black")):
        tube(Y.cable, [A(-up * 1.66, 3.0, z), A(-up * 1.66, j - 0.4, z), A(-up * 2.05, j + 0.4, z), A(-up * 1.3, j + 2.0, z), A(-up * 1.28, L - 3, z)], r, M[key], 6)
    # foot: pad, cheeks, pin
    x, y, z = foot
    y0 = Y0 if where == "ground" else 24.0
    hx, hz = 2.1, 2.1
    V.prism(Y.gear, x - hx, x + hx, y0 - 0.4, y0 + 0.75, z - hz, z + hz, M["w_night"], 0.5, 0.14)
    V.prism(Y.skin, x - hx - 0.06, x + hx + 0.06, y0 + 0.12, y0 + 0.5, z - hz - 0.06, z + hz + 0.06, M["w_acid"], 0.52, 0.05)
    for d in (-1, 1):
        V.prism(Y.skin, x - 1.25, x + 1.25, y0 + 0.7, y + 1.15, z + d * 1.75 - 0.24, z + d * 1.75 + 0.24, M["w_dark"], 0.2, 0.08)
        P = V.plane(Y.plate, "S" if d > 0 else "N", z + d * 1.99)
        target(P, x * d, y, 0.55, white, w=0.1)
    W.lathe(Y.gear, F(x, y, z - 2.2), F(x, y, z + 2.2), [(0, 0, None), (0, 0.62, None), (0.3, 0.62, None), (0.3, 0.8, None), (4.1, 0.8, None), (4.1, 0.62, None), (4.4, 0.62, None), (4.4, 0, None)], M["w_blue"], 16)
    Y.block(F, x - hx, x + hx, y0 - 0.4, y0 + 0.75, z - hz, z + hz)
    Y.block(F, x - 1.25, x + 1.25, y0 + 0.7, y + 1.1, z - 1.99, z + 1.99)
    for i in (-1, 1):
        for q in (-1, 1):
            W.lathe(Y.gear, F(x + i * 1.65, y0 + 0.7, z + q * 1.65), F(x + i * 1.65, y0 + 2, z + q * 1.65), [(0, 0.2, None), (0.22, 0.2, None), (0.22, 0.1, None), (0.45, 0.1, None), (0.45, 0, None)], M["w_pipe"], 8)
    # shoulder on the collar
    hx0, hy, hz0 = head
    q0, q1 = sorted((hx0 - math.copysign(1.2, hx0), hx0 + math.copysign(2.6, hx0)))
    for d in (-1, 1):
        V.prism(Y.skin, q0, q1, hy - 2.6, hy + 2.3, hz0 + d * 1.75 - 0.3, hz0 + d * 1.75 + 0.3, M["w_blue" if d * hz0 > 0 else "w_dark"], 0.28, 0.1)
    return A


# ------------------------------------------------------------------ boom, machine house, counterweights
def boom(Y):
    M, k, white, acid = Y.M, Y.M["black"], Y.M["white"], Y.M["acid"]
    # north arm in three lengths, tapering to the house
    for i, (a, b) in enumerate(((9.2, 14.6), (14.6, 20.0), (20.0, 25.4))):
        lying(Y.skin, a + 0.04, b - 0.04, 62.0 + 0.25 * i, 67.2 - 0.25 * i, -2.3, 2.3, M["w_green"], r=0.6, b=0.12, cuts=(("S", -64.6), ("N", -64.6)), caps=(False, False))
        lying(Y.gear, a - 0.3, a + 0.3, 61.8, 67.4, -2.45, 2.45, M["w_dark"], r=0.65, b=0.08)
    lying(Y.gear, 9.0, 25.4, 62.4, 66.6, -2.0, 2.0, M["w_night"], r=0.4, b=0.02)
    for a, b in ((-15.2, -9.2), (-21.4, -15.2)):
        lying(Y.skin, a + 0.04, b - 0.04, 62.2, 67.0, -2.3, 2.3, M["w_green"], r=0.6, b=0.12, cuts=(("S", -64.6), ("N", -64.6)), caps=(False, False))
        lying(Y.gear, a - 0.3, a + 0.3, 61.9, 67.3, -2.45, 2.45, M["w_dark"], r=0.65, b=0.08)
    lying(Y.gear, -22.0, -9.0, 62.6, 66.6, -2.0, 2.0, M["w_night"], r=0.4, b=0.02)
    Y.block(F, 9.0, 25.0, 62.0, 67.2, -2.3, 2.3)
    Y.block(F, -22.0, -9.0, 62.0, 67.2, -2.3, 2.3)
    for side, at in (("N", -2.3), ("S", 2.3)):
        P = V.plane(Y.plate, side, at)
        d = -1 if side == "N" else 1
        for x in (11.9, 17.3, 22.6, -12.2, -18.2):
            cross(P, x * d + 1.6, 66.0, 0.2, k, 0.06)
            dots(P, x * d - 1.8, 65.2, 6, 3, 0.24, 0.06, k)
        P.code("E2-R", 15.05 if d > 0 else -19.55, 62.95, 1.42, white, 0.02)
        P.stripes(min(-14.6 * d, -9.8 * d), 62.8, max(-14.6 * d, -9.8 * d), 63.8, k, 0.35, 0.7, 1.0, 0.02)
        # catwalk with a rail on both sides of the arm
        z = at + d * 0.55
        F.box(Y.gear, 9.0, 24.4, 61.9, 62.0, min(at, at + d * 1.1), max(at, at + d * 1.1), M["w_perfdark"])
        Y.railing([F(9.4, 62.0, at + d * 1.05), F(24.2, 62.0, at + d * 1.05)], paint="acid", solid=False, pitch=2.4)
    # machine house
    hx0, hx1, hz = 24.6, 42.0, 5.8
    V.prism(Y.gear, hx0 + 0.5, hx1 - 0.5, 58.0, 70.6, -hz + 0.4, hz - 0.4, M["w_night"], 1.2, 0.02)
    V.prism(Y.skin, hx0 + 0.9, hx1 - 0.9, 57.4, 59.6, -hz + 0.9, hz - 0.9, M["w_dark"], 1.2, 0.35)
    xs = (30.2, 36.2)
    seams = tuple((s, x) for s in "SN" for x in xs) + (("E", -1.9), ("E", 1.9), ("W", 0.0))
    V.prism(Y.skin, hx0, hx1, 59.7, 64.2, -hz, hz, M["w_green"], 1.9, 0.18, caps=(False, False), cuts=seams, deep=0.5)
    V.prism(Y.skin, hx0, hx1, 64.3, 68.2, -hz, hz, M["w_green"], 1.9, 0.18, caps=(False, False), cuts=(("S", 33.2), ("N", 33.2), ("E", 0.0), ("W", 0.0)), deep=0.5)
    V.prism(Y.skin, hx0 + 0.5, hx1 - 0.5, 68.3, 71.0, -hz + 0.5, hz - 0.5, M["w_dark"], 1.6, 0.6)
    V.prism(Y.skin, 28.0, 37.0, 70.9, 72.6, -3.4, 3.4, M["w_green"], 0.9, 0.35)
    Y.block(F, hx0, hx1, 57.4, 71.0, -hz, hz)
    for side, at in (("N", -hz), ("S", hz)):
        P = V.plane(Y.plate, side, at)
        d = -1 if side == "N" else 1
        c = 33.3 * d
        P.code("E2", c - 7.0 if d > 0 else c + 1.6, 60.6, 2.9, white, 0.02)
        dots(P, c + 0.4 if d > 0 else c - 6.4, 60.8, 14, 6, 0.42, 0.11, k)
        plate(Y.skin, P, c - 5.6, 65.2, c - 1.0, 67.3, M["pane"], 0.06, 0.4)
        plate(Y.skin, P, c + 1.2, 65.5, c + 2.8, 66.1, M["w_orange"], 0.05, 0.1)
        plate(Y.skin, P, c + 1.2, 66.4, c + 2.0, 67.0, M["w_orange"], 0.05, 0.1)
        target(P, c + 5.0, 66.3, 0.8, k, w=0.12)
        F.box(Y.light, 27.0, 39.6, 59.25, 59.35, *sorted((d * (hz - 0.95), d * (hz - 0.85))), M["glow"])
    P = V.plane(Y.plate, "E", hx1)
    P.code("02", -2.2, 60.6, 2.9, white, 0.02)
    P.stripes(-4.0, 65.0, 4.0, 66.3, k, 0.5, 1.0, 1.0, 0.02)
    # belly: hook block, lamps, hoses that hang and come back
    P = TD.Plane(Y.plate, F(0, 57.4, 0), F.x, F.z)
    for x in (27.5, 39.0):
        P.stripes(x - 1.2, -4.2, x + 1.2, 4.2, acid, 0.5, 1.0, 1.0, 0.02)
    c, m = (HEAD[0] + HEAD[1]) / 2 + 0.6, (HEAD[2] + HEAD[3]) / 2
    V.prism(Y.skin, c - 1.6, c + 1.6, 53.4, 57.6, m - 5.3, m + 1.3, M["w_dark"], 0.6, 0.2)
    V.prism(Y.skin, c - 1.2, c + 1.2, 50.6, 53.5, m - 1.2, m + 1.2, M["w_acid"], 0.45, 0.15)
    Y.block(F, c - 1.6, c + 1.6, 50.6, 57.6, m - 5.3, m + 1.3)
    for x in (33.4, 36.4):
        F.box(Y.light, x - 0.3, x + 0.3, 57.3, 57.42, -3.6, 3.6, M["lamp"])
    for i, (key, r) in enumerate((("w_green", 0.22), ("black", 0.26), ("acid", 0.18), ("black", 0.2), ("w_green", 0.16), ("black", 0.16), ("acid", 0.12))):
        z = -2.4 + 0.8 * i
        tube(Y.cable, sag(F(26.4 + 0.2 * (i % 3), 57.9, z), F(10.6, 49.6 + 0.2 * (i % 2), z * 0.8), 5.2 + 0.9 * ((i * 3) % 4), 16), r, M[key], 8)
        tube(Y.cable, sag(F(-23.6, 57.6, z * 0.9), F(-10.6, 53.0, z * 0.8), 4.0 + 0.8 * ((i * 5) % 4), 14), r * 0.9, M[key], 8)
    # counterweights over the roof of B08
    for i, (x0, x1, key) in enumerate(((-24.6, -21.6, "w_dark"), (-27.8, -24.8, "w_blue"), (-31.0, -28.0, "w_dark"))):
        V.prism(Y.skin, x0, x1, 57.0 + 0.5 * i, 69.4 - 0.5 * i, -4.9, 4.9, M[key], 0.7, 0.25, cuts=(("E", 0.0), ("W", 0.0)), deep=0.4)
        V.prism(Y.gear, x0 + 0.3, x1 - 0.3, 57.4 + 0.5 * i, 69.0 - 0.5 * i, -4.6, 4.6, M["w_night"], 0.5, 0.02)
        for side, at in (("N", -4.9), ("S", 4.9)):
            P = V.plane(Y.plate, side, at)
            s = (x0 + x1) / 2 * (-1 if side == "N" else 1)
            P.code(f"{12 + i}", s - 0.95, 65.4 - 0.4 * i, 1.3, white, 0.02)
            P.stripes(s - 1.0, 58.4 + 0.4 * i, s + 1.0, 60.4 + 0.4 * i, acid, 0.4, 0.8, 1.0, 0.02)
            ticks(P, s - 0.9, 61.4, 64.4, white, 0.4, 0.4)
    Y.block(F, -31.0, -21.6, 57.0, 69.4, -4.9, 4.9)
    lying(Y.gear, -31.6, -21.0, 66.2, 67.4, -1.4, 1.4, M["w_night"], r=0.3, b=0.1)


def crown(Y):
    M, k = Y.M, Y.M["black"]
    # north mast: head with sheaves; south mast: lower, with the array
    V.prism(Y.skin, 1.2, 9.2, 94.5, 97.6, -4.6, 4.6, M["w_dark"], 1.0, 0.3)
    V.prism(Y.skin, 2.4, 8.0, 97.6, 99.6, -2.6, 2.6, M["w_green"], 0.8, 0.3)
    for z in (-1.5, 0.0, 1.5):
        W.lathe(Y.gear, F(5.2, 100.3, z - 0.3), F(5.2, 100.3, z + 0.3), [(0, 0, None), (0, 1.5, None), (0.15, 1.5, None), (0.2, 1.3, None), (0.4, 1.3, None), (0.45, 1.5, None), (0.6, 1.5, None), (0.6, 0, None)], M["w_blue"], 20)
    across(Y.skin, 4.4, 6.0, 90.4, 92.0, -11.0, 11.0, M["w_blue"], r=0.3, b=0.12)
    for z in (-11.0, 11.0):
        V.prism(Y.skin, 4.0, 6.4, 88.6, 93.8, z - 1.1, z + 1.1, M["w_dark"], 0.45, 0.2)
        P = V.plane(Y.plate, "N" if z < 0 else "S", z + math.copysign(1.1, z))
        P.stripes(-6.1 if z < 0 else 4.3, 89.2, -4.3 if z < 0 else 6.1, 90.6, Y.M["acid"], 0.3, 0.6, 1.0, 0.02)
    V.prism(Y.skin, -9.0, -1.6, 82.9, 85.4, -4.4, 4.4, M["w_dark"], 1.0, 0.3)
    for z in (-3.0, 0.0, 3.0):                                  # array panels facing south
        V.prism(Y.skin, -9.8, -8.6, 85.8, 92.0, z - 1.3, z + 1.3, M["w_bone"], 0.25, 0.12)
        dots(V.plane(Y.plate, "W", -9.8), z - 0.85, 86.4, 6, 16, 0.32, 0.09, k)
        tube(Y.gear, [F(-5.4, 85.3, z), F(-8.8, 89.6, z)], 0.14, k, 6)
        tube(Y.gear, [F(-8.4, 85.3, z), F(-8.7, 87.4, z)], 0.14, k, 6)
    for x, z, y0, y1 in ((3.4, -2.0, 99.5, 108.0), (7.0, 2.0, 99.5, 105.0), (-4.0, 2.6, 85.3, 92.5), (-3.2, -2.6, 85.3, 90.0)):
        tube(Y.gear, [F(x, y0, z), F(x, y1, z)], 0.09, k, 6)
        V.prism(Y.gear, x - 0.25, x + 0.25, y0, y0 + 1.0, z - 0.25, z + 0.25, M["w_acid"], 0.1, 0.03)
        F.box(Y.light, x - 0.14, x + 0.14, y1, y1 + 0.3, z - 0.14, z + 0.14, M["glow"])
    Y.block(F, 1.2, 9.2, 94.5, 99.6, -4.6, 4.6)
    Y.block(F, -9.0, -1.6, 82.9, 85.4, -4.4, 4.4)
    Y.block(F, 4.4, 6.0, 90.4, 92.0, -11.0, 11.0)
    # stays to both ends of the boom, doubled
    for z in (-2.2, -1.6, 1.6, 2.2):
        for a, b in ((F(8.6, 96.4, z), F(38.0, 71.4, z * 1.7)), (F(7.8, 78.0, z), F(28.6, 71.4, z * 1.7)), (F(1.4, 96.4, z), F(-28.8, 67.6, z * 0.5)), (F(-8.2, 80.0, z), F(-21.4, 67.6, z * 0.5))):
            tube(Y.cable, [a, b], 0.075, k, 5)
            stub(Y, a, b, 0.9, "w_blue")


def stub(Y, a, b, at, key):
    """Turnbuckle block on a stay, `at` of the way."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = (b - a) / np.linalg.norm(b - a)
    c = a + (b - a) * at
    WW.beam(Y.gear, c - d * 0.45, c + d * 0.45, 0.32, 0.32, Y.M[key])


def machinery_ring(Y):
    """Service platform round both masts at half height; out of reach."""
    M = Y.M
    for x0, x1, z0, z1 in ((-10.6, 10.6, -6.2, -3.6), (-10.6, 10.6, 3.6, 6.2), (-10.6, -8.1, -3.6, 3.6), (8.1, 10.6, -3.6, 3.6)):
        F.box(Y.gear, x0, x1, 26.2, 26.5, z0, z1, M["w_dark"], mats={"top": M["w_perfdark"]})
    Y.block(F, -10.6, 10.6, 26.2, 26.5, -6.2, 6.2)
    Y.railing([F(-10.5, 26.5, -6.1), F(10.5, 26.5, -6.1), F(10.5, 26.5, 6.1), F(-10.5, 26.5, 6.1), F(-10.5, 26.5, -6.1)], paint="acid", solid=False, pitch=2.2)
    for z in (-6.1, 6.1):
        for x in (-8.4, -2.8, 2.8, 8.4):
            tube(Y.gear, [F(x, 26.2, z * 0.95), F(x, 22.6, math.copysign(3.6, z))], 0.1, M["w_dark"], 6)
        F.box(Y.light, -9.8, 9.8, 26.1, 26.2, min(z, z * 0.985), max(z, z * 0.985), M["glow"])
    for x, z, key in ((-5.2, -5.0, "w_blue"), (4.6, -5.0, "w_bone"), (5.4, 5.0, "w_orange"), (-4.8, 5.0, "w_bone")):
        V.prism(Y.skin, x - 1.5, x + 1.5, 26.5, 28.3, z - 0.75, z + 0.75, M[key], 0.25, 0.1)
    # flank bundles from the collar to the deck houses, on the east and west faces
    for d in (-1, 1):
        for i, (key, r) in enumerate((("w_green", 0.17), ("black", 0.2), ("acid", 0.14), ("black", 0.17), ("w_blue", 0.12))):
            x = -9.0 + 0.45 * i
            pts = [F(x * 0.92, 41.2, d * 3.9), F(x, 36, d * 4.5), F(x - 0.4, 24.0, d * 6.9), F(x - 1.6, 16.5, d * 5.2), F(-12.0 + 0.4 * i, 13.4, d * 3.0)]
            tube(Y.cable, bend(pts, 4.0, 6), r, M[key], 7)


def guys(Y, ends):
    """Long guys to the anchors the first tower used round the yard."""
    M = Y.M
    for i, (p, high) in enumerate(ends):
        q = F.local(p)
        sg = 1 if q[0] >= 0 else -1
        y = (92.5 if sg > 0 else 82.2) if high else 57.0
        a = F(sg * 7.4, y, math.copysign(3.3, q[2]))
        pts = sag(a, p, 0.012 * float(np.linalg.norm(p - a)), 6)
        tube(Y.cable, pts, 0.07, M["black"], 5)
        stub(Y, pts[-2], p, 0.4, "w_acid")
        stub(Y, a, pts[1], 0.35, "w_blue")
        W.lathe(Y.gear, p - UP * 0.5, p + UP, [(0, 0.4, None), (0.55, 0.4, None), (0.7, 0.2, None), (0.9, 0, None)], M["w_dark"], 8)


def yard(Y):
    """Equipment and marker posts at the north feet."""
    M = Y.M
    for x, z, key, num in ((29.8, -0.4, "w_bone", "21"), (32.6, 19.6, "w_blue", "22")):
        cabinet(Y, x - 1.1, x + 1.1, z - 0.8, z + 0.8, 1.9, key, num, y=Y0, r=0.25)
    for x, z in ((36.7, -2.6), (36.7, 1.4), (35.3, 18.3), (35.3, 13.4)):
        V.prism(Y.gear, x - 0.28, x + 0.28, Y0, 0.8, z - 0.28, z + 0.28, M["w_night"], 0.1, 0.04)
        V.prism(Y.skin, x - 0.11, x + 0.11, 0.7, 7.4, z - 0.11, z + 0.11, M["w_teal"], 0.05, 0.02)
        F.box(Y.light, x - 0.08, x + 0.08, 7.4, 7.62, z - 0.08, z + 0.08, M["glow"])
        Y.block(F, x - 0.2, x + 0.2, Y0, 7.4, z - 0.2, z + 0.2)
    P = F.floor(Y.floor, Y0 + 0.03)
    for _, (x, _, z), where in STRUTS:
        if where == "ground":
            P.ring(x, -z, 3.3, 3.5, M["acid"], 0, 360, None, 0.0, 10)
            for a in range(0, 360, 45):
                c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
                P.poly([(x + 3.6 * c - 0.1 * s, -z + 3.6 * s + 0.1 * c), (x + 3.6 * c + 0.1 * s, -z + 3.6 * s - 0.1 * c), (x + 4.1 * c + 0.1 * s, -z + 4.1 * s - 0.1 * c), (x + 4.1 * c - 0.1 * s, -z + 4.1 * s + 0.1 * c)], M["white"], 0.0)


# ------------------------------------------------------------------ what gives way
def old_anchors():
    """Far ends of the first tower's guys: [(point, reached the masthead)]."""
    o = bpy.data.objects["HERO_E2_中继塔"]
    me, m = o.data, np.array(world_matrix(o))
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]
    p = np.stack([co[:, 0] - OFFSET_X, co[:, 2], -(co[:, 1] + OFFSET_Y)], 1)
    slot = [s.material.name if s.material else "" for s in o.material_slots]
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    seen, out = set(), []
    M4 = world_matrix(o)
    for f in bm.faces:
        if f.index in seen or slot[f.material_index] != "HERO_cable":
            continue
        part, todo = [], [f]
        seen.add(f.index)
        while todo:
            g = todo.pop()
            part.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        todo.append(h)
        if len(part) > 8:
            continue
        q = np.array([M4 @ v.co for g in part for v in g.verts])
        q = np.stack([q[:, 0] - OFFSET_X, q[:, 2], -(q[:, 1] + OFFSET_Y)], 1)
        low = q[q[:, 1] < q[:, 1].min() + 0.4].mean(0)
        if q[:, 1].max() > 45 and math.hypot(*F.local(low)[[0, 2]]) > 12:
            out.append((low, bool(q[:, 1].max() > 70)))
    bm.free()
    return out


def clear(report):
    for n in HIDE:
        o = bpy.data.objects.get(n)
        if o is not None:
            o.hide_render = True
            o.hide_viewport = True
    for n in DROP:
        o = bpy.data.objects.get(n)
        if o is not None:
            bpy.data.objects.remove(o)
    # stickers of tower_district.py that sat on the first tower's pillars, slab edge and plinth
    o = bpy.data.objects.get("TD_警示贴花")
    n = 0
    if o is not None:
        M4 = world_matrix(o)
        bm = bmesh.new()
        bm.from_mesh(o.data)
        dead = []
        for f in bm.faces:
            c = M4 @ f.calc_center_median()
            q = F.local(np.array([c.x - OFFSET_X, c.z, -(c.y + OFFSET_Y)]))
            on_top = abs(q[1] - TOP - 0.02) < 0.04
            if DX0 - 0.3 < q[0] < DX1 + 0.3 and DZ0 - 0.3 < q[2] < DZ1 + 0.3 and 0.6 < q[1] and not (on_top and not (q[0] > DX1 - 1 and HEAD[2] < q[2] < HEAD[3])):
                dead.append(f)
        n = len(dead)
        if n:
            bmesh.ops.delete(bm, geom=dead, context="FACES")
            bm.to_mesh(o.data)
        bm.free()
    report["stickersRemoved"] = n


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
    for n in HIDE:
        if n in bpy.data.objects:
            bpy.data.objects[n].hide_viewport = False
    bpy.context.view_layer.update()
    ends = old_anchors()
    clear(report)
    bpy.context.view_layer.update()
    Y = WW.Works(coll)
    paints(Y.M)
    for part in (footing, masts, deck, rails, head_platform, on_deck, collars, boom, crown, machinery_ring, yard):
        part(Y)
    for n, s in enumerate(STRUTS):
        strut(Y, n, *s)
    guys(Y, ends)
    report["guys"] = len(ends)
    WW.assemble(Y, report, PRE)
    log("relay works:", json.dumps(report, ensure_ascii=False))
    return report


if __name__ == "__main__":
    args = script_args()
    out = args[args.index("--out") + 1] if "--out" in args else None
    run()
    log("saved", save_styled(out))
