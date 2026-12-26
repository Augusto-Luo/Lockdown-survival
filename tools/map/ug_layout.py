"""The underground hall (V10) as a facility: rooms, corridors, cover and light, replacing the sports
courts. Called by stylize_play.py (pass 5); also runs alone for a quick look at the plan:

    Blender -b ../lockdown-source/lockdown-full.blend --python tools/map/ug_layout.py -- --preview <dir>

Everything is laid out in the hall's own frame, because the hall sits ~13.7 deg off the game axes:
    s  along the long axis, north (-) to south (+)
    r  across it, west wall (-) to east wall (+)
    y  metres above the hall floor (FLOOR)
Eight ways in: UG01-04 through the east wall, WG01-04 through the west wall. Each opens onto a
gallery that runs the length of its wall; between the galleries lie, north to south, the cold store,
the workshop and the lab, the core vault with a pump room and a control room on its flanks, the
barracks and the power room, and the loading dock. A spine corridor joins the bays to the vault.

Physics comes from the usual export rules (physics_gen.py), so the parts are split by what they are:
    MX_UG_隔墙        partition walls, solid, one box per run so each face makes one row of colliders
    MX_UG_掩体        cover and machines, solid. Boxes with a face between 1.2 and 2 m wide stand on
                      the game axes, where their colliders are exact (a turned face of that size gets
                      one fat box)
    MX_UG_装卸平台     decks: the top is floor, the sides are walls ("平台" = walk-only)
    MX_UG_坡道        ramps up to the dock deck
    MX_UG_吊顶        the dropped ceilings: faces that look down only, so they give head room and
                      nothing to stand on
    everything else   paint, trim, light strips, lamps, hoses, ducts, overhead racks:
                      lockdown_physics = "none"

The fit-out follows two reference boards (white resin floor that mirrors the lamps, black tiled
ceilings with yellow-framed lamp panels, grey crates with printed dither labels on yellow pallets,
black hoses, navy ducts, cobalt machines with green tube arms). Every code and marking is Lockdown's
own.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
import style_kit as K  # noqa: E402

FLOOR = -13.6
H = 4.2          # partition height
T = 0.4          # partition thickness
DOOR_H = 3.0
SILL, HEAD = 1.1, 2.3     # firing slots in the vault walls
CH = 4.32        # underside of the dropped ceilings (the partitions' caps end at 4.3)
RIG = 6.4        # lamp rigs hung in the three tall bays
# grid lines (hall frame)
RA, RB = -19.5, 20.5      # inner edges of the west and east galleries
RC = 13.0                 # half width of the core vault
SP = 2.5                  # half width of the spine corridor
SN, SCN, SCS, SS = -30.0, -13.0, 13.0, 31.0   # cold store | workshop+lab | vault | barracks+power | dock

# What stood in the hall as a sports venue. All of it goes.
FIXTURE_COLLS = ("H10_05_标准球场与场线", "H10_06_球网与休息设施")
FIXTURE_OBJECTS = ("H10_东侧贯通公共走廊", "H10_横向通道_1", "H10_横向通道_2", "H10_横向通道_3", "H10_横向通道_4")

ROOMS = [  # code, name, tag, colour key, (s0, s1, r0, r1) with None = the hall wall
    ("UG-N", "北库", "COLD STORE", "blue", (None, SN, RA, RB)),
    ("UG-1", "机修间", "WORKSHOP", "orange", (SN, SCN, RA, -SP)),
    ("UG-2", "实验室", "LAB", "teal", (SN, SCN, SP, RB)),
    ("UG-5", "泵房", "PUMP ROOM", "blue", (SCN, SCS, RA, -RC)),
    ("UG-C", "核心库", "CORE VAULT", "red", (SCN, SCS, -RC, RC)),
    ("UG-6", "中控室", "CONTROL", "magenta", (SCN, SCS, RC, RB)),
    ("UG-3", "营房", "BARRACKS", "green", (SCS, SS, RA, -SP)),
    ("UG-4", "配电室", "POWER", "white", (SCS, SS, SP, RB)),
    ("UG-S", "装卸坞", "DOCK", "magenta", (SS, None, RA, RB)),
    ("UG-W", "西廊", "WEST GALLERY", "acid", (None, None, None, RA)),
    ("UG-E", "东廊", "EAST GALLERY", "acid", (None, None, RB, None)),
    ("UG-A", "北中轴", "SPINE NORTH", "acid", (SN, SCN, -SP, SP)),
    ("UG-B", "南中轴", "SPINE SOUTH", "acid", (SCS, SS, -SP, SP)),
]
LIGHT_HEX = {"red": "#FF2A2A", "green": "#39FF5A", "blue": "#2E7BFF", "magenta": "#FF2FB4", "acid": "#C4DF12",
             "teal": "#14C2B3", "orange": "#EE6420", "white": "#E7E5DC"}


def _game_xz(obj):
    mw = obj.matrix_world
    return np.array([[(mw @ v.co).x - 95.0, -((mw @ v.co).y + 75.0)] for v in obj.data.vertices])


class Hall:
    """The hall's frame and inner faces, measured from the slab and the four concrete walls."""

    def __init__(self):
        pts = _game_xz(bpy.data.objects["H10_主馆整片基础地坪"])
        best = None
        for deg in np.arange(0.0, 90.0, 0.05):
            a = math.radians(deg)
            ax, bx = np.array([math.sin(a), math.cos(a)]), np.array([math.cos(a), -math.sin(a)])
            s, r = pts @ ax, pts @ bx
            area = (s.max() - s.min()) * (r.max() - r.min())
            if best is None or area < best[0]:
                best = (area, ax)
        ax = best[1]
        if ax[1] < 0:
            ax = -ax
        bx = np.array([ax[1], -ax[0]])
        if bx[0] < 0:
            bx = -bx
        self.A, self.B = ax, bx
        self.C = ax * ((pts @ ax).min() + (pts @ ax).max()) / 2 + bx * ((pts @ bx).min() + (pts @ bx).max()) / 2
        self.yaw = math.atan2(-ax[1], ax[0])      # box local x runs along A

        def span(name, axis):
            q = (_game_xz(bpy.data.objects[name]) - self.C) @ axis
            return float(q.min()), float(q.max())
        self.S0 = span("H10_主体混凝土墙_wall_n", ax)[1]
        self.S1 = span("H10_主体混凝土墙_wall_s", ax)[0]
        self.R0 = span("H10_主体混凝土墙_wall_w", bx)[1]
        self.R1 = span("H10_主体混凝土墙_wall_e", bx)[0]

    def G(self, s, r, y=None):
        p = self.C + self.A * s + self.B * r
        return (float(p[0]), float(p[1])) if y is None else (float(p[0]), FLOOR + float(y), float(p[1]))

    def sr(self, x, z):
        q = np.array([x, z]) - self.C
        return float(q @ self.A), float(q @ self.B)

    def openings(self, prefix, cutter, n):
        """(s0, s1) of a shaft door cut into a long wall, from its boolean cutter."""
        obj = bpy.data.objects.get(cutter.format(n=n))
        if obj is None:
            return None
        s = (_game_xz(obj) - self.C) @ self.A
        return {"code": f"{prefix}0{n}", "s": [round(float(s.min()), 2), round(float(s.max()), 2)]}


def clear_fixtures(log=print):
    """Courts, lines, nets, benches and the painted walkways: the hall is emptied to the bare slab."""
    gone = 0
    for cn in FIXTURE_COLLS:
        coll = bpy.data.collections.get(cn)
        for o in list(coll.all_objects) if coll else ():
            bpy.data.objects.remove(o, do_unlink=True)
            gone += 1
    for name in FIXTURE_OBJECTS:
        o = bpy.data.objects.get(name)
        if o is not None:
            bpy.data.objects.remove(o, do_unlink=True)
            gone += 1
    log(f"hall cleared: {gone} sports fixtures removed")
    return gone


def materials(M):
    """Room lights and paints on top of the kit materials stylize_play.py made."""
    L, P = {}, {}
    for key, hexv in LIGHT_HEX.items():
        L[key] = K.material(f"MX_灯带_UG_{key}", hexv, 0.4, emit=hexv, strength=9.0)
    P.update({"red": K.material("MX_UG_涂装_red", "#B3191E", 0.5), "green": K.material("MX_UG_涂装_green", "#2A9B3C", 0.5),
              "blue": K.material("MX_UG_涂装_blue", "#1F49B8", 0.5), "magenta": M["magenta"], "acid": M["acid"],
              "teal": M["teal"], "orange": M["orange"], "white": M["white"]})
    X = {   # the fit-out
        "ceil": K.material("MX_UG_吊顶黑板", "white", 0.78, image=K.grid_texture("MX_ug_ceiling", "#0c0d0f", "#2b2e32")),
        "lamp": K.material("MX_灯带_UG_灯板", "#F3F1E8", 0.4, emit="#FFF5E2", strength=5.0),
        "yellow": K.material("MX_UG_设备黄", "#F0C808", 0.42),
        "crate": K.material("MX_UG_货箱灰", "#B4B6B1", 0.55),
        "label": K.material("MX_UG_点阵标签", "white", 0.6, image=K.dither_texture("MX_ug_label", seed=7)),
        "label2": K.material("MX_UG_点阵标签乙", "white", 0.6, image=K.dither_texture("MX_ug_label_b", seed=23)),
        "hose": K.material("MX_UG_软管黑", "#0b0c0d", 0.46),
        "navy": K.material("MX_UG_风管藏青", "#17224A", 0.5),
        "cobalt": K.material("MX_UG_设备蓝", "#1E3CD2", 0.38, 0.1),
        "green": K.material("MX_UG_机械臂绿", "#58B02A", 0.4),
        "red": K.material("MX_UG_端板红", "#D8262B", 0.45),
        "ink": K.material("MX_UG_地面标线黑", "#111214", 0.6),
        "grate": K.material("MX_UG_地面格栅涂装", "white", 0.55, image=K.grate_texture("MX_ug_grate", "#111214", "#D9DAD5")),
        "checker_l": K.material("MX_UG_地面浅棋盘", "white", 0.5,
                                image=K.checker_texture("MX_ug_checker_light", "#9A9D99", "#D6D7D2")),
        "paper": K.material("MX_UG_纸张", "white", 0.7, image=K.paper_texture("MX_ug_paper")),
    }
    return L, P, X


def build(M, coll, registry, log=print):
    hall = Hall()
    S0, S1, R0, R1 = hall.S0, hall.S1, hall.R0, hall.R1
    G, YAW = hall.G, hall.yaw
    L, P, X = materials(M)
    WALL, DARK, BLACK = M["panel"], M["graphite"], M["black"]
    log(f"hall frame: centre {hall.C.round(2).tolist()}, s [{S0:.2f}, {S1:.2f}], r [{R0:.2f}, {R1:.2f}]")

    walls, trim, glow, paint = K.Mesh(), K.Mesh(), K.Mesh(), K.Mesh()
    cover, deck, ramp, over = K.Mesh(), K.Mesh(), K.Mesh(), K.Mesh()
    ceil, decor = K.Mesh(), K.Mesh()
    counts = {}
    lamps = []      # (x, y, z) of every lamp panel, for the game's light pool
    UNIT = [(0, 0), (1, 0), (1, 1), (0, 1)]
    rng = np.random.default_rng(1017)

    solids = []     # (kind, s0, s1, r0, r1, y0, y1) of every solid, for check()

    def box(mesh, s0, s1, r0, r1, y0, y1, mat, **kw):
        if mesh in (walls, cover, deck):
            solids.append(("wall" if mesh is walls else "deck" if mesh is deck else "cover",
                           min(s0, s1), max(s0, s1), min(r0, r1), max(r0, r1), y0, y1))
        x, z = G((s0 + s1) / 2, (r0 + r1) / 2)
        mesh.box((x, FLOOR + (y0 + y1) / 2, z), (abs(s1 - s0), y1 - y0, abs(r1 - r0)), mat, yaw=YAW, **kw)

    def quad(mesh, axis, c, a, b, y0, y1, mat, side, unit=False):
        """Flat panel on the plane axis = c (axis "s": a wall running along s at r = c), facing `side`
        (+1: toward +r for an "s" wall, toward +s for an "r" wall). unit: the image fills it once."""
        uv = UNIT if unit else None
        if axis == "s":
            pts = [G(a, c, y0), G(b, c, y0), G(b, c, y1), G(a, c, y1)]      # this winding faces -r
            keep = side < 0
        else:
            pts = [G(c, a, y0), G(c, b, y0), G(c, b, y1), G(c, a, y1)]      # this winding faces +s
            keep = side > 0
        mesh.face(pts if keep else pts[::-1], mat, uv if uv is None or keep else uv[::-1])

    def flat(mesh, s0, s1, r0, r1, y, mat, up=True, tile=None, unit=False):
        """Level rectangle at y, facing up or down. tile: metres per image repeat, in the hall's frame."""
        pts = [G(s0, r0, y), G(s0, r1, y), G(s1, r1, y), G(s1, r0, y)]
        uv = UNIT if unit else [(s0 / tile, r0 / tile), (s0 / tile, r1 / tile), (s1 / tile, r1 / tile),
                                (s1 / tile, r0 / tile)] if tile else None
        n = np.cross(np.subtract(pts[1], pts[0]), np.subtract(pts[2], pts[0]))
        if (n[1] > 0) != up:
            pts, uv = pts[::-1], (uv[::-1] if uv else None)
        mesh.face(pts, mat, uv)

    def panel(mesh, pts, mat, outward, unit=True):
        """Any flat quad, wound to face `outward` (a game-space direction)."""
        n = np.cross(np.subtract(pts[1], pts[0]), np.subtract(pts[2], pts[0]))
        uv = UNIT if unit else None
        if float(np.dot(n, outward)) < 0:
            pts, uv = pts[::-1], (uv[::-1] if uv else None)
        mesh.face(pts, mat, uv)

    def strip(axis, c, a, b, colours):
        """Both faces of a wall stretch: dark dado, the colour band and light strip of the room on each side."""
        for side, key in zip((-1, 1), colours):
            f = c + side * (T / 2 + 0.012)
            quad(trim, axis, f, a, b, 0.0, 1.0, DARK, side)
            if key:
                quad(trim, axis, f, a, b, 3.5, 3.95, P[key], side)
                quad(glow, axis, c + side * (T / 2 + 0.03), a, b, 3.22, 3.32, L[key], side)

    def solid(axis, c, a, b, y0=0.0, y1=H):
        if b - a < 0.05:
            return
        if axis == "s":
            box(walls, a, b, c - T / 2, c + T / 2, y0, y1, WALL, mats={"top": BLACK})
        else:
            box(walls, c - T / 2, c + T / 2, a, b, y0, y1, WALL, mats={"top": BLACK})

    def cap(axis, c, a, b):
        if axis == "s":
            box(trim, a, b, c - T / 2 - 0.06, c + T / 2 + 0.06, H, H + 0.1, BLACK)
        else:
            box(trim, c - T / 2 - 0.06, c + T / 2 + 0.06, a, b, H, H + 0.1, BLACK)

    def run(axis, c, a, b, colours, doors=(), slots=(), ext=(True, True)):
        """A partition from a to b with doors (full gaps under a 3 m header) and firing slots."""
        a0, b0 = a - (T / 2 if ext[0] else 0), b + (T / 2 if ext[1] else 0)
        gaps = sorted([(d0, d1, "door") for d0, d1 in doors] + [(w0, w1, "slot") for w0, w1 in slots])
        at = a0
        for g0, g1, kind in gaps:
            solid(axis, c, at, g0)
            strip(axis, c, at, g0, colours)
            if kind == "door":
                solid(axis, c, g0, g1, DOOR_H, H)
                for side, key in zip((-1, 1), colours):      # frame: posts, lintel, light over the door
                    f = c + side * (T / 2 + 0.05)
                    for p in (g0 + 0.12, g1 - 0.12):
                        quad(trim, axis, f, p - 0.12, p + 0.12, 0.0, DOOR_H, M["acid"], side)
                    quad(trim, axis, f, g0, g1, DOOR_H, DOOR_H + 0.3, M["hazard"], side)
                    quad(glow, axis, c + side * (T / 2 + 0.07), g0 + 0.3, g1 - 0.3, DOOR_H + 0.36, DOOR_H + 0.46,
                         L[key or "white"], side)
                # threshold paint
                m0, m1 = g0 + 0.1, g1 - 0.1
                if axis == "s":
                    box(paint, m0, m1, c - 0.9, c + 0.9, 0.012, 0.024, M["hazard"], faces=("top",), uv_scale=0.6)
                else:
                    box(paint, c - 0.9, c + 0.9, m0, m1, 0.012, 0.024, M["hazard"], faces=("top",), uv_scale=0.6)
                counts["doors"] = counts.get("doors", 0) + 1
            else:
                solid(axis, c, g0, g1, 0.0, SILL)
                solid(axis, c, g0, g1, HEAD, H)
                n = max(1, round((g1 - g0) / 2.5))
                for k in range(1, n):                      # mullions
                    p = g0 + (g1 - g0) * k / n
                    solid(axis, c, p - 0.1, p + 0.1, SILL, HEAD)
                for side, key in zip((-1, 1), colours):
                    f = c + side * (T / 2 + 0.012)
                    quad(trim, axis, f, g0, g1, 0.0, SILL - 0.12, DARK, side)
                    quad(trim, axis, f, g0, g1, SILL - 0.12, SILL, M["hazard"], side)
                    if key:
                        quad(trim, axis, f, g0, g1, 3.5, 3.95, P[key], side)
                        quad(glow, axis, c + side * (T / 2 + 0.03), g0, g1, 3.22, 3.32, L[key], side)
            at = g1
        solid(axis, c, at, b0)
        strip(axis, c, at, b0, colours)
        cap(axis, c, a0, b0)

    # ---------------------------------------------------------------- partitions
    # gallery walls (doors keep clear of the shaft doors opposite, so no shaft looks straight into a room)
    run("s", RA, SN, SS, ("acid", None), doors=[(-24, -21), (-9.5, -6.5), (6.5, 9.5), (20, 23)])
    run("s", RB, SN, SS, (None, "acid"), doors=[(-23, -20), (-3, 0), (7, 10), (21, 24)])
    for (a, b), (cw, ce) in (((SN, SCN), ("orange", "teal")), ((SCS, SS), ("green", "white"))):
        north = a == SN
        run("s", -SP, a, b, (cw, "acid"), doors=[(-21.5, -18.5)] if north else [(20.5, 23.5)])
        run("s", SP, a, b, ("acid", ce), doors=[(-25.5, -22.5)] if north else [(17.5, 20.5)])
    run("s", -RC, SCN, SCS, ("blue", "red"), doors=[(-1.5, 1.5)], slots=[(-10, -5), (5, 10)])
    run("s", RC, SCN, SCS, ("red", "magenta"), doors=[(-1.5, 1.5)], slots=[(-10, -5), (5, 10)])
    # cross walls
    run("r", SN, RA, -SP, ("blue", "orange"), doors=[(-13, -10)])
    run("r", SN, SP, RB, ("blue", "teal"), doors=[(10, 13)])
    run("r", SS, RA, -SP, ("green", "magenta"), doors=[(-13, -10)])
    run("r", SS, SP, RB, ("white", "magenta"), doors=[(10, 13)])
    run("r", SCN, RA, -RC, ("orange", "blue"), doors=[(-17.8, -15.3)])
    run("r", SCN, -RC, -SP, ("orange", "red"))
    run("r", SCN, -SP, SP, ("acid", "red"), doors=[(-2, 2)], ext=(False, False))
    run("r", SCN, SP, RC, ("teal", "red"))
    run("r", SCN, RC, RB, ("teal", "magenta"), doors=[(15.5, 18)])
    run("r", SCS, RA, -RC, ("blue", "green"), doors=[(-17.8, -15.3)])
    run("r", SCS, -RC, -SP, ("red", "green"))
    run("r", SCS, -SP, SP, ("red", "acid"), doors=[(-2, 2)], ext=(False, False))
    run("r", SCS, SP, RC, ("red", "white"))
    run("r", SCS, RC, RB, ("magenta", "white"), doors=[(15.5, 18)])
    # screens between the bays and the galleries
    run("s", RA, -40, -34.5, ("acid", "blue"))
    run("s", RB, -47, -41, ("blue", "acid"))
    run("s", RA, 34.5, 38, ("acid", "magenta"))
    run("s", RB, 44, 48, ("magenta", "acid"))
    # baffles: each gallery is cut into runs of ~27 m, the passage swapping sides
    for s, r0, r1 in ((-28, R0, R0 + 3.3), (0, RA - 3.3, RA), (27, R0, R0 + 3.3)):
        run("r", s, r0, r1, ("acid", "acid"), ext=(False, False))
    for s, r0, r1 in ((-27, RB, RB + 3.3), (3.5, R1 - 3.3, R1), (28, RB, RB + 3.3)):
        run("r", s, r0, r1, ("acid", "acid"), ext=(False, False))

    # ---------------------------------------------------------------- cover
    def note(code, kind, s, r):
        x, z = G(s, r)
        registry["cover"].append({"sector": code, "kind": kind, "x": round(x, 1), "z": round(z, 1)})
        counts[code] = counts.get(code, 0) + 1

    def block(code, kind, s, r, ds, dr, h, mat, top=None, y0=0.0, world=False):
        """One solid. world=True stands it on the game axes (exact colliders for 1.2-2 m faces)."""
        if world:
            x, z = G(s, r)
            cover.box((x, FLOOR + y0 + h / 2, z), (ds, h, dr), mat, mats={"top": top or BLACK})
            half = math.hypot(ds, dr) / 2 * 0.9
            solids.append(("cover", s - half, s + half, r - half, r + half, y0, y0 + h))
        else:
            box(cover, s - ds / 2, s + ds / 2, r - dr / 2, r + dr / 2, y0, y0 + h, mat, mats={"top": top or BLACK})
        if y0 == 0.0:
            note(code, kind, s, r)

    def container(code, s, r, along, key, stacked=False, base=0.0):
        """A freight box: grey shell, a band in the bay's colour, a printed label on each long side."""
        ds, dr = (6.0, 2.4) if along == "s" else (2.4, 6.0)
        for level in range(2 if stacked else 1):
            y0 = base + level * 2.62
            a0, a1, b0, b1 = s - ds / 2, s + ds / 2, r - dr / 2, r + dr / 2
            # three bands, each at least 0.45 m high: a lower face would be read as a step, not a wall
            box(cover, a0, a1, b0, b1, y0 + 0.02, y0 + 1.6, X["crate"], faces=("px", "nx", "pz", "nz"))
            box(cover, a0, a1, b0, b1, y0 + 1.6, y0 + 2.1, P[key], faces=("px", "nx", "pz", "nz"))
            box(cover, a0, a1, b0, b1, y0 + 2.1, y0 + 2.6, X["crate"], mats={"top": BLACK},
                faces=("px", "nx", "pz", "nz", "top"))
            box(trim, a0 - 0.04, a1 + 0.04, b0 - 0.04, b1 + 0.04, y0 + 2.5, y0 + 2.62, BLACK)
            box(trim, a0 - 0.04, a1 + 0.04, b0 - 0.04, b1 + 0.04, y0, y0 + 0.14, X["yellow"])
            for cs in (a0 + 0.07, a1 - 0.07):               # corner posts
                for cr in (b0 + 0.07, b1 - 0.07):
                    box(trim, cs - 0.09, cs + 0.09, cr - 0.09, cr + 0.09, y0 + 0.14, y0 + 2.5, DARK)
            lab = X["label"] if (level + int(abs(s * 3))) % 2 else X["label2"]
            if along == "s":
                for side, c in ((-1, b0 - 0.012), (1, b1 + 0.012)):
                    quad(trim, "s", c, s - 2.3, s - 1.1, y0 + 0.5, y0 + 1.4, lab, side, unit=True)
                    quad(trim, "s", c, s + 1.3, s + 2.5, y0 + 0.28, y0 + 0.42, M["orange"], side)
            else:
                for side, c in ((-1, a0 - 0.012), (1, a1 + 0.012)):
                    quad(trim, "r", c, r - 2.3, r - 1.1, y0 + 0.5, y0 + 1.4, lab, side, unit=True)
                    quad(trim, "r", c, r + 1.3, r + 2.5, y0 + 0.28, y0 + 0.42, M["orange"], side)
        note(code, "container", s, r)

    def barrier(code, s, r, along="s"):
        ds, dr = (3.2, 0.6) if along == "s" else (0.6, 3.2)
        block(code, "barrier", s, r, ds, dr, 1.1, DARK, top=M["hazard"])

    def pallet_at(x, z, n, base=0.0, pile="cover"):
        """One yellow pallet on the game axes with n grey crates on it (n = 1..3: 0.96, 1.68, 2.4 m)."""
        y = FLOOR + base
        cover.box((x, y + 0.05, z), (1.5, 0.10, 1.5), BLACK)
        cover.box((x, y + 0.17, z), (1.6, 0.14, 1.6), X["yellow"])
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):           # latches on the pallet's rim
            for t in (-0.45, 0.45):
                cx, cz = x + dx * 0.81 + dz * t, z + dz * 0.81 + dx * t
                trim.box((cx, y + 0.17, cz), (0.05 if dx else 0.2, 0.09, 0.2 if dx else 0.05), M["orange"])
        at = 0.24
        for k in range(n):
            cover.box((x, y + at + 0.34, z), (1.4, 0.68, 1.4), X["crate"])
            lab = X["label"] if (k + int(abs(x * 7))) % 2 else X["label2"]
            y0, y1 = y + at + 0.12, y + at + 0.56
            for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                if dx:
                    pts = [(x + dx * 0.712, y0, z - 0.42), (x + dx * 0.712, y0, z + 0.42),
                           (x + dx * 0.712, y1, z + 0.42), (x + dx * 0.712, y1, z - 0.42)]
                else:
                    pts = [(x - 0.42, y0, z + dz * 0.712), (x + 0.42, y0, z + dz * 0.712),
                           (x + 0.42, y1, z + dz * 0.712), (x - 0.42, y1, z + dz * 0.712)]
                panel(trim, pts, lab, (dx, 0, dz))
            at += 0.72
        trim.box((x + 0.54, y + 0.24 + n * 0.36, z), (0.1, n * 0.72, 1.43), M["orange"])   # the strap
        s, r = hall.sr(x, z)
        solids.append((pile, s - 0.97, s + 0.97, r - 0.97, r + 0.97, base, base + 0.24 + n * 0.72))

    def pallets(code, s, r, heights=(2, 3), base=0.0, row=False):
        """A pile of pallets on the game axes; the first stands on (s, r). row: in a line down the
        hall (a gallery keeps its width), not in a cluster."""
        x, z = G(s, r)
        spots = ((0.0, 0.0), (0.28, 1.76), (0.56, 3.52)) if row else ((0.0, 0.0), (1.74, 0.14), (0.28, 1.76))
        for n, (ox, oz) in zip(heights, spots):
            pallet_at(x + ox, z + oz, n, base, f"pile {s:.1f} {r:.1f}")     # one pile: its pallets may touch
        note(code, "pallets", s, r)

    def trays(code, s, r, along="s", n=5):
        """A stack of yellow carrier trays, waist high: a solid core with the trays as its skin."""
        ds, dr = (2.4, 1.0) if along == "s" else (1.0, 2.4)
        h = 0.02 + n * 0.23
        box(cover, s - ds / 2 + 0.04, s + ds / 2 - 0.04, r - dr / 2 + 0.04, r + dr / 2 - 0.04, 0.0, h - 0.03, BLACK)
        for k in range(n):
            y0 = 0.02 + k * 0.23
            box(trim, s - ds / 2, s + ds / 2, r - dr / 2, r + dr / 2, y0, y0 + 0.2, X["yellow"])
            for e in (-0.7, 0.7):                           # latches down both long faces
                if along == "s":
                    for c in (r - dr / 2 - 0.03, r + dr / 2 + 0.03):
                        box(trim, s + e - 0.09, s + e + 0.09, c - 0.03, c + 0.03, y0 + 0.05, y0 + 0.15, M["orange"])
                else:
                    for c in (s - ds / 2 - 0.03, s + ds / 2 + 0.03):
                        box(trim, c - 0.03, c + 0.03, r + e - 0.09, r + e + 0.09, y0 + 0.05, y0 + 0.15, M["orange"])
        note(code, "trays", s, r)

    def tank(code, s, r, radius, h, key):
        cover.cylinder(G(s, r, 0.0), G(s, r, h), radius, DARK, 12)
        glow.cylinder(G(s, r, h * 0.3), G(s, r, h * 0.3 + 0.12), radius + 0.03, L[key], 12, caps=False)
        glow.cylinder(G(s, r, h * 0.8), G(s, r, h * 0.8 + 0.12), radius + 0.03, L[key], 12, caps=False)
        note(code, "tank", s, r)

    def hose(pts, radius=0.075):
        """A black hose lying on the floor through the (s, r) points given: stepped over, never solid."""
        q = np.array([pts[0]] + list(pts) + [pts[-1]], float)
        line = []
        for i in range(1, len(q) - 2):
            p0, p1, p2, p3 = q[i - 1], q[i], q[i + 1], q[i + 2]
            for t in np.linspace(0, 1, max(2, int(np.linalg.norm(p2 - p1) / 0.4)), endpoint=False):
                line.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                                   + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
        line.append(q[-1])
        for a, b in zip(line, line[1:]):
            if np.linalg.norm(b - a) > 1e-3:
                decor.cylinder(G(a[0], a[1], radius), G(b[0], b[1], radius), radius, X["hose"], 6, caps=False)
        for end in (line[0], line[-1]):                     # a coupling at each end
            decor.cylinder(G(end[0], end[1], 0.0), G(end[0], end[1], 0.2), 0.13, X["yellow"], 8)

    def papers(s, r, n=5, spread=1.6):
        """Printed sheets dropped on the floor."""
        for _ in range(n):
            ps, pr = s + rng.uniform(-spread, spread), r + rng.uniform(-spread, spread)
            a = rng.uniform(0, math.pi)
            u, v = np.array([math.cos(a), math.sin(a)]) * 0.15, np.array([-math.sin(a), math.cos(a)]) * 0.105
            pts = [G(*(np.array([ps, pr]) + du * u + dv * v), 0.03) for du, dv in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            panel(paint, pts, X["paper"], (0, 1, 0))

    def machine(code, s, r, along, length, arms_side, tag, arms=(-0.3, 0.0, 0.3)):
        """A cobalt process machine on a black plinth: a hump, red end plates, vent bands, label plates, a
        yellow control box, and green tube arms that arch from floor sockets over the walkway onto its
        back. The walkway under the arms is 1.6 m clear."""
        W, H0, H1 = 2.6, 0.5, 2.9
        L2 = length / 2

        def at(u, v):
            return (s + u, r + v) if along == "s" else (s + v, r + u)

        def hbox(mesh, u0, u1, v0, v1, y0, y1, mat, **kw):
            (sa, ra), (sb, rb) = at(u0, v0), at(u1, v1)
            box(mesh, min(sa, sb), max(sa, sb), min(ra, rb), max(ra, rb), y0, y1, mat, **kw)

        def side(v_sign, u0, u1, y0, y1, mat, off=0.015, unit=False):
            c = (r if along == "s" else s) + v_sign * (W / 2 + off)
            base = s if along == "s" else r
            quad(trim, "s" if along == "s" else "r", c, base + u0, base + u1, y0, y1, mat, v_sign, unit=unit)

        hbox(cover, -L2 + 0.3, L2 - 0.3, -W / 2 + 0.25, W / 2 - 0.25, 0.0, H0, BLACK)
        hbox(cover, -L2, L2, -W / 2, W / 2, H0, H1, X["cobalt"], mats={"top": X["navy"]})
        hbox(cover, -L2 + 0.4, -L2 + 0.4 + length * 0.4, -W / 2 + 0.3, W / 2 - 0.3, H1, H1 + 0.9, X["cobalt"],
             mats={"top": BLACK})
        for e in (-1, 1):                                   # red end plates
            u0, u1 = (e * L2, e * (L2 + 0.07))
            hbox(trim, min(u0, u1), max(u0, u1), -W / 2 + 0.25, W / 2 - 0.25, H0, H0 + 0.55, X["red"])
        for v_sign in (-1, 1):
            side(v_sign, -L2 + 0.5, L2 * 0.2, H0 + 0.25, H0 + 0.7, BLACK)                 # vent band
            side(v_sign, L2 * 0.42, L2 * 0.42 + 0.9, H0 + 1.15, H0 + 1.75, M["white"])     # label plate
            side(v_sign, L2 * 0.42 + 0.06, L2 * 0.42 + 0.5, H0 + 1.2, H0 + 1.46, X["label"], off=0.02, unit=True)
            side(v_sign, -L2 + 0.25, -L2 + 0.75, H0 + 0.95, H0 + 2.2, M["hazard"], off=0.016)
        # the control box and its screen, on the side away from the arms
        cs = -arms_side
        hbox(trim, L2 * 0.1, L2 * 0.1 + 0.6, cs * (W / 2) if cs > 0 else cs * (W / 2 + 0.28),
             cs * (W / 2 + 0.28) if cs > 0 else cs * (W / 2), H0 + 0.8, H0 + 1.6, X["yellow"])
        base = s if along == "s" else r
        cq = (r if along == "s" else s) + cs * (W / 2 + 0.295)
        quad(trim, "s" if along == "s" else "r", cq, base + L2 * 0.1 + 0.08, base + L2 * 0.1 + 0.52, H0 + 1.1, H0 + 1.5,
             BLACK, cs)
        # arms
        vs = arms_side * (W / 2 + 1.95)
        for f in arms:
            u = f * length
            hbox(cover, u - 0.4, u + 0.4, min(vs - 0.4, vs + 0.4), max(vs - 0.4, vs + 0.4), 0.0, 0.5, BLACK,
                 mats={"top": X["yellow"]})
            cv = vs - arms_side * 1.25
            path = [(vs, 0.5), (vs, 2.95)]
            path += [(cv + arms_side * 1.25 * math.cos(a), 2.95 + 1.25 * math.sin(a))
                     for a in np.linspace(math.pi / 10, math.pi / 2, 5)]
            path += [(arms_side * (W / 2 - 0.55), 4.2), (arms_side * (W / 2 - 0.55), H1)]
            for k, ((v0, y0), (v1, y1)) in enumerate(zip(path, path[1:])):
                # the leg is solid; the arch overhead is out of a body's reach and stays decoration
                (cover if k == 0 else over).cylinder(G(*at(u, v0), y0), G(*at(u, v1), y1), 0.19, X["green"], 9)
            for v0, y0 in (path[1], path[-2]):               # collars at the bends
                trim.box(G(*at(u, v0), y0), (0.5, 0.5, 0.5), X["yellow"], yaw=YAW)
            px, pz = G(*at(u, vs))
            trim.box((px, FLOOR + 1.35, pz), (0.46, 0.5, 0.46), X["yellow"], yaw=YAW)        # arm's own box
        tx, tz = G(*at(L2 * 0.42 + 0.45, arms_side * (W / 2 + 0.03)))
        n_out = (hall.B if along == "s" else hall.A) * arms_side
        K.text(f"MX_UG_{tag}_机号_编号贴花", tag, coll, BLACK, (tx, FLOOR + H0 + 1.58, tz), 0.2, (n_out[0], n_out[1]),
               depth=0.01)
        note(code, "machine", s, r)

    # galleries: cover off each shaft door, pallets in the long runs
    entries = [e for e in ([hall.openings("UG", "H10_UG0{n}_主馆东墙门布尔", n) for n in range(1, 5)]
                           + [hall.openings("WG", "W13_WG0{n}_主馆西墙门布尔", n) for n in range(1, 5)]) if e]
    if len(entries) < 8:   # cutter names differ between sources: fall back to the surveyed door centres
        entries = [{"code": f"UG0{i + 1}", "s": [c - 1.65, c + 1.65]} for i, c in enumerate((40.9, 16.24, -8.43, -33.09))] \
            + [{"code": f"WG0{i + 1}", "s": [c - 2.7, c + 2.7]} for i, c in enumerate((42.4, 14.4, -13.6, -41.6))]
    for k, e in enumerate(entries):
        mid = sum(e["s"]) / 2
        east = e["code"].startswith("UG")
        e["r"] = round(R1 if east else R0, 2)
        e["x"], e["z"] = (round(v, 1) for v in G(mid, e["r"]))
        code, bs, br = "UG-E" if east else "UG-W", mid + (2.6 if east else -2.6), (R1 - 3.4) if east else (R0 + 3.2)
        if k % 2:
            trays(code, bs, br, "s")
        else:
            barrier(code, bs, br)
    # Piles stand against one wall, in a row, where the walked line of the gallery keeps to the other
    # side (the baffles make it weave; check() walks the audit's routes past them). West gallery: on
    # the shell wall, whose pilasters stand 0.6 m proud. East gallery: on the partition side.
    for s, r, heights in ((-37.0, R0 + 1.85, (2, 3)), (-26.0, R0 + 1.85, (3, 1)), (19.0, R0 + 1.85, (2, 2, 1)),
                          (35.0, R0 + 1.85, (2, 3)), (-39.5, RB + 1.45, (3, 2)), (25.9, RB + 1.45, (3,))):
        pallets("UG-W" if r < 0 else "UG-E", s, r, heights, row=True)
        papers(s + 0.8, r + (1.6 if r < 0 else 1.5), 4)

    # cold store: a process line along the north wall, freight lanes in front of it
    machine("UG-N", -45.6, -9.0, "r", 10.0, 1, "FD-01")
    for s, r, along, stacked in ((-45.6, 5.0, "r", False), (-45.6, 14.0, "r", True), (-38.2, -14.5, "s", True),
                                 (-36.9, 13.6, "r", True), (-38.6, 4.4, "s", False)):
        container("UG-N", s, r, along, "blue" if (s, r) != (-38.6, 4.4) else "white", stacked)
    trays("UG-N", -32.8, -6.0)
    barrier("UG-N", -32.8, 6.5)
    pallets("UG-N", -41.8, 9.3, (2, 3))
    pallets("UG-N", -33.6, -11.6, (3, 2))
    hose([(-41.7, -12.0), (-39.6, -11.0), (-38.9, -8.2), (-41.0, -6.6), (-41.7, -9.0)])
    papers(-36.5, -1.5, 6, 2.4)

    # workshop: a rover on its lift, benches, parts
    box(deck, -24.6, -18.4, -13.2, -9.6, 0.0, 0.36, DARK, mats={"top": M["hazard"]})
    block("UG-1", "rover", -21.5, -11.4, 4.4, 2.2, 1.25, P["orange"], y0=0.36)
    block("UG-1", "rover", -22.6, -11.4, 2.1, 2.0, 0.75, DARK, y0=1.61, world=False)
    note("UG-1", "rover", -21.5, -11.4)
    for s, r in ((-14.1, -9.5), (-14.1, -5.9)):
        block("UG-1", "bench", s, r, 0.9, 3.0, 1.0, DARK, top=M["steel"])
    block("UG-1", "rack", -28.8, -16.5, 0.8, 3.0, 2.2, DARK, top=P["orange"])
    block("UG-1", "rack", -17.0, -16.6, 3.0, 0.8, 2.2, DARK, top=P["orange"])
    pallets("UG-1", -27.2, -6.2, (2, 3))
    barrier("UG-1", -24.5, -4.6, "r")
    hose([(-18.2, -11.4), (-16.6, -12.6), (-16.2, -14.8), (-17.4, -15.9)])
    papers(-16.0, -8.0, 4)

    # lab: island benches, specimen tanks, a clean cell
    for s, r in ((-26.3, 8.2), (-26.3, 15.0)):
        block("UG-2", "bench", s, r, 1.1, 4.2, 1.0, M["white"], top=M["steel"])
    for r in (6.2, 9.6, 13.0):
        tank("UG-2", -15.6, r, 0.85, 2.8, "teal")
    block("UG-2", "rack", -19.4, 17.0, 3.0, 0.8, 2.2, M["white"], top=P["teal"])
    block("UG-2", "rack", -21.2, 5.6, 0.8, 3.0, 2.2, M["white"], top=P["teal"])
    pallets("UG-2", -17.6, 4.4, (2,))
    trays("UG-2", -20.0, 13.6, "r", 4)
    hose([(-16.5, 6.2), (-18.4, 7.4), (-18.9, 10.4), (-16.6, 11.4), (-16.5, 13.0)])
    papers(-24.0, 11.5, 5)

    # core vault: the bounty stands on a dais; pylons, a ring of barriers, server blocks in the corners
    box(deck, -4.5, 4.5, -4.5, 4.5, 0.0, 0.36, DARK, mats={"top": M["checker"]})
    block("UG-C", "core", 0.0, 0.0, 2.4, 2.4, 5.6, BLACK, y0=0.36)
    note("UG-C", "core", 0.0, 0.0)
    for ds, dr in ((1, 0), (-1, 0), (0, 1), (0, -1)):      # a light blade down each face of the monolith
        if ds:
            quad(glow, "r", ds * 1.215, -0.5, 0.5, 0.9, 5.6, L["acid"], ds)
        else:
            quad(glow, "s", dr * 1.215, -0.5, 0.5, 0.9, 5.6, L["acid"], dr)
    for s, r in ((-3.9, -3.9), (-3.9, 3.9), (3.9, -3.9), (3.9, 3.9)):
        block("UG-C", "pylon", s, r, 0.8, 0.8, 3.2, DARK, top=L["red"], y0=0.36)
        note("UG-C", "pylon", s, r)
    for k, (s, r, along) in enumerate(((-8.6, -3.4, "r"), (-8.6, 4.6, "r"), (8.6, -4.6, "r"), (8.6, 3.4, "r"),
                                       (-3.4, -9.0, "s"), (4.6, -9.0, "s"), (-4.6, 9.0, "s"), (3.4, 9.0, "s"))):
        if k % 2:
            trays("UG-C", s, r, along)
        else:
            barrier("UG-C", s, r, along)
    for s, r, along in ((-10.6, -10.4, "s"), (-10.6, 10.4, "s"), (10.6, -10.4, "s"), (10.6, 10.4, "s")):
        block("UG-C", "server", s, r, 3.0 if along == "s" else 1.0, 1.0 if along == "s" else 3.0, 2.3, BLACK, top=L["red"])
    hose([(1.25, 1.6), (3.0, 4.9), (6.4, 6.6), (9.6, 9.3)])
    hose([(-1.25, -1.6), (-3.0, -4.9), (-6.4, -6.6), (-9.6, -9.3)])

    # pump room and control room on the vault's flanks
    for s in (-4.2, 4.2):
        tank("UG-5", s, -17.9, 0.9, 3.0, "blue")
    block("UG-5", "pump", 0.0, -18.3, 2.4, 1.2, 1.6, X["cobalt"])
    block("UG-5", "pump", -11.2, -14.6, 1.2, 2.2, 1.6, X["cobalt"])
    block("UG-5", "pump", 11.2, -14.6, 1.2, 2.2, 1.6, X["cobalt"])
    hose([(-10.6, -15.2), (-8.0, -16.9), (-5.2, -17.6)])
    hose([(10.6, -15.2), (8.0, -16.9), (5.2, -17.6)])
    hose([(-3.3, -17.9), (-1.8, -16.8), (-1.2, -18.0)])
    for s in (-7.5, 7.5):
        block("UG-6", "console", s, 14.1, 4.4, 0.9, 1.0, DARK, top=L["magenta"])
    block("UG-6", "table", 0.0, 17.2, 3.0, 1.2, 1.0, DARK, top=L["magenta"])
    block("UG-6", "rack", -11.6, 19.2, 2.2, 1.0, 2.2, BLACK, top=P["magenta"])
    block("UG-6", "rack", 11.6, 19.2, 2.2, 1.0, 2.2, BLACK, top=P["magenta"])
    quad(glow, "s", RB - T / 2 - 0.04, 2.0, 5.5, 1.3, 2.9, L["magenta"], -1)       # the wall screens
    quad(glow, "s", RB - T / 2 - 0.04, -8.5, -4.5, 1.3, 2.9, L["magenta"], -1)
    papers(3.4, 16.4, 5)

    # barracks: bunks and lockers
    for s in (15.6, 18.4, 26.4, 29.0):
        for r in (-17.4, -13.6):
            block("UG-3", "bunk", s, r, 1.0, 2.1, 0.55, P["green"], top=M["white"])
    block("UG-3", "locker", 15.0, -6.6, 0.6, 3.0, 2.0, DARK, top=P["green"])
    block("UG-3", "locker", 24.4, -8.6, 3.0, 0.6, 2.0, DARK, top=P["green"])
    block("UG-3", "locker", 29.6, -5.4, 0.6, 3.0, 2.0, DARK, top=P["green"])
    pallets("UG-3", 26.6, -5.6, (2,))
    block("UG-3", "table", 19.2, -8.8, 1.2, 2.4, 0.9, DARK, top=M["steel"])
    papers(21.4, -11.6, 5)

    # power room: transformers behind a hazard kerb, switchgear, cable drums
    for r in (7.2, 11.8, 16.4):
        block("UG-4", "transformer", 27.2, r, 2.2, 2.6, 2.5, DARK, top=P["orange"])
        box(paint, 25.7, 28.7, r - 1.7, r + 1.7, 0.012, 0.024, M["hazard_w"], faces=("top",), uv_scale=0.6)
    block("UG-4", "switchgear", 15.2, 9.5, 0.8, 4.4, 2.2, M["white"], top=DARK)
    block("UG-4", "switchgear", 21.0, 17.6, 3.0, 0.8, 2.2, M["white"], top=DARK)
    pallets("UG-4", 16.4, 16.8, (1, 2))
    barrier("UG-4", 22.8, 7.2, "r")
    hose([(25.9, 7.2), (23.6, 9.4), (23.2, 13.0), (25.9, 16.4)])
    hose([(15.7, 9.5), (17.6, 11.6), (20.4, 12.2), (25.9, 11.8)])

    # loading dock: a 1.2 m deck along the south wall with a ramp at each end, cargo on and before it,
    # and the second process machine facing the vault
    DK0, DKH, DR = 46.6, 1.2, 14.0
    box(deck, DK0, S1, -DR, DR, 0.0, DKH, DARK, mats={"top": M["graphite"]})
    box(paint, DK0, DK0 + 0.5, -DR, DR, DKH + 0.004, DKH + 0.016, M["hazard"], faces=("top",), uv_scale=0.6)
    for sign in (-1, 1):
        r_low, r_high = (RA + 0.3, -DR) if sign < 0 else (RB - 0.3, DR)
        a, b = DK0 + 0.6, S1
        pts = [G(a, r_low, 0.0), G(b, r_low, 0.0), G(b, r_high, DKH), G(a, r_high, DKH)]
        if sign > 0:
            pts = pts[::-1]
        ramp.face(pts, M["graphite"])
        side = [G(a, r_low, 0.0), G(a, r_high, DKH), G(a, r_high, 0.0)]
        ramp.face(side if sign < 0 else side[::-1], DARK)
        ramp.face(side[::-1] if sign < 0 else side, DARK)
    container("UG-S", 50.2, -7.6, "r", "magenta", base=DKH)       # on the deck, 2.3 m of deck left in front
    container("UG-S", 50.2, 7.2, "r", "white", base=DKH)
    pallets("UG-S", 49.6, -0.4, (2, 1), base=DKH)
    container("UG-S", 40.2, -11.6, "r", "magenta", True)
    container("UG-S", 43.2, 15.6, "r", "magenta")
    machine("UG-S", 40.6, 6.4, "r", 8.0, -1, "FD-02", arms=(-0.3, 0.3))
    trays("UG-S", 34.2, -7.8)
    barrier("UG-S", 44.6, -3.4, "r")
    pallets("UG-S", 36.4, 16.2, (2, 3))
    hose([(37.3, 4.0), (35.4, 1.2), (36.0, -2.6), (38.9, -4.0), (41.6, -2.6)])
    papers(37.5, -1.0, 6, 2.2)

    # spine: staggered barriers
    barrier("UG-A", -25.5, -1.0, "r")
    trays("UG-A", -17.0, 1.0, "r")
    barrier("UG-B", 17.0, -1.0, "r")
    trays("UG-B", 26.0, 1.0, "r")

    # ---------------------------------------------------------------- ceilings and lamps
    ROOFED = [(S0, S1, R0, RA - T / 2), (S0, S1, RB + T / 2, R1),         # the two galleries
              (SN - T / 2, SCN + T / 2, RA - T / 2, RB + T / 2),             # workshop, north spine, lab
              (SCS - T / 2, SS + T / 2, RA - T / 2, RB + T / 2),             # barracks, south spine, power room
              (SCN + T / 2, SCS - T / 2, RA - T / 2, -RC - T / 2),           # pump room
              (SCN + T / 2, SCS - T / 2, RC + T / 2, RB + T / 2)]            # control room

    def roofed(s, r):
        return any(a <= s <= b and c <= r <= d for a, b, c, d in ROOFED)

    for a, b, c, d in ROOFED:
        flat(ceil, a, b, c, d, CH, X["ceil"], up=False, tile=1.2)
        flat(trim, a, b, c, d, CH + 0.16, BLACK, up=True)
    for a, b, c, d in ROOFED:                                # fascia where a ceiling ends over a tall bay
        for axis, at_, lo, hi, side_ in (("r", a, c, d, -1), ("r", b, c, d, 1), ("s", c, a, b, -1), ("s", d, a, b, 1)):
            n = max(1, int(math.ceil((hi - lo) / 2.0)))
            for k in range(n):
                p0, p1 = lo + (hi - lo) * k / n, lo + (hi - lo) * (k + 1) / n
                pt = (at_ + side_ * 0.3, (p0 + p1) / 2) if axis == "r" else ((p0 + p1) / 2, at_ + side_ * 0.3)
                if S0 < pt[0] < S1 and R0 < pt[1] < R1 and not roofed(*pt):
                    quad(trim, axis, at_, p0, p1, CH - 0.1, CH + 0.16, BLACK, side_)

    def lamp(s, r, size=1.5, y=CH, rig=False):
        """A lamp panel in a yellow frame with lugs: let into a ceiling, or hung from the trusses."""
        h, f = size / 2, 0.14
        flat(glow, s - h, s + h, r - h, r + h, y - 0.03, X["lamp"], up=False)
        for a0, a1, b0, b1 in ((s - h - f, s - h, r - h - f, r + h + f), (s + h, s + h + f, r - h - f, r + h + f),
                               (s - h, s + h, r - h - f, r - h), (s - h, s + h, r + h, r + h + f)):
            box(trim, a0, a1, b0, b1, y - 0.13, y + (0.1 if rig else 0.0), X["yellow"])
        for ds_, dr_ in ((1, 0), (-1, 0), (0, 1), (0, -1)):  # lugs
            cs_, cr_ = s + ds_ * (h + f + 0.09), r + dr_ * (h + f + 0.09)
            box(trim, cs_ - (0.09 if ds_ else 0.2), cs_ + (0.09 if ds_ else 0.2), cr_ - (0.09 if dr_ else 0.2),
                cr_ + (0.09 if dr_ else 0.2), y - 0.1, y - 0.02, X["yellow"])
        if rig:
            flat(trim, s - h - f, s + h + f, r - h - f, r + h + f, y + 0.1, BLACK, up=True)
            for ds_, dr_ in ((-1, -1), (-1, 1), (1, -1), (1, 1)):
                box(over, s + ds_ * h - 0.03, s + ds_ * h + 0.03, r + dr_ * h - 0.03, r + dr_ * h + 0.03, y + 0.1, 11.4,
                    BLACK)
        lamps.append([round(v, 2) for v in G(s, r, y - 0.25)])

    # galleries: one row each, started so that no panel lands on a baffle
    for r, start in (((R0 + RA) / 2 - 0.2, S0 + 4.0), ((RB + R1) / 2 + 0.2, S0 + 5.75)):
        for s in np.arange(start, S1 - 2.0, 7.0):
            lamp(float(s), r)
    for s in (-25.4, -17.6, 17.6, 26.4):                     # the two room blocks either side of a spine
        for r in (-15.2, -7.4, 7.4, 15.2):
            lamp(s, r)
        lamp(s, 0.0, 1.1)
    for r in (-16.3, 16.8):                                  # pump room, control room
        for s in (-8.4, 0.0, 8.4):
            lamp(s, r, 1.3)
    for s, r, size in ((-39.6, -13.0, 2.2), (-39.6, 0.0, 2.2), (-39.6, 13.0, 2.2),     # cold store
                       (39.0, -13.0, 2.2), (39.0, 0.0, 2.2), (39.0, 13.0, 2.2), (49.2, -7.6, 1.8), (49.2, 7.4, 1.8),
                       (-7.4, -7.4, 1.8), (-7.4, 7.4, 1.8), (7.4, -7.4, 1.8), (7.4, 7.4, 1.8)):   # dock, vault
        lamp(s, r, size, RIG, rig=True)

    # ---------------------------------------------------------------- the shell's inner faces
    # white panels over a dark dado, like the partitions: along the galleries up to the ceiling, on the
    # end walls of the two bays up to the lamp rigs. Left bare around the shaft doors.
    def clad(axis, c, a, b, side_, top, y0=0.0):
        if b - a < 0.3:
            return
        quad(trim, axis, c, a, b, y0, y0 + 1.0, DARK, side_)
        quad(trim, axis, c, a, b, y0 + 1.0, top, WALL, side_)

    def lining(axis, c, a, b, top):
        """The west and north shell walls are not true to the hall's frame: they stand up to 1.3 m
        behind it, between pilasters. A panel hung on the frame line would float, with room for a body
        behind it, so these two get a solid lining instead: the frame line becomes the wall."""
        if b - a < 0.3:
            return
        if axis == "s":
            box(walls, a, b, c - 1.5, c, 0.0, top, WALL, mats={"top": BLACK})
        else:
            box(walls, c - 1.5, c, a, b, 0.0, top, WALL, mats={"top": BLACK})
        quad(trim, axis, c + 0.015, a, b, 0.0, 1.0, DARK, 1)

    for wall_r, side_, prefix in ((R0 + 0.03, 1, "WG"), (R1 - 0.025, -1, "UG")):
        at_ = S0
        for g0, g1 in sorted((e["s"][0] - 0.45, e["s"][1] + 0.45) for e in entries if e["code"].startswith(prefix)):
            lining("s", wall_r, at_, g0, CH) if side_ > 0 else clad("s", wall_r, at_, g0, side_, CH)
            at_ = g1
        lining("s", wall_r, at_, S1, CH) if side_ > 0 else clad("s", wall_r, at_, S1, side_, CH)
    lining("r", S0 + 0.03, RA - T / 2, RB + T / 2, RIG)
    clad("r", S1 - 0.025, -DR, DR, -1, RIG, y0=DKH)

    # ducts where the gallery ceiling meets the shell: black, with navy sleeves and yellow collars
    for r in (R0 + 1.0, R1 - 0.5):
        decor.cylinder(G(S0 + 0.3, r, 3.88), G(S1 - 0.3, r, 3.88), 0.26, BLACK, 10, caps=False)
        for s in np.arange(S0 + 6.0, S1 - 6.0, 11.0):
            decor.cylinder(G(s, r, 3.88), G(s + 3.4, r, 3.88), 0.29, X["navy"], 10)
            for e in (s - 0.2, s + 3.4):
                decor.cylinder(G(e, r, 3.88), G(e + 0.2, r, 3.88), 0.32, X["yellow"], 10)
    # a canister by every gallery door
    for wall_r, side_, doors in ((RA, -1, ((-24, -21), (-9.5, -6.5), (6.5, 9.5), (20, 23))),
                                 (RB, 1, ((-23, -20), (-3, 0), (7, 10), (21, 24)))):
        for d0, d1 in doors:
            cr_ = wall_r + side_ * (T / 2 + 0.17)
            decor.cylinder(G(d1 + 0.55, cr_, 0.95), G(d1 + 0.55, cr_, 1.5), 0.12, X["yellow"], 8)
            decor.cylinder(G(d1 + 0.55, cr_, 1.5), G(d1 + 0.55, cr_, 1.62), 0.07, BLACK, 8)
            quad(trim, "s", wall_r + side_ * (T / 2 + 0.014), d1 + 0.3, d1 + 0.8, 0.8, 1.8, M["hazard_w"], side_)
    # banners on the gallery faces of the partitions: cobalt cloth, the bay's code, a printed label
    for wall_r, side_, spots in ((RA, -1, ((-16.0, "UG-1"), (3.6, "UG-5"), (14.6, "UG-3"))),
                                 (RB, 1, ((-11.5, "UG-2"), (3.6, "UG-6"), (15.6, "UG-4")))):
        for s, code in spots:
            f = wall_r + side_ * (T / 2 + 0.02)
            quad(trim, "s", f, s - 0.42, s + 0.42, 1.05, 3.15, X["cobalt"], side_)
            quad(trim, "s", wall_r + side_ * (T / 2 + 0.028), s - 0.3, s + 0.3, 1.2, 1.8, X["label2"], side_, unit=True)
            tx, tz = G(s, wall_r + side_ * (T / 2 + 0.03))
            n_out = hall.B * side_
            K.text(f"MX_{code.replace('-', '')}_横幅_编号贴花", code, coll, M["white"], (tx, FLOOR + 2.75, tz), 0.26,
                   (n_out[0], n_out[1]), depth=0.01)

    # ---------------------------------------------------------------- floor paint, numerals, overhead
    def code_text(code, s, r, size, key):
        tag = code.replace("-", "")
        K.text(f"MX_{tag}_地面编号贴花", code.split("-")[1], coll, P[key], G(s, r, 0.03), size, (-hall.A[0], -hall.A[1]),
               depth=0.02, flat=True)

    for code, name, tag, key, (s0, s1, r0, r1) in ROOMS:
        s0, s1 = S0 if s0 is None else s0, S1 if s1 is None else s1
        r0, r1 = R0 if r0 is None else r0, R1 if r1 is None else r1
        registry["stadiumSectors"].append({
            "code": code, "name": name, "tag": tag, "light": LIGHT_HEX[key], "s": [round(s0, 2), round(s1, 2)],
            "r": [round(r0, 2), round(r1, 2)], "corners": [G(s0, r0), G(s1, r0), G(s1, r1), G(s0, r1)],
            "cover": counts.get(code, 0)})
    for code, s, r, size, key in (("UG-N", -41.6, 0.2, 7.0, "blue"), ("UG-1", -27.0, -11.4, 3.4, "orange"),
                                  ("UG-2", -20.6, 11.6, 5.0, "teal"), ("UG-5", -8.2, -16.2, 3.4, "blue"),
                                  ("UG-6", 4.2, 17.6, 3.4, "magenta"), ("UG-C", -7.2, 0.0, 4.2, "red"),
                                  ("UG-3", 22.2, -14.6, 5.0, "green"), ("UG-4", 20.4, 12.6, 5.0, "white"),
                                  ("UG-S", 38.4, -3.6, 7.0, "magenta"), ("UG-W", -20.0, R0 + 2.9, 3.4, "acid"),
                                  ("UG-E", 22.0, R1 - 3.6, 3.4, "acid")):
        code_text(code, s, r, size, key)
    # floor graphics on the pale resin: thin black lane lines, registration crosses, grey checker
    # patches, grate strips across the gallery mouths of the three bays
    def line(s0, s1, r0, r1, mat=None, y=0.016):
        flat(paint, s0, s1, r0, r1, y, mat or X["ink"])

    for r in (R0 + 0.55, RA - 0.55, RB + 0.55, R1 - 1.55):
        line(S0 + 0.4, S1 - 0.4, r - 0.03, r + 0.03)
    for a, b in ((SN, SCN), (SCS, SS)):
        for r in (-SP + 0.45, SP - 0.45):
            line(a + 0.3, b - 0.3, r - 0.03, r + 0.03)
    for s in np.arange(S0 + 7.5, S1 - 3.0, 14.0):            # crosses down the galleries
        for r in ((R0 + RA) / 2, (RB + R1) / 2):
            line(s - 0.45, s + 0.45, r - 0.03, r + 0.03)
            line(s - 0.03, s + 0.03, r - 0.45, r + 0.45)
            line(s + 1.2, s + 1.9, r + 1.0, r + 1.7)         # and a black data square beside each
    for s0, s1, r0, r1 in ((-37.0, -33.0, -8.0, -4.0), (-37.0, -33.0, 4.0, 8.0), (33.5, 37.5, -2.0, 2.0),
                           (-12.0, -9.0, -11.5, -8.5), (9.0, 12.0, 8.5, 11.5), (-27.5, -25.5, -3.0, -1.0),
                           (18.0, 20.0, 1.0, 3.0), (-46.0, -42.0, R0 + 0.8, R0 + 4.8), (4.0, 8.0, R1 - 5.4, R1 - 1.4)):
        flat(paint, s0, s1, r0, r1, 0.014, X["checker_l"], tile=2.0)
    for s in (SN - 0.9, SS + 0.9):
        flat(paint, s - 0.5, s + 0.5, RA + 0.6, RB - 0.6, 0.014, X["grate"], tile=1.0)
    for r in (RA, RB):
        flat(paint, -34.0, -31.0, r - 0.5, r + 0.5, 0.014, X["grate"], tile=1.0)
        flat(paint, 31.5, 34.0, r - 0.5, r + 0.5, 0.014, X["grate"], tile=1.0)
    # the three tall bays keep their height: white light bars under the trusses, cable trays crossing
    CEIL = -2.1 - FLOOR - 0.35
    for s in np.arange(S0 + 3.0, S1 - 2.0, 6.0):
        for r in np.arange(R0 + 5.0, R1 - 4.0, 10.5):
            if not roofed(float(s), float(r)):
                box(glow, s - 0.15, s + 0.15, r - 3.5, r + 3.5, CEIL, CEIL + 0.14, L["white"])
    for s in (-44.0, -6.5, 6.5, 40.5):
        box(over, s - 0.35, s + 0.35, RA + 0.3, RB - 0.3, 6.9, 7.02, BLACK)
        for r in np.arange(RA + 4.0, RB - 2.0, 9.0):
            box(over, s - 0.05, s + 0.05, r - 0.05, r + 0.05, 7.02, CEIL + 0.2, BLACK)

    def check():
        """Solids that sink into a wall, into each other or through the hall shell. Printed by the preview."""
        bad = []
        for sp in (-47.6, -36.6, -24.6, -12.6, -0.6, 11.4, 23.4, 35.4, 47.4):      # the hall's own pilasters
            solids.append(("wall", sp - 0.45, sp + 0.45, 24.55, 25.3, 0.0, 11.0))
        for i, a in enumerate(solids):
            if a[0] != "wall" and (a[1] < S0 - 0.01 or a[2] > S1 + 0.01 or a[3] < R0 - 0.01 or a[4] > R1 + 0.01):
                bad.append(("outside the hall", a))
            for b in solids[i + 1:]:
                if a[0] == b[0] and (a[0] == "wall" or a[0].startswith("pile")):
                    continue
                if min(a[2], b[2]) - max(a[1], b[1]) > 0.05 and min(a[4], b[4]) - max(a[3], b[3]) > 0.05 \
                        and min(a[6], b[6]) - max(a[5], b[5]) > 0.05:
                    bad.append(("overlap", a, b))
        # the routes the collision audit walks (scripts/collision-fixes.json): a body 0.8 m wide must
        # get down every leg without meeting a piece of cover
        fixes = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "scripts", "collision-fixes.json")
        if os.path.exists(fixes):
            import json
            with open(fixes, encoding="utf-8") as fh:
                probes = json.load(fh).get("probes", [])
            for probe in probes:
                pts = [hall.sr(q[0], q[-1]) for q in probe["path"]]
                low = [q[1] < FLOOR + 2.0 for q in probe["path"]]
                for k, ((s0, r0), (s1, r1)) in enumerate(zip(pts, pts[1:])):
                    if not (low[k] and low[k + 1] and all(S0 < q[0] < S1 and R0 < q[1] < R1 for q in ((s0, r0), (s1, r1)))):
                        continue
                    n = max(2, int(math.hypot(s1 - s0, r1 - r0) / 0.15))
                    hit = set()
                    for k in range(n + 1):
                        ps, pr = s0 + (s1 - s0) * k / n, r0 + (r1 - r0) * k / n
                        for i, a in enumerate(solids):
                            if a[0] in ("wall", "deck") or a[5] > 0.5 or a[6] < 0.45 or i in hit:
                                continue
                            if a[1] - 0.36 < ps < a[2] + 0.36 and a[3] - 0.36 < pr < a[4] + 0.36:
                                hit.add(i)
                                bad.append(("route", ("probe " + probe["name"][:30], round(ps, 1), round(pr, 1)), a))
        return bad
    hall.check = check

    built = {}
    for mesh, name, phys in ((walls, "MX_UG_隔墙", None), (cover, "MX_UG_掩体", None), (deck, "MX_UG_装卸平台", None),
                             (ramp, "MX_UG_坡道", None), (trim, "MX_UG_隔墙饰面", "none"), (glow, "MX_UG_灯带", "none"),
                             (paint, "MX_UG_地面涂装贴花", "none"), (over, "MX_UG_吊挂桁架", "none"),
                             (ceil, "MX_UG_吊顶", None), (decor, "MX_UG_软管风管", "none")):
        obj = mesh.build(name, coll)
        if obj is not None and phys:
            obj["lockdown_physics"] = phys
        built[name] = len(mesh.faces)
    # Where the game takes the hall's ambient light from: head height in the west gallery, under a
    # ceiling, so reflections carry the lamp panels, the black tiles and the pale floor.
    coll["lockdown_probe"] = [round(v, 2) for v in G(-10.0, -22.4, 2.2)]
    coll["lockdown_lamps"] = [v for lamp_ in lamps for v in lamp_]
    registry["stadium"] = {
        "centre": hall.C.round(2).tolist(), "axis": hall.A.round(4).tolist(), "s": [round(S0, 2), round(S1, 2)],
        "r": [round(R0, 2), round(R1, 2)], "corners": [G(S0, R0), G(S1, R0), G(S1, R1), G(S0, R1)],
        "entries": [{"code": e["code"], "x": e["x"], "z": e["z"]} for e in entries]}
    # where a Boss squad has room, and where a crate reads well: handed to the game side as a starting point
    registry["stadiumPoints"] = {
        "lair": [dict(zip(("room", "x", "z"), (c, *[round(v, 1) for v in G(s, r)])))
                 for c, s, r in (("UG-C", -6.5, 6.5), ("UG-C", 6.5, -6.5), ("UG-N", -33.8, 0.0), ("UG-S", 37.6, -5.2))],
        "loot": [dict(zip(("room", "tier", "x", "z"), (c, t, *[round(v, 1) for v in G(s, r)])))
                 for c, t, s, r in (("UG-C", "military", 11.0, -6.4), ("UG-2", "medical", -27.6, 18.4),
                                    ("UG-4", "ammo", 29.2, 4.4), ("UG-N", "supply", -47.6, 18.2),
                                    ("UG-S", "military", 48.6, 2.6), ("UG-1", "supply", -15.0, -17.6),
                                    ("UG-3", "medical", 15.4, -10.2), ("UG-6", "ammo", -11.6, 16.4))]}
    log("hall layout:", built, "doors", counts.get("doors", 0),
        "cover", {k: v for k, v in counts.items() if k != "doors"})
    return hall


def run(M, coll, registry, log=print):
    clear_fixtures(log)
    return build(M, coll, registry, log)


# ---------------------------------------------------------------- standalone preview
if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[argv.index("--preview") + 1] if "--preview" in argv else None
    assert out, "usage: ... ug_layout.py -- --preview <folder>"
    os.makedirs(out, exist_ok=True)
    TEX = {"hazard": K.stripe_texture("MX_hazard_acid", "black", "acid"),
           "hazard_w": K.stripe_texture("MX_hazard_white", "black", "white"),
           "checker": K.checker_texture("MX_checker", "black", "white"),
           "panel": K.panel_texture("MX_panel_white", "white", "bone")}
    M = {"black": K.material("MX_黑色结构", "black", 0.55, 0.2), "graphite": K.material("MX_石墨模块", "graphite", 0.6, 0.1),
         "acid": K.material("MX_酸性涂装", "acid", 0.42), "white": K.material("MX_白色面板", "white", 0.5),
         "panel": K.material("MX_白色面板贴图", "white", 0.5, image=TEX["panel"]),
         "magenta": K.material("MX_品红设备", "magenta", 0.42), "teal": K.material("MX_青绿管线", "teal", 0.4, 0.1),
         "orange": K.material("MX_橙色设备", "orange", 0.45), "steel": K.material("MX_拉丝钢", "steel", 0.38, 0.75),
         "hazard": K.material("MX_警示斜纹", "white", 0.55, image=TEX["hazard"]),
         "hazard_w": K.material("MX_黑白斜纹", "white", 0.55, image=TEX["hazard_w"]),
         "checker": K.material("MX_棋盘格", "white", 0.55, image=TEX["checker"])}
    sc = bpy.context.scene
    coll = bpy.data.collections.get("UG_STADIUM") or bpy.data.collections.new("UG_STADIUM")
    if coll.name not in sc.collection.children:
        sc.collection.children.link(coll)
    for o in list(coll.objects):
        bpy.data.objects.remove(o)
    reg = {"cover": [], "stadiumSectors": []}
    hall = run(M, coll, reg)
    import palette  # noqa: E402
    for mat in bpy.data.materials:
        p = palette.material_params(mat)
        col = p["color"]
        if p["image"] is not None and mat.get("lockdown_tint") is None:
            continue
        if p["emissive_strength"] > 0:
            col = tuple(min(1.0, c * 1.4 + 0.15) for c in p["emissive"]) + (1.0,)
        mat.diffuse_color = (col[0], col[1], col[2], 1.0)
    for o in sc.objects:   # lift the lid: roof, trusses, ground and everything above the hall
        if o.name.startswith(("校园用地", "展示地面", "H10_篮球场下", "H10_横向屋架", "H10_纵向屋面", "H10_顶棚长条灯")):
            o.hide_render = True
    if "--check-only" in argv:
        for item in hall.check():
            print("CHECK", item[0], *[(k, *[round(v, 1) if isinstance(v, float) else v for v in rest]) for k, *rest in item[1:]])
        raise SystemExit(0)
    cam_data = bpy.data.cameras.new("PlanCam")
    cam = bpy.data.objects.new("PlanCam", cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.render.engine = "BLENDER_WORKBENCH"
    sh = sc.display.shading
    sh.light, sh.color_type, sh.show_cavity, sh.cavity_type, sh.show_shadows = "STUDIO", "TEXTURE", True, "WORLD", False
    sc.render.image_settings.file_format = "PNG"
    sc.render.resolution_percentage = 100
    cx, cz = hall.G(1.0, 0.5)
    # plan: north to the left, west wall at the bottom
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 112
    cam_data.clip_start, cam_data.clip_end = 0.05, 12.0
    cam.location = (cx + 95.0, -cz - 75.0, FLOOR + 10.5)
    cam.rotation_euler = (0, 0, math.radians(-90 + math.degrees(math.atan2(hall.A[0], hall.A[1]))))
    sc.render.resolution_x, sc.render.resolution_y = 2400, 1300
    sc.render.filepath = os.path.join(out, "plan.png")
    bpy.ops.render.render(write_still=True)
    # eye-level views
    cam_data.type = "PERSP"
    cam_data.lens = 18
    cam_data.clip_end = 200.0
    sc.render.resolution_x, sc.render.resolution_y = 1600, 900
    for name, (s, r, y), (ts, tr, ty) in (("core", (-11.8, -6.4, 1.7), (2.0, 1.0, 1.9)),
                                          ("gallery_west", (-48.0, -22.5, 1.7), (0.0, -22.5, 1.5)),
                                          ("dock", (32.5, -16.0, 1.7), (50.0, 4.0, 1.4)),
                                          ("cold", (-31.5, 0.0, 1.7), (-48.0, 6.0, 1.4)),
                                          ("lab", (-29.0, 18.6, 1.7), (-15.0, 8.0, 1.4)),
                                          ("control", (-11.5, 19.0, 1.7), (6.0, 12.0, 1.6))):
        x, y_, z = hall.G(s, r, y)
        tx, ty_, tz = hall.G(ts, tr, ty)
        cam.location = (x + 95.0, -z - 75.0, y_)
        d = Vector((tx + 95.0, -tz - 75.0, ty_)) - cam.location
        cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = os.path.join(out, f"{name}.png")
        bpy.ops.render.render(write_still=True)
    for item in hall.check():
        print("CHECK", item[0], *[(k, *[round(v, 1) if isinstance(v, float) else v for v in rest]) for k, *rest in item[1:]])
    import json  # noqa: E402
    with open(os.path.join(out, "registry.json"), "w", encoding="utf-8") as fh:
        json.dump(reg, fh, ensure_ascii=False, indent=1)
    print("PREVIEW", out)
