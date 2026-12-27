"""The relay tower's district (E2 court: tower, B08, B08b, B08c) for the Lockdown play area.

Runs inside Blender after ground_level.py (its marks lie on the unified ground at y = 0.46):

  paint      the wing walls get large fields of acid, teal, bone white and charcoal. The wall faces are cut
             along the field edges and re-pointed at the shared RCP_ paints, as colour_blocks.py does; physics
             never moves (legacy objects stay legacy, other cut objects keep their uncut mesh as source)
  graphics   black supergraphics, stencil codes, hazard fields, cladding plates, doors and cabinets, all
             drawn as flat geometry in RCP_ paints: no new material, no new texture
  tower      clad plinth, core and pillars, deck fascia, two hung ducts, cable falls and ground runs
  rails      thin posts and rails around the tower deck, open where OPENINGS says so; the scaffold's own rails and stairs are repainted, stairs get hazard treads
  yard       zebra, arrows, bay numbers on the ground; crates, tanks and barriers as cover

Walkable surfaces keep their height. Only the deck rails (rail colliders) and the yard's cover add physics,
through simple hidden boxes; every prop is dropped if anything already stands on its footprint.
`run()` can be repeated: it rebuilds its own collection and repaints by position.

  Blender -b x.blend --python tools/map/tower_district.py -- --out y.blend
"""
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import OFFSET_X, OFFSET_Y, STYLED_BLEND, script_args, to_blender, world_matrix  # noqa: E402
from meshdata import extract  # noqa: E402
import colour_blocks as CB  # noqa: E402
import recipe as RCP  # noqa: E402
import style_kit as K  # noqa: E402

COLL = "94_TOWER_塔区"
PRE = "TD"
Y0 = 0.46                                   # the unified ground, ground_level.py
UP = np.array([0.0, 1.0, 0.0])
OUT = 0.03                                  # graphics off their wall

# The tower's own frame (heroes.py): x north, z east, metres from the mast.
_O = np.array([53.53, 0.0, 35.39])
YAW = math.radians(106.29)
NORTH = np.array([math.cos(YAW), 0.0, -math.sin(YAW)])
EAST = np.array([math.sin(YAW), 0.0, math.cos(YAW)])


def log(*a):
    print("[tower]", *a, flush=True)


def L(x, y, z):
    return _O + NORTH * x + EAST * z + UP * y


# ------------------------------------------------------------------ flat drawing
def clip(poly, x0, y0, x1, y1):
    """Convex polygon cut to a rectangle."""
    for axis, v, keep in ((0, x0, 1), (0, x1, -1), (1, y0, 1), (1, y1, -1)):
        out = []
        for i, p in enumerate(poly):
            q = poly[i - 1]
            a, b = (q[axis] - v) * keep, (p[axis] - v) * keep
            if (a >= 0) != (b >= 0):
                k = a / (a - b)
                out.append((q[0] + (p[0] - q[0]) * k, q[1] + (p[1] - q[1]) * k))
            if b >= 0:
                out.append(p)
        poly = out
        if len(poly) < 3:
            return []
    return poly


# Stencil alphabet of the district: heavy strokes on a 4 x 6 grid, one narrow bridge cut in each letter.
_T, _B, _M = [(0, 4.7, 4, 6)], [(0, 0, 4, 1.3)], [(0, 2.35, 1.85, 3.65), (2.15, 2.35, 4, 3.65)]
_UL, _UR, _LL, _LR = [(0, 3.65, 1.3, 4.7)], [(2.7, 3.65, 4, 4.7)], [(0, 1.3, 1.3, 2.35)], [(2.7, 1.3, 4, 2.35)]
_STEM = [(0, 0, 1.3, 6)]
GLYPHS = {
    "0": [(0, 0, 1.3, 2.85), (0, 3.15, 1.3, 6), (2.7, 0, 4, 2.85), (2.7, 3.15, 4, 6), (1.3, 4.7, 2.7, 6), (1.3, 0, 2.7, 1.3)],
    "1": [(1.5, 0, 2.8, 6), (0.3, 4.7, 1.2, 6)],
    "2": _T + _UR + _M + _LL + _B, "3": _T + _UR + [(0.9, 2.35, 4, 3.65)] + _LR + _B,
    "4": [(0, 2.35, 1.3, 6), (1.3, 2.35, 2.4, 3.65), (2.7, 0, 4, 6)],
    "5": _T + _UL + _M + _LR + _B, "6": _T + _UL + _M + _LL + _LR + _B, "7": _T + [(2.7, 0, 4, 4.4)],
    "8": _T + _UL + _UR + _M + _LL + _LR + _B, "9": _T + _UL + _UR + _M + _LR + _B,
    "B": _STEM + [(1.6, 4.7, 3.4, 6), (2.7, 3.5, 4, 5.2), (1.6, 2.35, 3.4, 3.65), (2.7, 0.8, 4, 2.5), (1.6, 0, 3.4, 1.3)],
    "C": [(0, 0, 1.3, 2.85), (0, 3.15, 1.3, 6), (1.3, 4.7, 4, 6), (1.3, 0, 4, 1.3)],
    "E": _STEM + [(1.3, 4.7, 4, 6), (1.6, 2.35, 3.5, 3.65), (1.3, 0, 4, 1.3)],
}


class Plane:
    """A flat field: (s, v) metres along `right` and `up` from `origin`; right x up faces the viewer.
    On walls v is the world height, because the origin sits at y = 0."""

    def __init__(self, mesh, origin, right, up=UP, length=0.0, base=0.0):
        self.m, self.o, self.r, self.u = mesh, np.asarray(origin, float), np.asarray(right, float), np.asarray(up, float)
        self.n = np.cross(self.r, self.u)
        self.length, self.base = length, base

    def at(self, s, v, out=0.0):
        return self.o + self.r * s + self.u * v + self.n * (self.base + out)

    def poly(self, pts, mat, out=OUT):
        if len(pts) >= 3:
            self.m.face([self.at(s, v, out) for s, v in pts], mat)

    def rect(self, x0, y0, x1, y1, mat, out=OUT):
        self.poly([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], mat, out)

    def ring(self, cx, cy, r0, r1, mat, a0=0.0, a1=360.0, box=None, out=OUT, step=7.5):
        n = max(3, int(round(abs(a1 - a0) / step)))
        t = np.radians(np.linspace(a0, a1, n + 1))
        for a, b in zip(t, t[1:]):
            q = [(cx + r1 * math.cos(a), cy + r1 * math.sin(a)), (cx + r1 * math.cos(b), cy + r1 * math.sin(b))]
            q += [(cx + r0 * math.cos(b), cy + r0 * math.sin(b)), (cx + r0 * math.cos(a), cy + r0 * math.sin(a))] \
                if r0 > 0 else [(cx, cy)]
            self.poly(clip(q, *box) if box else q, mat, out)

    def stripes(self, x0, y0, x1, y1, mat, width=0.6, pitch=1.2, lean=1.0, out=OUT):
        """Diagonal bars across a rectangle; `lean` = run over rise."""
        h = (y1 - y0) * lean
        s = x0 - max(h, 0.0)
        while s < x1 + max(-h, 0.0):
            self.poly(clip([(s, y0), (s + width, y0), (s + width + h, y1), (s + h, y1)], x0, y0, x1, y1), mat, out)
            s += pitch

    def dots(self, x0, y0, nx, ny, pitch, r0, r1, mat, out=OUT):
        """A field of hexagons whose size runs from r0 to r1 along s (a phased array seen from afar)."""
        for i in range(nx):
            r = r0 + (r1 - r0) * i / max(1, nx - 1)
            for j in range(ny):
                cx, cy = x0 + pitch * (i + 0.5 * (j % 2)), y0 + pitch * 0.87 * j
                self.poly([(cx + r * math.cos(a), cy + r * math.sin(a)) for a in np.radians(np.arange(0, 360, 60))],
                          mat, out)

    def code(self, s, x, y, h, mat, out=OUT, gap=1.0):
        """Stencil lettering, `h` tall; returns its width."""
        k = h / 6.0
        for i, c in enumerate(s):
            for x0, y0, x1, y1 in GLYPHS.get(c, ()):
                a = x + (i * (4 + gap)) * k
                self.rect(a + x0 * k, y + y0 * k, a + x1 * k, y + y1 * k, mat, out)
        return (len(s) * (4 + gap) - gap) * k

    def chevron(self, x, y, w, h, mat, thick=None, out=OUT):
        """Arrow head pointing along +s."""
        t = thick or w * 0.45
        self.poly([(x, y), (x + t, y), (x + w, y + h / 2), (x + w - t, y + h / 2)], mat, out)
        self.poly([(x + w - t, y + h / 2), (x + w, y + h / 2), (x + t, y + h), (x, y + h)], mat, out)

    def slab(self, x0, y0, x1, y1, depth, mat, side=None):
        """A plate standing `depth` proud of the plane (front and four sides, no back)."""
        p = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        self.poly(p, mat, depth)
        for (a, b), (c, d) in zip(p, p[1:] + p[:1]):
            self.m.face([self.at(a, b, 0), self.at(c, d, 0), self.at(c, d, depth), self.at(a, b, depth)], side or mat)

    def clad(self, x0, y0, x1, y1, mat, pitch=3.0, gap=0.05, depth=0.05):
        """A run of cladding plates with open seams; returns the plane of their fronts."""
        n = max(1, int(round((x1 - x0) / pitch)))
        w = (x1 - x0) / n
        for i in range(n):
            self.slab(x0 + i * w + gap / 2, y0, x0 + (i + 1) * w - gap / 2, y1, depth, mat)
        return Plane(self.m, self.o, self.r, self.u, self.length, self.base + depth)


# ------------------------------------------------------------------ walls
class Wall:
    """One wall plane of the wings. a -> b in game (x, z), left to right as seen from outside."""

    def __init__(self, key, a, b, y0, y1, names):
        self.key, self.names, self.y0, self.y1 = key, names, y0, y1
        a, b = np.array(a, float), np.array(b, float)
        self.len = float(np.linalg.norm(b - a))
        self.u = (b - a) / self.len
        self.n = np.array([-self.u[1], self.u[0]])       # right x up
        self.a = a

    def field(self):
        return {"o": self.a, "u": self.u, "n": self.n, "t0": 0.0, "t1": self.len, "ground": self.y0, "top": self.y1}

    def plane(self, mesh, out=0.0):
        return Plane(mesh, (self.a[0], 0.0, self.a[1]), (self.u[0], 0.0, self.u[1]), length=self.len, base=out)


B08, B08B, B08C = "V32_B08_贴平无窗主体", "V32_B08b_贴平无窗主体", "V32_B08c_贴平无窗主体"
SKIN = "V26_二教南立面_连续墙皮"
WALLS = [
    Wall("E", (66.62, 16.32), (75.90, 51.58), 4.8, 23.8, (B08C,)),          # court face of the east wing
    Wall("S", (76.00, 51.97), (39.60, 59.69), 4.8, 23.8, (B08,)),           # court face of the south wing
    Wall("W", (39.98, 59.49), (32.52, 29.45), 4.8, 23.8, (B08B,)),          # court face of the west wing
    Wall("Wn", (35.72, 28.66), (33.95, 21.68), 4.8, 17.8, ("F06_B08b_F",)),
    Wall("En", (61.44, 9.72), (63.32, 16.66), 4.8, 23.8, ("F06_B08c_F",)),
    Wall("Wr", (32.60, 29.31), (35.62, 28.67), 4.8, 17.8, (B08B,)),         # short returns at the wings' north ends
    Wall("Er", (63.67, 16.58), (66.16, 16.04), 4.8, 23.8, (B08C,)),
    Wall("Nb", (33.89, 21.68), (23.74, 23.75), 4.8, 13.1, (B08B,)),
    Wall("Nc", (79.21, 5.90), (61.84, 9.62), 4.8, 23.8, (B08C,)),
    Wall("Xb", (23.66, 23.90), (31.42, 61.38), 4.8, 23.8, (B08B,)),         # outer faces
    Wall("Xw", (31.43, 61.45), (34.63, 76.93), 4.8, 23.8, (B08,)),
    Wall("Xs", (34.73, 77.26), (100.97, 62.40), 4.8, 23.8, (SKIN, B08)),
    Wall("Xe", (100.91, 62.05), (95.88, 47.77), 4.8, 23.8, (B08,)),
    Wall("Xc", (90.47, 48.13), (79.67, 6.18), 4.8, 23.8, (B08C,)),
]
# Painted in order: (s0, s1, y0, y1, paint). The first entry is the field, None = the wall's own extent.
FIELDS = {
    "E": [(None, None, None, None, "acid"), (0, 3.4, None, None, "white"), (27.4, None, None, None, "white"),
          (22.6, 27.4, None, None, "charcoal"), (None, None, 19.6, None, "charcoal"), (None, None, None, 5.35, "black")],
    "S": [(None, None, None, None, "white"), (None, 15.9, None, 8.8, "acid"), (15.9, 29.1, None, None, "charcoal"),
          (29.1, None, None, None, "acid"), (None, None, 20.2, None, "charcoal"), (None, None, None, 5.35, "black")],
    "W": [(None, None, None, None, "charcoal"), (None, None, 13.6, 17.0, "teal"), (18.5, None, None, 9.2, "teal"),
          (9.0, 13.4, None, None, "white"), (None, None, None, 5.35, "black")],
    "Wn": [(None, None, None, None, "acid"), (None, None, 13.6, 17.0, "black")],
    "En": [(None, None, None, None, "white"), (None, None, 19.6, None, "charcoal")],
    "Wr": [(None, None, None, None, "teal")], "Er": [(None, None, None, None, "charcoal")],
    "Nb": [(None, None, None, None, "charcoal"), (None, 3.6, None, None, "acid"), (None, None, None, 6.0, "teal")],
    "Nc": [(None, None, None, None, "acid"), (None, 4.2, None, None, "charcoal"), (14.2, None, None, None, "white"),
           (None, None, 19.6, None, "charcoal")],
    "Xb": [(None, None, None, None, "charcoal"), (None, None, 13.6, 17.0, "teal"), (4.0, 13.5, None, 13.6, "acid"),
           (13.5, 16.0, None, 13.6, "white")],
    "Xw": [(None, None, None, None, "acid"), (None, 2.6, None, None, "charcoal"), (None, None, 19.6, None, "charcoal")],
    "Xs": [(None, None, None, None, "charcoal"), (None, None, None, 6.6, "teal"), (33.0, 47.0, None, 19.2, "acid"),
           (47.0, 50.0, None, 19.2, "white"), (62.0, None, None, None, "white")],
    "Xe": [(None, None, None, None, "charcoal"), (None, None, 8.6, 14.8, "acid"), (None, None, None, 5.4, "black")],
    "Xc": [(None, None, None, None, "charcoal"), (2.6, 17.5, None, 17.0, "acid"), (17.5, 20.5, None, 17.0, "white"),
           (None, None, 19.6, 21.6, "teal")],
}
SOFFITS = {B08: "charcoal", B08B: "teal", B08C: "charcoal"}
# load-bearing walls on the ground floor: plinth, field, cap
PIERS = {"V32_B08b北侧_落地承重墙": "teal", "V32_B08c南侧_落地承重墙": "acid", "V32_B08东侧_落地承重墙": "white",
         "V32_B08南侧_落地承重墙": "acid"}
# earlier dressing these walls replace: sprayed numeral plates and the atlas decals on the same planes
RETIRED = [f"MX_F{i:03d}_警示贴花" for i in (64, 66, 68, 69, 80, 95, 100, 101)]
SWAPS = [  # (object prefix, old paint, new paint)
    ("HERO_E2_脚手架_护栏", "RCP_信号橙涂装", "acid"), ("HERO_E2_楼梯塔_护栏", "RCP_信号橙涂装", "acid"),
    ("HERO_E2_栈桥_护栏", "RCP_荧光绿涂装", "acid"), ("HERO_E2_脚手架_腹杆", "RCP_信号橙涂装", "steel"),
    ("HERO_E2_脚手架_腹杆", "RCP_酸性绿涂装", "steel"), ("HERO_E2_脚手架_挡脚板", "RCP_警示黄涂装", "acid"),
    (B08B, "RCP_钴蓝涂装", "black"), (B08C, "RCP_钴蓝涂装", "black"), (B08, "RCP_信号橙涂装", "black"),
    (SKIN, "RCP_信号橙涂装", "black"),            # edges and sills left in the old block colours
    ("HERO_E2_楼梯塔_坡道", "RCP_石墨涂装", "acid"),
]
LIGHTS = {f"MX_F{i:03d}_灯带": "MX_灯带_酸绿" for i in (62, 64, 68, 80, 81, 95, 97, 100, 103)}
LIGHTS.update({"MX_F098_灯带": "MX_灯带_青", "MX_F099_灯带": "MX_灯带_青"})


def _cutter(o):
    """bmesh of `o` ready to cut, with its physics pinned first."""
    if o.get("lockdown_physics") != "legacy" and not o.get("lockdown_physics_source"):
        CB._proxy(o)
    if o.data.users > 1:
        o.data = o.data.copy()
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    return bm


def _cut(bm, faces, co, no):
    geom = set(faces) | {e for f in faces for e in f.edges} | {v for f in faces for v in f.verts}
    bmesh.ops.bisect_plane(bm, geom=list(geom), dist=1e-4, plane_co=co, plane_no=no)


def _game(M, c):
    c = M @ c
    return np.array([c.x - OFFSET_X, c.z, -(c.y + OFFSET_Y)])


def paint_wall(w, mats, report):
    """Cut and repaint the wall plane; sets w.out, how far the outermost of its faces stands off a -> b."""
    f = w.field()
    offs = []
    for o in [o for o in bpy.context.scene.objects if o.type == "MESH" and not o.hide_render
              and o.name.startswith(w.names)]:
        a = CB._arrays(o)
        if a is None:
            continue
        idx, vt, vy = CB._select(a, f)
        if not len(idx):
            continue
        lvs = np.isin(a["owner"], idx)
        t0, t1 = max(-0.6, vt[a["lv"][lvs]].min()), min(w.len + 0.6, vt[a["lv"][lvs]].max())
        y0, y1 = vy[a["lv"][lvs]].min(), vy[a["lv"][lvs]].max()
        big = idx[a["area"][idx] > 1.0]
        if len(big):
            offs.append(float((a["cent"][big][:, [0, 2]] @ w.n - w.a @ w.n).max()))
        rects = [tuple((-1e6, 1e6)[i % 2] if v is None else v for i, v in enumerate(r[:4])) + (r[4],)
                 for r in FIELDS[w.key]]
        bm = _cutter(o)
        lay = bm.faces.layers.int.new("td")
        for i in idx.tolist():
            bm.faces[i][lay] = 1
        M = world_matrix(o)
        Minv, M3t = M.inverted(), M.to_3x3().transposed()
        cuts = {("y", round(v, 3)) for r in rects for v in r[2:4] if y0 + 0.04 < v < y1 - 0.04} | \
               {("t", round(v, 3)) for r in rects for v in r[:2] if t0 + 0.04 < v < t1 - 0.04}
        for kind, v in sorted(cuts):
            q = w.a + w.u * v
            co, no = CB._to_local(Minv, M3t, (w.a[0], v, w.a[1]), (0, 1, 0)) if kind == "y" else \
                CB._to_local(Minv, M3t, (q[0], 0, q[1]), (w.u[0], 0, w.u[1]))
            _cut(bm, [fa for fa in bm.faces if fa[lay]], co, no)
        for fa in bm.faces:
            if fa[lay]:
                g = _game(M, fa.calc_center_median())
                t = float((g[[0, 2]] - w.a) @ w.u)
                key = [r[4] for r in rects if r[0] <= t <= r[1] and r[2] <= g[1] <= r[3]][-1]
                fa.material_index = CB._slot(o, mats[key])
        bm.faces.layers.int.remove(lay)
        bm.to_mesh(o.data)
        bm.free()
        o.data.update()
        o["lockdown_recipe"] = o.get("lockdown_recipe") or "colour"
        report["painted"].append([w.key, o.name, len(idx)])
    w.out = max(offs) if offs else 0.0


def paint_piers(mats, report):
    """Ground-floor bearing walls: charcoal plinth, colour field, black cap. Returns their two long planes."""
    planes = []
    for name, key in PIERS.items():
        o = bpy.data.objects.get(name)
        if o is None:
            continue
        bm = _cutter(o)
        M = world_matrix(o)
        Minv, M3t = M.inverted(), M.to_3x3().transposed()
        for v in (1.1, 4.1):
            _cut(bm, list(bm.faces), *CB._to_local(Minv, M3t, (0, v, 0), (0, 1, 0)))
        for fa in bm.faces:
            y = _game(M, fa.calc_center_median())[1]
            fa.material_index = CB._slot(o, mats["charcoal" if y < 1.1 else "black" if y > 4.1 else key])
        bm.to_mesh(o.data)
        bm.free()
        o.data.update()
        d = extract(o, bpy.context.evaluated_depsgraph_get(), want_uv=False)
        p = d["pos"][d["tris"]]
        nn = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
        area = np.linalg.norm(nn, axis=1)
        i = int(np.argmax(np.where(np.abs(nn[:, 1]) < 0.1 * area, area, 0)))
        n = nn[i] / area[i]
        for s in (1, -1):
            r = np.cross(UP, n * s)
            q = d["pos"] @ r
            off = float((d["pos"] @ (n * s)).max())
            planes.append((name, key, r * q.min() + n * s * off, r, float(q.max() - q.min())))
        report["painted"].append(["pier", name, len(o.data.polygons)])
    return planes


# The legacy runtime keeps an orange face in the very plane of the south wing's soffit (y 4.80, 537 m2).
# While both were orange it did not show; under another colour the two flicker. The soffit hangs 2 cm lower.
SOFFIT_DROP = {B08: (4.80, 4.78)}


def shift_soffits(back=False):
    """The soffit goes back to its own height before the walls are cut, so that a second run cuts the same."""
    for name, (home, low) in SOFFIT_DROP.items():
        a, b = (low, home) if back else (home, low)
        o = bpy.data.objects[name]
        M = world_matrix(o)
        inv = M.inverted()
        for v in o.data.vertices:
            w = M @ v.co
            if abs(w.z - a) < 0.004:
                w.z = b
                v.co = inv @ w


def paint_soffits(mats):
    for name, key in SOFFITS.items():
        o = bpy.data.objects[name]
        me = o.data
        if me.users > 1:
            me = o.data = me.copy()
        M = world_matrix(o)
        N = M.to_3x3().inverted().transposed()
        slot = CB._slot(o, mats[key])
        for p in me.polygons:
            if (N @ p.normal).normalized().z < -0.9 and _game(M, p.center)[1] < 5.2:
                p.material_index = slot


def repaint_objects(mats, report):
    for o in bpy.data.objects:
        for pre, old, new in SWAPS:
            if o.name.startswith(pre):
                for s in o.material_slots:
                    if s.material and s.material.name == old:
                        s.material = mats[new]
                        report["swapped"] += 1
        if o.name in LIGHTS and LIGHTS[o.name] in bpy.data.materials:
            for s in o.material_slots:
                s.material = bpy.data.materials[LIGHTS[o.name]]


# The second riser on B08b's west face stood on the cloud ladder's centre line, in front of the west door
# (game 29.25, 52.5). It moves north along the wall, clear of the bridge (north edge z 51.8), and the
# pipes that met it there are shortened by as much.
RISER = "V47_B08b_西立面新增管线_"
RISER_MOVE = (-0.361, -1.75)            # game x, z: along the wall
RISER_WHOLE = ("粗立管1", "红色承托管夹1_", "贴墙安装板1_")
RISER_ENDS = ("水平母管", "伴行电缆", "顶部连通管")
RISER_FROM_Z = 51.0


def move_riser(report):
    """Shift the riser and its fittings; pull in the ends of the pipes that ran to it. Once only."""
    moved = []
    for o in bpy.data.objects:
        if not o.name.startswith(RISER) or o.get("lockdown_tower_riser"):
            continue
        part = o.name[len(RISER):]
        whole, ends = part.startswith(RISER_WHOLE), part.startswith(RISER_ENDS)
        if not (whole or ends):
            continue
        if o.data.users > 1:
            o.data = o.data.copy()
        M = world_matrix(o)
        inv = M.inverted()
        d = inv.to_3x3() @ Vector((RISER_MOVE[0], -RISER_MOVE[1], 0.0))
        pts = [p for sp in o.data.splines for p in (sp.points or sp.bezier_points)] if o.type == "CURVE" else o.data.vertices
        n = 0
        for p in pts:
            c = p.co.xyz if o.type == "CURVE" else p.co
            if whole or _game(M, c)[2] > RISER_FROM_Z:
                q = c + d
                p.co = (*q, 1.0) if o.type == "CURVE" and len(p.co) == 4 else q
                n += 1
        if n:
            o["lockdown_physics"] = "none"          # flat against the wall, off every walk
            o["lockdown_tower_riser"] = 1
            moved.append(o.name[len(RISER):])
    report["riser"] = moved


def retire(report):
    """Take the earlier plates and the atlas decals off the walls that are drawn anew."""
    for n in RETIRED:
        o = bpy.data.objects.get(n)
        if o is not None:
            bpy.data.objects.remove(o)
            report["retired"].append(n)
    for o in [o for o in bpy.data.objects if o.name.startswith("RCP_") and o.name.endswith(("立面贴花", "文字贴花"))]:
        M = world_matrix(o)
        bm = bmesh.new()
        bm.from_mesh(o.data)
        dead = []
        for fa in bm.faces:
            g = _game(M, fa.calc_center_median())
            for w in WALLS:
                q = g[[0, 2]] - w.a
                if abs(q @ w.n) < 0.5 and -0.5 < q @ w.u < w.len + 0.5 and w.y0 - 0.5 < g[1] < w.y1 + 0.5:
                    dead.append(fa)
                    break
        if dead:
            report["retired"].append([o.name, len(dead)])
            bmesh.ops.delete(bm, geom=dead, context="FACES")
            bm.to_mesh(o.data)
        bm.free()


# ------------------------------------------------------------------ fittings
class Bands(RCP.Decals):
    """Decals.band steps by floats and can stall when a tile ends exactly on its seam; count tiles instead."""

    def band(self, name, start, right, up, length, height, phase=0.0):
        rect = RCP.ATLAS["cells"][name]["rect"]
        tile = height * rect[2] / rect[3]
        start, right = np.asarray(start, float), np.asarray(right, float)
        first = int(math.floor(phase / tile + 1e-9))
        for i in range(first, int(math.ceil((phase + length) / tile - 1e-9))):
            a, b = max(i * tile, phase), min((i + 1) * tile, phase + length)
            if b - a > 1e-3:
                self.quad(start + right * ((a + b) / 2 - phase), right, up, b - a, height, rect,
                          a / tile - i, b / tile - i)
        return phase + length


class Yard:
    """Meshes by role. Everything is decoration (no physics) except `rail` and `cover`, which carry boxes."""

    def __init__(self, coll):
        self.c = coll
        self.M = RCP.materials()
        self.skin, self.plate, self.duct, self.cable, self.mark, self.light, self.steps = (K.Mesh() for _ in range(7))
        self.rail, self.rail_box, self.cover, self.cover_box = (K.Mesh() for _ in range(4))
        self.d = Bands()
        self.skipped, self.props = [], []

    def tube(self, mesh, pts, r, mat, seg=6, band=None, every=0):
        """Round pipe along a polyline; every n-th piece in `band` paint reads as a cable tag."""
        pts = np.asarray(pts, float)
        tan = np.gradient(pts, axis=0)
        tan /= np.linalg.norm(tan, axis=1)[:, None]
        ref = np.array([0.0, 1.0, 0.0]) if abs(tan[:, 1]).max() < 0.95 else EAST
        rings = []
        for p, t in zip(pts, tan):
            a = np.cross(t, ref)
            a = a / np.linalg.norm(a) if np.linalg.norm(a) > 1e-3 else NORTH
            b = np.cross(t, a)
            rings.append([p + r * (a * math.cos(k) + b * math.sin(k)) for k in np.linspace(0, 2 * math.pi, seg, False)])
        for i in range(len(pts) - 1):
            m = band if band is not None and every and i % every == every - 1 else mat
            for j in range(seg):
                k = (j + 1) % seg
                mesh.face([rings[i][j], rings[i][k], rings[i + 1][k], rings[i + 1][j]], m)

    def door(self, p, s, y, leaf="charcoal", frame="acid", w=1.25, h=2.25):
        M = self.M
        p.slab(s - w / 2 - 0.22, y, s - w / 2, y + h + 0.22, 0.16, M[frame])
        p.slab(s + w / 2, y, s + w / 2 + 0.22, y + h + 0.22, 0.16, M[frame])
        p.slab(s - w / 2, y + h, s + w / 2, y + h + 0.22, 0.16, M[frame])
        p.slab(s - w / 2, y, s + w / 2, y + h, 0.05, M[leaf])
        p.slab(s - w / 2 + 0.16, y + 1.2, s + w / 2 - 0.55, y + 1.95, 0.075, M["black"])
        p.slab(s + w / 2 - 0.3, y + 0.85, s + w / 2 - 0.2, y + 1.35, 0.13, M["white"])
        self.d.band("hazard", p.at(s - w / 2, y + 0.12, 0.08), p.r, p.u, w, 0.2)

    def cabinet(self, p, s, y, w, h, depth=0.28, mat="white", lines=4):
        p.slab(s, y, s + w, y + h, depth, self.M[mat], self.M["mid"])
        q = Plane(p.m, p.o, p.r, p.u, base=p.base + depth)
        for i in range(lines):
            v = y + h * (0.2 + 0.5 * i / max(1, lines))
            q.rect(s + w * 0.15, v, s + w * 0.7, v + 0.05, self.M["black"], 0.012)
        q.rect(s + w * 0.78, y + h * 0.7, s + w * 0.9, y + h * 0.86, self.M["orange"], 0.012)


def dress_walls(Y):
    """Supergraphics. Every motif is the district's own: carrier waves, a phased array, a mast ladder."""
    M, wall = Y.M, {w.key: w.plane(Y.skin, w.out) for w in WALLS}
    k, white, acid, teal = M["black"], M["white"], M["acid"], M["teal"]

    p = wall["E"]                                       # acid wall: the wing's code between carrier waves
    p.code("E2", 5.0, 10.6, 7.4, k)
    p.rect(5.0, 9.7, 15.7, 10.0, k)
    for i, r in enumerate((1.6, 3.1, 4.6, 6.1, 7.6)):
        p.ring(22.6, 5.35, r, r + 0.75, k, 90, 180, (14.6, 5.35, 22.6, 13.2))
    p.stripes(4.0, 5.9, 11.4, 8.3, k, 0.7, 1.4)
    p.stripes(23.0, 9.4, 27.0, 19.2, acid, 0.9, 2.2)
    p.dots(28.6, 10.0, 9, 9, 0.85, 0.08, 0.36, k)
    p.rect(3.4, 5.35, 3.75, 19.6, k)
    p.code("08", 0.7, 14.2, 3.0, k, gap=0.4)
    q = p.clad(28.2, 5.8, 35.8, 8.5, acid, 2.55)
    q.chevron(28.8, 6.2, 1.7, 1.9, k)
    q.chevron(30.6, 6.2, 1.7, 1.9, k)
    q.code("B08C", 33.0, 6.55, 0.9, k)
    Y.door(p, 1.8, 9.24, "charcoal", "acid")
    Y.door(p, 25.0, 9.24, "acid", "white")
    Y.cabinet(p, 12.2, 5.9, 1.1, 1.7)
    Y.cabinet(p, 13.5, 5.9, 0.7, 1.3, mat="teal")

    p = wall["S"]                                       # white and acid, the glass hall in a dark frame
    p.code("B08", 2.0, 11.4, 6.2, k)
    p.rect(2.0, 10.3, 16.0, 10.75, k)
    p.stripes(16.2, 5.6, 28.8, 8.4, acid, 0.9, 2.0)
    p.ring(33.2, 13.8, 2.55, 3.3, k)
    p.ring(33.2, 13.8, 1.35, 1.9, k)
    p.ring(33.2, 13.8, 0.0, 0.7, k)
    p.rect(32.95, 5.35, 33.45, 10.5, k)
    p.rect(31.2, 8.6, 35.2, 9.1, k)
    q = p.clad(1.0, 5.8, 14.6, 8.3, acid, 2.72)
    q.stripes(1.2, 5.9, 5.0, 8.2, k, 0.5, 1.0)
    q.code("E2", 6.0, 6.2, 1.7, k)
    q.rect(9.6, 6.2, 14.2, 6.45, k)
    q.rect(9.6, 6.8, 12.8, 7.05, k)
    q.rect(9.6, 7.65, 13.6, 7.9, k)
    Y.door(p, 14.9, 9.24, "acid", "charcoal")
    Y.cabinet(p, 30.0, 5.9, 0.9, 1.6)

    p = wall["W"]                                       # dark volume, teal belt
    p.code("E2", 19.4, 10.0, 2.9, white)
    p.dots(1.2, 14.1, 16, 4, 0.72, 0.30, 0.06, k)
    p.stripes(24.6, 13.9, 30.4, 16.7, k, 0.8, 1.6)
    p.rect(9.0, 11.9, 13.4, 12.2, k)
    p.stripes(9.2, 5.6, 13.2, 9.0, k, 0.55, 1.1)
    p.code("08", 9.5, 9.6, 2.0, k, gap=0.6)
    q = p.clad(19.2, 5.8, 30.2, 8.6, teal, 2.75)
    for i in range(3):
        q.chevron(20.0 + 1.5 * i, 6.3, 1.35, 1.8, k)
    q.code("B08B", 25.6, 6.5, 1.3, k)
    q = p.clad(0.9, 5.8, 8.6, 8.4, white, 2.55)
    q.rect(1.2, 6.2, 5.4, 6.55, k)
    q.ring(7.0, 7.1, 0.55, 0.95, k)
    Y.door(p, 11.2, 9.24, "teal", "white")
    Y.cabinet(p, 15.0, 5.9, 1.4, 2.0)

    p = wall["Wn"]
    p.stripes(0.4, 5.4, 6.8, 9.6, k, 0.9, 1.8)
    p.code("W", 0, 0, 0, k)
    p.code("08", 1.6, 10.2, 2.6, k)
    p = wall["En"]
    p.ring(0.0, 9.0, 4.2, 5.2, k, -90, 90, (0, 4.9, 7.1, 19.5))
    p.ring(0.0, 9.0, 2.2, 3.2, k, -90, 90, (0, 4.9, 7.1, 19.5))
    p.stripes(0.0, 15.2, 7.1, 18.8, k, 0.8, 1.6)

    p = wall["Nc"]                                      # faces the north plaza
    for r in (2.0, 4.0, 6.0, 8.0):
        p.ring(14.2, 5.2, r, r + 1.0, k, 90, 180, (4.2, 5.2, 14.2, 14.4))
    p.code("E2", 5.2, 15.2, 3.4, k)
    p.stripes(0.3, 5.3, 3.9, 19.3, teal, 1.0, 2.4)
    p.rect(14.9, 6.0, 15.3, 19.0, k)
    for i in range(9):
        p.rect(15.3, 6.6 + 1.4 * i, 15.9 + (0.5 if i % 3 == 0 else 0), 6.75 + 1.4 * i, k)
    p = wall["Nb"]
    p.stripes(0.2, 6.2, 3.4, 12.8, k, 0.8, 1.6)

    p = wall["Xb"]
    p.code("B08", 4.6, 8.9, 4.0, k)
    p.stripes(4.2, 5.2, 13.3, 7.6, k, 0.8, 1.6)
    p.dots(18.5, 14.1, 24, 4, 0.72, 0.06, 0.30, k)
    p = wall["Xw"]
    p.code("08", 4.4, 9.6, 6.4, k)
    p.stripes(3.0, 5.2, 15.4, 7.8, k, 0.9, 1.8)
    p.stripes(0.2, 5.2, 2.4, 19.2, teal, 0.9, 2.2)
    p = wall["Xs"]
    p.code("E2", 33.8, 7.6, 5.4, k)
    for r in (1.0, 2.4, 3.8):
        p.ring(47.0, 15.4, r, r + 0.7, k, 90, 270, (40.5, 7.0, 47.0, 19.2))
    p.stripes(33.2, 5.0, 46.8, 6.5, k, 0.8, 1.6)
    p.stripes(50.6, 5.0, 61.4, 6.4, k, 0.8, 1.6)
    p.stripes(47.2, 5.0, 49.8, 19.0, k, 0.9, 2.2)
    p = wall["Xe"]
    p.code("B08", 1.4, 9.5, 4.4, k)
    p.stripes(0.2, 5.6, 14.8, 8.3, acid, 0.8, 1.8)
    p = wall["Xc"]
    p.code("B08C", 3.6, 8.6, 4.2, k, gap=0.9)
    p.stripes(2.9, 5.2, 17.2, 7.4, k, 0.8, 1.6)
    p.dots(3.4, 13.6, 18, 4, 0.75, 0.32, 0.08, k)
    p.stripes(17.7, 5.2, 20.3, 16.8, k, 0.8, 2.0)


def dress_piers(Y, planes):
    k = Y.M["black"]
    for i, (name, key, o, r, w) in enumerate(planes):
        p = Plane(Y.skin, o * np.array([1, 0, 1]), r, length=w)
        p.code("8" if w < 4 else ("08" if "B08b" not in name and "B08c" not in name else "E2"), 0.7, 1.7, 1.9, k)
        if w > 6:
            p.stripes(w * 0.5, 1.3, w - 0.5, 3.9, k, 0.5, 1.0)
        Y.d.band("hazard", p.at(0.05, 0.95, OUT), p.r, UP, w - 0.1, 0.26)


def side(mesh, face, at, y=0.0):
    """Plane on a side of the tower, in its frame: `face` one of N S W E, `at` its distance along that axis.
    s runs left to right and is 0 at the mast's axis."""
    n = {"N": NORTH, "S": -NORTH, "E": EAST, "W": -EAST}[face]
    return Plane(mesh, _O + n * at, np.cross(UP, n))


PILLARS = [(x, z) for x in (23.0, 14.0, 6.0, -6.0, -15.0) for z in (-8.5, 11.0)]
DECK = (-17.0, 25.0, -10.0, 12.5, 9.21)                 # x0 x1 z0 z1 top


def dress_tower(Y):
    M = Y.M
    k, white, acid, teal, char = M["black"], M["white"], M["acid"], M["teal"], M["charcoal"]
    # plinth: 11 m square, eye height
    for f, field in zip("NSWE", ("acid", "acid", "white", "teal")):
        p = side(Y.plate, f, 5.5)
        q = p.clad(-4.8, 0.86, 4.8, 2.56, M[field], 2.4, depth=0.07)
        if f in "NS":
            q.code("E2", -4.4, 1.05, 1.3, k)
            q.stripes(0.2, 1.0, 4.6, 2.42, k, 0.42, 0.84)
        elif f == "W":
            q.stripes(-4.6, 1.0, -2.5, 2.42, k, 0.42, 0.84)
            for r in (0.35, 0.8, 1.25):
                q.ring(1.2, 0.98, r, r + 0.25, k, 0, 180, (-2.3, 0.98, 4.7, 2.44))
            q.code("01", 3.0, 1.15, 0.9, k)
        else:
            q.dots(-4.4, 1.12, 10, 5, 0.32, 0.12, 0.03, k)
            q.chevron(0.4, 1.05, 1.1, 1.3, k)
            q.chevron(1.7, 1.05, 1.1, 1.3, k)
            q.code("02", 3.2, 1.15, 0.9, k)
        Y.d.band("hazard", p.at(-4.8, 0.72, 0.05), p.r, UP, 9.6, 0.24)
    # the core's middle blocks: a mast ladder and carrier waves on bone white
    for f in "NSWE":
        p = side(Y.plate, f, 3.2)
        q = p.clad(-2.4, 3.4, 2.4, 7.9, white, 2.4, depth=0.07)
        q.rect(-0.12, 3.5, 0.12, 7.6, k)
        for i, w in enumerate((1.7, 1.3, 0.95, 0.65)):
            q.rect(-w, 4.0 + 0.75 * i, w, 4.16 + 0.75 * i, k)
        for a0, a1 in ((-40, 40), (140, 220)):
            for rr in (0.55, 0.95, 1.35):
                q.ring(0.0, 7.1, rr, rr + 0.18, k, a0, a1, (-2.3, 3.5, 2.3, 7.85), step=10)
    # corner stacks above it
    for f in "NSWE":
        for s0 in (-5.7, 3.5):
            p = side(Y.plate, f, 6.0)
            q = p.clad(s0, 3.5, s0 + 2.2, 7.7, teal if f in "NS" else acid, 2.2, depth=0.07)
            q.stripes(s0 + 0.1, 3.6, s0 + 2.1, 4.8, k, 0.4, 0.8)
            q.rect(s0 + 0.3, 6.9, s0 + 1.9, 7.1, k)
            q.rect(s0 + 0.3, 6.5, s0 + 1.2, 6.7, k)
    # pillars: sleeve, band, number
    for i, (x, z) in enumerate(PILLARS):
        sleeve = acid if z < 0 else white
        Y.plate.box(L(x, 2.35, z), (1.47, 2.3, 1.47), sleeve, YAW, faces=("px", "nx", "pz", "nz"))
        Y.d.box_band("hazard", L(x, 3.72, z), (1.44, 0.36, 1.44), YAW)
        for f in "NSWE":
            n = {"N": NORTH, "S": -NORTH, "E": EAST, "W": -EAST}[f]
            p = Plane(Y.plate, L(x, 0, z) + n * 0.735, np.cross(UP, n))
            p.code(f"{i + 1:02d}", -0.5, 2.1, 0.68, k, 0.02)
            p.rect(-0.5, 1.75, 0.5, 1.88, k, 0.02)
    # deck fascia
    x0, x1, z0, z1, top = DECK
    for f, at, a, b in (("W", -z0, -x1, -x0), ("E", z1, x0, x1), ("N", x1, -z1, -z0), ("S", -x0, z0, z1)):
        p = side(Y.plate, f, at)
        if f == "W":
            a, b = x0, x1                                # right is north on the west side
        elif f == "E":
            a, b = -x1, -x0
        elif f == "N":
            a, b = z0, z1
        else:
            a, b = -z1, -z0
        q = p.clad(a + 0.35, 8.22, b - 0.35, 8.98, acid, 3.0, depth=0.05)
        Y.d.band("hazard", q.at(a + 0.35, 8.36, 0.02), q.r, UP, b - a - 0.7, 0.22)
        s = a + 1.6
        while s < b - 4:
            q.rect(s, 8.58, s + 2.2, 8.86, k)
            q.rect(s + 2.4, 8.58, s + 2.7, 8.86, k)
            s += 7.5
    # the housing on the deck
    for f, at, runs in (("W", 3.5, ((-14.4, -4.6), (4.6, 15.0))), ("E", 4.0, ((-13.0, -4.6), (4.6, 14.4)))):
        p = side(Y.plate, f, at)
        for i, (a, b) in enumerate(runs):
            q = p.clad(a, 10.0, b, 12.5, acid if i == 0 else white, 2.6, depth=0.07)
            q.stripes(a + 0.2, 10.15, a + 3.0, 12.35, k, 0.5, 1.0)
            q.code("E2", a + 3.7, 10.5, 1.5, k)
            q.ring(b - 1.4, 11.25, 0.6, 0.95, k)
            Y.d.band("hazard", p.at(a, 9.95, 0.09), p.r, UP, b - a, 0.2)


# ------------------------------------------------------------------ ducts and cables
def _spline(pts, n=8):
    pts = [np.asarray(p, float) for p in pts]
    P = [2 * pts[0] - pts[1]] + pts + [2 * pts[-1] - pts[-2]]
    out = []
    for i in range(1, len(P) - 2):
        a, b, c, d = P[i - 1:i + 3]
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out + [pts[-1]]


def _duct(Y, x0, x1, z, half, y0, y1):
    """Hung duct under the deck: round-shouldered acid shell, black mouths, graphics on its belly."""
    M, h = Y.M, y1 - y0
    c = min(0.55, half * 0.5, h * 0.5)
    sect = [(-half, y1), (-half, y0 + c), (-half + c * 0.3, y0 + c * 0.3), (-half + c, y0), (half - c, y0),
            (half - c * 0.3, y0 + c * 0.3), (half, y0 + c), (half, y1)]
    xs = np.arange(x0, x1 + 0.01, (x1 - x0) / max(1, round((x1 - x0) / 3.0)))
    for a, b in zip(xs, xs[1:]):
        for (za, ya), (zb, yb) in zip(sect, sect[1:]):
            Y.duct.face([L(b - 0.03, ya, z + za), L(a + 0.03, ya, z + za), L(a + 0.03, yb, z + zb), L(b - 0.03, yb, z + zb)], M["acid"])
        Y.duct.box(L(a, (y0 + y1) / 2, z), (0.1, h * 0.96, half * 1.94), M["black"], YAW, faces=("px", "nx", "pz", "nz", "bottom"))
    for x, s in ((x0, -1), (x1, 1)):
        Y.duct.box(L(x + 0.2 * s, (y0 + y1) / 2, z), (0.5, h + 0.12, 2 * half + 0.12), M["charcoal"], YAW)
    belly = Plane(Y.duct, L(0, y0, z), NORTH, EAST)      # right x up = down
    if belly.n[1] > 0:
        belly = Plane(Y.duct, L(0, y0, z), NORTH, -EAST)
    w = half - c
    for i, (a, b) in enumerate(zip(xs, xs[1:])):
        if i % 3 == 0:
            belly.stripes(a + 0.2, -w, b - 0.2, w, M["black"], 0.35, 0.8, out=0.02)
        elif i % 3 == 1:
            belly.rect(a + 0.3, -w * 0.5, b - 0.9, w * 0.5, M["black"], 0.02)
        else:
            belly.rect(a + 0.2, -w, b - 0.2, -w * 0.72, M["black"], 0.02)


def ducts_and_cables(Y):
    M = Y.M
    acid, k, teal = M["acid"], M["black"], M["teal"]
    _duct(Y, -13.6, 21.6, 8.15, 1.35, 6.35, 7.95)        # between core and east pillars
    _duct(Y, 7.2, 21.6, -5.6, 1.0, 6.6, 7.95)            # over the north hall
    rng = np.random.default_rng(8)
    # cable falls: from the ducts' mouths down to junction boxes on the ground
    for (x, z), (bx, bz), y in (((8.6, 8.15), (9.4, 7.6), 6.4), ((-8.4, 8.15), (-8.8, 7.4), 6.4), ((8.2, -5.6), (8.6, -5.2), 6.65)):
        for i in range(9):
            o = (i - 4) * 0.2
            j = rng.uniform(-0.12, 0.12, 4)
            pts = _spline([L(x + o * 1.4, y + 0.1, z + j[0]), L(x + o * 1.5 + j[1], y - 1.3, z + 0.35 + j[0]),
                           L(bx + o * 1.1 + j[2], 2.9, bz + 0.25 + j[3]), L(bx + o * 0.8, 1.42, bz)], 6)
            Y.tube(Y.cable, pts, 0.075 + 0.02 * (i % 3), acid if i % 4 != 3 else teal, 6, k, 5)
        Y.props.append(("junction", bx, bz, 0))
    # bundles on the ground along the plinth's west and south foot, clear of the lanes
    for run in ([(13.2, -6.3), (6.4, -6.25), (-6.2, -6.25), (-7.2, -5.2), (-7.2, 5.4)],):
        for i in range(5):
            o = i * 0.17
            pts = _spline([L(x + (o if abs(z) < 5.5 else 0) * -1, Y0 + 0.08, z - (o if z < -6 else 0)) for x, z in run], 7)
            Y.tube(Y.cable, pts, 0.075, acid if i != 2 else teal, 6, k, 6)
    # bundles slung along the deck's edge, outside the rail
    for z, s, x0, x1 in ((-10.0, -1, -11.0, 5.0), (-10.0, -1, 8.6, 23.6), (12.5, 1, -4.6, 23.6)):
        n = int((x1 - x0) / 0.8)
        for i, (dz, y) in enumerate(((0.14, 9.04), (0.3, 9.02), (0.46, 9.05), (0.22, 9.18), (0.38, 9.18))):
            pts = [L(x, y + 0.015 * math.sin(x * 1.7 + i), z + s * dz) for x in np.linspace(x0, x1, n)]
            Y.tube(Y.cable, pts, 0.078, acid if i != 1 else teal, 6, k, 5 + i % 2)
        for x in np.arange(x0 + 0.6, x1, 3.0):
            Y.duct.box(L(x, 8.93, z + s * 0.29), (0.1, 0.06, 0.58), M["black"], YAW)
    # trays under the wings' soffits: a dark tray, three pipes and a light line
    for (a, b) in ((L(-29, 4.45, -20), L(-29, 4.45, 30)), (L(17, 4.45, -23.5), L(-20, 4.45, -23.5)), (L(20, 4.45, 27), L(-19, 4.45, 27))):
        d = (b - a) / np.linalg.norm(b - a)
        w = np.cross(UP, d)
        mid, length = (a + b) / 2, float(np.linalg.norm(b - a))
        yaw = math.atan2(-d[2], d[0])
        Y.duct.box(mid + UP * 0.12, (length, 0.08, 1.3), M["black"], yaw)
        for i, m in ((-1, acid), (0, acid), (1, teal)):
            Y.tube(Y.cable, [a + w * i * 0.34, mid + w * i * 0.34, b + w * i * 0.34], 0.13, m, 7)
        for s in (-1, 1):
            Y.light.box(mid + w * s * 0.72 + UP * 0.12, (length - 1, 0.06, 0.1), bpy.data.materials["MX_灯带_白"], yaw)


# ------------------------------------------------------------------ rails and stairs
# Openings the deck rail must leave, in game coordinates: ((x, z), (x, z), y) from one side of the way through
# to the other. Give run(openings=...) or `--openings file.json` another list when the gangways change; every
# other stretch of the edge gets its rail.
OPENINGS = [
    ((42.11, 30.96), (42.48, 32.42), 9.23), ((47.68, 49.75), (48.05, 51.20), 9.23),   # west gangways
    ((57.20, 51.77), (55.73, 52.08), 9.23),                                          # south gangway
    ((66.78, 37.35), (67.16, 38.80), 9.23),                                          # east gangway
    ((63.26, 25.40), (63.64, 26.85), 9.23),                                          # e2_paths.py: HERO_E2_栈桥_桥面_接驳
]


def deck_gaps(openings):
    """Openings -> gaps along each side of the tower deck, in the tower's frame."""
    x0, x1, z0, z1, top = DECK
    gaps = {f: [] for f in "WESN"}
    for a, b, y in openings:
        if abs(y - top) > 0.7:
            continue
        q = [np.array([p[0], 0.0, p[1]]) - _O for p in (a, b)]
        x, z = sorted(float(v @ NORTH) for v in q), sorted(float(v @ EAST) for v in q)
        near = {"W": abs(sum(z) / 2 - z0), "E": abs(sum(z) / 2 - z1), "S": abs(sum(x) / 2 - x0), "N": abs(sum(x) / 2 - x1)}
        f = min(near, key=near.get)
        if near[f] < 2.5:
            s = x if f in "WE" else z
            gaps[f].append((s[0] - 0.25, s[1] + 0.25))
    return {f: sorted(g) for f, g in gaps.items()}


def deck_rails(Y, openings):
    M = Y.M
    x0, x1, z0, z1, top = DECK
    inset = 0.18
    runs = {"W": (lambda t: (t, z0 + inset), x0 + 0.2, x1 - 0.2), "E": (lambda t: (t, z1 - inset), x0 + 0.2, x1 - 0.2),
            "S": (lambda t: (x0 + inset, t), z0 + 0.2, z1 - 0.2), "N": (lambda t: (x1 - inset, t), z0 + 0.2, z1 - 0.2)}
    total, open_ = 0.0, deck_gaps(openings)
    for f, (at, a, b) in runs.items():
        gaps = open_[f]
        pieces, s = [], a
        for g0, g1 in gaps:
            pieces.append((s, g0))
            s = g1
        pieces.append((s, b))
        for s0, s1 in pieces:
            if s1 - s0 < 0.8:
                continue
            total += s1 - s0
            P = lambda t, y: L(at(t)[0], y, at(t)[1])   # noqa: E731
            n = max(1, int(round((s1 - s0) / 2.2)))
            ts = np.linspace(s0, s1, n + 1)
            for i, t in enumerate(ts):
                Y.rail.box(P(t, top + 0.16), (0.2, 0.32, 0.16), M["acid"], YAW)
                Y.rail.box(P(t, top + 0.6), (0.07, 1.0, 0.07), M["acid"], YAW)
            for h, mat, r in ((1.08, M["black"], 0.035), (0.62, M["black"], 0.025)):
                Y.tube(Y.rail, [P(s0, top + h), P(s1, top + h)], r, mat, 5)
            if f in "WN":                               # truss panels, as on a cable gallery
                for u, v in zip(ts, ts[1:]):
                    Y.tube(Y.rail, [P(u, top + 0.62), P((u + v) / 2, top + 1.08)], 0.018, M["light"], 4)
                    Y.tube(Y.rail, [P((u + v) / 2, top + 1.08), P(v, top + 0.62)], 0.018, M["light"], 4)
            m = max(1, int(math.ceil((s1 - s0) / 1.0)))
            for u, v in zip(np.linspace(s0, s1, m + 1), np.linspace(s0, s1, m + 1)[1:]):
                Y.rail_box.face([P(u, top + 0.02), P(v, top + 0.02), P(v, top + 1.1), P(u, top + 1.1)], M["black"])
        # hazard edge along the whole side, rail or no rail
        flat = {"W": (L(a, top + 0.02, z0 + 0.42), NORTH, EAST), "E": (L(a, top + 0.02, z1 - 0.42), NORTH, EAST),
                "S": (L(x0 + 0.42, top + 0.02, a), EAST, NORTH), "N": (L(x1 - 0.42, top + 0.02, a), EAST, NORTH)}[f]
        o, r, u = flat
        if np.cross(r, u)[1] < 0:
            u = -u
        Y.d.band("hazard", o, r, u, b - a, 0.26)
    return total


def stairs(Y, dg):
    """Acid treads with hazard nosings over the stair towers' ramps. The ramps stay the walking surface."""
    M = Y.M
    o = bpy.data.objects["HERO_E2_楼梯塔_坡道"]
    d = extract(o, dg, want_uv=False)
    from physics_gen import loose_parts
    pos = d["pos"]
    _, inv = np.unique(np.round(pos * 1000).astype(int), axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    count = 0
    for part in loose_parts(inv[d["tris"]], int(inv.max()) + 1):
        q = pos[d["tris"][part]].reshape(-1, 3) - _O
        x, z, y = q @ NORTH, q @ EAST, q[:, 1]
        up = np.corrcoef(x, y)[0, 1] > 0
        lo, hi = float(y.min()) + 0.1, float(y.max())
        xa, xb = (x.min(), x.max()) if up else (x.max(), x.min())
        n = 13
        za, zb = float(z.min()) + 0.06, float(z.max()) - 0.06
        run, rise = (xb - xa) / n, (hi - lo) / n
        s = math.copysign(1, run)
        for i in range(n):
            xs, ys = xa + run * i, lo + rise * (i + 0.72)
            top = [L(xs - 0.03 * s, ys, za), L(xs - 0.03 * s, ys, zb), L(xs + run, ys, zb), L(xs + run, ys, za)]
            nose = [L(xs - 0.03 * s, ys + 0.012, za), L(xs - 0.03 * s, ys + 0.012, zb), L(xs + 0.07 * s, ys + 0.012, zb), L(xs + 0.07 * s, ys + 0.012, za)]
            riser = [L(xs - 0.03 * s, ys - rise, za), L(xs - 0.03 * s, ys - rise, zb), L(xs - 0.03 * s, ys, zb), L(xs - 0.03 * s, ys, za)]
            for q4, m in ((top, M["acid"]), (nose, M["black"]), (riser, M["black"])):
                nn = np.cross(q4[1] - q4[0], q4[2] - q4[0])
                want = UP if m is not M["black"] or q4 is nose else -NORTH * s
                Y.steps.face(q4 if nn @ want > 0 else q4[::-1], m)
        for zz in (za - 0.05, zb + 0.05):                # stringers
            for e in (-0.03, 0.03):
                q4 = [L(xa, lo - 0.16, zz + e), L(xb, hi - 0.16, zz + e), L(xb, hi + 0.2, zz + e), L(xa, lo + 0.2, zz + e)]
                nn = np.cross(q4[1] - q4[0], q4[2] - q4[0])
                Y.steps.face(q4 if (nn @ EAST > 0) == (e > 0) else q4[::-1], M["acid"])
        count += 1
    # hazard edges on landings and gangways
    for name in ("HERO_E2_栈桥_桥面", "HERO_E2_楼梯塔_平台"):
        d = extract(bpy.data.objects[name], dg, want_uv=False)
        pos = d["pos"]
        _, inv = np.unique(np.round(pos * 1000).astype(int), axis=0, return_inverse=True)
        inv = inv.reshape(-1)
        for part in loose_parts(inv[d["tris"]], int(inv.max()) + 1):
            q = pos[d["tris"][part]].reshape(-1, 3) - _O
            x, z, y = q @ NORTH, q @ EAST, float(q[:, 1].max())
            lx, lz = x.max() - x.min(), z.max() - z.min()
            along, across = (EAST, NORTH) if lz > lx else (NORTH, EAST)
            ln, wd = max(lx, lz), min(lx, lz)
            c = L((x.min() + x.max()) / 2, y + 0.02, (z.min() + z.max()) / 2)
            u = across if np.cross(along, across)[1] > 0 else -across
            for s in (-1, 1):
                Y.d.band("hazard", c - along * (ln / 2 - 0.05) + u * s * (wd / 2 - 0.24), along, u, ln - 0.1, 0.18)
    return count


# ------------------------------------------------------------------ yard: paint on the ground
def ground_marks(Y):
    M = Y.M
    white, acid, k = M["white"], M["acid"], M["black"]
    g = Plane(Y.mark, L(0, Y0, 0), EAST, NORTH)          # read from the south, looking north
    if g.n[1] < 0:
        g = Plane(Y.mark, L(0, Y0, 0), -EAST, NORTH)
    e = 1.0 if g.r @ EAST > 0 else -1.0
    F = 0.015

    def box(x0, x1, z0, z1, mat):
        s0, s1 = sorted((z0 * e, z1 * e))
        g.rect(s0, x0, s1, x1, mat, F)

    # zebra from the plaza to the hall, from the hall to the west wing, and across the south lane
    for i in range(10):
        box(26.2, 30.2, -8.0 + i * 1.9, -7.05 + i * 1.9, white)
    for i in range(6):
        box(8.6 + i * 1.5, 9.35 + i * 1.5, -15.2, -11.0, white)
    for i in range(7):
        box(-20.8, -17.6, -5.6 + i * 1.6, -4.8 + i * 1.6, white)
    # lane edges
    for z in (-10.6, 13.4):
        box(-16.0, 25.0, z - 0.09, z + 0.09, acid)
    for x in (25.6, -17.2):
        box(x - 0.09, x + 0.09, -10.6, 13.4, acid)
    # hazard ring round the plinth, bay numbers, arrows to the stairs
    for f in "NSWE":
        p = side(Y.mark, f, 6.1)
        o = p.at(-6.4, Y0 + F)
        u = p.n if np.cross(p.r, p.n)[1] > 0 else -p.n
        Y.d.band("hazard", o, p.r, u, 12.8, 0.42)
    g.code("E2", -6.5, 32.0, 6.0, white, F)
    g.rect(-6.5, 31.0, 4.2, 31.4, acid, F)
    for n, x, z in (("01", 20.6, -2.6), ("02", -15.4, 1.0), ("03", 3.6, -13.2), ("04", -5.6, -13.2), ("05", 15.4, 6.4)):
        g.code(n, z * e - 0.8, x, 1.9, acid, F)
    for x, z, d in ((-14.6, -12.2, -1), (-9.4, 11.9, 1)):    # stair feet
        a = Plane(Y.mark, L(x, Y0, z), EAST * d, NORTH * d if g.n[1] * e > 0 else -NORTH * d)
        if a.n[1] < 0:
            a = Plane(Y.mark, L(x, Y0, z), EAST * d, -a.u)
        for i in range(3):
            a.chevron(-1.6 + i * 1.0, -0.7, 0.95, 1.4, acid, out=F)
    # wing floors: black on the side wings' pale paving, white on the south wing's asphalt
    for z in (-24.5, 28.0):
        for x in range(-14, 22, 6):
            box(x, x + 3.0, z - 0.11, z + 0.11, k)
    for i in range(14):
        box(-34.4, -31.4, -16.0 + i * 3.2, -14.9 + i * 3.2, white)
    for n, x, z, ink in (("08", -28.6, -14.0, white), ("08", -28.6, 14.0, white), ("06", 3.0, -28.4, k), ("07", 3.0, 31.4, k)):
        g.code(n, z * e - 1.4, x, 2.6, ink, F)


# ------------------------------------------------------------------ yard: cover
#   kind, x, z (tower frame), quarter turns
COVER = [
    ("module", 11.6, -3.2, 0), ("case", 11.4, -1.6, 0), ("tank", 15.8, 3.6, 0), ("module", 17.6, -4.6, 1), ("barrier", 21.4, 7.2, 1),
    ("container", 32.0, -10.5, 0), ("case", 30.0, -8.2, 0), ("barrier", 31.8, 11.6, 1),
    ("module", -10.8, -3.4, 0), ("case", -10.6, -1.8, 0), ("barrier", -11.2, 3.2, 1),
    ("generator", 10.4, -13.0, 0), ("barrier", 20.6, -12.8, 0), ("case", 19.0, 14.4, 0),
    ("module", 10.0, -23.0, 0), ("case", 12.2, -23.2, 1), ("tank", -14.0, -25.8, 0), ("barrier", 2.4, -26.6, 0), ("container", 18.2, -26.2, 0),
    ("container", 14.0, 25.6, 0), ("module", 2.2, 24.4, 0), ("case", 4.2, 24.6, 0), ("generator", -9.4, 29.6, 0), ("barrier", 21.4, 23.6, 0),
    ("tank", 21.0, 29.0, 0), ("barrier", -2.8, 31.0, 1),
    ("container", -26.6, -7.0, 1), ("module", -26.4, 8.4, 1), ("case", -26.2, 10.6, 0), ("tank", -35.6, 20.0, 0), ("generator", -26.6, 29.0, 1),
    ("barrier", -36.0, -14.2, 1), ("barrier", -36.0, -1.2, 1), ("module", -36.2, 11.0, 1),
]
FOOT = {"module": (2.5, 1.3), "case": (1.25, 0.9), "tank": (3.0, 3.0), "barrier": (2.7, 0.56), "container": (3.7, 2.3),
        "generator": (2.3, 1.15), "junction": (2.1, 0.95)}


# No new solid within `r` metres of these (game x, z, r): spawn places, stair feet, and the fixed points
# of src/world/campus-level.js: squad insertions, enemy field points, supply points
KEEP_CLEAR = [(16, 13, 4), (98, 62, 4), (86, -2, 4), (31, 80, 4), (52, 7, 4),
              (41.3, 53.0, 3), (69.8, 38.0, 3), (27.9, 66.5, 3), (79.0, -4.0, 3),
              (75, 1, 4), (25, 76, 4), (99, 16, 4), (91.5, 88, 4), (109.5, 52, 4),
              *((x, z, 3) for x, z in (
                  (16.5, -2), (34.5, -2), (52.5, -2), (70.5, -2), (88.5, -2), (12.5, 16), (30.5, 16), (48.5, 16),
                  (67, 16), (84.5, 16), (16.5, 34), (34.5, 34), (52.5, 34), (70.5, 34), (88.5, 34), (12.5, 52),
                  (29.6, 52.5), (48, 52.9), (66.5, 52), (84.5, 52), (102.5, 52), (16.5, 70), (34.5, 70),
                  (52.5, 70), (70.5, 70), (88.5, 70))),
              (28, -3, 2.5), (59, 32, 2.5), (14, 18, 2.5), (41, 72, 2.5), (79, 31, 2.5)]


def _clear(x, z, w, d, dg, margin=0.7):
    """Nothing but open ground under the footprint (existing geometry, 3.2 m down to the ground)."""
    c = L(x, 0, z)
    if any(math.hypot(c[0] - px, c[2] - pz) < r + max(w, d) / 2 for px, pz, r in KEEP_CLEAR):
        return False
    for i in np.linspace(-w / 2 - margin, w / 2 + margin, 7):
        for j in np.linspace(-d / 2 - margin, d / 2 + margin, 7):
            p = L(x + i, 3.3, z + j)
            hit, at, *_ = bpy.context.scene.ray_cast(dg, Vector(to_blender(*p)), Vector((0, 0, -1)), distance=6)
            if not hit or abs(at.z - Y0) > 0.03:
                return False
    return True


def cover(Y, dg):
    M = Y.M
    k, white, acid, teal, char = M["black"], M["white"], M["acid"], M["teal"], M["charcoal"]
    m, b = Y.cover, Y.cover_box
    placed = {}
    for i, (kind, x, z, turn) in enumerate(COVER + Y.props):
        w, d = FOOT[kind][::-1] if turn % 2 else FOOT[kind]
        if not _clear(x, z, w, d, dg, 0.35 if kind == "junction" else 0.7):
            Y.skipped.append([kind, x, z])
            continue
        placed[kind] = placed.get(kind, 0) + 1
        yaw = YAW + turn * math.pi / 2
        W, D = FOOT[kind]
        ex = np.array([math.cos(yaw), 0, -math.sin(yaw)])
        ez = np.array([math.sin(yaw), 0, math.cos(yaw)])
        o = L(x, Y0, z)

        def box(dx, y, dz, sx, sy, sz, mat, mesh=m, **kw):
            mesh.box(o + ex * dx + ez * dz + UP * (y + sy / 2), (sx, sy, sz), mat, yaw, **kw)

        def sides(half_x, half_z):
            for n, at in ((ez, half_z), (-ez, half_z), (ex, half_x), (-ex, half_x)):
                yield Plane(m, (o + n * at) * np.array([1, 0, 1]), np.cross(UP, n)), half_x if n is ez or abs(n @ ez) > 0.9 else half_z

        num = f"{(i * 7 + 11) % 90 + 10}"
        if kind == "module":                             # chest-high module with a recessed foot
            box(0, 0, 0, W - 0.2, 0.14, D - 0.2, k)
            box(0, 0.14, 0, W, 1.21, D, white)
            box(0, 1.35, 0, W - 0.16, 0.06, D - 0.16, M["light"])
            box(0, 0, 0, W, 1.41, D, k, b)
            for p, hw in sides(W / 2, D / 2):
                p.rect(-hw, Y0 + 0.14, hw, Y0 + 0.3, k, 0.012)
                if hw > 1:
                    p.code(num, -hw + 0.2, Y0 + 0.5, 0.62, k, 0.012)
                    p.rect(0.15, Y0 + 0.95, hw - 0.2, Y0 + 1.02, k, 0.012)
                    p.rect(0.15, Y0 + 0.8, hw * 0.6, Y0 + 0.87, k, 0.012)
                    p.slab(hw - 0.55, Y0 + 0.4, hw - 0.2, Y0 + 0.72, 0.05, teal)
                else:
                    p.stripes(-hw + 0.08, Y0 + 0.4, hw - 0.08, Y0 + 1.25, k, 0.16, 0.32, out=0.012)
        elif kind == "case":
            box(0, 0, 0, W, 0.62, D, teal)
            box(0, 0.62, 0, W + 0.04, 0.2, D + 0.04, char)
            for s in (-1, 1):
                box(s * (W / 2 - 0.2), 0, 0, 0.12, 0.84, D + 0.07, acid)
            box(0, 0, 0, W + 0.04, 0.84, D + 0.04, k, b)
            for p, hw in sides(W / 2, D / 2):
                p.rect(-0.16, Y0 + 0.2, 0.16, Y0 + 0.44, k, 0.012)
        elif kind == "container":                        # open-framed unit, tall cover
            box(0, 0.12, 0, W - 0.24, 2.2, D - 0.24, white)
            for sx in (-1, 1):
                for sz in (-1, 1):
                    box(sx * (W / 2 - 0.09), 0, sz * (D / 2 - 0.09), 0.18, 2.44, 0.18, k)
                for y in (0, 2.26):
                    box(sx * (W / 2 - 0.09), y, 0, 0.18, 0.18, D - 0.36, k)
            for sz in (-1, 1):
                for y in (0, 2.26):
                    box(0, y, sz * (D / 2 - 0.09), W - 0.36, 0.18, 0.18, k)
            box(0, 0, 0, W, 2.44, D, k, b)
            for p, hw in sides(W / 2 - 0.12, D / 2 - 0.12):
                if hw > 1.2:
                    p.code(num, -hw + 0.35, Y0 + 1.05, 1.0, k, 0.012)
                    p.stripes(0.35, Y0 + 0.35, hw - 0.3, Y0 + 0.75, k, 0.16, 0.32, out=0.012)
                    p.rect(0.35, Y0 + 1.7, hw - 0.3, Y0 + 1.78, k, 0.012)
                    p.slab(0.4, Y0 + 0.95, 1.1, Y0 + 1.55, 0.06, acid)
                else:
                    p.slab(-hw + 0.25, Y0 + 0.3, hw - 0.25, Y0 + 2.05, 0.04, acid)
                    p.stripes(-hw + 0.35, Y0 + 0.4, hw - 0.35, Y0 + 1.95, k, 0.2, 0.42, out=0.055)
        elif kind == "tank":
            R = 1.4
            t = np.linspace(0, 2 * math.pi, 17)
            prof = [(R + 0.08, 0.0), (R + 0.08, 0.3), (R, 0.3), (R, 2.35), (R * 0.86, 2.7), (R * 0.45, 2.86), (0.0, 2.9)]
            for (r0, y0), (r1, y1) in zip(prof, prof[1:]):
                mat = k if y1 <= 0.3 else white if y1 < 2.5 else M["light"]
                for a0, a1 in zip(t, t[1:]):
                    q4 = [o + ex * r * math.cos(a) + ez * r * math.sin(a) + UP * y for r, a, y in
                          ((r0, a1, y0), (r0, a0, y0), (r1, a0, y1), (r1, a1, y1))]
                    m.face(q4 if r1 > 0 else q4[:3], mat)
            for y, h, mat in ((0.55, 0.32, acid), (2.05, 0.12, k)):
                for a0, a1 in zip(t, t[1:]):
                    m.face([o + ex * (R + 0.02) * math.cos(a) + ez * (R + 0.02) * math.sin(a) + UP * v
                            for a, v in ((a1, y), (a0, y), (a0, y + h), (a1, y + h))], mat)
            for a in range(4):
                n = ex * math.cos(a * math.pi / 2) + ez * math.sin(a * math.pi / 2)
                p = Plane(m, (o + n * (R + 0.01)) * np.array([1, 0, 1]), np.cross(UP, n))
                p.code("E2" if a % 2 == 0 else num, -0.38, Y0 + 1.2, 0.5, k, 0.05)
            box(0, 0, 0, 2 * R, 2.5, R * 1.1, k, b)
            box(0, 0, 0, R * 1.1, 2.5, 2 * R, k, b)
        elif kind == "barrier":
            for y, h, dd in ((0, 0.3, D), (0.3, 0.72, D * 0.62)):
                box(0, y, 0, W, h, dd, acid if y else k)
            box(0, 0, 0, W, 1.02, D * 0.8, k, b)
            for p, hw in sides(W / 2, D * 0.31):
                if hw > 1:
                    p.stripes(-hw + 0.1, Y0 + 0.42, hw - 0.1, Y0 + 0.92, k, 0.22, 0.46, out=0.012)
        elif kind == "generator":
            box(0, 0, 0, W, 0.16, D, k)
            box(0, 0.16, 0, W - 0.1, 1.3, D - 0.1, char)
            box(-W * 0.2, 1.46, 0, W * 0.45, 0.16, D * 0.7, teal)
            box(0, 0, 0, W, 1.5, D, k, b)
            for p, hw in sides(W / 2 - 0.05, D / 2 - 0.05):
                if hw > 0.8:
                    p.slab(-hw + 0.12, Y0 + 0.35, -0.05, Y0 + 1.3, 0.04, teal)
                    for v in range(6):
                        p.rect(0.12, Y0 + 0.4 + v * 0.15, hw - 0.14, Y0 + 0.47 + v * 0.15, k, 0.012)
                    p.code(num, -hw + 0.24, Y0 + 0.55, 0.5, k, 0.052)
        else:                                           # junction box under a cable fall
            box(0, 0, 0, W, 0.96, D, char)
            box(0, 0.96, 0, W - 0.2, 0.08, D - 0.2, acid)
            box(0, 0, 0, W, 1.02, D, k, b)
            for p, hw in sides(W / 2, D / 2):
                p.stripes(-hw + 0.08, Y0 + 0.08, hw - 0.08, Y0 + 0.3, acid, 0.14, 0.28, out=0.012)
    return placed


# ------------------------------------------------------------------ assembly
def _weld(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(o.data)
    bm.free()


def run(openings=None):
    scene = bpy.context.scene
    report = {"painted": [], "swapped": 0, "retired": []}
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
    M = RCP.materials()
    move_riser(report)
    retire(report)
    shift_soffits(back=True)
    for w in WALLS:
        paint_wall(w, M, report)
    piers = paint_piers(M, report)
    paint_soffits(M)
    shift_soffits()
    repaint_objects(M, report)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()

    Y = Yard(old)
    dress_walls(Y)
    dress_piers(Y, piers)
    dress_tower(Y)
    ducts_and_cables(Y)
    report["railMetres"] = round(deck_rails(Y, openings or OPENINGS), 1)
    report["stairFlights"] = stairs(Y, dg)
    ground_marks(Y)
    report["cover"] = cover(Y, dg)
    report["coverSkipped"] = Y.skipped

    made = []
    for mesh, role in ((Y.skin, "墙面图形贴花"), (Y.plate, "塔身饰面贴花"), (Y.duct, "吊挂风管"), (Y.cable, "线缆束"),
                       (Y.mark, "地面标线"), (Y.light, "吊顶灯带"), (Y.steps, "梯级饰面贴花")):
        o = mesh.build(f"{PRE}_{role}", old)
        if o is not None:
            o["lockdown_physics"] = "none"
            made.append(o)
    made.append(Y.d.build(f"{PRE}_警示贴花", old))
    for mesh, boxes, role in ((Y.rail, Y.rail_box, "塔台护栏"), (Y.cover, Y.cover_box, "场地掩体")):
        o = mesh.build(f"{PRE}_{role}", old)
        p = boxes.build(f"{PRE}_{role}·物理源", old)
        _weld(p)
        p.hide_render = True
        o["lockdown_physics_source"] = p.name
        made.append(o)
    report["objects"], report["triangles"] = {}, 0
    for o in made:
        if o is None:
            continue
        o["lockdown_recipe"] = o.get("lockdown_recipe") or "hero"
        n = sum(len(f.vertices) - 2 for f in o.data.polygons)
        report["objects"][o.name] = n
        report["triangles"] += n
    scene["lockdown_tower_district"] = json.dumps({"triangles": report["triangles"], "cover": report["cover"]})
    log("tower district:", json.dumps(report, ensure_ascii=False))
    return report


if __name__ == "__main__":
    args = script_args()
    out = args[args.index("--out") + 1] if "--out" in args else None
    ways = json.load(open(args[args.index("--openings") + 1], encoding="utf-8")) if "--openings" in args else None
    run(openings=ways)
    bpy.ops.wm.save_as_mainfile(filepath=out or str(STYLED_BLEND), compress="--out" not in args)
    log("saved", out or STYLED_BLEND)
