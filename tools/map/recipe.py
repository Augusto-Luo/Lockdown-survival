"""Material recipe: clean industrial paint for a light web build (S1 / E1 / E2 / N1-03).

Used by stylize_play.py, inside Blender:
  * Decals        atlas quads (tools/map/recipe/decal_atlas.*) built in game space, 2-3 cm off the
                  surface, one MASK material for every label, number, band and mark;
  * apply()       after the hidden-face pass: every painted slot in the four areas is remapped to one
                  of ~12 shared RCP_ paints (colour in the factor, one shared panel detail map as the
                  texture), blocks get weld + bevel modifiers (5-10 % of their thinnest part, hardened
                  normals), legacy 3D lettering is redrawn in the atlas alphabet, and objects that the
                  legacy runtime already carried keep its colliders ("lockdown_physics" = "legacy").
The exporter evaluates physics with the RCP_ modifiers switched off, so colliders, floors and
ceilings do not move; only what is drawn changes.
"""
import colorsys
import json
import math
from pathlib import Path

import bpy
import numpy as np

from common import LEGACY_DIR, OFFSET_X, OFFSET_Y, REPO, point_in_polygon, world_matrix
from meshdata import candidates, extract
import palette
import style_kit as K

ASSETS = Path(__file__).resolve().parent / "recipe"
ATLAS = json.loads((ASSETS / "decal_atlas.json").read_text(encoding="utf-8"))
AW, AH = ATLAS["size"]
GLY = ATLAS["glyph"]
MIN_LINE = 0.08            # decal strokes never thinner than 8 cm in the world
DECAL_OUT = 0.025          # decal quads sit 2.5 cm off their surface
_REG = json.loads((REPO / "docs/artbook/regions.json").read_text(encoding="utf-8"))
ZONES = {z["code"]: z["poly"] for z in _REG["zones"] if z["code"] in ("S1", "E1", "E2")}
ZONES["N1-03"] = [[-30, -162], [6, -162], [6, -131], [-30, -131]]   # B06 科技楼报告厅 site


def zone_of(x, z):
    return next((k for k, p in ZONES.items() if point_in_polygon(x, z, p)), None)


# ------------------------------------------------------------------ paints (sRGB, metal, rough)
PAINTS = {
    "white": ("RCP_白色面板", "#e4e6e8", 0.10, 0.58),
    "light": ("RCP_浅灰涂装", "#b3b8bd", 0.10, 0.58),
    "mid": ("RCP_中灰涂装", "#7b8086", 0.12, 0.60),
    "charcoal": ("RCP_石墨涂装", "#33373d", 0.12, 0.60),
    "steel": ("RCP_深色钢结构", "#3d414c", 0.35, 0.50),
    "acid": ("RCP_酸性绿涂装", "#c3de12", 0.12, 0.55),
    "cobalt": ("RCP_钴蓝涂装", "#2f45d8", 0.12, 0.55),
    "orange": ("RCP_信号橙涂装", "#ee6420", 0.12, 0.55),
    "yellow": ("RCP_警示黄涂装", "#f0cc1c", 0.12, 0.55),
    "teal": ("RCP_青绿涂装", "#2bb8ac", 0.12, 0.52),
    "magenta": ("RCP_品红涂装", "#e0307a", 0.12, 0.55),
    "brushed": ("RCP_拉丝金属", "#8a9096", 0.35, 0.45),
    # refs/exterior: bone cladding with fluoro insets, matte black modules, cyan / navy sheeting,
    # red-orange carts, precast grey blocks, pale frost panels (facade colour blocking, colour_blocks.py)
    "bone": ("RCP_骨白涂装", "#e4dfd2", 0.10, 0.60),
    "black": ("RCP_哑光黑涂装", "#25272c", 0.12, 0.62),
    "fluoro": ("RCP_荧光绿涂装", "#3dd468", 0.12, 0.52),
    "cyan": ("RCP_青蓝涂装", "#1ba8bf", 0.12, 0.50),
    "navy": ("RCP_海军蓝涂装", "#26368a", 0.12, 0.55),
    "red": ("RCP_朱红涂装", "#d8452b", 0.12, 0.55),
    "concrete": ("RCP_预制混凝土", "#7c8083", 0.08, 0.78),
    "ice": ("RCP_霜灰涂装", "#c3d0d4", 0.10, 0.58),
}
DETAIL_OF = {"concrete": "concrete", "cyan": "ribbed", "navy": "ribbed", "ice": "ribbed", "teal": "ribbed"}
CABLE = ("RCP_线缆", "#2b2e34", 0.0, 0.82)
DECAL_MAT = "RCP_贴花图集"
INK_DARK = {"white", "light", "acid", "yellow", "orange", "brushed", "bone", "fluoro", "ice", "cyan"}   # black lettering
GLASS_WORDS = ("玻璃", "Glass", "glass", "GLASS")
KEEP_WORDS = GLASS_WORDS + ("贴花", "Leaf", "Leaves", "Needles", "Bark", "Branch")
CABLE_WORDS = ("电缆", "线缆", "缆线", "Cable", "cable")
TREE_WORDS = ("Leaf", "Leaves", "Needles", "Bark", "Branch")
WET_WORDS = ("地坪", "地面", "道路", "步道", "铺装", "铺地", "广场", "草", "跑道", "沥青", "路", "绿地", "庭园",
             "用地", "Ground", "ground", "path", "地块", "林地", "绿带", "场区", "硬地", "球场")
BEVEL_SKIP = ("贴花", "编号", "标识", "灯", "线", "管", "缆", "栏", "扶手", "格栅", "百叶", "竖梃", "窗框", "窗格",
              "分缝", "板缝", "螺栓", "桁架", "腹杆", "网", "支架", "seam", "rope")
STADIUM_ROOTS = ("25_V10_地下体育场", "UG_STADIUM")
MATS = {}


def _lin(hexc):
    return palette.srgb(hexc)


def _image(path):
    img = bpy.data.images.get(path.name)
    if img is None:
        img = bpy.data.images.load(str(path))
        img.name = path.name
    img.colorspace_settings.name = "sRGB"
    if img.packed_file is None:
        img.pack()
    return img


def _material(name, hexc, metal, rough, image=None, kind="paint"):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    c = _lin(hexc)
    bsdf.inputs["Base Color"].default_value = (*c, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    tint = c
    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        if kind == "decal":
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
            nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
        else:
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            sock = {s.identifier: s for s in mix.inputs}
            sock["A_Color"].default_value = (*c, 1)
            nt.links.new(tex.outputs["Color"], sock["B_Color"])
            nt.links.new(next(o for o in mix.outputs if o.identifier == "Result_Color"), bsdf.inputs["Base Color"])
            # the factor is lifted by the map's mean so blocks keep their palette value from afar
            k = 1.0 / next((d["linearMean"] for d in ATLAS.get("details", {}).values() if d["file"] == image.name),
                           ATLAS["detail"]["linearMean"])
            tint = tuple(min(1.0, v * k) for v in c)
    m["lockdown_tint"] = [float(v) for v in (tint if kind != "decal" else (1.0, 1.0, 1.0))]
    m["lockdown_rough"] = float(rough)
    m["lockdown_metal"] = float(metal)
    m["lockdown_recipe"] = kind
    m[palette.STYLE_PROP] = 1
    m.diffuse_color = (*c, 1.0)
    return m


def materials():
    if MATS:
        return MATS
    maps = {k: _image(ASSETS / f"{k}_detail.png") for k in ("panel", "concrete", "ribbed")}
    atlas = _image(ASSETS / "decal_atlas.png")
    for key, (name, hexc, metal, rough) in PAINTS.items():
        MATS[key] = _material(name, hexc, metal, rough, maps[DETAIL_OF.get(key, "panel")])
    MATS["cable"] = _material(CABLE[0], CABLE[1], CABLE[2], CABLE[3], kind="cable")
    MATS["decal"] = _material(DECAL_MAT, "#ffffff", 0.0, 0.6, atlas, kind="decal")
    return MATS


def bucket(mat, obj_name):
    """RCP paint key for a source material, or None to keep it (glass, lights, artwork, foliage)."""
    if any(w in obj_name for w in GLASS_WORDS):
        return None
    if mat is None:
        return "mid"
    n = mat.name
    if n.startswith("RCP_") or any(w in n for w in KEEP_WORDS):
        return None
    if any(w in obj_name or w in n for w in CABLE_WORDS):
        return "cable"
    p = palette.material_params(mat)
    if p["emissive_strength"] > 0 or p["color"][3] < 0.999:
        return None
    if p["image"] is not None:
        if p["image"].name.startswith("MX_hazard"):
            return "yellow"           # stripes come back as atlas decals where they are drawn
        if mat.get("lockdown_tint") is None:
            return None               # authored artwork without a palette tint
    lin = p["color"][:3]
    r, g, b = [(1.055 * v ** (1 / 2.4) - 0.055) if v > 0.0031308 else 12.92 * v for v in lin]
    h, s, v = colorsys.rgb_to_hsv(max(r, 0), max(g, 0), max(b, 0))
    hd = h * 360
    if s > 0.45 and v > 0.35:
        if 65 <= hd < 150:
            return "acid"
        if 40 <= hd < 65:
            return "yellow"
        if 150 <= hd < 200:
            return "teal"
        if 200 <= hd < 290:
            return "cobalt"
        if 290 <= hd < 345:
            return "magenta"
        return "orange"
    if p["metallic"] >= 0.5:
        return "brushed" if v > 0.22 else "steel"
    if v >= 0.82:
        return "white"
    if v >= 0.62:
        return "light"
    if v >= 0.40:
        return "mid"
    if v >= 0.12:
        return "charcoal"
    return "steel"


# ------------------------------------------------------------------ decals
def _uv_rect(rect, u0=0.0, u1=1.0):
    x, y, w, h = rect
    return (x + w * u0) / AW, (x + w * u1) / AW, 1 - (y + h) / AH, 1 - y / AH   # Blender v (up)


class Decals:
    """Atlas quads in game space. Points are (x, y, z) game coordinates; `right`/`up` span the quad
    and right x up is its facing normal."""

    def __init__(self):
        self.mesh = K.Mesh()
        self.count = 0
        self.mat = materials()["decal"]

    def quad(self, c, right, up, w, h, rect, u0=0.0, u1=1.0):
        c, right, up = (np.asarray(v, np.float64) for v in (c, right, up))
        a0, a1, b0, b1 = _uv_rect(rect, u0, u1)
        r, u = right * w / 2, up * h / 2
        self.mesh.face([c - r - u, c + r - u, c + r + u, c - r + u], self.mat,
                       [(a0, b0), (a1, b0), (a1, b1), (a0, b1)])
        self.count += 1

    @staticmethod
    def text_width(s, cap):
        return ((len(s) - 1) * GLY["advanceUnits"] + GLY["widthUnits"]) * cap / GLY["capUnits"]

    def text(self, s, origin, right, up, cap, ink="black", align="left"):
        """Baseline-left (or centred) lettering in the atlas alphabet; returns its width."""
        right, up = np.asarray(right, np.float64), np.asarray(up, np.float64)
        k = cap / (GLY["capUnits"] * GLY["pxPerUnit"])           # metres per atlas pixel
        width = self.text_width(s, cap)
        start = np.asarray(origin, np.float64) - (right * width / 2 if align == "center" else 0)
        ox, base = GLY["originPx"]
        cw, ch = GLY["cell"]
        for i, c in enumerate(s.upper()):
            rect = GLY["sets"][ink].get(c)
            if rect is None:
                continue
            g0 = start + right * (i * GLY["advanceUnits"] * GLY["pxPerUnit"] * k)
            centre = g0 + right * ((cw / 2 - ox) * k) + up * ((base - ch / 2) * k)
            self.quad(centre, right, up, cw * k, ch * k, rect)
        return width

    @staticmethod
    def size(name, height):
        """(width, height) of a cell drawn `height` tall, raised so its strokes keep MIN_LINE."""
        cell = ATLAS["cells"][name]
        rect = cell["rect"]
        height = max(height, MIN_LINE / cell["minStrokePx"] * rect[3])
        return height * rect[2] / rect[3], height

    def cell(self, name, c, right, up, height):
        w, h = self.size(name, height)
        self.quad(c, right, up, w, h, ATLAS["cells"][name]["rect"])
        return w, h

    def band(self, name, start, right, up, length, height, phase=0.0):
        """A band cell repeated along `length` from `start` (centre line); `phase` (metres) continues
        the pattern from a previous piece."""
        rect = ATLAS["cells"][name]["rect"]
        tile = height * rect[2] / rect[3]
        right = np.asarray(right, np.float64)
        pos = 0.0
        while pos < length - 0.01:
            u0 = ((phase + pos) % tile) / tile
            seg = min(length - pos, (1.0 - u0) * tile)
            c = np.asarray(start, np.float64) + right * (pos + seg / 2)
            self.quad(c, right, up, seg, height, rect, u0, u0 + seg / tile)
            pos += seg
        return phase + length

    def box_band(self, name, center, size, yaw):
        """Band cell wrapped around the four sides of a K.Mesh box (center, size, yaw as K.Mesh.box)."""
        c, s_ = math.cos(yaw), math.sin(yaw)
        ex, ez = np.array([c, 0.0, -s_]), np.array([s_, 0.0, c])
        hx, hy, hz = (v / 2 for v in size)
        up = np.array([0.0, 1.0, 0.0])
        phase = 0.0
        for nrm, half, along in ((ez, hz, 2 * hx), (ex, hx, 2 * hz), (-ez, hz, 2 * hx), (-ex, hx, 2 * hz)):
            right = np.cross(up, nrm)
            ctr = np.asarray(center, np.float64) + nrm * (half + DECAL_OUT)
            phase = self.band(name, ctr - right * along / 2, right, up, along, size[1], phase)

    def build(self, name, collection):
        obj = self.mesh.build(name, collection)
        if obj is not None:
            obj["lockdown_physics"] = "none"     # paint: no colliders, no support
            obj["lockdown_recipe"] = "decal"
        return obj


# ------------------------------------------------------------------ geometry helpers
def _part_extents(o):
    """Thinnest and longest extent of every loose part (vertices welded at 1 mm), world metres."""
    me = o.data
    n = len(me.vertices)
    if n == 0:
        return np.zeros(0), np.zeros(0)
    co = np.empty(n * 3)
    me.vertices.foreach_get("co", co)
    M = np.array(world_matrix(o))
    co = co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]
    _, wid = np.unique(np.round(co / 1e-3).astype(np.int64), axis=0, return_inverse=True)
    wid = wid.reshape(-1)
    nl = len(me.loops)
    lv = np.empty(nl, np.int64)
    me.loops.foreach_get("vertex_index", lv)
    ls = np.empty(len(me.polygons), np.int64)
    lt = np.empty(len(me.polygons), np.int64)
    me.polygons.foreach_get("loop_start", ls)
    me.polygons.foreach_get("loop_total", lt)
    nxt = np.arange(nl) + 1
    nxt[ls + lt - 1] = ls
    a, b = wid[lv], wid[lv][nxt]
    lab = np.arange(wid.max() + 1)
    for _ in range(400):
        old = lab.copy()
        m = np.minimum(lab[a], lab[b])
        np.minimum.at(lab, a, m)
        np.minimum.at(lab, b, m)
        lab = lab[lab]
        if (lab == old).all():
            break
    vl = lab[wid]
    u, inv = np.unique(vl, return_inverse=True)
    ext = []
    for rot in (0.0, math.radians(-12.0)):    # world axes and the stylize grid
        cr, sr = math.cos(rot), math.sin(rot)
        p = np.stack([co[:, 0] * cr - co[:, 1] * sr, co[:, 0] * sr + co[:, 1] * cr, co[:, 2]], 1)
        lo = np.full((len(u), 3), 1e9)
        hi = np.full((len(u), 3), -1e9)
        np.minimum.at(lo, inv, p)
        np.maximum.at(hi, inv, p)
        ext.append(hi - lo)
    e = np.minimum(ext[0], ext[1])
    return e.min(1), e.max(1)


def add_bevel(o, ntris):
    """Weld (K.Mesh faces do not share vertices) + chamfer at 8 % of the thinnest part."""
    if o.type != "MESH" or ntris > 6000 or any(w in o.name for w in BEVEL_SKIP):
        return None
    if any(m.type == "BEVEL" and not m.name.startswith("RCP_") for m in o.modifiers):
        return None   # already rounded by its authored bevel (Study_制造圆角)
    mn, mx = _part_extents(o)
    if not len(mn):
        return None
    med = float(np.median(mn))
    if med < 0.1:
        return None   # rails, frames, poles, sheets: thin stuff stays crisp and cheap
    width = float(np.clip(0.08 * med, 0.012, 0.15))
    for name in ("RCP_Weld", "RCP_Bevel"):
        if name in o.modifiers:
            o.modifiers.remove(o.modifiers[name])
    weld = o.modifiers.new("RCP_Weld", "WELD")
    weld.merge_threshold = 1e-4
    bev = o.modifiers.new("RCP_Bevel", "BEVEL")
    bev.width = width
    bev.segments = 2 if float(mx.max()) < 4.0 else 1
    bev.limit_method = "ANGLE"
    bev.angle_limit = math.radians(50)
    bev.use_clamp_overlap = True
    bev.harden_normals = True
    return width


def _stadium_objects():
    out = set()
    for cn in STADIUM_ROOTS:
        c = bpy.data.collections.get(cn)
        if c:
            out |= {o.name for o in c.all_objects}
    return out


def _remap(o):
    """Point every paint slot at its RCP_ material; returns the keys used."""
    keys = []
    if o.data is not None and o.data.users > 1:
        o.data = o.data.copy()
    if not o.material_slots and o.type == "MESH":
        o.data.materials.append(MATS["mid"])
        return ["mid"]
    for i, slot in enumerate(o.material_slots):
        key = bucket(slot.material, o.name)
        if key is None:
            continue
        if slot.link == "OBJECT":
            slot.material = MATS[key]
        else:
            o.data.materials[i] = MATS[key]
        keys.append(key)
    return keys


def _main_key(o):
    """Recipe key of the largest-area slot (decides black or white lettering on that wall)."""
    if o is None or o.type != "MESH" or not o.material_slots:
        return None
    me = o.data
    area = np.zeros(len(o.material_slots))
    for p in me.polygons:
        if p.material_index < len(area):
            area[p.material_index] += p.area
    slot = o.material_slots[int(np.argmax(area))]
    m = slot.material
    if m is not None and m.get("lockdown_recipe") == "paint":
        return next((k for k, v in MATS.items() if v == m), None)
    return bucket(m, o.name)


def ink_for(obj_name):
    key = _main_key(bpy.data.objects.get(obj_name))
    return "black" if key in INK_DARK else "white"


# ------------------------------------------------------------------ legacy lettering
def _font_frame(o):
    M = np.array(world_matrix(o))
    c = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], np.float64)    # blender -> game axes
    R = c @ M[:3, :3]
    t = M[:3, 3]
    origin = np.array([t[0] - OFFSET_X, t[2], -(t[1] + OFFSET_Y)])
    sx = np.linalg.norm(R[:, 0])
    return origin, R[:, 0] / sx, R[:, 1] / np.linalg.norm(R[:, 1]), R[:, 2] / np.linalg.norm(R[:, 2]), sx


def convert_text(o, decals, cast, report):
    """Redraw a FONT object's text in the atlas alphabet on its own plane; the original stops rendering."""
    body = o.data.body.strip()
    if not body:
        return False
    origin, right, up, normal, scale = _font_frame(o)
    cap0 = o.data.size * scale * 0.72
    cap_min = MIN_LINE * GLY["capUnits"] / GLY["strokeUnits"]
    hit = cast(origin + normal * 0.6, -normal, 1.2) if cast else None
    plane = origin if hit is None else hit[0]
    out = normal * DECAL_OUT

    def fits(cap):
        w = Decals.text_width(body, cap)
        left = plane if o.data.align_x != "CENTER" else plane - right * w / 2
        base = left if o.data.align_y in ("BOTTOM_BASELINE", "BOTTOM", "TOP_BASELINE") else left - up * cap / 2
        if cast is None:
            return base
        for fx in (0.0, 0.5, 1.0):
            for fy in (0.0, 1.0):
                p = base + right * w * fx + up * cap * fy
                h = cast(p + normal * 0.5, -normal, 0.8)
                if h is None or abs(np.dot(h[0] - p, normal)) > 0.12:
                    return None
        return base

    base = None
    # largest cap that keeps 8 cm strokes, else the largest that still fits on its surface
    for cap in ([max(cap0, cap_min)] if cap0 >= cap_min else list(np.linspace(cap_min, cap0, 6))):
        base = fits(cap)
        if base is not None:
            break
    if cap < cap_min:
        report["textBelowMinLine"].append(f"{o.name}:{body}:{cap:.2f}")
    if base is None:
        cap = cap0
        w = Decals.text_width(body, cap)
        left = plane if o.data.align_x != "CENTER" else plane - right * w / 2
        base = left if o.data.align_y in ("BOTTOM_BASELINE", "BOTTOM", "TOP_BASELINE") else left - up * cap / 2
    ink = "white"
    if hit is not None:
        ink = ink_for(hit[2])
    decals.text(body, base + out, right, up, cap, ink)
    report["textConverted"].append({"object": o.name, "text": body, "cap": round(float(cap), 2), "ink": ink})
    return True


# ------------------------------------------------------------------ the pass
def apply(cast, log, collection):
    """Remap paints, bevel blocks, convert lettering in the four recipe areas. Run after the hidden-face
    pass, before saving. Returns a report for lockdown-marathon.style.json."""
    materials()
    FP = json.loads((LEGACY_DIR / "fingerprints.json").read_text(encoding="utf-8"))
    stadium = _stadium_objects()
    dg = bpy.context.evaluated_depsgraph_get()
    report = {"objects": {}, "materials": {}, "bevelled": 0, "legacyPhysics": 0, "textConverted": [],
              "textBelowMinLine": [], "decalQuads": 0, "trianglesBefore": 0}
    decals = {z: Decals() for z in ZONES}
    work = []
    for o in candidates(bpy.context.scene):
        if o.type not in ("MESH", "CURVE", "FONT") or o.name in stadium or o.get("lockdown_recipe"):
            continue
        if any(s.material and any(w in s.material.name for w in TREE_WORDS) for s in o.material_slots):
            continue
        d = extract(o, dg, want_uv=False)
        if d is None:
            continue
        lo, hi = d["pos"].min(0), d["pos"].max(0)
        zone = zone_of((lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2)
        if zone is None or (any(w in o.name for w in WET_WORDS) and o.type != "FONT"):
            continue
        if hi[1] - lo[1] < 0.6 and lo[1] < 1.0 and o.type != "FONT":
            continue   # ground, kerbs and floor paint keep their surface materials
        legacy = o.name in FP and FP[o.name]["fingerprint"] == d["fingerprint"]
        work.append((o, zone, legacy, len(d["tris"])))
    for o, zone, legacy, ntris in work:
        if o.type == "FONT":
            if convert_text(o, decals[zone], cast, report):
                o["lockdown_render"] = "none"
                if legacy and o.get("lockdown_physics") is None:
                    o["lockdown_physics"] = "legacy"
                    report["legacyPhysics"] += 1
            continue
        keys = _remap(o)
        if not keys:
            continue
        o["lockdown_recipe"] = zone
        report["trianglesBefore"] += ntris
        report["objects"][zone] = report["objects"].get(zone, 0) + 1
        for k in keys:
            report["materials"].setdefault(zone, set()).add(k)
        if legacy and o.get("lockdown_physics") is None:
            o["lockdown_physics"] = "legacy"
            report["legacyPhysics"] += 1
        if add_bevel(o, ntris) is not None:
            report["bevelled"] += 1
    for zone, dc in decals.items():
        if dc.count:
            dc.build(f"RCP_{zone}_文字贴花", collection)
            report["decalQuads"] += dc.count
    report["materials"] = {z: sorted(v) for z, v in report["materials"].items()}
    log("recipe:", {k: v for k, v in report.items() if k not in ("textConverted",)})
    return report
