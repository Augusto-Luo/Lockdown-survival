"""Building blocks for stylize_play.py: palette, materials, procedural textures, and a small
mesh builder that works in game coordinates (x east, y up, z south) and emits Blender
objects with box-projected UVs. Runs inside Blender.

The look is inspired by the refs/ boards (industrial colony, acid paint over black
modules, white panels, diagonal hazard paint, checker bands, big stencil numerals,
monochrome-lit interiors). Every marking and code here is original to Lockdown.
"""
import math

import bmesh
import bpy
import numpy as np

from common import OFFSET_X, OFFSET_Y, SOURCE_DIR
import palette

# ------------------------------------------------------------------ palette (sRGB hex)
HEX = {
    "acid": "#C4DF12", "acid_dim": "#8DA312", "black": "#101113", "graphite": "#24272b",
    "steel": "#4b5056", "white": "#E7E5DC", "bone": "#CFCBBE", "concrete": "#8B8D89",
    "concrete_dark": "#55585b", "asphalt": "#1d1f22", "magenta": "#E0307A", "teal": "#14C2B3",
    "orange": "#EE6420", "cobalt": "#2A49D6", "red": "#D8262B", "glass": "#1b2b31",
    "ground": "#7d7f7b", "floor_dark": "#2b2e32",
}
# Underground stadium sectors: monochrome light per sector, like the reference corridors.
SECTORS = [  # name, code, light hex, paint hex, z range (game)
    ("RED", "01", "#FF2A2A", "#B3191E", (-87.4, -59.5)),
    ("GREEN", "02", "#39FF5A", "#2A9B3C", (-59.5, -31.5)),
    ("BLUE", "03", "#2E7BFF", "#1F49B8", (-31.5, -3.5)),
    ("MAGENTA", "04", "#FF2FB4", "#A61C78", (-3.5, 24.3)),
]


def lin(hex_or_name):
    return palette.srgb(HEX.get(hex_or_name, hex_or_name))


# ------------------------------------------------------------------ materials
def style_existing(mat, color, rough=None, metal=None, emit=None, strength=0.0):
    """Restyle a material through custom properties (see palette._overrides)."""
    c = lin(color) if isinstance(color, str) else color
    mat["lockdown_tint"] = [float(v) for v in c]
    if rough is not None:
        mat["lockdown_rough"] = float(rough)
    if metal is not None:
        mat["lockdown_metal"] = float(metal)
    if emit is not None:
        mat["lockdown_emit"] = [*lin(emit), float(strength)]
    mat[palette.STYLE_PROP] = 1
    mat.diffuse_color = (*c, 1.0)


def material(name, color, rough=0.55, metal=0.0, emit=None, strength=0.0, image=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    c = lin(color)
    bsdf.inputs["Base Color"].default_value = (*c, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit:
        bsdf.inputs["Emission Color"].default_value = (*lin(emit), 1)
        bsdf.inputs["Emission Strength"].default_value = strength
    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    style_existing(m, (1.0, 1.0, 1.0) if image is not None else c, rough, metal,
                   emit if emit else None, strength)
    return m


# ------------------------------------------------------------------ procedural textures
def _image(name, rgba):
    h, w = rgba.shape[:2]
    img = bpy.data.images.get(name)
    if img is None or tuple(img.size) != (w, h):
        if img is not None:
            bpy.data.images.remove(img)
        img = bpy.data.images.new(name, w, h, alpha=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(np.ascontiguousarray(rgba[::-1], dtype=np.float32).reshape(-1))
    folder = SOURCE_DIR / "textures"
    folder.mkdir(parents=True, exist_ok=True)
    img.filepath_raw = str(folder / f"{name}.png")
    img.file_format = "PNG"
    img.save()
    img.pack()
    return img


def _rgb(hex_name):
    h = HEX.get(hex_name, hex_name).lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)] + [1.0], np.float32)


def stripe_texture(name, a="black", b="acid", size=128, bands=4):
    """Diagonal hazard paint; one tile = one metre in the builder's UVs."""
    y, x = np.mgrid[0:size, 0:size]
    mask = ((x + y) * bands // size) % 2 == 0
    img = np.where(mask[..., None], _rgb(a), _rgb(b))
    return _image(name, img)


def checker_texture(name, a="black", b="white", size=64, cells=4):
    y, x = np.mgrid[0:size, 0:size]
    mask = ((x * cells // size) + (y * cells // size)) % 2 == 0
    return _image(name, np.where(mask[..., None], _rgb(a), _rgb(b)))


def panel_texture(name, base="white", seam="bone", size=128):
    """Off-white cladding with recessed seams and a faint stencil bar (1 tile = 2 m)."""
    img = np.tile(_rgb(base), (size, size, 1))
    s = _rgb(seam)
    img[:, :3] = s
    img[:3, :] = s
    img[size // 2 - 1:size // 2 + 1, :] = s * 0.98
    img[int(size * 0.78):int(size * 0.84), int(size * 0.1):int(size * 0.45)] = _rgb("graphite")
    return _image(name, img)


def dither_texture(name, a="black", b="white", size=128, cells=32, seed=7):
    """A printed machine label: a field of dither blocks with solid bars, a gap and a strip of
    bar code, inside a white margin. Random but fixed by the seed; it encodes nothing."""
    rng = np.random.default_rng(seed)
    bits = np.zeros((cells, cells), bool)                    # True = ink
    m = max(2, cells // 12)
    field = rng.random((cells, cells)) < 0.52
    coarse = np.kron(rng.random((cells // 4, cells // 4)) < 0.5, np.ones((4, 4), bool))
    bits[m:-m, m:-m] = (field ^ coarse)[m:-m, m:-m]
    for _ in range(3):                                       # solid blocks
        w, h = rng.integers(3, cells // 4, 2)
        x, y = rng.integers(m, cells - m - w), rng.integers(m, cells - m - h)
        bits[y:y + h, x:x + w] = True
    gap = int(cells * 0.62)
    bits[gap:gap + 2, :] = False                             # a white rule
    bars = rng.random(cells) < 0.55                          # bar code under it
    bits[gap + 2:cells - m, m:-m] = bars[None, m:-m]
    px = size // cells
    mask = np.kron(bits, np.ones((px, px), bool))
    return _image(name, np.where(mask[..., None], _rgb(a), _rgb(b)))


def grid_texture(name, base="black", line="steel", size=64, width=1):
    """Ceiling tiles: a flat field with a thin joint on two edges (one tile per UV unit)."""
    img = np.tile(_rgb(base), (size, size, 1))
    img[:, :width] = _rgb(line)
    img[:width, :] = _rgb(line)
    return _image(name, img)


def grate_texture(name, a="black", b="white", size=64, bars=8):
    """Floor grating paint: dark with thin light bars across (one tile per UV unit)."""
    img = np.tile(_rgb(a), (size, size, 1))
    step = size // bars
    for k in range(bars):
        img[:, k * step:k * step + max(1, step // 5)] = _rgb(b)
    return _image(name, img)


def paper_texture(name, size=64, seed=3):
    """A printed sheet: white, a block of dither print, a few lines of text as rules."""
    rng = np.random.default_rng(seed)
    img = np.tile(_rgb("#EEEDE6"), (size, size, 1))
    ink = _rgb("#1b1c1e")
    q = size // 2
    block = np.kron(rng.random((q // 4, q // 4)) < 0.5, np.ones((4, 4), bool))
    img[6:6 + q, 6:6 + q][block] = ink
    for row in range(6, size - 6, 7):
        img[row:row + 2, q + 12:size - 6 - int(rng.integers(0, 8))] = ink
    img[q + 12:q + 14, 6:q + 6] = ink
    return _image(name, img)


# ------------------------------------------------------------------ mesh builder
def to_blender_np(p):
    p = np.asarray(p, np.float64)
    return np.stack([p[..., 0] + OFFSET_X, -p[..., 2] - OFFSET_Y, p[..., 1]], -1)


class Mesh:
    """Accumulates quads/tris in game space with per-face material slots and UVs."""

    def __init__(self):
        self.verts, self.faces, self.uvs, self.mats = [], [], [], []
        self.slots = []

    def slot(self, mat):
        if mat not in self.slots:
            self.slots.append(mat)
        return self.slots.index(mat)

    def face(self, pts, mat, uv=None, uv_scale=1.0):
        pts = np.asarray(pts, np.float64)
        if uv is None:
            n = np.cross(pts[1] - pts[0], pts[2] - pts[0])
            ax = int(np.argmax(np.abs(n)))
            u_axis, v_axis = {0: (2, 1), 1: (0, 2), 2: (0, 1)}[ax]
            uv = np.stack([pts[:, u_axis], pts[:, v_axis]], 1) / uv_scale
        base = len(self.verts)
        self.verts.extend(pts.tolist())
        self.faces.append(list(range(base, base + len(pts))))
        self.uvs.append(np.asarray(uv, np.float64).tolist())
        self.mats.append(self.slot(mat))

    def box(self, center, size, mat, yaw=0.0, uv_scale=1.0, faces="all", mats=None):
        """Axis box in game space rotated by yaw about +y. mats: optional per-face dict
        with keys top,bottom,px,nx,pz,nz overriding mat."""
        cx, cy, cz = center
        sx, sy, sz = (s / 2 for s in size)
        c, s = math.cos(yaw), math.sin(yaw)

        def P(x, y, z):
            return (cx + x * c + z * s, cy + y, cz - x * s + z * c)

        v = {(i, j, k): P(i * sx, j * sy, k * sz) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)}
        quads = {
            "top": [v[-1, 1, -1], v[-1, 1, 1], v[1, 1, 1], v[1, 1, -1]],
            "bottom": [v[-1, -1, -1], v[1, -1, -1], v[1, -1, 1], v[-1, -1, 1]],
            "px": [v[1, -1, -1], v[1, 1, -1], v[1, 1, 1], v[1, -1, 1]],
            "nx": [v[-1, -1, -1], v[-1, -1, 1], v[-1, 1, 1], v[-1, 1, -1]],
            "pz": [v[-1, -1, 1], v[1, -1, 1], v[1, 1, 1], v[-1, 1, 1]],
            "nz": [v[-1, -1, -1], v[-1, 1, -1], v[1, 1, -1], v[1, -1, -1]],
        }
        for key, q in quads.items():
            if faces != "all" and key not in faces:
                continue
            m = (mats or {}).get(key, mat)
            if key in ("px", "nx"):
                uv = [(lz, ly) for lz, ly in ((-sz, -sy), (-sz, sy), (sz, sy), (sz, -sy))] if key == "px" else \
                     [(lz, ly) for lz, ly in ((sz, -sy), (-sz, -sy), (-sz, sy), (sz, sy))]
            elif key in ("pz", "nz"):
                uv = [(-sx, -sy), (sx, -sy), (sx, sy), (-sx, sy)] if key == "pz" else \
                     [(sx, -sy), (sx, sy), (-sx, sy), (-sx, -sy)]
            else:
                uv = [(-sx, -sz), (-sx, sz), (sx, sz), (sx, -sz)] if key == "top" else \
                     [(-sx, -sz), (sx, -sz), (sx, sz), (-sx, sz)]
            off = (cx + cz, cy) if key not in ("top", "bottom") else (cx, cz)
            uv = [((a + off[0]) / uv_scale, (b + off[1]) / uv_scale) for a, b in uv]
            self.face(q, m, uv)

    def cylinder(self, a, b, radius, mat, segments=10, caps=True):
        a, b = np.asarray(a, float), np.asarray(b, float)
        axis = b - a
        length = np.linalg.norm(axis)
        axis /= length
        ref = np.array([0, 1, 0]) if abs(axis[1]) < 0.9 else np.array([1, 0, 0])
        u = np.cross(axis, ref)
        u /= np.linalg.norm(u)
        w = np.cross(axis, u)
        ring = [(math.cos(t), math.sin(t)) for t in np.linspace(0, 2 * math.pi, segments, endpoint=False)]
        pa = [a + radius * (cx * u + sy * w) for cx, sy in ring]
        pb = [b + radius * (cx * u + sy * w) for cx, sy in ring]
        circ = 2 * math.pi * radius
        for i in range(segments):
            j = (i + 1) % segments
            u0, u1 = i / segments * circ, (i + 1) / segments * circ
            self.face([pa[i], pa[j], pb[j], pb[i]], mat, [(u0, 0), (u1, 0), (u1, length), (u0, length)])
        if caps:
            self.face(pa[::-1], mat, [(x * radius, y * radius) for x, y in ring[::-1]])
            self.face(pb, mat, [(x * radius, y * radius) for x, y in ring])

    def strip(self, pts, width, y_offset, mat, uv_len=1.0):
        """Flat ribbon over a polyline of (x,y,z) ground points; normal up."""
        pts = np.asarray(pts, float)
        dist = 0.0
        for i in range(len(pts) - 1):
            p, q = pts[i], pts[i + 1]
            d = q - p
            seg = math.hypot(d[0], d[2])
            if seg < 1e-3:
                continue
            nx, nz = -d[2] / seg * width / 2, d[0] / seg * width / 2
            quad = [(p[0] - nx, p[1] + y_offset, p[2] - nz), (p[0] + nx, p[1] + y_offset, p[2] + nz),
                    (q[0] + nx, q[1] + y_offset, q[2] + nz), (q[0] - nx, q[1] + y_offset, q[2] - nz)]
            n = np.cross(np.subtract(quad[1], quad[0]), np.subtract(quad[2], quad[0]))
            uv = [(dist / uv_len, 0), (dist / uv_len, 1), ((dist + seg) / uv_len, 1), ((dist + seg) / uv_len, 0)]
            if n[1] < 0:
                quad, uv = quad[::-1], uv[::-1]
            self.face(quad, mat, uv)
            dist += seg

    def empty(self):
        return not self.faces

    def build(self, name, collection):
        if self.empty():
            return None
        me = bpy.data.meshes.new(name)
        bm = bmesh.new()
        bv = [bm.verts.new(tuple(v)) for v in to_blender_np(self.verts)]
        uv_layer = bm.loops.layers.uv.new("UVMap")
        for f, uv, m in zip(self.faces, self.uvs, self.mats):
            try:
                face = bm.faces.new([bv[i] for i in f])
            except ValueError:
                continue
            face.material_index = m
            for loop, (u, v) in zip(face.loops, uv):
                loop[uv_layer].uv = (u, v)
        bm.to_mesh(me)
        bm.free()
        for m in self.slots:
            me.materials.append(m)
        obj = bpy.data.objects.new(name, me)
        collection.objects.link(obj)
        return obj


# ------------------------------------------------------------------ text (stencil numerals)
_FONT = None


def font():
    global _FONT
    if _FONT is None:
        for path in ("/System/Library/Fonts/Supplemental/DIN Condensed Bold.ttf",
                     "/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf",
                     "/System/Library/Fonts/Supplemental/Arial Black.ttf"):
            try:
                _FONT = bpy.data.fonts.load(path, check_existing=True)
                break
            except RuntimeError:
                continue
    return _FONT


def text(name, body, collection, mat, center, height, facing, depth=0.04, flat=False):
    """Text whose glyph faces +facing (game xz unit vector), centred at `center`.
    flat=True lays it on the ground, reading toward -facing."""
    cu = bpy.data.curves.new(name, "FONT")
    cu.body = body
    f = font()
    if f is not None:
        cu.font = f
    cu.size = height
    cu.extrude = depth / 2
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    cu.materials.append(mat)
    obj = bpy.data.objects.new(name, cu)
    bx, by, bz = center[0] + OFFSET_X, -center[2] - OFFSET_Y, center[1]
    obj.location = (bx, by, bz)
    fx, fz = facing
    obj.rotation_mode = "XYZ"
    if flat:
        # glyph up (+Y local) points along the game direction `facing`
        obj.rotation_euler = (0.0, 0.0, math.atan2(-fz, fx) - math.pi / 2)
    else:
        # rotate X 90deg (glyph normal -> -Y), then about Z so the normal points along facing
        obj.rotation_euler = (math.pi / 2, 0.0, math.atan2(fx, fz))
    collection.objects.link(obj)
    return obj
