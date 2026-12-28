"""Building blocks of west_works.py: swept shells with rounded corners, pierced walls, ring frames, tubes,
the district's worn paints and the simple hidden boxes that carry physics. Game space, metres, y up."""
import math
import os
import sys

import bmesh
import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import recipe as RCP  # noqa: E402
import style_kit as K  # noqa: E402
import tower_district as TD  # noqa: E402

UP = np.array([0.0, 1.0, 0.0])
Y0 = 0.46
TILE = 8.0                                 # metres per repeat of the wear map


# ------------------------------------------------------------------ paints
def _noise(rng, h, w, fy, fx, octaves=4):
    """Tileable value noise, 0..1."""
    out, amp, total = np.zeros((h, w)), 1.0, 0.0
    for _ in range(octaves):
        g = rng.random((fy, fx))
        y, x = np.arange(h) / h * fy, np.arange(w) / w * fx
        yi, xi = y.astype(int), x.astype(int)
        ty, tx = y - yi, x - xi
        ty, tx = (ty * ty * (3 - 2 * ty))[:, None], (tx * tx * (3 - 2 * tx))[None]
        a, b = g[yi % fy][:, xi % fx], g[yi % fy][:, (xi + 1) % fx]
        c, d = g[(yi + 1) % fy][:, xi % fx], g[(yi + 1) % fy][:, (xi + 1) % fx]
        out += amp * ((a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty)
        total += amp
        amp, fy, fx = amp * 0.5, min(fy * 2, h), min(fx * 2, w)
    return out / total


def _wear(n=1024):
    """Shared wear map, close to white: run-off streaks, soft blotches, scuffs and faint panel joints."""
    r = np.random.default_rng(909)
    streak = _noise(r, n, n, 3, 96, 3)
    fade = _noise(r, n, n, 6, 12, 3)
    blotch = _noise(r, n, n, 5, 5, 5)
    fine = _noise(r, n, n, 48, 48, 3)
    v = 1.0 - 0.17 * np.clip((streak - 0.50) * 2.6, 0, 1) * np.clip((fade - 0.38) * 2.0, 0, 1)
    v -= 0.07 * np.clip((blotch - 0.45) * 2, 0, 1) + 0.05 * (fine - 0.5)
    scuff = _noise(r, n, n, 60, 90, 2) * _noise(r, n, n, 5, 7, 4)       # small chips, in a few places only
    v -= 0.16 * np.clip((scuff - 0.47) * 14, 0, 1)
    q = n // 4                             # joints every two metres, a bolt row beside each second one
    for k in range(4):
        v[k * q:k * q + 2] -= 0.16
        v[:, k * q:k * q + 2] -= 0.13
        v[k * q + 2:k * q + 4] += 0.04
    v = np.round(np.clip(v, 0.45, 1.0) * 48) / 48        # few levels: the lossless map stays small
    warm = (1.0 - v)[..., None] * np.array([0.0, 0.03, 0.10])
    return np.concatenate([np.clip(v[..., None] - warm, 0, 1), np.ones((n, n, 1))], 2)


def _rust(h=768, w=768):
    """Slab panel: pale at the top, burnt orange at the foot, long run-off. Not tiled."""
    r = np.random.default_rng(911)
    t = np.linspace(0, 1, h)[:, None]                    # 0 = top row
    t = np.clip(t + 0.22 * (_noise(r, h, w, 4, 7, 4) - 0.5) + 0.10 * (_noise(r, h, w, 2, 90, 3) - 0.5), 0, 1)
    stops = [(0.0, (0.80, 0.74, 0.70)), (0.38, (0.83, 0.66, 0.56)), (0.66, (0.86, 0.50, 0.27)), (1.0, (0.76, 0.33, 0.09))]
    x = [s[0] for s in stops]
    rgb = np.stack([np.interp(t, x, [s[1][k] for s in stops]) for k in range(3)], 2)
    run = np.clip((_noise(r, h, w, 2, 110, 3) - 0.52) * 3.4, 0, 1) * np.clip((_noise(r, h, w, 5, 9, 3) - 0.3) * 1.8, 0, 1)
    rgb *= (1 - 0.26 * run)[..., None]
    chip = _noise(r, h, w, 60, 130, 2) * np.clip(_noise(r, h, w, 5, 6, 3) * 1.5 - 0.35, 0, 1)
    m = np.clip((chip - 0.56) * 16, 0, 1)[..., None] * 0.7
    rgb = rgb * (1 - m) + np.array([0.33, 0.42, 0.46]) * m
    rgb = np.round(rgb * 40) / 40
    return np.concatenate([np.clip(rgb, 0, 1), np.ones((h, w, 1))], 2)


def _perforated(n=128):
    """One metre of punched sheet."""
    v = np.full((n, n), 0.86)
    y, x = np.mgrid[0:n, 0:n] + 0.5
    p = n / 8
    row = np.floor(y / p)
    d = np.hypot((x + (row % 2) * p / 2) % p - p / 2, y % p - p / 2)
    v[d < p * 0.24] = 0.10
    v[:2], v[:, :2] = 0.5, 0.5
    return np.concatenate([np.repeat(v[..., None], 3, 2), np.ones((n, n, 1))], 2)


def paints():
    """-> dict of materials: the shared RCP_ paints plus the worn ones of this district."""
    M = dict(RCP.materials())
    wear, rust, perf = K._image("WW_wear", _wear()), K._image("WW_rust", _rust()), K._image("WW_perforated", _perforated())

    def worn(key, hexc, rough=0.55, metal=0.1, image=wear, lift=1.10):
        m = RCP._material(f"WW_{key}", hexc, metal, rough, image, kind="hero")
        c = [min(1.0, v * lift) for v in RCP._lin(hexc)]
        m["lockdown_tint"] = [float(v) for v in c]
        M["w_" + key] = m

    for key, hexc, rough, metal in (("acid", "#c8de16", 0.46, 0.08), ("bone", "#e2e4e1", 0.52, 0.08), ("dark", "#30363e", 0.50, 0.15),
                                    ("pipe", "#8e999f", 0.40, 0.30), ("blue", "#2450cc", 0.38, 0.05), ("orange", "#f0701c", 0.46, 0.10),
                                    ("concrete", "#bdbcb4", 0.80, 0.0), ("teal", "#2fa59d", 0.48, 0.08), ("grey", "#747b83", 0.62, 0.10),
                                    ("night", "#1c2026", 0.55, 0.10), ("green", "#1f9e4c", 0.42, 0.08)):
        worn(key, hexc, rough, metal)
    worn("rust", "#ffffff", 0.62, 0.05, rust, 1.0)
    worn("perf", "#dfe3e4", 0.5, 0.2, perf, 1.1)
    worn("perfdark", "#565e68", 0.5, 0.25, perf, 1.1)
    M["pane"] = K.material("WW_深色窗带", "#0d151c", 0.10, 0.55)
    M["ball"] = K.material("WW_球罐白", "#e8e9e6", 0.42, 0.02)
    M["hose"] = K.material("WW_红色软管", "#d92a26", 0.40, 0.02)
    M["rubber"] = K.material("WW_橡胶黑", "#17191c", 0.62, 0.02)
    for k in ("pane", "ball", "hose", "rubber"):
        M[k]["lockdown_recipe"] = "hero"
    M["lamp"] = bpy.data.materials["MX_灯带_白"]
    M["warm"] = bpy.data.materials["MX_灯带_UG_灯板"]
    M["glow"] = bpy.data.materials["MX_灯带_酸绿"]
    M["sky"] = bpy.data.materials["MX_天窗_发光玻璃"]
    return M


# ------------------------------------------------------------------ meshes and frames
class Mesh(K.Mesh):
    """style_kit.Mesh whose faces take the district's tile size unless a face brings exact UVs."""

    def face(self, pts, mat, uv=None, uv_scale=1.0, exact=False):
        n = getattr(mat, "name", "")
        super().face(pts, mat, uv if exact else None, 1.0 if n.startswith("WW_perf") else TILE)

    def smooth(self, name, coll, angle=38.0):
        o = self.build(name, coll)
        if o is None:
            return None
        TD._weld(o)
        me = o.data
        me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
        me.set_sharp_from_angle(angle=math.radians(angle))
        me.update()
        return o


class Frame:
    """Local axes on plan: x along `ex`, z a quarter turn to its right (south when x is east)."""

    def __init__(self, origin, ex):
        self.o = np.array([origin[0], 0.0, origin[1]], float)
        e = np.array(ex, float) / math.hypot(*ex)
        self.x, self.z = np.array([e[0], 0.0, e[1]]), np.array([-e[1], 0.0, e[0]])
        self.yaw = math.atan2(-e[1], e[0])

    def __call__(self, x, y, z):
        return self.o + self.x * x + self.z * z + UP * y

    def local(self, p):
        q = np.asarray(p, float) - self.o
        return np.stack([q @ self.x, q[..., 1], q @ self.z], -1)

    def box(self, mesh, x0, x1, y0, y1, z0, z1, mat, faces="all", mats=None):
        mesh.box(self((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), mat, self.yaw,
                 faces=faces, mats=mats)

    def plane(self, mesh, face, at, s=0.0):
        """Wall plane seen from side `face` (N S E W of the frame); s runs left to right for that viewer
        and is 0 at local coordinate `s` of the other axis."""
        n, r, o = {"N": (-self.z, -self.x, self(s, 0, at)), "S": (self.z, self.x, self(s, 0, at)),
                   "E": (self.x, -self.z, self(at, 0, s)), "W": (-self.x, self.z, self(at, 0, s))}[face]
        return TD.Plane(mesh, o, r)

    def floor(self, mesh, y, down=False):
        """Horizontal plane: s = local x, v = -z (seen from above) or +z (seen from below)."""
        return TD.Plane(mesh, self(0, y, 0), self.x, self.z if down else -self.z)


def flat(mesh, pts, y, mat, up=True):
    """Horizontal n-gon from game (x, z) points, either winding."""
    p = np.array([(q[0], y, q[-1]) for q in pts], float)
    x, z = p[:, 0], p[:, 2]
    a = np.sum(x * np.roll(z, -1) - np.roll(x, -1) * z)        # > 0: turns from +x to +z, i.e. faces down
    if (a > 0) == up:
        p = p[::-1]
    mesh.face(p, mat)


class Path:
    """Plan polyline with rounded corners, travelled left to right for an outside viewer; `n` points outwards."""

    def __init__(self, pts, radii, step=7.5):
        P = [np.array(p, float) for p in pts]
        out, nrm = [], []

        def normal(u):
            return np.array([-u[1], u[0]])
        for i, p in enumerate(P):
            r = radii[i]
            if i in (0, len(P) - 1) or r <= 0:
                u = P[1] - P[0] if i == 0 else P[i] - P[i - 1]
                out.append(p)
                nrm.append(normal(u / np.linalg.norm(u)))
                continue
            u1, u2 = p - P[i - 1], P[i + 1] - p
            u1, u2 = u1 / np.linalg.norm(u1), u2 / np.linalg.norm(u2)
            th = math.atan2(u1[0] * u2[1] - u1[1] * u2[0], u1 @ u2)
            n1 = normal(u1)
            sign = -1.0 if th < 0 else 1.0                     # th < 0: the wall turns away from the viewer
            t = r * math.tan(abs(th) / 2)
            c = p - u1 * t + n1 * r * sign
            k = max(2, int(math.ceil(math.degrees(abs(th)) / step)))
            for j in range(k + 1):
                a = th * j / k
                nn = np.array([n1[0] * math.cos(a) - n1[1] * math.sin(a), n1[0] * math.sin(a) + n1[1] * math.cos(a)])
                out.append(c - nn * r * sign)
                nrm.append(nn)
        self.p, self.n = np.array(out), np.array(nrm)
        self.s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(self.p, axis=0), axis=1))])
        self.len = float(self.s[-1])

    def at(self, s):
        """(point, normal, tangent) on plan at arc length s."""
        i = int(np.clip(np.searchsorted(self.s, s, "right") - 1, 0, len(self.s) - 2))
        k = (s - self.s[i]) / max(1e-9, self.s[i + 1] - self.s[i])
        n = self.n[i] * (1 - k) + self.n[i + 1] * k
        n = n / np.linalg.norm(n)
        return self.p[i] + (self.p[i + 1] - self.p[i]) * k, n, np.array([n[1], -n[0]])

    def cut(self, s0, s1):
        """Same path between two arc lengths."""
        q = object.__new__(Path)
        keep = [s0] + [s for s in self.s if s0 + 1e-3 < s < s1 - 1e-3] + [s1]
        a = [self.at(s) for s in keep]
        q.p, q.n, q.s, q.len = np.array([x[0] for x in a]), np.array([x[1] for x in a]), np.array(keep) - s0, s1 - s0
        return q

    def ring(self, d):
        return self.p + self.n * d

    def pt(self, s, y, d=0.0):
        p, n, _ = self.at(s)
        p = p + n * d
        return np.array([p[0], y, p[1]])

    def plane(self, mesh, s0, d=0.0):
        """Flat plane tangent to a straight stretch, s counted from s0."""
        p, n, t = self.at(s0)
        return TD.Plane(mesh, (p[0] + n[0] * d, 0.0, p[1] + n[1] * d), (t[0], 0.0, t[1]))


def sweep(mesh, path, prof, mats, flip=False, skip=None):
    """Profile [(offset, y)...] carried along the path; mats per profile segment (one or a list)."""
    R = [np.stack([path.p[:, 0] + path.n[:, 0] * d, np.full(len(path.p), y), path.p[:, 1] + path.n[:, 1] * d], 1) for d, y in prof]
    for j in range(len(prof) - 1):
        m = mats[j] if isinstance(mats, (list, tuple)) else mats
        if m is None:
            continue
        v0, v1 = (sum(math.dist(prof[k], prof[k + 1]) for k in range(e)) + prof[0][1] for e in (j, j + 1))
        for i in range(len(path.p) - 1):
            if skip and skip(j, (path.s[i] + path.s[i + 1]) / 2):
                continue
            q = [R[j][i], R[j][i + 1], R[j + 1][i + 1], R[j + 1][i]]
            uv = [(path.s[i] / TILE, v0 / TILE), (path.s[i + 1] / TILE, v0 / TILE), (path.s[i + 1] / TILE, v1 / TILE), (path.s[i] / TILE, v1 / TILE)]
            keep = [k for k in range(4) if np.linalg.norm(q[k] - q[k - 1]) > 1e-4]
            if len(keep) < 3:
                continue
            q, uv = [q[k] for k in keep], [uv[k] for k in keep]
            mesh.face(q[::-1] if flip else q, m, uv[::-1] if flip else uv, exact=True)


def cap(mesh, path, end, prof, inner, mat):
    """Closes a swept shell at its start (0) or end (1): the profile's outline back to offset `inner`."""
    s = 0.0 if end == 0 else path.len
    pts = [path.pt(s, y, d) for d, y in prof]
    pts += [path.pt(s, prof[-1][1], inner), path.pt(s, prof[0][1], inner)]
    mesh.face(pts if end == 0 else pts[::-1], mat)
    # seen from before the start the outline runs clockwise, hence the orientation test
    n = np.cross(np.subtract(pts[1], pts[0]), np.subtract(pts[2], pts[0]))
    return n


def outline(path, d, inner):
    """Plan polygon between a path offset and given inner corner points."""
    return [tuple(q) for q in path.ring(d)] + [tuple(q) for q in inner]


# ------------------------------------------------------------------ walls with holes
def hole_loop(h, lo=None, grow=0.0, step=15):
    """Rounded opening (s0, s1, y0, y1, r) as points and outward normals, counter-clockwise for the viewer.
    Open at the foot when y0 is not above `lo`."""
    a, b, c, d, r = h
    open_ = lo is not None and c <= lo + 0.01
    pts = []

    def arc(cx, cy, t0):
        for t in np.radians(np.arange(t0, t0 + 90.1, step)):
            n = (math.cos(t), math.sin(t))
            pts.append(((cx + n[0] * (r + grow), cy + n[1] * (r + grow)), n))
    if open_:
        pts.append(((b + grow, c), (1.0, 0.0)))
    else:
        arc(b - r, c + r, -90)
    arc(b - r, d - r, 0)
    arc(a + r, d - r, 90)
    if open_:
        pts.append(((a - grow, c), (-1.0, 0.0)))
    else:
        arc(a + r, c + r, 180)
        pts.append(pts[0])
    return pts


def pierced(mesh, P, s0, s1, lo, hi, holes, mat, flip=False, extra=(), out=0.0, uvbox=None):
    """Wall from lo to hi (numbers or functions of s) with rounded openings. uvbox = (s0, y0, s1, y1) maps one
    picture over that rectangle."""
    f = (lambda v: v if callable(v) else (lambda s: v))
    lo, hi = f(lo), f(hi)
    br = {round(s0, 4), round(s1, 4)} | {round(e, 4) for e in extra if s0 < e < s1}
    for a, b, c, d, r in holes:
        for t in np.radians(np.arange(0, 90.1, 15)):
            k = r * (1 - math.cos(t))
            br |= {round(a + k, 4), round(b - k, 4)}
    br = sorted(b for b in br if s0 - 1e-4 <= b <= s1 + 1e-4)
    for sa, sb in zip(br, br[1:]):
        if sb - sa < 1e-3:
            continue
        mid = (sa + sb) / 2

        def edge(h, s):
            a, b, c, d, r = h
            e = min(max(s - a, 0), max(b - s, 0))
            dy = r - math.sqrt(max(0.0, r * r - (r - e) ** 2)) if e < r else 0.0
            return (c + dy if c > lo(s) + 0.01 else c), d - dy
        act = sorted((h for h in holes if h[0] < mid < h[1]), key=lambda h: h[2])
        A = [lo(sa)] + [v for h in act for v in edge(h, sa)] + [hi(sa)]
        B = [lo(sb)] + [v for h in act for v in edge(h, sb)] + [hi(sb)]
        for k in range(0, len(A), 2):
            if A[k + 1] - A[k] < 1e-3 and B[k + 1] - B[k] < 1e-3:
                continue
            q = [(sa, A[k]), (sb, B[k]), (sb, B[k + 1]), (sa, A[k + 1])]
            q = [p for i, p in enumerate(q) if math.dist(p, q[i - 1]) > 1e-4]
            if len(q) < 3:
                continue
            uv = None
            if uvbox:
                uv = [((s - uvbox[0]) / (uvbox[2] - uvbox[0]), (y - uvbox[1]) / (uvbox[3] - uvbox[1])) for s, y in q]
            pts = [P.at(s, y, out) for s, y in q]
            mesh.face(pts[::-1] if flip else pts, mat, (uv[::-1] if flip else uv) if uv else None, exact=uv is not None)


def ring(mesh, P, h, w, front, back, mat, inner=None, lo=None, closed=True, grow=0.0, step=15):
    """Frame of width w around an opening, from `back` to `front` along the plane's normal."""
    a, b = hole_loop(h, lo, grow, step), hole_loop(h, lo, grow + w, step)
    for (p0, _), (p1, _), (q0, _), (q1, _) in zip(a, a[1:], b, b[1:]):
        def at(p, o):
            return P.at(p[0], p[1], o)
        mesh.face([at(p0, front), at(q0, front), at(q1, front), at(p1, front)], mat)
        mesh.face([at(p0, back), at(p0, front), at(p1, front), at(p1, back)], inner or mat)
        mesh.face([at(q0, front), at(q0, back), at(q1, back), at(q1, front)], mat)
        if closed:
            mesh.face([at(p1, back), at(q1, back), at(q0, back), at(p0, back)], mat)


# ------------------------------------------------------------------ round things
def tube(mesh, pts, r, mat, seg=8, every=0, band=None, caps=False):
    """Pipe along a polyline with a frame carried along (no twist at vertical runs)."""
    P = np.asarray(pts, float)
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1)[:, None]
    ref = UP if abs(T[0][1]) < 0.9 else np.array([1.0, 0.0, 0.0])
    a = np.cross(T[0], ref)
    rings, cum = [], np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    for p, t in zip(P, T):
        a = a - t * (a @ t)
        a /= np.linalg.norm(a)
        b = np.cross(t, a)
        rr = r(len(rings)) if callable(r) else r
        rings.append([p + rr * (a * math.cos(k) + b * math.sin(k)) for k in np.linspace(0, 2 * math.pi, seg, False)])
    for i in range(len(P) - 1):
        m = band if band is not None and every and i % every == every - 1 else mat
        for j in range(seg):
            k = (j + 1) % seg
            uv = [(j / seg * 0.4, cum[i] / TILE), ((j + 1) / seg * 0.4, cum[i] / TILE), ((j + 1) / seg * 0.4, cum[i + 1] / TILE), (j / seg * 0.4, cum[i + 1] / TILE)]
            mesh.face([rings[i][j], rings[i][k], rings[i + 1][k], rings[i + 1][j]], m, uv, exact=True)
    if caps:
        mesh.face(rings[0][::-1], mat)
        mesh.face(rings[-1], mat)


def bend(pts, r=0.5, n=5):
    """Polyline with its corners rounded by quadratic arcs of reach r."""
    P = [np.asarray(p, float) for p in pts]
    out = [P[0]]
    for a, b, c in zip(P, P[1:], P[2:]):
        u, v = a - b, c - b
        k = min(r, np.linalg.norm(u) / 2.01, np.linalg.norm(v) / 2.01)
        p, q = b + u / np.linalg.norm(u) * k, b + v / np.linalg.norm(v) * k
        out += [(1 - t) ** 2 * p + 2 * t * (1 - t) * b + t * t * q for t in np.linspace(0, 1, n)]
    return out + [P[-1]]


def sag(a, b, drop, n=10):
    """Hanging cable between two points."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    return [a + (b - a) * t - UP * drop * 4 * t * (1 - t) for t in np.linspace(0, 1, n + 1)]


def ball(mesh, c, r, mat, rows=7, cols=12):
    c = np.asarray(c, float)

    def P(i, j):
        a, b = math.pi * i / rows, 2 * math.pi * j / cols
        return c + r * np.array([math.sin(a) * math.cos(b), math.cos(a), math.sin(a) * math.sin(b)])
    for i in range(rows):
        for j in range(cols):
            q = [P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j)]
            mesh.face(q if 0 < i < rows - 1 else ([q[0], q[2], q[3]] if i == 0 else [q[0], q[1], q[2]]), mat)


def lathe(mesh, a, b, prof, mat, seg=14):
    """Turned body on the axis a -> b; prof = [(t along the axis in metres, radius, paint)...]."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    ax = (b - a) / np.linalg.norm(b - a)
    u = np.cross(ax, UP if abs(ax[1]) < 0.9 else np.array([1.0, 0, 0]))
    u /= np.linalg.norm(u)
    v = np.cross(ax, u)
    t = np.linspace(0, 2 * math.pi, seg + 1)
    for (h0, r0, m), (h1, r1, _) in zip(prof, prof[1:]):
        for t0, t1 in zip(t, t[1:]):
            q = [a + ax * h + (u * math.cos(k) + v * math.sin(k)) * r for h, r, k in ((h0, r0, t0), (h0, r0, t1), (h1, r1, t1), (h1, r1, t0))]
            q = [p for i, p in enumerate(q) if np.linalg.norm(p - q[i - 1]) > 1e-4]
            if len(q) >= 3:
                mesh.face(q, m or mat)


# ------------------------------------------------------------------ hidden physics
def wall_boxes(mesh, path, d0, d1, y0, y1, mat, s0=None, s1=None):
    """Boxes on the chords of a path between two offsets."""
    q = path if s0 is None else path.cut(s0, s1)
    for i in range(len(q.p) - 1):
        a, b = q.p[i], q.p[i + 1]
        L = float(np.linalg.norm(b - a))
        if L < 1e-3:
            continue
        t, n = (b - a) / L, q.n[i] + q.n[i + 1]
        n = n / np.linalg.norm(n)
        c = (a + b) / 2 + n * (d0 + d1) / 2
        mesh.box((c[0], (y0 + y1) / 2, c[1]), (L, y1 - y0, abs(d1 - d0)), mat, math.atan2(-t[1], t[0]))


def slope(mesh, a, b, width, thick, mat):
    """Walkable incline from a to b (centre line of its top) with an underside."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    u = np.array([b[0] - a[0], 0, b[2] - a[2]])
    r = np.cross(u / np.linalg.norm(u), UP) * width / 2
    q = [a - r, a + r, b + r, b - r]
    if np.cross(q[1] - q[0], q[2] - q[0])[1] < 0:
        q = q[::-1]
    w = [p - UP * thick for p in q]
    mesh.face(q, mat)
    mesh.face(w[::-1], mat)
    for i in range(4):
        j = (i + 1) % 4
        mesh.face([w[i], w[j], q[j], q[i]], mat)


def bake(mesh, name, coll, source_of):
    """Hidden proxy that gives `source_of` its colliders and floors."""
    p = mesh.build(name, coll)
    if p is None or source_of is None:
        return None
    TD._weld(p)
    p.hide_render = True
    source_of["lockdown_physics_source"] = p.name
    return p
