"""Step 2 — Marathon-inspired restyle of the Lockdown play area (incl. underground stadium).

    Blender -b ../lockdown-source/lockdown-full.blend --python tools/map/stylize_play.py

Input : lockdown-full.blend (full campus, perimeter walls removed; build_full.py)
Output: lockdown-marathon.blend + lockdown-marathon.style.json (signage/region registry
        consumed by tools/map/artbook.py)

Passes (all procedural and deterministic, so the look can be re-tuned and re-run):
  0. massing   massing.py: real cuts on the E1/E2 blocks (slopes, sawtooth, setbacks, chamfers,
               curtain-wall recesses), skybridges, the E3 parking deck restyle and ground
               levelling; its hidden-face pass runs at the very end.
  1. palette   push every play-area material onto a tight industrial palette: black and
               graphite structure, bone/white cladding, acid paint, magenta/teal/orange
               service colours (custom properties; export_runtime.py applies them).
  2. facades   exterior walls found by ray scans (any orientation) get a parapet cap, vertical
               fins, light strips, hazard bands on solid wall runs, stencil numerals and,
               on tall faces, cantilevered volumes.
  3. roofs     roof plates found by a down-cast height field get service modules, vent
               stacks, tanks, masts and (on big high roofs) stacked penthouse volumes.
  4. boundary  the removed perimeter walls become a painted hazard line with lit posts.
  5. stadium   the V10 underground hall (in its own rotated frame) is split into four monochrome-lit sectors with
               ceiling light bars, wall bands, floor sector paint, numerals and cover.
  heroes       heroes.py: the research-station GLB replaces B05 / B05b (N1-01 / N1-02) and the
               relay-tower GLB stands in the E2 court, wrapped in scaffolds, stair towers, gangways
               and roof struts. The sites are cleared right after massing; the GLBs and the scaffold
               go in after the hidden-face pass, before the recipe and colour passes (which skip them).
  w1 paths     w1_paths.py: the W1 skybridge junctions (V39 / V40 / V41 walkway layers) get their
               crossing handrails cut open, the 5 -> 7.2 m stair that runs into the bridges above it is
               removed, and two short rails close the deck edges it leaves; posts and stringers that only
               the legacy runtime places correctly are dropped by export_runtime.py.
"""
import hashlib
import json
import math
import os
import sys
import time
from collections import defaultdict, deque

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
from common import (LEGACY_DIR, SOURCE_DIR, STYLED_BLEND, load_boundary, point_in_polygon,  # noqa: E402
                    repair_stadium_booleans)
from glb import GLB  # noqa: E402
import style_kit as K  # noqa: E402
import recipe as RCP  # noqa: E402
import colour_blocks as CB  # noqa: E402
import heroes as HERO  # noqa: E402
import w1_paths as W1  # noqa: E402

T0 = time.time()
POLY = load_boundary()
LEGACY = json.loads((LEGACY_DIR / "map.json").read_text(encoding="utf-8"))
REGISTRY = {"signs": [], "roofModules": 0, "facadeSegments": [], "stadiumSectors": [], "cover": []}


def log(*a):
    print(f"[stylize {time.time() - T0:6.1f}s]", *a, flush=True)


def h01(*key):
    """Deterministic 0..1 hash."""
    return int(hashlib.md5(repr(key).encode()).hexdigest()[:8], 16) / 0xFFFFFFFF


def in_play(x, z):
    return point_in_polygon(x, z, POLY)


# ------------------------------------------------------------------ scene prep
log("repaired booleans:", repair_stadium_booleans())
HELPER_WORDS = ("布尔", "辅助", "视角", "相机", "验收", "TopCam")
TREE_WORDS = ("Leaf", "Leaves", "Needles", "Bark", "Branch")
for o in bpy.context.scene.objects:
    if any(w in o.name for w in HELPER_WORDS):
        o.hide_viewport = True
tree_objects = {o.name for o in bpy.context.scene.objects
                if o.type == "MESH" and any(s.material and any(w in s.material.name for w in TREE_WORDS)
                                           for s in o.material_slots)}

STYLE_COLL = bpy.data.collections.get("90_MARATHON_风格化") or bpy.data.collections.new("90_MARATHON_风格化")
if STYLE_COLL.name not in bpy.context.scene.collection.children:
    bpy.context.scene.collection.children.link(STYLE_COLL)
UG_COLL = bpy.data.collections.get("UG_STADIUM") or bpy.data.collections.new("UG_STADIUM")
if UG_COLL.name not in bpy.context.scene.collection.children:
    bpy.context.scene.collection.children.link(UG_COLL)
for coll in (STYLE_COLL, UG_COLL, bpy.data.collections.get(HERO.HERO_COLL)):
    for o in list(coll.objects if coll else ()):
        bpy.data.objects.remove(o)

# ------------------------------------------------------------------ 0. massing
import massing  # noqa: E402
MASS = massing.run()
REGISTRY["heroSites"] = HERO.clear_sites(log)   # before any scan sees B05 / B05b or the court bridge

dg = bpy.context.evaluated_depsgraph_get()
scene = bpy.context.scene

# One BVH over everything near the play area (game space). scene.ray_cast walks every
# object per ray (~15 ms here); a single tree answers in microseconds. Foliage is left out
# so it never counts as a wall, roof or cover.
from mathutils.bvhtree import BVHTree  # noqa: E402
from meshdata import candidates, extract  # noqa: E402

_xs = [p[0] for p in POLY]
_zs = [p[1] for p in POLY]
_LO = np.array([min(_xs) - 12, -20.0, min(_zs) - 12])
_HI = np.array([max(_xs) + 12, 90.0, max(_zs) + 12])
_verts, _tris, _owner, _names = [], [], [], []
_base = 0
for _o in candidates(scene):
    if _o.name in tree_objects:
        continue
    _d = extract(_o, dg, want_uv=False)
    if _d is None:
        continue
    _lo, _hi = _d["pos"].min(0), _d["pos"].max(0)
    if (_hi < _LO).any() or (_lo > _HI).any():
        continue
    _verts.append(_d["pos"])
    _tris.append(_d["tris"] + _base)
    _owner.append(np.full(len(_d["tris"]), len(_names), np.int32))
    _names.append(_o.name)
    _base += len(_d["pos"])
_V = np.concatenate(_verts)
_T = np.concatenate(_tris)
OWNER = np.concatenate(_owner)
NAMES = _names
BVH = BVHTree.FromPolygons(_V.tolist(), _T.tolist(), all_triangles=True)
del _verts, _tris, _owner
log(f"BVH: {len(NAMES)} objects, {len(_T)} triangles")


def cast(origin, direction, dist=200.0):
    """Ray cast in game space -> (hit_point, face_normal, object_name) or None. The normal is
    flipped to face the ray origin (some walls are authored inside out)."""
    d = Vector(direction).normalized()
    loc, nrm, idx, _ = BVH.ray_cast(Vector(origin), d, dist)
    if loc is None:
        return None
    n = np.array(nrm)
    if n.dot(np.array(d)) > 0:
        n = -n
    return np.array(loc), n, NAMES[OWNER[idx]]


def cast_solid(origin, direction, dist=200.0, **_):
    return cast(origin, direction, dist)


# ------------------------------------------------------------------ 1. palette
legacy_glb = GLB(str(LEGACY_DIR / "campus.glb"))
legacy_factor = {}
for m in legacy_glb.json["materials"]:
    base = m["name"].split("_", 1)[1]
    legacy_factor.setdefault(base, m.get("pbrMetallicRoughness", {}).get("baseColorFactor", [0.6, 0.6, 0.6, 1]))

STADIUM_ROOT = bpy.data.collections.get("25_V10_地下体育场")
stadium_objects = set(o.name for o in STADIUM_ROOT.all_objects) if STADIUM_ROOT else set()


def obj_center_game(o):
    mw = o.matrix_world
    pts = [mw @ Vector(c) for c in o.bound_box]
    xs = [p.x - 95.0 for p in pts]
    zs = [-(p.y + 75.0) for p in pts]
    return (min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2


play_materials = defaultdict(int)
for o in scene.objects:
    if o.type not in ("MESH", "CURVE", "FONT") or not o.visible_get() or o.name in tree_objects:
        continue
    cx, cz = obj_center_game(o)
    if o.name in stadium_objects or in_play(cx, cz):
        for s in o.material_slots:
            if s.material:
                play_materials[s.material.name] += 1

KEYWORDS = [  # (words, palette key, roughness, metallic)
    (("出口", "指示", "青绿"), "teal", 0.4, 0.0),
    (("酸性绿", "酸绿", "荧光", "亮绿"), "acid", 0.42, 0.0),
    (("酸性橙", "橙"), "orange", 0.45, 0.0),
    (("珊瑚红", "玫红", "红色", "红"), "magenta", 0.45, 0.0),
    (("钴蓝", "蓝"), "cobalt", 0.45, 0.0),
    (("沥青",), "asphalt", 0.9, 0.0),
    (("近黑", "石墨", "黑"), "black", 0.55, 0.15),
    (("暖白", "白色涂", "白涂", "烤漆"), "white", 0.5, 0.0),
    (("不锈钢", "金属", "钢", "拉丝", "铝"), "steel", 0.42, 0.65),
    (("深灰", "深色", "炭"), "graphite", 0.6, 0.1),
    (("地坪", "铺地", "铺装", "地面", "步道", "防滑"), "ground", 0.85, 0.0),
    (("混凝土", "石材", "水泥", "石"), "concrete", 0.82, 0.0),
]
SKIP_MATERIAL_WORDS = ("贴花", "标签", "labels", "白线", "场线", "运动场", "羽球", "网球", "草", "green",
                       "soil", "glow", "crystal", "Glass", "玻璃", "Leaf", "Bark", "Needles", "Branch", "Leaves")
HUE_KEYS = [(0.03, "magenta"), (0.11, "orange"), (0.30, "acid"), (0.55, "teal"), (0.75, "cobalt"), (0.92, "magenta"),
            (1.01, "magenta")]
restyled = defaultdict(list)
for name in play_materials:
    mat = bpy.data.materials.get(name)
    if mat is None or mat.get("lockdown_style"):
        continue
    if any(w in name for w in SKIP_MATERIAL_WORDS):
        continue
    key = None
    for words, k, rough, metal in KEYWORDS:
        if any(w in name for w in words):
            key = (k, rough, metal)
            break
    if key is None:
        r, g, b = legacy_factor.get(name, mat.diffuse_color)[:3]
        import colorsys
        hh, ll, ss = colorsys.rgb_to_hls(r, g, b)
        lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
        if ss > 0.35 and lum > 0.02:
            k = next(k for limit, k in HUE_KEYS if hh < limit)
            key = (k, 0.45, 0.0)
        elif lum < 0.03:
            key = ("black", 0.55, 0.1)
        elif lum < 0.12:
            key = ("graphite", 0.6, 0.05)
        elif lum < 0.35:
            key = ("concrete_dark", 0.8, 0.0)
        elif lum < 0.6:
            key = ("concrete", 0.82, 0.0)
        else:
            key = ("white", 0.5, 0.0)
    k, rough, metal = key
    emit = None
    strength = 0.0
    if any(w in name for w in ("灯带", "灯光", "发光", "灯文字")):
        emit, strength = ("white" if k not in ("teal", "acid", "magenta") else k), 3.0
    K.style_existing(mat, k, rough, metal, emit, strength)
    restyled[k].append(name)
log("palette:", {k: len(v) for k, v in restyled.items()})

# stadium-specific surfaces (court paint stays readable but darker, structure goes dark)
STADIUM_STYLE = {
    "H10_浅灰耐磨地面": ("floor_dark", 0.72, 0.0), "H10_暖灰通廊": ("#34373c", 0.7, 0.0),
    "H10_清水混凝土": ("#3a3d41", 0.85, 0.0), "H10_混凝土分缝": ("#17181a", 0.8, 0.0),
    "H10_深灰金属.001": ("black", 0.45, 0.5), "H10_球网深色.001": ("black", 0.7, 0.0),
    "H10_运动场白线.001": ("#d9d7cf", 0.6, 0.0), "H10_羽球绿.001": ("#3f5a18", 0.7, 0.0),
    "H10_网球蓝": ("#1d2b63", 0.7, 0.0), "H10_木质长凳": ("graphite", 0.6, 0.0),
}
for name, (k, rough, metal) in STADIUM_STYLE.items():
    mat = bpy.data.materials.get(name)
    if mat is not None:
        K.style_existing(mat, k, rough, metal)
for name in ("H10_中性灯带",):
    mat = bpy.data.materials.get(name)
    if mat is not None:
        K.style_existing(mat, "white", 0.4, 0.0, "white", 6.0)
for name in ("H10_出口青绿", "H10_出口灯文字", "W13_入口青绿指示"):
    mat = bpy.data.materials.get(name)
    if mat is not None:
        K.style_existing(mat, "teal", 0.4, 0.0, "teal", 5.0)

# ------------------------------------------------------------------ kit materials
TEX = {
    "hazard": K.stripe_texture("MX_hazard_acid", "black", "acid"),
    "hazard_w": K.stripe_texture("MX_hazard_white", "black", "white"),
    "checker": K.checker_texture("MX_checker", "black", "white"),
    "panel": K.panel_texture("MX_panel_white", "white", "bone"),
}
M = {
    "black": K.material("MX_黑色结构", "black", 0.55, 0.2),
    "graphite": K.material("MX_石墨模块", "graphite", 0.6, 0.1),
    "acid": K.material("MX_酸性涂装", "acid", 0.42),
    "white": K.material("MX_白色面板", "white", 0.5),
    "panel": K.material("MX_白色面板贴图", "white", 0.5, image=TEX["panel"]),
    "magenta": K.material("MX_品红设备", "magenta", 0.42),
    "teal": K.material("MX_青绿管线", "teal", 0.4, 0.1),
    "orange": K.material("MX_橙色设备", "orange", 0.45),
    "steel": K.material("MX_拉丝钢", "steel", 0.38, 0.75),
    "glass": K.material("MX_深色玻璃", "glass", 0.12, 0.5),
    "hazard": K.material("MX_警示斜纹", "white", 0.55, image=TEX["hazard"]),
    "hazard_w": K.material("MX_黑白斜纹", "white", 0.55, image=TEX["hazard_w"]),
    "checker": K.material("MX_棋盘格", "white", 0.55, image=TEX["checker"]),
    "light_acid": K.material("MX_灯带_酸绿", "acid", 0.4, emit="acid", strength=7.0),
    "light_white": K.material("MX_灯带_白", "white", 0.4, emit="white", strength=6.0),
    "light_magenta": K.material("MX_灯带_品红", "magenta", 0.4, emit="magenta", strength=7.0),
    "light_teal": K.material("MX_灯带_青", "teal", 0.4, emit="teal", strength=7.0),
}
for name, code, light, paint, _ in K.SECTORS:
    M[f"sector_light_{name}"] = K.material(f"MX_灯带_UG{code}", light, 0.4, emit=light, strength=9.0)
    M[f"sector_paint_{name}"] = K.material(f"MX_UG{code}_分区涂装", paint, 0.5)
    M[f"sector_container_{name}"] = K.material(f"MX_UG{code}_货柜", paint, 0.55, 0.15)
ACCENTS = ["acid", "white", "magenta", "teal", "orange", "acid", "white"]

# exclusion discs: stairs, ladders, landings that must stay clear
EXCLUDE = []
for route in ([[-35, .41, -34.6], [-35, 4.455, -44], [-33, 4.455, -44], [-33, 8.5, -35.15], [-30.8, 8.5, -35.15],
               [-30.8, 8.5, -44], [-45, 8.5, -44]], [[-53, .41, -32.15], [-53, 5, -44.34], [-55, 5, -44.34]],
              [[-66.3, .41, -42.1], [-66.3, 3.885, -32.2], [-68.3, 3.885, -32.2], [-68.3, 7.36, -41.55],
               [-64.25, 7.36, -41.55]], [[-75.1, 9.6, -42], [-75.1, 9.6, -45.5]]):
    EXCLUDE.extend((p[0], p[2], 5.0) for p in route)
for ladder in LEGACY.get("ladders", []):
    EXCLUDE.append((ladder["x"], ladder["z"], 5.0))
    EXCLUDE.append((ladder.get("exitX", ladder["x"]), ladder.get("exitZ", ladder["z"]), 5.0))
WALKABLE_WORDS = ("平台", "楼板", "桥", "坡道", "踏步", "楼梯", "梯", "环廊", "UpperDeck", "UPPER", "R05", "P04", "V41",
                  "连廊", "走道", "通道", "外廊", "停车", "PK14", "看台", "LOWRISE")


def excluded(x, z, extra=0.0):
    return any((x - ex) ** 2 + (z - ez) ** 2 < (r + extra) ** 2 for ex, ez, r in EXCLUDE)


xs = [p[0] for p in POLY]
zs = [p[1] for p in POLY]
BMIN = (min(xs) - 2, min(zs) - 2)
BMAX = (max(xs) + 2, max(zs) + 2)

# ------------------------------------------------------------------ 2. facades
# The campus grid is rotated against the game axes, so walls are scanned along the axes and
# along the dominant wall orientation, then grouped orientation-free: samples whose normals
# agree and that lie on the same line form one facade, fitted as origin + u*t (+ n*out).
SCAN_Y = 4.0
SCAN_YS = (4.0, 10.0)    # ground floor, and above the open piloti floors of the teaching blocks
COVER_MIN = 4.5          # an upward hit closer than this means interior / under a slab
samples = []             # (point xz, outward normal xz, name, cover height)
casts = 0
REJECT = defaultdict(int)


def scan(theta):
    """Rays across the play bbox in the 4 directions of a grid rotated by theta (radians)."""
    global casts
    c, s = math.cos(theta), math.sin(theta)
    ax = np.array([c, s])
    az = np.array([-s, c])
    corners = np.array([[BMIN[0], BMIN[1]], [BMIN[0], BMAX[1]], [BMAX[0], BMIN[1]], [BMAX[0], BMAX[1]]])
    for d2, side in ((ax, az), (-ax, az), (az, ax), (-az, ax)):
        along = corners @ d2
        across = corners @ side
        for line, sy in ((ln, sy) for ln in np.arange(across.min(), across.max(), 1.0) for sy in SCAN_YS):
            o2 = d2 * (along.min() - 1.0) + side * line
            origin = np.array([o2[0], sy, o2[1]])
            d = np.array([d2[0], 0.0, d2[1]])
            for _ in range(60):
                hit = cast(origin, d, 400.0)
                casts += 1
                if hit is None:
                    break
                p, n, name = hit
                origin = p + d * 0.03
                nh = np.array([n[0], n[2]])
                ln = np.linalg.norm(nh)
                if ln < 0.8 or np.dot(nh / ln, -d2) < 0.85 or any(w in name for w in ("玻璃", "栏杆", "扶手", "护栏", "栏板", "OC18", "开放",
                                                                          "幕墙", "连廊_", "竖梃", "格栅")):
                    REJECT["angle/rail"] += 1
                    continue
                nh = nh / ln
                front = np.array([p[0] + nh[0], sy, p[2] + nh[1]])
                if not in_play(front[0], front[2]):
                    REJECT["outside"] += 1
                    continue
                up = cast(front, (0, 1, 0), 60.0)
                if up is not None and up[0][1] - sy < COVER_MIN:
                    REJECT["covered"] += 1
                    continue
                samples.append((np.array([p[0], p[2]]), nh, name, 999.0 if up is None else float(up[0][1])))


# dominant wall orientation from a coarse axis scan
scan(0.0)
angles = np.array([math.degrees(math.atan2(n[1], n[0])) % 90 for _, n, _, _ in samples])
hist = np.bincount(np.round(angles).astype(int) % 90, minlength=90)
peak = int(np.argmax(hist))
THETA = math.radians(peak if peak <= 45 else peak - 90)
if abs(THETA) > math.radians(3):
    scan(THETA)
log(f"facade scan: {casts} casts, grid {math.degrees(THETA):.0f}°, {len(samples)} samples, rejected {dict(REJECT)}")

# union-find: same orientation (< 8°), same line (< 0.35 m off-plane), near each other (< 2.2 m)
P = np.array([s[0] for s in samples])
N = np.array([s[1] for s in samples])
parent = np.arange(len(samples))


def find(i):
    while parent[i] != i:
        parent[i] = parent[parent[i]]
        i = parent[i]
    return i


COS8 = math.cos(math.radians(8))
for i in range(len(samples)):
    dp = P - P[i]
    near = (np.einsum("ij,ij->i", dp, dp) < 2.2 ** 2) & (N @ N[i] > COS8) & (np.abs(dp @ N[i]) < 0.35)
    for j in np.nonzero(near)[0]:
        a, b = find(i), find(int(j))
        if a != b:
            parent[b] = a
groups = defaultdict(list)
for i in range(len(samples)):
    groups[find(i)].append(i)

segments = []
for idx in groups.values():
    if len(idx) < 6:
        continue
    n = N[idx].mean(0)
    n /= np.linalg.norm(n)
    u = np.array([-n[1], n[0]])
    off = float(np.median(P[idx] @ n))
    order = sorted(idx, key=lambda k: float(P[k] @ u))
    run = [order[0]]
    for k in order[1:] + [None]:
        if k is not None and float(P[k] @ u) - float(P[run[-1]] @ u) <= 2.2:
            run.append(k)
            continue
        if len(run) >= 6:
            segments.append((n, u, off, run))
        if k is not None:
            run = [k]
log(f"facade runs: {len(segments)}")


def at(f, t, y, out=0.0):
    """Game point on facade f at run coordinate t, height y, `out` metres in front."""
    p = f["o"] + f["u"] * t + f["n"] * out
    return np.array([p[0], y, p[1]])


def facade_profile(n, u, off, run):
    ts = np.array(sorted(float(P[k] @ u) for k in run))
    f = {"n": n, "u": u, "o": n * off, "d": np.array([-n[0], 0.0, -n[1]]),
         "t0": float(ts[0]), "t1": float(ts[-1]), "names": {samples[k][2] for k in run},
         "clear": float(min(samples[k][3] for k in run)),
         "angle": round(math.degrees(math.atan2(n[1], n[0])) % 360, 1)}
    tops, grounds = [], []
    for t in np.linspace(ts[0] + 0.3, ts[-1] - 0.3, min(7, len(run))):
        hit = cast(at(f, t, 80.0, -0.3), (0, -1, 0), 120.0)
        if hit is not None:
            tops.append(hit[0][1])
        g = cast_solid(at(f, t, SCAN_Y, 1.0), (0, -1, 0), 30.0)
        if g is not None:
            grounds.append(g[0][1])
    if len(tops) < 2 or not grounds:
        return None
    f["top"] = float(np.median(tops))
    f["flat_top"] = max(tops) - min(tops) < 0.35   # sloped / sawtooth / stepped tops vary along the run
    f["ground"] = float(np.median(grounds))
    f["ceil"] = min(f["top"], f["clear"] - 0.3)   # nothing may be built into an overhang
    return f


def wall_solid(f, t, y):
    hit = cast(at(f, t, y, 1.0), f["d"], 1.6)
    return hit is not None and abs(np.dot(hit[0] - at(f, t, y, 0.0), f["d"])) < 0.2


def wall_base(f):
    """Lowest height where the wall is solid across the run (piloti blocks start ~4.8 m up)."""
    ts = np.linspace(f["t0"] + 0.5, f["t1"] - 0.5, 5)
    for y in np.arange(f["ground"] + 0.5, f["ground"] + 12.0, 0.5):
        if sum(wall_solid(f, t, y) for t in ts) >= 4:
            return float(y)
    return f["ground"] + 12.0


def top_at(f, t):
    """Wall top at run coordinate t (massing cuts make it vary along a facade)."""
    hit = cast(at(f, t, 80.0, -0.3), (0, -1, 0), 120.0)
    return hit[0][1] if hit is not None else f["top"]


def free_ahead(f, t, y, need):
    return cast(at(f, t, y, 0.05), -f["d"], need) is None


# ---- material-recipe decals (S1 / E1 / E2 / N1-03): atlas quads instead of stripe boxes and 3D text
UP3 = np.array([0.0, 1.0, 0.0])
RCP_FD = {z: RCP.Decals() for z in RCP.ZONES}   # built after the hidden-face pass (never occluders)


def facade_axes(f):
    """Outward normal and the viewer's right (right x up = normal) of facade f, game space."""
    return np.array([f["n"][0], 0.0, f["n"][1]]), np.array([f["n"][1], 0.0, -f["n"][0]])


def wall_offset(f, t, y):
    hit = cast(at(f, t, y, 1.0), f["d"], 1.6)
    return None if hit is None else float(np.dot(hit[0] - at(f, t, y, 0.0), facade_axes(f)[0]))


def decal_out(f, t0, t1, y0, y1, busy):
    """Offset for a decal over t0..t1 x y0..y1 on facade f: one flat, solid, unobstructed wall patch
    clear of the facade's own dressing; None when it does not fit."""
    if t0 < f["t0"] + 0.2 or t1 > f["t1"] - 0.2 or y0 < f["ground"] + 0.25 or y1 > f["ceil"] - 0.3:
        return None
    if any(t0 < b[1] + 0.2 and t1 > b[0] - 0.2 and y0 < b[3] + 0.2 and y1 > b[2] - 0.2 for b in busy):
        return None
    offs = []
    for t in np.linspace(t0, t1, 3 if t1 - t0 < 4 else 5):
        for y in (y0, (y0 + y1) / 2, y1):
            o = wall_offset(f, t, y)
            if o is None or abs(o) > 0.2:
                return None
            offs.append(o)
    if max(offs) - min(offs) > 0.04 or excluded(*(at(f, (t0 + t1) / 2, 0, 0.5)[[0, 2]])):
        return None
    out = max(offs) + RCP.DECAL_OUT
    if cast(at(f, (t0 + t1) / 2, (y0 + y1) / 2, out + 0.02), -f["d"], 0.8) is not None:
        return None
    return out


def rcp_band(f, fz, start, end, cell, busy):
    """Ground-floor stripe band as atlas quads, in 4 m pieces that follow the wall (pattern continuous)."""
    n3, r3 = facade_axes(f)
    sgn = 1.0 if f["u"][0] * r3[0] + f["u"][1] * r3[2] > 0 else -1.0
    left = start if sgn > 0 else end
    length = end - start
    pieces = max(1, int(math.ceil(length / 4.0)))
    phase = 0.0
    yc, h = f["ground"] + 0.55, 1.1
    for k in range(pieces):
        a, b = k * length / pieces, (k + 1) * length / pieces
        ts = [left + sgn * s for s in (a, (a + b) / 2, b)]
        offs = [wall_offset(f, t, y) for t in ts for y in (yc - 0.4, yc + 0.4)]
        if all(o is not None and abs(o) < 0.2 for o in offs) and max(offs) - min(offs) < 0.05:
            RCP_FD[fz].band(cell, at(f, ts[0], yc, max(offs) + RCP.DECAL_OUT), r3, UP3, b - a, h, phase)
        phase += b - a
    busy.append((start, end, f["ground"], f["ground"] + 1.1))


RCP_MARKS = {"black": ["pixels_b", "warning", "arrow", "chevrons", "plate", "databand_b", "colourbars"],
             "white": ["pixels_w", "crosshair", "roundel", "brackets", "warning", "chevrons", "plate", "databand_w"]}
RCP_PLATES = [k for k in RCP.ATLAS["cells"] if k.startswith("plate_")]
RCP_MARK_H = {"pixels_b": 1.2, "pixels_w": 1.2, "crosshair": 1.6, "roundel": 1.5, "brackets": 1.6, "warning": 1.4,
              "arrow": 1.3, "colourbars": 1.2, "databand_b": 0.4, "databand_w": 0.4, "plate": 0.9}


def rcp_marks(f, fi, fz, key, busy, sign):
    """Restrained graphics for a recipe facade: a serial line (under the numeral plate when there is one)
    and one or two small marks, each only where a flat solid patch of wall is free."""
    D = RCP_FD[fz]
    n3, r3 = facade_axes(f)
    ground, ceil = f["ground"], f["ceil"]
    mid = (f["t0"] + f["t1"]) / 2

    def ink_at(t, y):
        paint = CB_PLAN.colour_at(fi, t, y)     # the facade's planned colour field behind the mark
        if paint is not None:
            return "black" if paint in RCP.INK_DARK else "white"
        hit = cast(at(f, t, y, 1.0), f["d"], 1.6)
        return RCP.ink_for(hit[2]) if hit is not None else "white"

    serial, cap = f"{fz}-{fi:03d}", 0.6
    w = RCP.Decals.text_width(serial, cap)
    spots = [(sign[0], sign[1] - sign[2] * 0.575 - 0.4 - cap / 2)] if sign else []
    spots += [(f["t0"] + p * f["L"], ground + 4.3) for p in (0.25, 0.75, 0.5)]
    if sign or h01(key, "serial") < 0.6:
        for tc, yc in spots:
            out = decal_out(f, tc - w / 2, tc + w / 2, yc - cap / 2, yc + cap / 2, busy)
            if out is None:
                continue
            D.text(serial, at(f, tc, yc - cap / 2, out), r3, UP3, cap, ink_at(tc, yc), "center")
            busy.append((tc - w / 2, tc + w / 2, yc - cap / 2, yc + cap / 2))
            break
    marks = 2 if f["L"] >= 20 else 1
    cands = [(f["t0"] + p * f["L"], y) for p in (0.12, 0.88, 0.35, 0.65, 0.5)
             for y in (ground + 2.0, ground + 5.2, (ground + ceil) / 2)]
    cands.sort(key=lambda c: h01(key, "mk", round(c[0], 1), round(c[1], 1)))
    for k in range(marks):
        for tc, yc in cands:
            ink = ink_at(tc, yc)
            opts = RCP_MARKS[ink]
            kind = opts[int(h01(key, "kind", k) * len(opts))]
            if kind == "plate":
                cell = RCP_PLATES[int(h01(key, "plate", k) * len(RCP_PLATES))]
            elif kind == "chevrons":
                cell = "chevrons"
            else:
                cell = kind
            if kind == "chevrons":
                cw, ch = 2.0, max(0.5, RCP.Decals.size("chevrons", 0.5)[1])
            else:
                cw, ch = RCP.Decals.size(cell, RCP_MARK_H[kind])
            out = decal_out(f, tc - cw / 2, tc + cw / 2, yc - ch / 2, yc + ch / 2, busy)
            if out is None:
                continue
            c = at(f, tc, yc, out)
            if kind == "chevrons":
                D.band("chevrons", c - r3 * cw / 2, r3, UP3, cw, ch)
            else:
                D.cell(cell, c, r3, UP3, ch)
                if kind == "roundel":   # facade index inside the ring
                    D.text(f"{fi % 100:02d}", c - UP3 * 0.3 + n3 * 0.005, r3, UP3, 0.6, "white", "center")
            busy.append((tc - cw / 2, tc + cw / 2, yc - ch / 2, yc + ch / 2))
            break


facades = []
for n, u, off, run in segments:
    f = facade_profile(n, u, off, run)
    if f is None:
        continue
    f["H"] = f["top"] - f["ground"]
    f["L"] = f["t1"] - f["t0"]
    if f["H"] < 5.0 or f["L"] < 5.0 or f["top"] > 60:
        continue
    facades.append(f)
facades.sort(key=lambda f: (round(f["o"][0] + f["u"][0] * f["t0"]), round(f["o"][1] + f["u"][1] * f["t0"])))
log(f"facades kept: {len(facades)}")
CB_PLAN = CB.plan(facades, THETA, log)   # facade colour blocking (refs/exterior), applied after the recipe

sign_no = 0
for fi, f in enumerate(facades):
    key = (f["angle"], round(float(f["o"] @ f["n"]), 1), round(f["t0"], 1))
    yaw = math.atan2(-f["u"][1], f["u"][0])  # box local x runs along the facade
    seg_name = f"MX_F{fi:03d}"
    solid = K.Mesh()
    lights = K.Mesh()
    decal = K.Mesh()
    accent = ACCENTS[int(h01(key, "acc") * len(ACCENTS))]
    mid_t = (f["t0"] + f["t1"]) / 2
    ceil = f["ceil"]
    base = wall_base(f)
    if base > ceil - 4.0:
        continue
    fz = RCP.zone_of(*at(f, mid_t, 0)[[0, 2]])   # material-recipe area: graphics become atlas decals
    busy = []                                     # (t0, t1, y0, y1) taken by this facade's dressing
    sign = None

    def box_on(t, y, length, height, depth, mat, out=None, **kw):
        out = depth / 2 if out is None else out
        mesh = kw.pop("mesh", solid)
        mesh.box(at(f, t, y, out), (length, height, depth), mat, yaw=yaw, **kw)

    # parapet cap (low enough to step over, so no collider and no blocked roof edge)
    if f["clear"] > f["top"] + 1.0 and f["flat_top"]:
        box_on(mid_t, f["top"] + 0.15, f["L"] + 0.4, 0.38, 0.55, M["black"], out=0.1)
    # vertical fins
    if f["L"] >= 8 and ceil - f["ground"] >= 6 and h01(key, "fins") < 0.62:
        pitch = 2.4 + 1.6 * h01(key, "pitch")
        y0, y1 = max(f["ground"] + 3.2, base + 0.3), ceil - 0.35
        fin_mat = M["black"] if h01(key, "finmat") < 0.6 else M["graphite"]
        for t in np.arange(f["t0"] + pitch / 2, f["t1"] - 0.2, pitch):
            yt = y1 if f["flat_top"] else min(y1, min(top_at(f, t - 0.15), top_at(f, t + 0.15)) - 0.35)
            if yt - y0 < 3.0 or excluded(*(at(f, t, 0, 0.5)[[0, 2]])) or not free_ahead(f, t, (y0 + yt) / 2, 1.2):
                continue
            box_on(t, (y0 + yt) / 2, 0.22, yt - y0, 0.6, fin_mat)
            busy.append((t - 0.11, t + 0.11, y0, yt))
    # light strip over the ground floor and under the parapet
    light = M["light_" + accent] if accent in ("acid", "white") else M["light_magenta"]
    for y in (max(f["ground"] + 3.05, base + 0.25), f["top"] - 0.75 if f["flat_top"] else -1.0):
        if f["ground"] < y < ceil - 0.4:
            box_on(mid_t, y, f["L"], 0.12, 0.08, light, mesh=lights)
            busy.append((f["t0"], f["t1"], y - 0.06, y + 0.06))
    # hazard band on solid wall runs (never across openings)
    if base <= f["ground"] + 0.6 and h01(key, "band") < 0.4:
        ts = np.arange(f["t0"] + 0.3, f["t1"] - 0.3, 0.5)
        ok = [all(wall_solid(f, t, y) for y in (f["ground"] + 0.4, f["ground"] + 1.4, f["ground"] + 2.4)) for t in ts]
        start = None
        for t, good in list(zip(ts, ok)) + [(None, False)]:
            if good and start is None:
                start = t
            elif not good and start is not None:
                end = t - 0.5 if t is not None else ts[-1]
                if end - start >= 2.0 and fz:
                    rcp_band(f, fz, start, end, "hazard" if h01(key, "hz") < 0.6 else "zebra", busy)
                elif end - start >= 2.0:
                    box_on((start + end) / 2, f["ground"] + 0.55, end - start, 1.1, 0.03,
                           M["hazard"] if h01(key, "hz") < 0.6 else M["hazard_w"], mesh=decal, out=0.015)
                start = None
    # big stencil numeral on a contrasting backing plate
    if f["L"] >= 12 and ceil - f["ground"] >= 8 and h01(key, "sign") < 0.55:
        hgt = min(6.5, 0.36 * (ceil - f["ground"]))
        cy = ceil - 0.45 * (ceil - f["ground"])
        t = f["t0"] + (0.25 + 0.5 * h01(key, "spos")) * f["L"]
        t = min(max(t, f["t0"] + hgt), f["t1"] - hgt)
        if all(wall_solid(f, tt, cy + dy) for tt in (t - hgt * 0.5, t, t + hgt * 0.5) for dy in (-hgt * 0.4, 0, hgt * 0.4)):
            sign_no += 1
            code = f"{sign_no:02d}"
            behind = CB_PLAN.colour_at(fi, t, cy)
            if behind is not None:   # plate contrasts with the planned paint behind it
                plate = M["white"] if behind in ("acid", "fluoro", "yellow", "orange") else M["acid"]
            else:
                plate = M["acid"] if accent != "acid" else M["white"]
            box_on(t, cy, hgt * 1.25, hgt * 1.15, 0.05, plate, mesh=decal, out=0.05)
            c = at(f, t, cy, 0.14)
            if fz:   # atlas numerals on the plate face (plate front sits 7.5 cm out)
                cap = hgt * 0.62
                RCP_FD[fz].text(code, at(f, t, cy - cap / 2, 0.075 + RCP.DECAL_OUT), facade_axes(f)[1], UP3, cap,
                                "black", "center")
                busy.append((t - hgt * 0.625, t + hgt * 0.625, cy - hgt * 0.575, cy + hgt * 0.575))
                sign = (t, cy, hgt)
            else:
                K.text(f"{seg_name}_编号贴花", code, STYLE_COLL, M["black"], c, hgt, (f["n"][0], f["n"][1]))
            REGISTRY["signs"].append({"code": code, "x": round(float(c[0]), 1), "z": round(float(c[2]), 1),
                                      "y": round(float(cy), 1), "facade": seg_name, "building": sorted(f["names"])[0]})
    # cantilevered volume on tall faces
    if f["L"] >= 12 and ceil - f["ground"] >= 10 and h01(key, "cant") < 0.45:
        w = min(10.0, 0.45 * f["L"])
        t = f["t0"] + (0.2 + 0.6 * h01(key, "cpos")) * f["L"]
        t = min(max(t, f["t0"] + w / 2 + 0.5), f["t1"] - w / 2 - 0.5)
        yb, yt = ceil - 5.2, ceil - 1.4
        clear = all(free_ahead(f, tt, yy, 4.5) for tt in (t - w / 2 + 0.3, t, t + w / 2 - 0.3) for yy in (yb + 0.2, yt - 0.2))
        above = cast(at(f, t, yt + 0.3, 1.5), (0, 1, 0), 60.0)
        below = cast(at(f, t, yb - 0.1, 1.5), (0, -1, 0), 40.0)
        clear = clear and all(top_at(f, tt) > yt + 0.4 for tt in (t - w / 2 + 0.3, t, t + w / 2 - 0.3))
        if clear and above is None and (below is None or yb - below[0][1] > 3.0) \
                and not excluded(*(at(f, t, 0, 1.5)[[0, 2]]), 2.0):
            body = M[accent] if accent in M else M["acid"]
            box_on(t, (yb + yt) / 2, w, yt - yb, 2.8, body, out=1.4,
                   mats={"top": M["black"], "bottom": M["black"]})
            box_on(t, (yb + yt) / 2 + 0.4, w * 0.82, 0.9, 0.06, M["glass"], out=2.83)
            box_on(t, yt + 0.1, w + 0.2, 0.22, 3.0, M["black"], out=1.5)
            box_on(t, yb - 0.1, w + 0.2, 0.22, 3.0, M["black"], out=1.5)
            busy.append((t - w / 2 - 0.2, t + w / 2 + 0.2, yb - 0.3, yt + 0.3))
    if fz:
        rcp_marks(f, fi, fz, key, busy, sign)
    REGISTRY["facadeSegments"].append({"id": seg_name, "angle": f["angle"], "top": round(f["top"], 1),
                                       "building": sorted(f["names"])[0],
                                       "a": at(f, f["t0"], 0)[[0, 2]].round(1).tolist(),
                                       "b": at(f, f["t1"], 0)[[0, 2]].round(1).tolist()})
    solid.build(f"{seg_name}_立面构件", STYLE_COLL)
    lights.build(f"{seg_name}_灯带", STYLE_COLL)
    decal.build(f"{seg_name}_警示贴花", STYLE_COLL)
log(f"facade dressing: {len(facades)} faces, {sign_no} numerals")

# ------------------------------------------------------------------ 3. roofs
STEP = 1.0
gx = np.arange(BMIN[0], BMAX[0], STEP)
gz = np.arange(BMIN[1], BMAX[1], STEP)
H = np.full((len(gx), len(gz)), np.nan)
roof_ok = np.zeros(H.shape, bool)
for i, x in enumerate(gx):
    for j, z in enumerate(gz):
        if not in_play(x, z):
            continue
        hit = cast_solid((x, 90.0, z), (0, -1, 0), 120.0)
        if hit is None:
            continue
        p, n, name = hit
        H[i, j] = p[1]
        roof_ok[i, j] = (n[1] > 0.92 and p[1] >= 4.5 and not any(w in name for w in WALKABLE_WORDS)
                         and not any(w in name for w in ("玻璃", "Glass", "雨棚", "穹顶", "膜")))
log("roof height field done")
labels = np.full(H.shape, -1, np.int32)
clusters = []
for i in range(H.shape[0]):
    for j in range(H.shape[1]):
        if not roof_ok[i, j] or labels[i, j] >= 0:
            continue
        cid = len(clusters)
        q = deque([(i, j)])
        labels[i, j] = cid
        cells = []
        while q:
            a, b = q.popleft()
            cells.append((a, b))
            for na, nb in ((a + 1, b), (a - 1, b), (a, b + 1), (a, b - 1)):
                if 0 <= na < H.shape[0] and 0 <= nb < H.shape[1] and roof_ok[na, nb] and labels[na, nb] < 0 \
                        and abs(H[na, nb] - H[a, b]) <= 0.3:
                    labels[na, nb] = cid
                    q.append((na, nb))
        clusters.append(cells)
# distance to cluster edge (in cells)
dist = np.zeros(H.shape, np.int32)
q = deque()
for i in range(H.shape[0]):
    for j in range(H.shape[1]):
        if labels[i, j] < 0:
            continue
        edge = any(not (0 <= a < H.shape[0] and 0 <= b < H.shape[1]) or labels[a, b] != labels[i, j]
                   for a, b in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)))
        if edge:
            dist[i, j] = 1
            q.append((i, j))
while q:
    a, b = q.popleft()
    for na, nb in ((a + 1, b), (a - 1, b), (a, b + 1), (a, b - 1)):
        if 0 <= na < H.shape[0] and 0 <= nb < H.shape[1] and labels[na, nb] == labels[a, b] and dist[na, nb] == 0:
            dist[na, nb] = dist[a, b] + 1
            q.append((na, nb))

GRID_YAW = -THETA  # box yaw that lines a module up with the campus grid


def footprint_ok(x, z, w, d, yaw, cid):
    """Every 0.5 m sample of the rotated w x d rectangle lies on roof cluster cid."""
    c, s_ = math.cos(yaw), math.sin(yaw)
    for lx in np.arange(-w / 2, w / 2 + 0.01, 0.5):
        for lz in np.arange(-d / 2, d / 2 + 0.01, 0.5):
            px, pz = x + lx * c + lz * s_, z - lx * s_ + lz * c
            i, j = int(round((px - gx[0]) / STEP)), int(round((pz - gz[0]) / STEP))
            if not (0 <= i < len(gx) and 0 <= j < len(gz)) or labels[i, j] != cid:
                return False
    return True


modules = 0
for cid, cells in enumerate(clusters):
    area = len(cells) * STEP * STEP
    if area < 50:
        continue
    h = float(np.median([H[a, b] for a, b in cells]))
    roof = K.Mesh()
    lights = K.Mesh()
    placed = []
    budget = int(area / 85) + 1
    order = sorted(cells, key=lambda c: (-dist[c], h01(cid, c)))
    # stacked penthouse volume on big high roofs: the strongest massing move
    if area >= 260 and h >= 8.0:
        a, b = order[0]
        x, z = gx[a], gz[b]
        for w in (12.0, 10.0, 8.0, 6.0):
            d_ = min(8.0, w * 0.7)
            if dist[a, b] >= 4 and footprint_ok(x, z, w + 3.0, d_ + 3.0, GRID_YAW, cid):
                ph = 3.6
                body = M[ACCENTS[int(h01(cid, "ph") * len(ACCENTS))]]
                roof.box((x, h + ph / 2, z), (w, ph, d_), body, yaw=GRID_YAW, mats={"top": M["black"]})
                roof.box((x, h + ph + 0.12, z), (w + 0.3, 0.24, d_ + 0.3), M["black"], yaw=GRID_YAW)
                roof.box((x, h + 0.35, z), (w + 0.06, 0.7, d_ + 0.06), M["hazard"], yaw=GRID_YAW,
                         faces=("px", "nx", "pz", "nz"), uv_scale=1.0)
                if RCP.zone_of(x, z):   # recipe area: the band is painted yellow, stripes come from the atlas
                    RCP_FD[RCP.zone_of(x, z)].box_band("hazard", (x, h + 0.35, z), (w + 0.06, 0.7, d_ + 0.06),
                                                       GRID_YAW)
                lights.box((x, h + ph - 0.45, z), (w + 0.04, 0.12, d_ + 0.04), M["light_white"], yaw=GRID_YAW,
                           faces=("px", "nx", "pz", "nz"))
                placed.append((x, z, max(w, d_) / 2 + 3))
                modules += 1
                break
    for a, b in order:
        if len(placed) >= budget + 1 or dist[a, b] < 3:
            break
        x, z = gx[a], gz[b]
        if excluded(x, z) or any((x - px) ** 2 + (z - pz) ** 2 < (r + 3.5) ** 2 for px, pz, r in placed):
            continue
        kind = h01(cid, a, b, "kind")
        yaw = GRID_YAW + (0.0 if h01(cid, "yaw") < 0.5 else math.pi / 2)
        if kind < 0.4:  # service box with fan
            roof.box((x, h + 0.8, z), (2.6, 1.6, 1.4), M["white"], yaw=yaw, mats={"top": M["graphite"]})
            roof.box((x, h + 1.62, z), (2.7, 0.06, 1.5), M["black"], yaw=yaw)
            roof.cylinder((x, h + 1.62, z), (x, h + 1.9, z), 0.5, M["black"], 10)
            placed.append((x, z, 1.6))
        elif kind < 0.62:  # horizontal tank on saddles (magenta / teal)
            col = M["magenta"] if h01(cid, a, "tank") < 0.5 else M["teal"]
            ax = np.array([math.cos(yaw), 0, -math.sin(yaw)]) * 1.9
            c = np.array([x, h + 1.15, z])
            roof.cylinder(c - ax, c + ax, 0.85, col, 14)
            for s in (-0.6, 0.6):
                roof.box(tuple(c + ax * s / 1.9 * 1.3 - np.array([0, 0.75, 0])), (0.3, 0.6, 1.6), M["black"],
                         yaw=yaw)
            placed.append((x, z, 2.3))
        elif kind < 0.82:  # vent stack with acid head
            roof.box((x, h + 2.0, z), (1.1, 4.0, 1.1), M["graphite"], yaw=yaw)
            roof.box((x, h + 4.2, z), (1.3, 0.4, 1.3), M["acid"], yaw=yaw)
            placed.append((x, z, 1.2))
        else:  # mast
            roof.box((x, h + 0.2, z), (1.0, 0.4, 1.0), M["black"])
            roof.cylinder((x, h + 0.4, z), (x, h + 7.5, z), 0.09, M["steel"], 6, caps=False)
            roof.box((x, h + 6.2, z), (1.6, 0.08, 0.08), M["steel"], yaw=yaw)
            lights.box((x, h + 7.6, z), (0.25, 0.25, 0.25), M["light_magenta"])
            placed.append((x, z, 1.0))
        modules += 1
    roof.build(f"MX_R{cid:03d}_屋顶设备", STYLE_COLL)
    lights.build(f"MX_R{cid:03d}_屋顶灯带", STYLE_COLL)
REGISTRY["roofModules"] = modules
log(f"roof modules: {modules} on {sum(1 for c in clusters if len(c) >= 50)} roofs")

# ------------------------------------------------------------------ 4. boundary paint
line = K.Mesh()
posts = K.Mesh()
post_lights = K.Mesh()
inset = 0.7
n = len(POLY)
area2 = sum(POLY[i][0] * POLY[(i + 1) % n][1] - POLY[(i + 1) % n][0] * POLY[i][1] for i in range(n))
orient = 1 if area2 > 0 else -1
run_pts = []
post_every, since_post = 10.0, 0.0
for i in range(n):
    (x1, z1), (x2, z2) = POLY[i], POLY[(i + 1) % n]
    L = math.hypot(x2 - x1, z2 - z1)
    if L < 0.5:
        continue
    nx, nz = -(z2 - z1) / L * orient, (x2 - x1) / L * orient  # inward normal
    for t in np.arange(0, L, 2.0):
        x = x1 + (x2 - x1) * t / L + nx * inset
        z = z1 + (z2 - z1) * t / L + nz * inset
        g = cast_solid((x, 3.0, z), (0, -1, 0), 12.0)
        ok = g is not None and g[1][1] > 0.7 and g[0][1] < 2.0
        if ok:
            run_pts.append((x, float(g[0][1]), z))
            since_post += 2.0
            if since_post >= post_every:
                since_post = 0.0
                y = float(g[0][1])
                px, pz = x - nx * 0.2, z - nz * 0.2
                posts.box((px, y + 0.55, pz), (0.18, 1.1, 0.18), M["black"])
                post_lights.box((px, y + 1.2, pz), (0.2, 0.2, 0.2), M["light_acid"])
        else:
            if len(run_pts) >= 2:
                line.strip(run_pts, 0.8, 0.025, M["hazard"])
            run_pts = []
    # keep continuity across corners
if len(run_pts) >= 2:
    line.strip(run_pts, 0.8, 0.025, M["hazard"])
line.build("MX_边界警示标线", STYLE_COLL)
posts.build("MX_边界桩", STYLE_COLL)
post_lights.build("MX_边界桩灯带", STYLE_COLL)
log("boundary paint done")

# ------------------------------------------------------------------ 5. underground stadium
# The hall is rotated ~14 deg against the game axes, so everything here is laid out in the hall's
# own frame: s along the long axis A (towards +z, sector 01 -> 04), r across it along B (towards
# the east wall and the four entries). G(s, r) maps back to game xz.
FLOOR = -13.6


def _hall_frame():
    slab = bpy.data.objects.get("H10_主馆整片基础地坪")
    mw = slab.matrix_world
    pts = np.array([[(mw @ v.co).x - 95.0, -((mw @ v.co).y + 75.0)] for v in slab.data.vertices])
    best = None
    for deg in np.arange(0.0, 90.0, 0.05):
        a = math.radians(deg)
        ax, bx = np.array([math.sin(a), math.cos(a)]), np.array([math.cos(a), -math.sin(a)])
        s, r = pts @ ax, pts @ bx
        area = (s.max() - s.min()) * (r.max() - r.min())
        if best is None or area < best[0]:
            best = (area, ax, bx, (s.min() + s.max()) / 2, (r.min() + r.max()) / 2)
    _, ax, bx, sc_, rc_ = best
    if ax[1] < 0:
        ax = -ax
    bx = np.array([ax[1], -ax[0]])          # A rotated -90 deg: points east (+x) for this hall
    if bx[0] < 0:
        bx = -bx
    centre = ax * (pts @ ax).mean() + bx * (pts @ bx).mean()
    centre = ax * ((pts @ ax).min() + (pts @ ax).max()) / 2 + bx * ((pts @ bx).min() + (pts @ bx).max()) / 2
    return centre, ax, bx


HC, HA, HB = _hall_frame()


def G(s, r, y=None):
    p = HC + HA * s + HB * r
    return (float(p[0]), float(p[1])) if y is None else (float(p[0]), float(y), float(p[1]))


def _inner(direction, offsets, along):
    """Median distance from the hall centre to the concrete wall in `direction`."""
    ds = []
    for o in offsets:
        x, z = G(*(o, 0.0) if along == "s" else (0.0, o))
        d = HA if direction[0] == "A" else HB
        d = d * (1 if direction[1] == "+" else -1)
        hit = cast((x, FLOOR + 3.0, z), (d[0], 0.0, d[1]), 120.0)
        if hit is not None and "墙" in hit[2]:
            ds.append(float(np.linalg.norm(np.array([hit[0][0] - x, hit[0][2] - z]))))
    return float(np.median(ds))


S0 = -_inner("A-", (-12, -4, 4, 12), "r") + 0.05
S1 = _inner("A+", (-12, -4, 4, 12), "r") - 0.05
R0 = -_inner("B-", (-30, -10, 10, 30), "s") + 0.05
R1 = _inner("B+", (-38, -14, 14, 38), "s") - 0.05
HALL_YAW = math.atan2(-HA[1], HA[0])       # box local x runs along A
log(f"hall frame: centre {HC.round(2).tolist()}, axis {math.degrees(math.atan2(HA[0], HA[1])):.1f} deg, "
    f"s [{S0:.1f}, {S1:.1f}], r [{R0:.1f}, {R1:.1f}]")


def _entry_s(n):
    col = bpy.data.collections.get(f"H10_UG0{n}_11_四条入口连接廊")
    if col is None or not col.all_objects:
        return None
    cs = []
    for o in col.all_objects:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            cs.append((w.x - 95.0, -(w.y + 75.0)))
    c = np.mean(np.array(cs), axis=0)
    return float((c - HC) @ HA), float((c - HC) @ HB), (round(float(c[0]), 1), round(float(c[1]), 1))


ENTRIES = [e for e in (_entry_s(n) for n in range(1, 5)) if e is not None]
REGISTRY["stadium"] = {"centre": HC.round(2).tolist(), "axis": HA.round(4).tolist(), "s": [S0, S1], "r": [R0, R1],
                       "corners": [G(S0, R0), G(S1, R0), G(S1, R1), G(S0, R1)],
                       "entries": [{"code": f"UG0{i + 1}", "x": e[2][0], "z": e[2][1]} for i, e in enumerate(ENTRIES)]}


def ceiling_at(x, z):
    hit = cast((x, FLOOR + 0.3, z), (0, 1, 0), 20.0)
    return hit[0][1] if hit is not None else -2.1


def near_entry(s, r, pad=5.0):
    return any(r > R1 - 12.0 and abs(s - es) < 2.5 + pad for es, _, _ in ENTRIES)


def lbox(mesh, s, y, r, size_s, size_y, size_r, mat, turn=False, **kw):
    """Box centred at hall coords; size_s along A, size_r across (turn swaps them)."""
    x, z = G(s, r)
    yaw = HALL_YAW + (math.pi / 2 if turn else 0.0)
    a, b = (size_r, size_s) if turn else (size_s, size_r)
    mesh.box((x, y, z), (a, size_y, b), mat, yaw=yaw, **kw)




def _court_bounds(n):
    """Sector boundaries in the widest gaps between court groups (3 badminton columns + the
    tennis pair), so each colour sector is one readable room; equal split as a fallback."""
    col = bpy.data.collections.get("H10_05_标准球场与场线")
    if col is None:
        return [S0 + (S1 - S0) * i / n for i in range(n + 1)]
    occ = np.zeros(int((S1 - S0) / 0.25) + 1, bool)
    for o in col.all_objects:
        if o.type != "MESH":
            continue
        ss = [float((np.array([(o.matrix_world @ Vector(c)).x - 95.0, -((o.matrix_world @ Vector(c)).y + 75.0)])
                     - HC) @ HA) for c in o.bound_box]
        if max(ss) - min(ss) > 40:      # floor-wide slabs say nothing about the layout
            continue
        occ[max(0, int((min(ss) - S0) / 0.25)):int((max(ss) - S0) / 0.25) + 1] = True
    gaps, i = [], 0
    while i < len(occ):
        if not occ[i]:
            j = i
            while j < len(occ) and not occ[j]:
                j += 1
            a, b = S0 + i * 0.25, S0 + j * 0.25
            if a > S0 + 6 and b < S1 - 6:
                gaps.append((b - a, (a + b) / 2))
            i = j
        else:
            i += 1
    log("court gaps (len, mid):", [(round(g, 1), round(m, 1)) for g, m in sorted(gaps, reverse=True)[:6]],
        "objects:", len(col.all_objects), "occupied:", int(occ.sum()), "/", len(occ))
    if not gaps:
        return [S0 + (S1 - S0) * i / n for i in range(n + 1)]
    if len(gaps) < n - 1:
        # badminton columns sit edge to edge (shared run-off); only the step to the tennis pair
        # leaves a clear gap: split there and divide the badminton block evenly
        glen, gmid = max(gaps)
        a = gmid - glen / 2
        if gmid > (S0 + S1) / 2:
            return [S0 + (a - S0) * i / (n - 1) for i in range(n - 1)] + [gmid, S1]
        b = gmid + glen / 2
        return [S0, gmid] + [b + (S1 - b) * i / (n - 1) for i in range(1, n)]
    mids = sorted(m for _, m in sorted(gaps, reverse=True)[:n - 1])
    return [S0, *mids, S1]


BOUNDS = _court_bounds(len(K.SECTORS))
log("sector bounds (s):", [round(b, 1) for b in BOUNDS])
for si, (name, code, light, paint, _) in enumerate(K.SECTORS):
    sa, sb = BOUNDS[si], BOUNDS[si + 1]
    sm = (sa + sb) / 2
    bars = K.Mesh()
    paint_m = K.Mesh()
    cover = K.Mesh()
    LM, PM, CM = M[f"sector_light_{name}"], M[f"sector_paint_{name}"], M[f"sector_container_{name}"]
    # ceiling light bars: 8 m bars across the hall, a row every 6 m
    for s in np.arange(sa + 3.0, sb - 2.0, 6.0):
        for r0 in np.arange(R0 + 4.0, R1 - 6.0, 12.0):
            rm = r0 + 4.0
            x0, z0 = G(s, rm - 3)
            x1, z1 = G(s, rm + 3)
            cy = min(ceiling_at(x0, z0), ceiling_at(x1, z1)) - 0.35
            lbox(bars, s, cy, rm, 0.3, 0.14, 8.0, LM)
    # wall glow band + sector paint on the long walls, glow on the end walls
    for wr, out in ((R0, 1), (R1, -1)):
        lbox(bars, sm, FLOOR + 3.2, wr + out * 0.06, sb - sa - 0.4, 0.14, 0.08, LM)
        lbox(paint_m, sm, FLOOR + 1.2, wr + out * 0.04, sb - sa - 0.4, 2.4, 0.05, PM)
    if si == 0:
        lbox(bars, S0 + 0.06, FLOOR + 3.2, (R0 + R1) / 2, 0.08, 0.14, R1 - R0 - 0.4, LM)
    if si == len(K.SECTORS) - 1:
        lbox(bars, S1 - 0.06, FLOOR + 3.2, (R0 + R1) / 2, 0.08, 0.14, R1 - R0 - 0.4, LM)
    # floor: checker band at the sector boundary + giant sector numeral painted on the floor
    if si > 0:
        lbox(paint_m, sa, FLOOR + 0.012, (R0 + R1) / 2, 1.6, 0.02, R1 - R0 - 1.0, M["checker"], faces=("top",),
             uv_scale=0.4)
    K.text(f"MX_UG{code}_地面编号贴花", code, UG_COLL, PM, G(sm, (R0 + R1) / 2 - 12, FLOOR + 0.03),
           11.0, (-HA[0], -HA[1]), depth=0.02, flat=True)
    K.text(f"MX_UG{code}_墙面编号贴花", code, UG_COLL, LM, G(sm, R0 + 0.12, FLOOR + 6.5), 5.0, (HB[0], HB[1]))
    K.text(f"MX_UG{code}_东墙编号贴花", code, UG_COLL, LM, G(sm + 6, R1 - 0.12, FLOOR + 6.5), 5.0, (-HB[0], -HB[1]))
    # cover: containers, barriers and crate stacks on a jittered grid
    placed = 0
    for r in np.arange(R0 + 8.0, R1 - 5.0, 11.0):
        for s in np.arange(sa + 5.0, sb - 3.0, 9.0):
            js = s + (h01(code, r, s, "jz") - 0.5) * 3.0
            jr = r + (h01(code, r, s, "jx") - 0.5) * 4.0
            if near_entry(js, jr) or h01(code, r, s, "skip") < 0.28:
                continue
            jx, jz = G(js, jr)
            probe_y = FLOOR + 0.9
            blocked = False
            for ang in np.linspace(0, 2 * math.pi, 8, endpoint=False):
                if cast((jx, probe_y, jz), (math.cos(ang), 0, math.sin(ang)), 3.6) is not None:
                    blocked = True
                    break
            if blocked or ceiling_at(jx, jz) - FLOOR < 6.0:
                continue
            kind = h01(code, r, s, "kind")
            turn = h01(code, r, s, "yaw") < 0.5
            if kind < 0.45:
                lbox(cover, js, FLOOR + 1.3, jr, 6.0, 2.6, 2.4, CM, turn, mats={"top": M["black"]})
                lbox(cover, js, FLOOR + 2.62, jr, 6.1, 0.08, 2.5, M["black"], turn)
                lbox(cover, js, FLOOR + 0.06, jr, 6.1, 0.12, 2.5, M["black"], turn)
                kindname = "container"
            elif kind < 0.75:
                lbox(cover, js, FLOOR + 0.55, jr, 3.2, 1.1, 0.6, M["graphite"], turn, mats={"top": M["hazard"]})
                kindname = "barrier"
            else:
                for k, (os_, oy, or_) in enumerate(((0, 0, 0), (1.45, 0, 0.2), (0.6, 1.4, 0.1))):
                    ds, dr = (or_, os_) if turn else (os_, or_)
                    lbox(cover, js + ds, FLOOR + 0.7 + oy, jr + dr, 1.4, 1.4, 1.4, M["white"] if k != 2 else M["acid"],
                         turn, mats={"top": M["graphite"]})
                kindname = "crates"
            REGISTRY["cover"].append({"sector": code, "kind": kindname, "x": round(jx, 1), "z": round(jz, 1)})
            placed += 1
    bars.build(f"MX_UG{code}_顶棚灯带", UG_COLL)
    paint_m.build(f"MX_UG{code}_分区涂装贴花", UG_COLL)
    cover.build(f"MX_UG{code}_掩体", UG_COLL)
    REGISTRY["stadiumSectors"].append({"code": code, "name": name, "light": light, "s": [round(sa, 2), round(sb, 2)],
                                       "corners": [G(sa, R0), G(sb, R0), G(sb, R1), G(sa, R1)], "cover": placed})
# service pipes along the long walls (teal west, magenta east) under the ceiling
pipes = K.Mesh()
for wr, col in ((R0 + 0.8, M["teal"]), (R1 - 0.8, M["magenta"])):
    for s0 in np.arange(S0 + 1.0, S1 - 1.0, 12.0):
        s1 = min(s0 + 12.0, S1 - 1.0)
        xm, zm = G((s0 + s1) / 2, wr)
        y = ceiling_at(xm, zm) - 0.7
        pipes.cylinder(G(s0, wr, y), G(s1, wr, y), 0.32, col, 10)
pipes.build("MX_UG_顶部管线", UG_COLL)
log("stadium dressing:", [(s["code"], s["cover"]) for s in REGISTRY["stadiumSectors"]])

# ------------------------------------------------------------------ 6. N2 antenna yard
# The north pine grove (~88k triangles of foliage) goes; its lawns are repaved in the C1 asphalt and a
# sparse set of antenna masts, dish arrays and phased-array radars stands on the new yard. Lattice
# bracing and feed struts are named as non-solid (腹杆) so they never become invisible walls; ground
# paint is a decal (标线). The C1 avenue trees along the yard's west edge stay.
from common import REPO  # noqa: E402
REGIONS = {z["code"]: z for z in json.loads((REPO / "docs/artbook/regions.json").read_text(encoding="utf-8"))["zones"]}
N2_POLY = REGIONS["N2"]["poly"]
GROVE = "VT20_02_三教北侧松林"
LAWN_WORDS = ("green", "草", "绿地", "lawn")
ASPHALT = bpy.data.materials["M37_近黑沥青步道"]   # the C1 walkway surface

removed_trees = 0
grove = bpy.data.collections.get(GROVE)
for o in list(grove.all_objects) if grove else []:
    if o.name in tree_objects:
        bpy.data.objects.remove(o)
        removed_trees += 1
lawns = set()
for o in list(bpy.context.scene.objects):
    if o.type != "MESH" or o.hide_render or not point_in_polygon(*obj_center_game(o), N2_POLY):
        continue
    slots = [s for s in o.material_slots if s.material and any(w in s.material.name for w in LAWN_WORDS)]
    if not slots:
        continue
    if o.data.users > 1:
        o.data = o.data.copy()
    for i, s in enumerate(o.material_slots):
        if s.material and any(w in s.material.name for w in LAWN_WORDS):
            if s.link == "OBJECT":
                s.material = ASPHALT
            else:
                o.data.materials[i] = ASPHALT
    lawns.add(o.name)
kept_trees = []
for o in bpy.context.scene.objects:
    if o.name in tree_objects:
        x, z = obj_center_game(o)
        if -40 < x < 130 and -130 < z < -30:
            kept_trees.append((x, z))
log(f"N2 yard: removed {removed_trees} grove trees, repaved {sorted(lawns)}")

# C1 avenue: the boulevard's tree row and any tree within 8 m of C1 go (after the yard layout above, which
# keeps its spacing); the flush 1.5 m tree pits are repaved in the walkway asphalt and keep legacy physics.
C1_POLY = REGIONS["C1"]["poly"]


def poly_dist(x, z, poly):
    if point_in_polygon(x, z, poly):
        return 0.0
    best = 1e9
    for (ax, az), (bx, bz) in zip(poly, poly[1:] + poly[:1]):
        dx, dz = bx - ax, bz - az
        k = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
        best = min(best, math.hypot(x - ax - k * dx, z - az - k * dz))
    return best


C1_TREES = []
for o in list(bpy.context.scene.objects):
    if o.name in tree_objects and (o.name.startswith("TR19_大道_") or poly_dist(*obj_center_game(o), C1_POLY) < 8.0):
        C1_TREES.append(o.name)
        bpy.data.objects.remove(o)
_FP = json.loads((LEGACY_DIR / "fingerprints.json").read_text(encoding="utf-8"))
_dg = bpy.context.evaluated_depsgraph_get()
C1_PITS = []
for o in list(bpy.context.scene.objects):
    if o.type != "MESH" or not o.name.startswith("VT20_大道树池_"):
        continue
    d = extract(o, _dg, want_uv=False)
    if d is not None and o.name in _FP and _FP[o.name]["fingerprint"] == d["fingerprint"]:
        o["lockdown_physics"] = "legacy"
    if o.data.users > 1:
        o.data = o.data.copy()
    for i, s in enumerate(o.material_slots):
        if s.link == "OBJECT":
            s.material = ASPHALT
        else:
            o.data.materials[i] = ASPHALT
    C1_PITS.append(o.name)
REGISTRY["c1Trees"] = {"removed": sorted(C1_TREES), "repavedPits": len(C1_PITS)}
log(f"C1 avenue: removed {len(C1_TREES)} trees, repaved {len(C1_PITS)} tree pits")


def yard_ground(x, z):
    """Lawn-top height at (x, z), or None when the first surface from above is not a repaved lawn."""
    hit = cast((x, 60.0, z), (0, -1, 0), 80.0)
    if hit is None or hit[2] not in lawns or hit[0][1] > 0.6:
        return None
    return float(hit[0][1])


def site_ok(x, z, r):
    if excluded(x, z, r) or any((x - tx) ** 2 + (z - tz) ** 2 < (r + 4.0) ** 2 for tx, tz in kept_trees):
        return None
    ys = []
    for k in range(17):
        rr = 0.0 if k == 0 else (r if k <= 8 else r * 0.55)
        a = (k % 8) / 8 * 2 * math.pi + (0.0 if k <= 8 else math.pi / 8)
        px, pz = x + rr * math.cos(a), z + rr * math.sin(a)
        if not in_play(px, pz) or not point_in_polygon(px, pz, N2_POLY):
            return None
        y = yard_ground(px, pz)
        if y is None:
            return None
        ys.append(y)
    return max(ys) if max(ys) - min(ys) < 0.35 else None


def obox(mesh, c, u, v, w, hu, hv, hw, mat, mats=None):
    """Oriented box: centre c, unit axes u/v/w (game space), half sizes. mats: {'+v': mat, ...}."""
    c, u, v, w = (np.asarray(a, float) for a in (c, u, v, w))
    P = {(i, j, k): c + i * hu * u + j * hv * v + k * hw * w for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)}
    quads = {"+v": [P[-1, 1, -1], P[-1, 1, 1], P[1, 1, 1], P[1, 1, -1]],
             "-v": [P[-1, -1, -1], P[1, -1, -1], P[1, -1, 1], P[-1, -1, 1]],
             "+u": [P[1, -1, -1], P[1, 1, -1], P[1, 1, 1], P[1, -1, 1]],
             "-u": [P[-1, -1, -1], P[-1, -1, 1], P[-1, 1, 1], P[-1, 1, -1]],
             "+w": [P[-1, -1, 1], P[1, -1, 1], P[1, 1, 1], P[-1, 1, 1]],
             "-w": [P[-1, -1, -1], P[-1, 1, -1], P[1, 1, -1], P[1, -1, -1]]}
    for key, q in quads.items():
        mesh.face(q, (mats or {}).get(key, mat))


# footprint radius (installation + shelter + painted pad) per kind; dish arrays by dish count
SITE_R = {"mast": 6.0, "radar": 7.6, "whips": 3.6, "dishes": {1: 5.2, 2: 7.4, 3: 9.6}}
# big installations first, then small fillers where the court and paths leave only narrow lawn
SITE_ORDER = [("radar", 1), ("dishes", 0), ("mast", 1), ("radar", 1), ("dishes", 0), ("mast", 1),
              ("dishes", 1), ("whips", 1), ("dishes", 1), ("whips", 1), ("whips", 1)]
SITE_MAX = 7
SPACING = {"radar": 21.0, "dishes": 21.0, "mast": 21.0, "whips": 15.0}
cands = []
xs_, zs_ = [p[0] for p in N2_POLY], [p[1] for p in N2_POLY]
for x in np.arange(min(xs_), max(xs_), 2.0):
    for z in np.arange(min(zs_), max(zs_), 2.0):
        if point_in_polygon(x, z, N2_POLY) and yard_ground(x, z) is not None:
            cands.append((h01("n2", round(x), round(z)), float(x), float(z)))
cands.sort()
sites = []
for kind, count in SITE_ORDER:
    if len(sites) >= SITE_MAX:
        break
    if kind == "dishes" and count == 0:
        count = 3 if h01("n2n", len(sites)) < 0.6 else 2
    r = SITE_R[kind][count] if kind == "dishes" else SITE_R[kind]
    for _, x, z in cands:
        if any(math.hypot(x - s["x"], z - s["z"]) < max(SPACING[kind], r + s["r"] + 4.0) for s in sites):
            continue
        y = site_ok(x, z, r)
        if y is None:
            continue
        sites.append({"kind": kind, "x": x, "z": z, "y": y, "r": r, "count": count})
        break

solid, frame, lights, paint = K.Mesh(), K.Mesh(), K.Mesh(), K.Mesh()
UP = np.array([0.0, 1.0, 0.0])
for n, s in enumerate(sites):
    x, y0, z, kind = s["x"], s["y"], s["z"], s["kind"]
    yaw = GRID_YAW + (math.pi / 2 if h01("n2yaw", n) < 0.5 else 0.0)
    c_, s_ = math.cos(yaw), math.sin(yaw)
    U = np.array([c_, 0.0, -s_])   # local x
    W = np.array([s_, 0.0, c_])    # local z

    def L(lx, ly, lz):
        return (x + lx * c_ + lz * s_, y0 + ly, z - lx * s_ + lz * c_)

    if kind == "mast":
        H = 18.0 + 6.0 * h01("n2h", n)
        solid.box(L(0, 0.3, 0), (2.8, 0.6, 2.8), M["black"], yaw=yaw, mats={"top": M["graphite"]})
        solid.box(L(0, 0.32, 0), (2.86, 0.4, 2.86), M["hazard"], yaw=yaw, faces=("px", "nx", "pz", "nz"),
                  uv_scale=1.0)
        legs_b = [np.array(L(1.05 * math.cos(a), 0.6, 1.05 * math.sin(a))) for a in (0.5 * math.pi,
                  0.5 * math.pi + 2.094, 0.5 * math.pi + 4.189)]
        legs_t = [np.array(L(0.32 * math.cos(a), H, 0.32 * math.sin(a))) for a in (0.5 * math.pi,
                  0.5 * math.pi + 2.094, 0.5 * math.pi + 4.189)]
        for b_, t_ in zip(legs_b, legs_t):
            solid.cylinder(b_, t_, 0.08, M["steel"], 6, caps=False)
        levels = int(H // 3.0)
        for k in range(1, levels + 1):
            f0, f1 = (k - 1) / levels, k / levels
            ring0 = [b_ + (t_ - b_) * f0 for b_, t_ in zip(legs_b, legs_t)]
            ring1 = [b_ + (t_ - b_) * f1 for b_, t_ in zip(legs_b, legs_t)]
            for i in range(3):
                j = (i + 1) % 3
                frame.cylinder(ring1[i], ring1[j], 0.035, M["steel"], 4, caps=False)
                frame.cylinder(ring0[i], ring1[j], 0.03, M["steel"], 4, caps=False)
        solid.box(L(0, H + 0.06, 0), (1.3, 0.12, 1.3), M["black"], yaw=yaw)
        frame.cylinder(L(0, H + 0.12, 0), L(0, H + 4.6, 0), 0.05, M["steel"], 5, caps=False)
        for i, a in enumerate((0.0, 2.094, 4.189)):
            px, pz = 0.62 * math.cos(a), 0.62 * math.sin(a)
            solid.box(L(px, H - 1.3, pz), (0.14, 1.9, 0.38), M["white"], yaw=yaw - a,
                      mats={"top": M["graphite"]})
        dish_c = np.array(L(0, H - 3.6, 0.55))
        solid.cylinder(dish_c, dish_c + W * 0.28, 0.65, M["white"], 14)
        lights.box(L(0, H + 4.7, 0), (0.26, 0.26, 0.26), M["light_magenta"], yaw=yaw)
        lights.box(L(0, H * 0.55, 0), (0.2, 0.2, 0.2), M["light_magenta"], yaw=yaw)
        # equipment shelter beside the mast: the only solid cover on a mast pad
        solid.box(L(3.4, 1.25, 0.0), (1.6, 2.5, 2.6), M["graphite"], yaw=yaw, mats={"top": M["black"]})
        solid.box(L(3.4, 2.56, 0.0), (1.7, 0.12, 2.7), M["black"], yaw=yaw)
        lights.box(L(2.58, 2.2, 0.0), (0.04, 0.1, 2.0), M["light_acid"], yaw=yaw)
        half = (5.0, 2.4)
        centre = L(1.0, 0, 0)
    elif kind == "dishes":
        count = s["count"]
        az = yaw + (0.6 if h01("n2az", n) < 0.5 else -0.6)
        el = math.radians(38 + 18 * h01("n2el", n))
        d = np.array([math.sin(az) * math.cos(el), math.sin(el), math.cos(az) * math.cos(el)])
        for i in range(count):
            lx = (i - (count - 1) / 2) * 4.6
            solid.box(L(lx, 0.25, 0), (1.6, 0.5, 1.6), M["graphite"], yaw=yaw, mats={"top": M["black"]})
            solid.cylinder(L(lx, 0.5, 0), L(lx, 2.7, 0), 0.34, M["white"], 10)
            solid.box(L(lx, 2.85, 0), (1.5, 0.3, 0.5), M["black"], yaw=yaw)
            C = np.array(L(lx, 3.4, 0))
            solid.cylinder(L(lx, 2.95, 0), L(lx, 3.4, 0), 0.18, M["black"], 8)
            solid.cylinder(C - d * 0.22, C + d * 0.12, 1.95, M["white"], 16)
            solid.cylinder(C - d * 0.42, C - d * 0.22, 0.55, M["graphite"], 10)
            ref = np.cross(d, UP)
            ref /= np.linalg.norm(ref)
            ref2 = np.cross(d, ref)
            F = C + d * 1.7
            for a in (0.0, 2.094, 4.189):
                rim = C + d * 0.12 + 1.85 * (math.cos(a) * ref + math.sin(a) * ref2)
                frame.cylinder(rim, F, 0.03, M["steel"], 4, caps=False)
            frame.cylinder(F - d * 0.1, F + d * 0.3, 0.14, M["acid"], 8)
            lights.box(L(lx + 0.81, 0.62, 0), (0.04, 0.08, 1.2), M["light_white"], yaw=yaw)
        # control cabinet at the array end
        cx_ = (count - 1) / 2 * 4.6 + 3.0
        solid.box(L(cx_, 0.95, 0), (1.0, 1.9, 1.6), M["white"], yaw=yaw, mats={"top": M["graphite"]})
        solid.box(L(cx_, 1.5, 0), (1.04, 0.35, 1.64), M["acid"], yaw=yaw, faces=("px", "nx", "pz", "nz"))
        half = ((count - 1) / 2 * 4.6 + 4.2, 2.6)
        centre = L(0.6, 0, 0)
    elif kind == "whips":  # whip-antenna cluster on a cabinet, panel antenna on a short pole
        solid.box(L(0, 0.8, 0), (1.4, 1.6, 1.0), M["graphite"], yaw=yaw, mats={"top": M["black"]})
        solid.box(L(0, 1.62, 0), (1.5, 0.08, 1.1), M["black"], yaw=yaw)
        lights.box(L(0.71, 1.25, 0), (0.04, 0.08, 0.7), M["light_acid"], yaw=yaw)
        for i, (lx, lz) in enumerate(((-0.45, -0.3), (0.1, 0.3), (0.5, -0.25))):
            top = 6.0 + 3.0 * h01("n2w", n, i)
            frame.cylinder(L(lx, 1.66, lz), L(lx, top, lz), 0.035, M["steel"], 4, caps=False)
            frame.box(L(lx, 1.8, lz), (0.12, 0.28, 0.12), M["black"], yaw=yaw)
            if i == 1:
                lights.box(L(lx, top + 0.1, lz), (0.18, 0.18, 0.18), M["light_magenta"], yaw=yaw)
        solid.cylinder(L(1.9, 0.0, 0.0), L(1.9, 3.4, 0.0), 0.07, M["steel"], 6, caps=False)
        solid.box(L(1.9, 3.1, 0.18), (0.5, 1.4, 0.12), M["white"], yaw=yaw)
        half = (2.8, 1.6)
        centre = L(0.6, 0, 0)
    else:  # radar: an A-frame of two tilted phased-array faces on a plinth
        solid.box(L(0, 0.5, 0), (6.0, 1.0, 4.4), M["black"], yaw=yaw, mats={"top": M["graphite"]})
        solid.box(L(0, 0.52, 0), (6.06, 0.5, 4.46), M["hazard"], yaw=yaw, faces=("px", "nx", "pz", "nz"),
                  uv_scale=1.0)
        tilt = math.radians(24)
        for side in (-1, 1):
            nrm = W * side * math.cos(tilt) + UP * math.sin(tilt)      # face normal, leaning back
            vv = np.cross(nrm, U)
            vv = vv if vv[1] > 0 else -vv                                  # panel 'up' along its plane
            ctr = np.array(L(0, 1.0, 0)) + vv * 2.3 + nrm * 0.25 + W * side * 1.85
            obox(solid, ctr, U, vv, nrm, 2.7, 2.2, 0.2, M["graphite"], mats={"+w": M["panel"]})
            lights.face([ctr + nrm * 0.21 + U * 2.5 + vv * 2.0, ctr + nrm * 0.21 - U * 2.5 + vv * 2.0,
                         ctr + nrm * 0.21 - U * 2.5 + vv * 1.85, ctr + nrm * 0.21 + U * 2.5 + vv * 1.85][::side],
                        M["light_teal"])
        solid.box(L(0, 5.35, 0), (5.6, 0.3, 0.9), M["black"], yaw=yaw)
        frame.cylinder(L(-2.4, 5.5, 0), L(-2.4, 8.4, 0), 0.04, M["steel"], 5, caps=False)
        lights.box(L(-2.4, 8.5, 0), (0.22, 0.22, 0.22), M["light_magenta"], yaw=yaw)
        # generator shelter
        solid.box(L(4.6, 1.2, 0.8), (2.2, 2.4, 2.8), M["white"], yaw=yaw, mats={"top": M["graphite"]})
        solid.box(L(4.6, 2.46, 0.8), (2.3, 0.12, 2.9), M["black"], yaw=yaw)
        solid.box(L(3.49, 1.1, 0.8), (0.04, 2.0, 1.1), M["orange"], yaw=yaw)
        half = (6.2, 3.6)
        centre = L(0.9, 0, 0.3)
    # painted keep-out pad: hazard outline around the installation
    hu, hw = half
    cx0, _, cz0 = centre
    corners = [(cx0 + a * hu * c_ + b * hw * s_, cz0 - a * hu * s_ + b * hw * c_)
               for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))]
    paint.strip([(px, y0, pz) for px, pz in corners], 0.4, 0.035, M["hazard"], uv_len=1.2)
    s["yaw"] = round(math.degrees(yaw), 1)
# cable-duct covers between neighbouring installations (paint only where the yard surface is)
order = sorted(range(len(sites)), key=lambda i: (sites[i]["x"], sites[i]["z"]))
for a, b in zip(order, order[1:]):
    p, q = sites[a], sites[b]
    run = []
    steps = max(2, int(math.hypot(q["x"] - p["x"], q["z"] - p["z"]) / 1.5))
    for k in range(steps + 1):
        px, pz = p["x"] + (q["x"] - p["x"]) * k / steps, p["z"] + (q["z"] - p["z"]) * k / steps
        y = yard_ground(px, pz)
        if y is None:
            if len(run) > 1:
                paint.strip(run, 0.7, 0.03, M["graphite"], uv_len=2.0)
            run = []
        else:
            run.append((px, y, pz))
    if len(run) > 1:
        paint.strip(run, 0.7, 0.03, M["graphite"], uv_len=2.0)
solid.build("MX_N2_天线场设备", STYLE_COLL)
frame.build("MX_N2_天线场_桁架腹杆", STYLE_COLL)
lights.build("MX_N2_天线场_灯带", STYLE_COLL)
paint.build("MX_N2_天线场_地面标线", STYLE_COLL)
REGISTRY["n2Yard"] = {"removedTrees": removed_trees, "repaved": sorted(lawns),
                      "sites": [{k: (round(v, 1) if isinstance(v, float) else v) for k, v in s.items()}
                                for s in sites]}
log("N2 yard sites:", [(s["kind"], round(s["x"]), round(s["z"])) for s in sites])

# ------------------------------------------------------------------ hidden faces
massing.hidden_pass()
REGISTRY["massing"] = {
    "cuts": len(MASS["cut"]) + len(MASS["trimmed"]), "deletedDecor": len(MASS["deleted"]),
    "bridges": MASS["bridges"], "curtainWalls": MASS["curtainWalls"], "parking": MASS["parking"],
    "ground": {"patches": len(MASS["ground"]), "area": round(sum(g["area"] for g in MASS["ground"]), 1),
               "items": MASS["ground"]},
    "hiddenTriangles": sum(MASS["hidden"].values()), "hiddenObjects": len(MASS["hidden"]),
}

# ------------------------------------------------------------------ hero landmarks (N1 station, E2 relay tower)
REGISTRY["heroes"] = HERO.build(log)

# ------------------------------------------------------------------ W1 skybridge junctions
REGISTRY["w1Paths"] = W1.apply(log)

# ------------------------------------------------------------------ 7. material recipe (S1 / E1 / E2 / N1-03)
for zone, dc in RCP_FD.items():
    if dc.count:
        dc.build(f"RCP_{zone}_立面贴花", STYLE_COLL)
REGISTRY["recipe"] = RCP.apply(cast, log, STYLE_COLL)
REGISTRY["recipe"]["facadeDecalQuads"] = {z: dc.count for z, dc in RCP_FD.items()}

# ------------------------------------------------------------------ 8. facade colour blocking (whole play area)
REGISTRY["colour"] = CB.apply(facades, CB_PLAN, log)

# ------------------------------------------------------------------ save
for o in bpy.context.scene.objects:
    if any(w in o.name for w in HELPER_WORDS):
        o.hide_viewport = False
REGISTRY["facadeCount"] = len(facades)
(SOURCE_DIR / "lockdown-marathon.style.json").write_text(json.dumps(REGISTRY, ensure_ascii=False, indent=1),
                                                         encoding="utf-8")
bpy.ops.wm.save_as_mainfile(filepath=str(STYLED_BLEND), compress=True)
log("saved", STYLED_BLEND)
