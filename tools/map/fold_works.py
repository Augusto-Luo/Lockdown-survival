"""The folded campus as one machine: a cheap skin for the two walls that fold.py stands up.

    called by fold.py on the folded scene; alone:
    Blender -b lockdown-fold.blend --python tools/map/fold_works.py          (try it: npm run map:region -- walls --look)

Nobody can get to the walls: they are seen from 60 m and more. So the campus that was folded up (trees leaf by leaf,
stadium seats, lane ropes, window bars: about a million triangles) is hidden, and the same plan is drawn again in the
districts' language with as little as it takes:

  west wall   the track is an accelerator ring, its stand a radiator, the park a sensor field, the houses are blocks
              of plant, the roads trunk lines with pale pipes beside them
  north wall  the pool is a cooling basin with four drums, its stand a radiator, one long block and a grove of sensors
  hinge       barrels and a hazard line where the ground turns up

Everything is in the flat plan's coordinates (game metres, before folding); Skin.face() turns it up and trims it at the
hinge. One 512 px plate texture at 20 to 40 m a repeat and paints that differ only in colour: the diet makes them one
material, so a wall is a handful of draws. No glass, no lights, no physics."""
import json
import math
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import load_boundary, point_in_polygon, script_args  # noqa: E402
import recipe as RCP  # noqa: E402
import relay_works as RW  # noqa: E402
import style_kit as K  # noqa: E402
import tower_district as TD  # noqa: E402
import west_kit as W  # noqa: E402
from west_kit import UP, Frame, tube  # noqa: E402

COLL, PRE = "98_FOLD_折叠区外貌", "FD"
X_W, Z_N, SEAM, CORNER, CLEARANCE = -124.0, -200.0, 4.0, 6.0, 22.0      # as in fold.py
TILE, TILE_SLAB = 20.0, 40.0                                            # metres per repeat of the plate texture
GW, GN = -2.9, 0.0                                                      # grade of the two plans
STEP = 0.35                                                             # between coats: nothing thinner holds at 250 m
PAINTS = {"base": ("#a3b1bd", 0.62), "white": ("#e2e9ee", 0.5), "slate": ("#5b6672", 0.62), "dark": ("#2b3037", 0.5),
          "night": ("#15181d", 0.55), "red": ("#c8182f", 0.5), "wine": ("#6d1222", 0.55), "acid": ("#b9e01a", 0.5),
          "ice": ("#9fcfe6", 0.45), "blue": ("#2450cc", 0.45), "orange": ("#e2611c", 0.5), "green": ("#1c9c49", 0.5)}
GLYPHS = {"F": TD._STEM + [(1.3, 4.7, 4, 6), (1.6, 2.35, 3.5, 3.65)]}

SLAB = [(-105, -297.5), (-79.5, -297.5), (2.5, -195), (58.5, -134.5), (58.5, 118), (-69.5, 132.5), (-95, 127.5), (-120.5, 112),
        (-209, 111.5), (-318, 117), (-341.5, 84.5), (-364, 20), (-351.5, -12), (-316.5, -61.5), (-156.5, -244.5)]
PARK = [(-274.5, -49), (-263.5, -34.5), (-244, 46.5), (-249, 67), (-268.5, 62), (-305.5, 71.5), (-311, 88.5), (-319, 97), (-337, 73),
        (-348, 46), (-356, 17.5), (-345.5, -4.5), (-322.5, -32.5), (-296.5, -42.5)]
BELT = [(-146.5, -228.5), (-137.5, -217), (-227.5, -122.5), (-238.5, -114), (-249, -116.5), (-228.5, -148), (-191, -191.5)]
YARD = [(-228, -128), (-204.5, -103.5), (-195, -100.5), (-241, -80), (-253, -71.5), (-265.5, -74.5), (-253.5, -105.5)]
GROVE = [(-105, -296), (-82, -296), (-58, -261), (-69.5, -251.5), (-79, -258.5), (-118, -218), (-129, -221.5), (-146.5, -205.5),
         (-157.5, -213), (-142, -236.5), (-122, -260.5)]
ROADS = [([(-250, -61), (-255.5, -28), (-246, 15), (-232, 63), (-211, 97), (-116, 98)], 8.0),
         ([(-215, -145), (-185, -115), (-156, -98), (-132, -88), (-118, -87)], 8.0)]


def frame(cx, cz, deg):
    return Frame((cx, cz), (math.cos(math.radians(deg)), math.sin(math.radians(deg))))


RING = frame(-171.5, -3.25, 76.0)                                       # x along the straights
RING_L, RING_R = 43.0, 46.1


# ------------------------------------------------------------------ mesh
class Skin(W.Mesh):
    """Takes faces in the flat plan, trims them at the hinge and stands them up."""

    def __init__(self, wall):
        super().__init__()
        self.wall, self.g, self.tile = wall, GW if wall == "W" else GN, TILE
        self.right = np.array([0.0, 0.0, -1.0]) if wall == "W" else np.array([1.0, 0.0, 0.0])      # for who looks at it
        # (axis, limit, sign): kept where sign * (p[axis] - limit) <= 0
        self.trim = [(0, X_W + SEAM, 1), (2, Z_N - CORNER, -1)] if wall == "W" else [(2, Z_N + SEAM, 1), (0, X_W - CORNER, -1)]

    def fold(self, p):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        if self.wall == "W":                                     # the play area comes up to the wall here (gate WG04): flat relief
            y = np.where((x > X_W - CLEARANCE - 2) & (z > -78) & (z < -34), np.minimum(y, 0.8), y)
        return np.stack([X_W + y, X_W - x, z] if self.wall == "W" else [x, Z_N - z, Z_N + y], 1)

    def face(self, pts, mat, uv=None, uv_scale=1.0, exact=False):
        p = np.asarray(pts, float)
        for axis, limit, sign in self.trim:
            d = sign * (p[:, axis] - limit)
            if (d <= 0).all():
                continue
            out = []
            for i in range(len(p)):
                a, b, da, db = p[i - 1], p[i], d[i - 1], d[i]
                if (da <= 0) != (db <= 0):
                    out.append(a + (b - a) * da / (da - db))
                if db <= 0:
                    out.append(b)
            if len(out) < 3:
                return
            p = np.array(out)
        n = sum(np.cross(p[i] - p[0], p[i + 1] - p[0]) for i in range(1, len(p) - 1))
        ax = int(np.argmax(np.abs(n)))
        uv = p[:, [(2, 1), (0, 2), (0, 1)][ax]] / self.tile
        K.Mesh.face(self, self.fold(p), mat, uv)

    def poly(self, pts, y, mat):
        W.flat(self, pts, y, mat)

    def upright(self, F, y):
        """Plane on a level surface of frame F with its letters the right way up on the wall."""
        r = max((F.x, -F.x, F.z, -F.z), key=lambda v: float(v @ self.right))
        return TD.Plane(self, F(0, y, 0), r, np.cross(UP, r))


def pod(S, F, x0, x1, y0, y1, z0, z1, mat, c=1.0, top=None):
    """Box without a floor, its upper edge broken: 18 triangles."""
    P = lambda x, y, z: F(x, y, z)                                                                   # noqa: E731
    lo = [(x0, z0), (x0, z1), (x1, z1), (x1, z0)]
    up = [(x0 + c, z0 + c), (x0 + c, z1 - c), (x1 - c, z1 - c), (x1 - c, z0 + c)]
    for i in range(4):
        j = (i + 1) % 4
        S.face([P(lo[i][0], y0, lo[i][1]), P(lo[j][0], y0, lo[j][1]), P(lo[j][0], y1 - c, lo[j][1]), P(lo[i][0], y1 - c, lo[i][1])], mat)
        S.face([P(lo[i][0], y1 - c, lo[i][1]), P(lo[j][0], y1 - c, lo[j][1]), P(up[j][0], y1, up[j][1]), P(up[i][0], y1, up[i][1])], mat)
    S.face([P(x, y1, z) for x, z in up], top or mat)


def rect(S, F, x0, z0, x1, z1, y, mat):
    S.poly([F(x, 0, z)[[0, 2]] for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))], y, mat)


def fan(S, F, x, z, y, r, rim, M):
    W.lathe(S, F(x, y, z), F(x, y + 1, z), [(0, r, rim), (1.6, r, rim), (1.6, r * 0.8, M["night"]), (0.5, r * 0.8, M["night"]), (0.5, 0, None)], rim, seg=8)
    for a in (0.0, math.pi / 2):                                                                    # two blades
        G = Frame(F(x, 0, z)[[0, 2]], np.array(F.x[[0, 2]]) * math.cos(a + 0.4) + np.array(F.z[[0, 2]]) * math.sin(a + 0.4))
        rect(S, G, -r * 0.76, -r * 0.12, r * 0.76, r * 0.12, y + 1.0, M["slate"])


def path_strip(S, pts, w, y, mat, off=0.0):
    p = np.array(pts, float)
    d = np.diff(p, axis=0)
    d /= np.linalg.norm(d, axis=1)[:, None]
    n = np.stack([-d[:, 1], d[:, 0]], 1)
    m = [n[0]] + [(a + b) / (1 + a @ b) for a, b in zip(n, n[1:])] + [n[-1]]
    a, b = [q + k * (off - w / 2) for q, k in zip(p, m)], [q + k * (off + w / 2) for q, k in zip(p, m)]
    for i in range(len(p) - 1):
        S.poly([a[i], a[i + 1], b[i + 1], b[i]], y, mat)
    return [(q + k * off) for q, k in zip(p, m)]


def dashes(S, pts, w, y, mat, on=6.0, off=6.0):
    p = np.array(pts, float)
    for a, b in zip(p, p[1:]):
        L = float(np.linalg.norm(b - a))
        F = Frame(a, (b - a) / L)
        for s in np.arange(off / 2, L - on, on + off):
            rect(S, F, s, -w / 2, s + on, w / 2, y, mat)


def pipe(S, pts, off, r, y, mat, M, collar=None):
    p = path_strip(Null(), pts, 0.0, 0.0, None, off)
    q = np.array([(a[0], y, a[1]) for a in p])
    tube(S, q, r, mat, seg=6)
    for a, b in zip(q, q[1:]) if collar is not None else ():
        L = float(np.linalg.norm(b - a))
        for s in np.arange(9.0, L - 6, 26.0):
            c, u = a + (b - a) * s / L, (b - a) / L
            tube(S, [c - u * 1.4, c + u * 1.4], r * 1.35, collar, seg=6)


class Null:
    def poly(self, *a):
        pass


# ------------------------------------------------------------------ parts
def plant(S, M, F, L, D, y0, H, mods, code=None, floors=4):
    """A block of plant: dark core, painted modules with open joints, window bands, something on every roof.
    mods = [(share, paint, what stands on it, height factor)...]; the roof faces the players, so it carries the design."""
    F.box(S, -L / 2 + 1, L / 2 - 1, y0, y0 + H * 0.82, -D / 2 + 1, D / 2 - 1, M["night"], faces=("top", "px", "nx", "pz", "nz"))
    total, x = sum(m[0] for m in mods), -L / 2
    for share, paint, kind, k in mods:
        w = L * share / total
        x0, x1, h = x + 0.5, x + w - 0.5, y0 + H * k
        x += w
        pod(S, F, x0, x1, y0 + 1.6, h, -D / 2, D / 2, M[paint], 1.1)
        glass = M["night"] if paint != "night" else M["slate"]
        for i in range(floors):                                                                      # window bands, both long sides
            a = y0 + 1.6 + (h - y0 - 4.2) * (i + 0.35) / floors
            b = a + (h - y0 - 4.2) * 0.42 / floors
            for side in "NS":
                P = F.plane(S, side, D / 2 if side == "S" else -D / 2)
                s = (-x1, -x0) if side == "N" else (x0, x1)
                P.rect(s[0] + 0.9, a, s[1] - 0.9, b, glass, 0.16)
        cx, cz, t = (x0 + x1) / 2, 0.0, h + STEP
        rect(S, F, x0 + 1.6, D / 2 - 2.0, x1 - 1.6, D / 2 - 1.5, t, glass)                           # a joint round the roof
        rect(S, F, x0 + 1.6, -D / 2 + 1.5, x1 - 1.6, -D / 2 + 2.0, t, glass)
        for i in range(2):                                                                           # small gear on its edge
            F.box(S, x0 + 2.2 + 3.0 * i, x0 + 4.4 + 3.0 * i, h, h + 1.6 - 0.5 * i, -D / 2 + 2.4, -D / 2 + 3.8, M["dark" if paint in ("white", "acid", "orange") else "base"], faces=("top", "px", "nx", "pz", "nz"))
        w2, d2 = (x1 - x0) / 2 - 2.0, D / 2 - 2.6
        if kind == "fans":
            r = min(d2, w2, 5.0)
            n = max(1, int(w2 // (r + 0.3)))
            for i in range(n):
                fan(S, F, cx + (i - (n - 1) / 2) * 2 * (r + 0.4), cz, h, r, M["dark" if paint != "dark" else "slate"], M)
        elif kind == "slats":
            for i in range(6):
                a = x0 + 2.4 + (2 * w2 - 1.0) * i / 6
                rect(S, F, a, -d2, a + w2 * 0.17, d2, t, M["night"])
        elif kind == "hatch":
            P = S.upright(F, t)
            a, b = (w2, d2) if abs(float(P.r @ F.x)) > 0.5 else (d2, w2)
            q = float((F(cx, 0, 0) - F(0, 0, 0)) @ P.r), float((F(cx, 0, 0) - F(0, 0, 0)) @ P.u)
            P.stripes(q[0] - a, q[1] - b, q[0] + a, q[1] + b, M["night"], 1.6, 3.6, 1.0, 0.0)
        elif kind == "unit":
            pod(S, F, cx - w2 * 0.8, cx + w2 * 0.8, h, h + 3.2, -d2 * 0.8, d2 * 0.1, M["dark" if paint != "dark" else "white"], 0.6)
            rect(S, F, cx - w2 * 0.8, d2 * 0.35, cx + w2 * 0.8, d2 * 0.8, t, M["red"])
        elif kind == "code":
            P = S.upright(F, t)
            a, b = (w2, d2) if abs(float(P.r @ F.x)) > 0.5 else (d2, w2)
            q = float((F(cx, 0, 0) - F(0, 0, 0)) @ P.r), float((F(cx, 0, 0) - F(0, 0, 0)) @ P.u)
            k_ = min(2 * a / (len(code) * 5 - 1) * 6, 2 * b * 0.72)
            wide = (len(code) * 5 - 1) * k_ / 6
            P.code(code, q[0] - wide / 2, q[1] - k_ / 2, k_, M["night" if paint in ("white", "acid", "ice", "orange", "base") else "white"], 0.0)


def radiator(S, M, F, L, D, y0, H, fins, paint, code):
    pod(S, F, -L / 2, L / 2, y0, y0 + H * 0.7, -D / 2, D / 2, M["dark"], 1.0)
    for i in range(fins):
        x = -L / 2 + L * (i + 0.5) / fins
        if fins // 2 - 1 <= i <= fins // 2:
            continue
        pod(S, F, x - L / fins * 0.3, x + L / fins * 0.3, y0, y0 + H, -D / 2 - 1, D / 2 + 1, M[paint if i % 4 else "white"], 0.5)
    w = L / fins
    pod(S, F, -w, w, y0, y0 + H * 1.25, -D / 2 - 1.5, D / 2 + 1.5, M["white"], 0.8)
    P = S.upright(F, y0 + H * 1.25 + STEP)
    wide = min(2 * w, D + 3) - 2.4
    k = wide / (len(code) * 5 - 1) * 6
    P.code(code, -wide / 2, -k / 2, k, M["night"], 0.0)


def sensors(S, M, poly, y, pitch, caps, seed, field="slate", keep=()):
    """A grove as a field of hexagonal pylons with painted heads."""
    S.poly(poly, y + STEP, M[field])
    r = np.random.default_rng(seed)
    p = np.array(poly)
    n = 0
    for i, x in enumerate(np.arange(p[:, 0].min(), p[:, 0].max(), pitch * 0.87)):
        for z in np.arange(p[:, 1].min() + pitch / 2 * (i % 2), p[:, 1].max(), pitch):
            ring = [(x + 5 * math.cos(a), z + 5 * math.sin(a)) for a in np.radians(range(0, 360, 60))]
            if not all(point_in_polygon(*q, poly) for q in ring) or any(point_in_polygon(x, z, q) for q in keep):
                continue
            h, c = 5.0 + 8.0 * r.random() ** 2, caps[int(r.integers(len(caps)))]
            W.lathe(S, (x, y, z), (x, y + 1, z), [(0, 0.75, M["dark"]), (h, 0.75, M[c]), (h, 1.45, M[c]), (h + 2.8, 1.45, M[c]), (h + 2.8, 0, None)], M["dark"], seg=6)
            if n % 3 == 0:                                                                           # its box on the ground
                rect(S, frame(x, z, 45), -2.2, -2.2, 2.2, 2.2, y + 2 * STEP, M["dark"])
            n += 1
    return n


def stadium(R, n=12):
    """Outline of a run of radius R round the ring's two straights, frame coordinates."""
    t = np.radians(np.linspace(-90, 90, n + 1))
    a = [(RING_L + R * math.cos(k), R * math.sin(k)) for k in t]
    return a + [(-x, -z) for x, z in a]


def band(S, r0, r1, y, mat, y1=None):
    a, b = stadium(r0), stadium(r1)
    for i in range(len(a)):
        q = [RING(p[0], h, p[1]) for p, h in ((a[i - 1], y), (a[i], y), (b[i], y1 or y), (b[i - 1], y1 or y))]
        S.face(q[::-1] if np.cross(q[1] - q[0], q[2] - q[0])[1] < 0 or (y1 and r1 <= r0) else q, mat)


def curb(S, R, y0, y1, out, mat):
    """Upright face of the ring's walls, seen from outside (`out`) or from inside."""
    a = stadium(R)
    for i in range(len(a)):
        p, q = a[i - 1], a[i]
        f = [RING(p[0], y0, p[1]), RING(q[0], y0, q[1]), RING(q[0], y1, q[1]), RING(p[0], y1, p[1])]
        S.face(f[::-1] if out else f, mat)


def accelerator(S, M):
    y = S.g
    S.poly([RING(x, 0, z)[[0, 2]] for x, z in stadium(RING_R + 4)], y + STEP, M["dark"])
    S.poly([RING(x, 0, z)[[0, 2]] for x, z in stadium(36.0)], y + 2 * STEP, M["night"])
    band(S, 36.0, RING_R, y + 2.4, M["red"])
    curb(S, RING_R, y, y + 2.4, True, M["wine"])
    curb(S, 36.0, y, y + 2.4, False, M["wine"])
    for r in (38.3, 41.0, 43.7):
        band(S, r - 0.25, r + 0.25, y + 2.4 + STEP, M["white"])
    t = [RING(x, y + 2.0, z) for x, z in stadium(RING_R + 3.0)]
    tube(S, np.array(t + t[:1]), 1.1, M["ice"], seg=6)
    # clamps: where they stand on the run, and which way is out
    at = [(x, s * 41.0, s * 90) for x in (-28.0, 0.0, 28.0) for s in (-1, 1)]
    at += [(s * (RING_L + 41.0 * math.cos(math.radians(a))), s * 41.0 * math.sin(math.radians(a)), a + (0 if s > 0 else 180)) for a in (-54, -18, 18, 54) for s in (-1, 1)]
    for i, (x, z, a) in enumerate(at):
        e = np.array(RING.x[[0, 2]]) * math.cos(math.radians(a)) + np.array(RING.z[[0, 2]]) * math.sin(math.radians(a))
        F = Frame(RING(x, 0, z)[[0, 2]], e)
        pod(S, F, -7.5, 7.5, y, y + 6.5, -4.2, 4.2, M["white"], 1.0)
        pod(S, F, -4.5, 4.5, y + 6.5, y + 8.6, -2.6, 2.6, M["acid" if i % 3 else "orange"], 0.5)
        rect(S, F, 5.0, -3.2, 6.2, 3.2, y + 6.5 + STEP, M["night"])
        rect(S, F, -6.2, -3.2, -5.0, 3.2, y + 6.5 + STEP, M["night"])
    # the field inside: the angle of the fold, a sight and a scale
    P = S.upright(RING, y + 3 * STEP)
    P.code("90", -22.0, -13.0, 30.0, M["white"], 0.0)
    P.ring(26.5, 12.0, 2.6, 4.6, M["white"], out=0.0, step=30)
    for v in (-22.0, 26.0):
        P.stripes(-24, v, 24, v + 4.0, M["acid"], 2.4, 5.2, 1.0, 0.0)
    for i in range(25):
        k = 5.0 if i % 4 == 0 else 2.5
        P.rect(-60 + 5 * i, -33, -59.2 + 5 * i, -33 + k, M["slate"], 0.0)
        P.rect(-60 + 5 * i, 33 - k, -59.2 + 5 * i, 33, M["slate"], 0.0)
    for s in (-53.0, 53.0):
        P.ring(s, 0, 17.0, 18.0, M["slate"], out=0.0, step=15)
        P.ring(s, 0, 9.0, 13.0, M["red"], a0=20 if s > 0 else 200, a1=250 if s > 0 else 430, out=0.0, step=23)
        P.ring(s, 0, 0.0, 3.0, M["white"], out=0.0, step=60)
        P.rect(s - 22, -0.35, s + 22, 0.35, M["slate"], 0.0)
        P.rect(s - 0.35, -22, s + 0.35, 22, M["slate"], 0.0)
    for s, t in ((-33.0, "F2"), (27.0, "07")):
        P.code(t, s, -31.0, 5.0, M["acid"], 0.0)


def dish(S, M, x, z, r):
    a = np.array([x, S.g, z])
    W.lathe(S, a, a + UP, [(0, r * 0.3, M["dark"]), (4, r * 0.22, M["white"]), (5, r * 0.4, M["white"]), (9, r, M["acid"]), (9.8, r, M["white"]),
                           (9.8, r * 0.94, M["white"]), (6.2, r * 0.42, M["slate"]), (5.6, r * 0.12, M["red"]), (11, r * 0.1, M["red"]), (11, 0, None)], M["white"], seg=16)


def units(S, M, F, x0, x1, z, seed, most=0.55):
    """A row of small gear along a line: what gives the wall its scale."""
    r = np.random.default_rng(seed)
    x = x0
    while x < x1:
        w, d, h = 2.0 + 4.0 * r.random(), 1.6 + 1.6 * r.random(), 0.9 + 2.0 * r.random()
        if r.random() < most:
            k = ("dark", "slate", "white", "white", "base", "acid", "red")[int(r.integers(7))]
            F.box(S, x, x + w, S.g, S.g + h, z, z + d, M[k], faces=("top", "px", "nx", "pz", "nz"))
            if w > 3.4:
                rect(S, F, x + 0.5, z + 0.4, x + w * 0.5, z + d - 0.4, S.g + h + STEP * 0.6, M["night"])
        x += w + 1.0 + 5.0 * r.random()


def lattice(S, M, keep):
    """Structural ribs of the wall: level and upright beams wherever nothing else stands."""
    level = S.wall == "W"                                       # plan axis that becomes the height
    for along, lines, span in ((1, np.arange(24.0, 240.0, 36.0), (-206.0, 118.0) if level else (-130.0, 4.0)),
                               (0, np.arange(-190.0, 118.0, 38.0) if level else np.arange(-118.0, 4.0, 30.0), (10.0, 240.0))):
        for c in lines:
            def at(s):
                h, w = (c, s) if along else (s, c)
                return (X_W - h, w) if level else (w, Z_N - h)
            run = []
            for s in np.arange(span[0], span[1] + 3, 3.0):
                p = at(s)
                ok = s <= span[1] and point_in_polygon(*p, SLAB) and not any(point_in_polygon(*p, k) for k in keep)
                if ok:
                    run.append(s)
                    continue
                if len(run) > 4:
                    a, b = np.array(at(run[0])), np.array(at(run[-1]))
                    F = Frame(a, b - a)
                    L = float(np.linalg.norm(b - a))
                    F.box(S, 0, L, S.g, S.g + 1.3, -0.7, 0.7, M["slate"], faces=("top", "pz", "nz"))
                    units(S, M, F, 2.0, L - 6.0, 1.0, int(abs(c) * 7 + along))
                run = []


def rim(S, M):
    """A frame along the free edge of the slab, so the wall ends in a made edge against the sky."""
    p = np.array(SLAB, float)
    for i, (a, b) in enumerate(zip(p, np.roll(p, -1, 0))):
        L = float(np.linalg.norm(b - a))
        F = Frame(a, b - a)
        side = 1 if point_in_polygon(*F(L / 2, 0, 1.0)[[0, 2]], SLAB) else -1
        z0, z1 = sorted((0.0, side * 4.0))
        F.box(S, -1.0, L + 1.0, S.g, S.g + 3.0, z0, z1, M["dark"], faces=("top", "pz", "nz", "px", "nx"))
        for s in np.arange(6.0, L - 8.0, 22.0):
            rect(S, F, s, side * 1.2, s + 8.0, side * 2.8, S.g + 3.0 + STEP, M["acid" if int(s) % 3 else "red"])


def hinge(S, M):
    """Barrels where the ground turns up and a hazard line above them."""
    lo, hi = (-200.0, 117.0) if S.wall == "W" else (-124.0, 2.0)
    P3 = (lambda h, y, s: np.array([X_W - h, y, s])) if S.wall == "W" else (lambda h, y, s: np.array([s, y, Z_N - h]))   # noqa: E731
    for s in np.arange(lo + 4, hi - 14, 24.0):
        W.lathe(S, P3(1.6, S.g + 1.0, s), P3(1.6, S.g + 1.0, s + 1), [(0, 0, M["dark"]), (0, 1.9, M["dark"]), (15, 1.9, M["acid"]), (15, 2.2, M["acid"]), (17, 2.2, M["acid"]), (17, 0, None)],
                M["dark"], seg=8)
    P = TD.Plane(S, P3(0, S.g + STEP, 0), S.right, np.cross(UP, S.right))
    a, b = (-hi, -lo) if S.wall == "W" else (lo, hi)
    P.rect(a, 5.0, b, 8.4, M["night"], 0.0)
    P.stripes(a, 5.4, b, 8.0, M["acid"], 2.2, 5.4, 1.0, STEP)


def west(S, M):
    y = S.g
    S.tile = TILE_SLAB
    S.poly(SLAB, y, M["base"])
    S.tile = TILE
    houses = [(-159.8, -180.7, 86.0, 21.5, 133.0), (-139.0, -133.9, 42.3, 19.5, 78.0), (-279.3, -69.7, 53.4, 14.0, 136.5), (-283.8, 74.7, 40.4, 12.5, 168.0),
              (-281.1, 95.8, 42.3, 13.5, 167.0), (-235.8, 94.1, 39.7, 13.3, 166.0), (-222.4, 9.4, 73.6, 10.0, 76.0), (-256.5, -38.2, 19.1, 16.2, 164.0)]
    F = [frame(cx, cz, a) for cx, cz, _, _, a in houses]
    keep = [[f(x, 0, z)[[0, 2]] for x, z in ((-L / 2 - 3, -D / 2 - 3), (L / 2 + 3, -D / 2 - 3), (L / 2 + 3, D / 2 + 3), (-L / 2 - 3, D / 2 + 3))]
            for f, (_, _, L, D, _) in zip(F, houses)]
    keep += [[RING(x, 0, z)[[0, 2]] for x, z in stadium(RING_R + 5)], PARK, YARD, BELT]
    lattice(S, M, keep)
    rim(S, M)
    hinge(S, M)
    # big coats of paint between the parts
    S.poly([(-124, -108), (-186, -108), (-206, -128), (-150, -152), (-124, -152)], y + STEP, M["white"])
    S.poly([(-196, 62), (-222, 88), (-226, 111), (-118, 111), (-118, 78), (-150, 90)], y + STEP, M["slate"])
    accelerator(S, M)
    radiator(S, M, F[6], 73.6, 9.0, y, 9.0, 15, "red", "F2")
    plant(S, M, F[0], 86.0, 21.5, y, 27.0, [(3, "white", "code", 1.0), (2, "dark", "fans", 0.86), (2, "acid", "hatch", 0.94), (2, "white", "unit", 0.9), (1.4, "red", "slats", 1.0)], "F1", 7)
    plant(S, M, F[1], 42.3, 19.5, y, 39.0, [(2, "slate", "fans", 0.88), (2.2, "white", "code", 1.0), (1, "red", "slats", 0.8)], "02", 10)
    plant(S, M, F[2], 53.4, 14.0, y, 15.0, [(2, "white", "code", 1.0), (2, "blue", "slats", 0.9), (1.6, "dark", "fans", 1.0), (1.6, "white", "hatch", 0.9)], "F3")
    plant(S, M, F[3], 40.4, 12.5, y, 14.0, [(1.4, "orange", "slats", 1.0), (2, "white", "code", 0.92), (1.4, "dark", "fans", 1.0)], "F5")
    plant(S, M, F[4], 42.3, 13.5, y, 14.0, [(1.6, "white", "unit", 0.92), (1.4, "dark", "fans", 1.0), (1.4, "acid", "hatch", 0.92)], "F6")
    plant(S, M, F[5], 39.7, 13.3, y, 14.0, [(1.6, "dark", "fans", 1.0), (1.8, "white", "code", 0.94), (1, "blue", "slats", 1.0)], "F7")
    plant(S, M, F[7], 19.1, 16.2, y, 8.0, [(1, "white", "fans", 1.0), (0.7, "red", "slats", 0.85)], None, 1)
    trunks(S, M)
    n = sensors(S, M, PARK, y, 11.0, ("white", "base", "base", "white", "slate", "slate", "acid", "red"), 7)
    n += sensors(S, M, BELT, y, 11.0, ("white", "base", "slate", "acid"), 11, keep=keep[:1])
    S.poly(YARD, y + STEP, M["dark"])
    dish(S, M, -229.0, -99.0, 15.0)
    return n


def trunks(S, M):
    y = S.g
    for pts, w in ROADS:
        path_strip(S, pts, w, y + 2 * STEP, M["dark"])
        dashes(S, pts, 0.8, y + 3 * STEP, M["acid"], 7.0, 7.0)
        pipe(S, pts, w / 2 + 2.0, 1.2, y + 2.2, M["ice"], M, M["white"])
        pipe(S, pts, w / 2 + 4.4, 0.7, y + 1.8, M["red"], M)
        for i, (a, b) in enumerate(zip(pts, pts[1:])):
            L = float(np.hypot(b[0] - a[0], b[1] - a[1]))
            units(S, M, Frame(a, (b[0] - a[0], b[1] - a[1])), 3.0, L - 6.0, -w / 2 - 4.0, 31 + i + int(w), 0.7)


def north(S, M):
    y = S.g
    S.tile = TILE_SLAB
    S.poly(SLAB, y, M["base"])
    S.tile = TILE
    A01, A12 = frame(-95.2, -231.4, 135.5), frame(-71.5, -268.9, 49.0)
    P01, P02 = frame(-60.1, -222.0, 134.0), frame(-76.5, -234.5, 134.0)
    box = lambda f, L, D: [f(x, 0, z)[[0, 2]] for x, z in ((-L / 2, -D / 2), (L / 2, -D / 2), (L / 2, D / 2), (-L / 2, D / 2))]      # noqa: E731
    keep = [box(A01, 64, 20), box(P01, 70, 34), box(P02, 60, 14), box(A12, 20, 17), GROVE]
    lattice(S, M, keep)
    rim(S, M)
    hinge(S, M)
    S.poly([(-30, -200), (0, -200), (-1.5, -202), (-31, -239), (-44, -226)], y + STEP, M["white"])
    n = sensors(S, M, GROVE, y, 11.0, ("white", "base", "slate", "acid", "red"), 5, keep=keep[:4])
    plant(S, M, A01, 58.8, 14.4, y, 15.0, [(1.4, "red", "slats", 1.0), (2.2, "white", "code", 0.94), (1.6, "dark", "fans", 1.0), (1.6, "white", "unit", 0.94)], "F8")
    plant(S, M, A12, 14.6, 11.4, y, 7.0, [(1, "acid", "hatch", 1.0)], None, 1)
    radiator(S, M, P02, 51.6, 5.4, y, 7.0, 13, "blue", "F9")
    # the basin: a pale tank with four drums and a gantry
    pod(S, P01, -32, 32, y, y + 1.6, -13, 13, M["dark"], 0.4)
    rect(S, P01, -29, -10.5, 29, 10.5, y + 1.6 + STEP, M["ice"])
    for i in range(1, 6):
        rect(S, P01, -29, -10.5 + 3.5 * i - 0.25, 29, -10.5 + 3.5 * i + 0.25, y + 1.6 + 2 * STEP, M["white"])
    for i, x in enumerate((-21.0, -7.0, 7.0, 21.0)):
        a = P01(x, y + 1.6, 0)
        W.lathe(S, a, a + UP, [(0, 5.8, M["white"]), (5.5, 5.8, M["red" if i == 2 else "slate"]), (7, 5.8, M["white"]), (8.4, 4.8, M["night"]), (7.4, 3.6, M["night"]), (7.4, 0, None)], M["white"], seg=12)
        rect(S, P01, x - 3.4, -0.5, x + 3.4, 0.5, y + 1.6 + 7.4 + STEP, M["slate"])
    for x in (-14.0, 14.0):
        P01.box(S, x - 0.8, x + 0.8, y + 10.6, y + 12.0, -14, 14, M["slate"], faces=("top", "px", "nx", "pz", "nz"))
        for z in (-13.4, 13.4):
            P01.box(S, x - 0.8, x + 0.8, y, y + 10.6, z - 0.6, z + 0.6, M["dark"], faces=("px", "nx", "pz", "nz"))
    pipe(S, [(-22, -196), (-22, -206), (-36, -221)], 0.0, 1.2, y + 2.2, M["ice"], M, M["white"])
    return n


# ------------------------------------------------------------------ run
def paints():
    image = K._image("FD_panels", RW._panels(512))
    lum = float(np.mean(np.array(image.pixels[:]).reshape(-1, 4)[:, :3]))
    M = {}
    for key, (hexc, rough) in PAINTS.items():
        m = RCP._material(f"{PRE}_{key}", hexc, 0.05, rough, image, kind="hero")
        m["lockdown_tint"] = [float(min(1.0, v / lum)) for v in RCP._lin(hexc)]
        M[key] = m
    return M


def run():
    scene = bpy.context.scene
    for k, g in GLYPHS.items():
        TD.GLYPHS.setdefault(k, g)
    coll = bpy.data.collections.get(COLL)
    if coll is None:
        coll = bpy.data.collections.new(COLL)
        scene.collection.children.link(coll)
    for o in list(coll.objects):
        bpy.data.objects.remove(o)
    hidden = 0
    for o in scene.objects:                                      # the old campus on the walls
        if o.get("lockdown_fold") in ("W", "N") and not o.hide_render:
            o.hide_render = True
            hidden += 1
    M, ring, report = paints(), load_boundary(), {"hidden": hidden, "triangles": {}, "sensors": {}}
    for wall, build in (("W", west), ("N", north)):
        S = Skin(wall)
        report["sensors"][wall] = build(S, M)
        in_ = (2.0, 0.0) if wall == "W" else (0.0, 2.0)          # a hand's breadth over the line is no obstacle
        low = [f for f in S.faces if min(S.verts[i][1] for i in f) < CLEARANCE
               and any(point_in_polygon(S.verts[i][0] - in_[0], S.verts[i][2] - in_[1], ring) for i in f) and max(S.verts[i][1] for i in f) > 0.5]
        assert not low, f"{wall} wall: {len(low)} faces hang into the play area, e.g. {[S.verts[i] for i in low[0]]}"
        o = S.build(f"{PRE}_{wall}_折叠区外貌", coll)
        o["lockdown_physics"], o["lockdown_fold"], o["lockdown_recipe"] = "none", wall, "hero"
        report["triangles"][wall] = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if scene.get("lockdown_fold"):
        told = json.loads(scene["lockdown_fold"])
        told["skin"] = report
        scene["lockdown_fold"] = json.dumps(told, ensure_ascii=False)
    print("[fold works]", json.dumps(report, ensure_ascii=False), flush=True)
    return report


if __name__ == "__main__":
    args = script_args()
    run()
    if not bpy.app.driver_namespace.get("lockdown_in_memory"):
        bpy.ops.wm.save_as_mainfile(filepath=args[args.index("--out") + 1] if "--out" in args else bpy.data.filepath, compress=False)
