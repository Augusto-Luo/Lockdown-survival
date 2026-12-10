"""Material-recipe assets: the shared panel detail map and the decal atlas (+ its cell rects).

    /Applications/Blender.app/Contents/Resources/5.3/python/bin/python3.13 tools/map/recipe_assets.py

Deterministic (fixed seeds, no fonts). Writes tools/map/recipe/{panel_detail.png, decal_atlas.png,
decal_atlas.json}. Every letter and number is drawn here from an original rounded geometric stroke
alphabet (rounded-square forms on a 4 x 6 grid); no logo or lettering is copied from anywhere.

  panel_detail.png  512 x 512 near-white, tiles seamlessly; multiplied into every recipe paint as
                    baseColorTexture at 4 m per tile (2 m square panels, faint seams, a few rivets,
                    low-contrast mottling). Values stay in 0.80-1.0 so colour blocks read clean.
  decal_atlas.png   2048 x 1536 RGBA for alphaMode MASK (cutoff 0.5): alpha is a clamped distance
                    field (crisp edges when magnified), RGB of transparent pixels is bled from the
                    nearest drawn colour so filtering never darkens edges.
  decal_atlas.json  pixel rects (origin top-left, the glTF UV convention) and glyph metrics.
"""
import json
import struct
import zlib
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parent / "recipe"
AW, AH = 2048, 1536

HEX = {"yellow": "#f0cc1c", "black": "#16181c", "white": "#eef0f2", "acid": "#c3de12", "cobalt": "#2f45d8",
       "orange": "#ee6420", "magenta": "#e0307a", "cyan": "#3cc8c8"}


def rgb(name):
    h = HEX.get(name, name).lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float64)


def write_png(path, arr):
    arr = np.ascontiguousarray(arr, np.uint8)
    h, w = arr.shape[:2]
    c = 1 if arr.ndim == 2 else arr.shape[2]
    raw = b"".join(b"\x00" + arr[y].tobytes() for y in range(h))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, {1: 0, 3: 2, 4: 6}[c], 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))
    path.write_bytes(png)


# ------------------------------------------------------------------ distance helpers (pixel space)
def seg_dist(px, py, a, b):
    ax, ay = a
    dx, dy = b[0] - ax, b[1] - ay
    l2 = dx * dx + dy * dy or 1e-9
    t = np.clip(((px - ax) * dx + (py - ay) * dy) / l2, 0.0, 1.0)
    return np.hypot(px - ax - t * dx, py - ay - t * dy)


def sd_lines(px, py, polylines, width):
    d = np.full(px.shape, 1e9)
    for pl in polylines:
        if len(pl) == 1:
            pl = [pl[0], pl[0]]
        for a, b in zip(pl, pl[1:]):
            d = np.minimum(d, seg_dist(px, py, a, b))
    return d - width / 2


def sd_box(px, py, cx, cy, hx, hy, r=0.0):
    qx, qy = np.abs(px - cx) - (hx - r), np.abs(py - cy) - (hy - r)
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r


def sd_poly(px, py, pts):
    d = np.full(px.shape, 1e9)
    inside = np.zeros(px.shape, bool)
    for (ax, ay), (bx, by) in zip(pts, pts[1:] + pts[:1]):
        d = np.minimum(d, seg_dist(px, py, (ax, ay), (bx, by)))
        cross = ((ay > py) != (by > py)) & (px < (bx - ax) * (py - ay) / ((by - ay) or 1e-9) + ax)
        inside ^= cross
    return np.where(inside, -d, d)


def coverage(sd, aa=0.75):
    return np.clip(0.5 - sd / (2 * aa), 0.0, 1.0)


def field_alpha(sd, ramp=4.0):
    return np.clip(0.5 - sd / (2 * ramp), 0.0, 1.0)


# ------------------------------------------------------------------ the stroke alphabet
R = 1.2   # default corner radius in grid units (cap height 6)


def rr(x0, y0, x1, y1, r):
    return {"pts": [(x0, y0, r), (x0, y1, r), (x1, y1, r), (x1, y0, r)], "closed": True}


def P(*pts):
    return {"pts": list(pts), "closed": False}


GLYPHS = {
    "0": [rr(0, 0, 4, 6, 1.6), P((1.05, 1.5), (2.95, 4.5))],
    "1": [P((0.8, 4.6), (2.3, 6, 0.2), (2.3, 0)), P((0.8, 0), (3.8, 0))],
    "2": [P((0, 6), (4, 6), (4, 3), (0, 3), (0, 0), (4, 0))],
    "3": [P((0, 6), (4, 6), (4, 0), (0, 0)), P((1.3, 3.05), (4, 3.05))],
    "4": [P((0, 6), (0, 2.2, 0.6), (4, 2.2)), P((3.0, 4.3), (3.0, 0))],
    "5": [P((4, 6), (0, 6, 0), (0, 3.4, 0), (4, 3.4), (4, 0), (0, 0))],
    "6": [P((4, 6), (0, 6), (0, 0), (4, 0), (4, 3.4), (0, 3.4))],
    "7": [P((0, 6), (4, 6, 0.6), (4, 4.6, 0.6), (1.7, 0))],
    "8": [rr(0, 0, 4, 6, 1.2), P((0, 3.1), (4, 3.1))],
    "9": [P((0, 0), (4, 0), (4, 6), (0, 6), (0, 2.6), (4, 2.6))],
    "A": [P((0, 0), (0, 6, 1.6), (4, 6, 1.6), (4, 0)), P((0, 2.7), (4, 2.7))],
    "B": [P((0, 0), (0, 6, 0), (3.1, 6, 1.0), (3.1, 3.2, 1.0), (0, 3.2)),
          P((0, 3.2), (4, 3.2, 1.0), (4, 0, 1.0), (0, 0, 0))],
    "C": [P((4, 6), (0, 6, 1.6), (0, 0, 1.6), (4, 0))],
    "D": [{"pts": [(0, 0, 0), (0, 6, 0), (4, 6, 2.0), (4, 0, 2.0)], "closed": True}],
    "E": [P((4, 6), (0, 6, 0.6), (0, 0, 0.6), (4, 0)), P((0, 3.1), (3.2, 3.1))],
    "F": [P((4, 6), (0, 6, 0.6), (0, 0)), P((0, 3.1), (3.2, 3.1))],
    "G": [P((4, 6), (0, 6, 1.6), (0, 0, 1.6), (4, 0, 1.0), (4, 3.0, 0.3), (2.2, 3.0))],
    "H": [P((0, 0), (0, 6)), P((4, 0), (4, 6)), P((0, 3.1), (4, 3.1))],
    "I": [P((2, 0), (2, 6)), P((0.8, 6), (3.2, 6)), P((0.8, 0), (3.2, 0))],
    "J": [P((4, 6), (4, 0, 1.4), (0, 0, 1.4), (0, 2))],
    "K": [P((0, 0), (0, 6)), P((4, 6), (1.3, 3.1, 0), (4, 0)), P((0, 3.1), (1.3, 3.1))],
    "L": [P((0, 6), (0, 0, 0.6), (4, 0))],
    "M": [P((0, 0), (0, 6, 0.4), (2, 3.2, 0), (4, 6, 0.4), (4, 0))],
    "N": [P((0, 0), (0, 6, 0.3), (4, 0, 0.3), (4, 6))],
    "O": [rr(0, 0, 4, 6, 2.0)],
    "P": [P((0, 0), (0, 6, 1.0), (4, 6, 1.0), (4, 2.8, 1.0), (0, 2.8))],
    "Q": [rr(0, 0, 4, 6, 1.8), P((2.4, 1.6), (4.1, -0.2))],
    "R": [P((0, 0), (0, 6, 1.0), (4, 6, 1.0), (4, 2.8, 1.0), (0, 2.8)), P((2.1, 2.8), (4, 0))],
    "S": [P((4, 6), (0, 6, 1.5), (0, 3.1, 1.5), (4, 3.1, 1.5), (4, 0, 1.5), (0, 0))],
    "T": [P((0, 6), (4, 6)), P((2, 6), (2, 0))],
    "U": [P((0, 6), (0, 0, 1.6), (4, 0, 1.6), (4, 6))],
    "V": [P((0, 6), (0, 2.4, 1.0), (2, 0, 0.5), (4, 2.4, 1.0), (4, 6))],
    "W": [P((0, 6), (0, 0, 0.4), (2, 2.6, 0), (4, 0, 0.4), (4, 6))],
    "X": [P((0, 6), (4, 0)), P((4, 6), (0, 0))],
    "Y": [P((0, 6), (2, 3.2, 0), (4, 6)), P((2, 3.2), (2, 0))],
    "Z": [P((0, 6), (4, 6, 0.3), (0, 0, 0.3), (4, 0))],
    "-": [P((0.8, 3), (3.2, 3))],
    ".": [P((2, 0.05), (2, 0.1))],
    "/": [P((0.4, 0), (3.6, 6))],
    ">": [P((0.8, 6), (3.4, 3, 0), (0.8, 0))],
}
CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-./>"
ADVANCE = 5.6   # grid units per character (glyph 4 wide + stroke + gap)


def rounded(stroke, n=8):
    """Polyline with each interior corner replaced by a quadratic curve of radius ~r."""
    pts = [p if len(p) == 3 else (p[0], p[1], R) for p in stroke["pts"]]
    closed = stroke["closed"]
    m = len(pts)
    out = []
    for i in range(m):
        x, y, r = pts[i]
        interior = closed or 0 < i < m - 1
        if not interior or r <= 0:
            out.append((x, y))
            continue
        px_, py_ = pts[i - 1][:2]
        nx_, ny_ = pts[(i + 1) % m][:2]
        lin, lout = np.hypot(x - px_, y - py_), np.hypot(nx_ - x, ny_ - y)
        d = min(r, 0.5 * lin, 0.5 * lout)
        a = (x + (px_ - x) * d / lin, y + (py_ - y) * d / lin)
        b = (x + (nx_ - x) * d / lout, y + (ny_ - y) * d / lout)
        for k in range(n + 1):
            t = k / n
            out.append(((1 - t) ** 2 * a[0] + 2 * (1 - t) * t * x + t * t * b[0],
                        (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * y + t * t * b[1]))
    if closed:
        out.append(out[0])
    return out


def text_lines(s, x0, baseline, scale):
    """Pixel polylines for string s: glyph grid (0,0) at (x0, baseline), y up, `scale` px per unit."""
    lines = []
    for i, ch in enumerate(s):
        for stroke in GLYPHS.get(ch, []):
            lines.append([(x0 + (i * ADVANCE + gx) * scale, baseline - gy * scale) for gx, gy in rounded(stroke)])
    return lines


def text_width(s):
    return (len(s) - 1) * ADVANCE + 4.0


# ------------------------------------------------------------------ canvas
rgbc = np.zeros((AH, AW, 3))
alpha = np.zeros((AH, AW))
CELLS = {}


def grid(x, y, w, h):
    yy, xx = np.mgrid[y:y + h, x:x + w].astype(np.float64)
    return xx + 0.5 - x, yy + 0.5 - y


def paint(x, y, w, h, sd, colour, opaque=True):
    """Composite a shape: RGB by crisp coverage, alpha by the distance field (opaque layers only)."""
    c = coverage(sd)[..., None]
    rgbc[y:y + h, x:x + w] = rgbc[y:y + h, x:x + w] * (1 - c) + rgb(colour) * c
    if opaque:
        alpha[y:y + h, x:x + w] = np.maximum(alpha[y:y + h, x:x + w], field_alpha(sd))


def cell(name, x, y, w, h, kind, min_stroke_px, inset=0, **meta):
    CELLS[name] = {"rect": [x + inset, y + inset, w - 2 * inset, h - 2 * inset], "kind": kind,
                   "minStrokePx": min_stroke_px, **meta}


# -- glyph sets: 20 x 2 cells per colour, 102 x 144 px, 18 px per grid unit
GS, GW, GH = 18.0, 102, 144
GSTROKE = 0.9
G_OX, G_BASE = (GW - 4 * GS) / 2, GH - (GH - 6 * GS) / 2   # glyph (0,0) inside its cell
glyph_sets = {}
for si, colour in enumerate(("white", "black")):
    rects = {}
    for k, ch in enumerate(CHARS):
        cx, cy = (k % 20) * GW, si * 2 * GH + (k // 20) * GH
        xx, yy = grid(cx, cy, GW, GH)
        lines = text_lines(ch, G_OX, G_BASE, GS)
        sd = sd_lines(xx, yy, lines, GSTROKE * GS)
        rgbc[cy:cy + GH, cx:cx + GW] = rgb(colour)
        alpha[cy:cy + GH, cx:cx + GW] = field_alpha(sd)
        rects[ch] = [cx, cy, GW, GH]
    glyph_sets[colour] = rects

# -- bands (full width / half width, 128 px rows from y 576)
Y0 = 576


def stripes(x, y, w, h, period, a, b, opaque_inset=2):
    xx, yy = grid(x, y, w, h)
    s = np.mod(xx + yy, period)
    sd = (np.abs(np.mod(s - period / 4 + period / 2, period) - period / 2) - period / 4) / np.sqrt(2)
    rgbc[y:y + h, x:x + w] = rgb(b)
    paint(x, y, w, h, sd, a, opaque=False)
    alpha[y:y + h, x:x + w] = field_alpha(sd_box(xx, yy, w / 2, h / 2, w / 2 + 8, h / 2 - opaque_inset))


stripes(0, Y0, 2048, 128, 128, "yellow", "black")
cell("hazard", 0, Y0, 2048, 128, "band", 45, inset=4, period=128)
stripes(0, Y0 + 128, 1024, 128, 128, "white", "black")
cell("zebra", 0, Y0 + 128, 1024, 128, "band", 45, inset=4, period=128)
xx, yy = grid(1024, Y0 + 128, 1024, 128)
chev = [[(k * 128 + 30, 22), (k * 128 + 86, 64), (k * 128 + 30, 106)] for k in range(8)]
sd = sd_lines(xx, yy, chev, 24)
rgbc[Y0 + 128:Y0 + 256, 1024:2048] = rgb("yellow")
alpha[Y0 + 128:Y0 + 256, 1024:2048] = field_alpha(sd)
cell("chevrons", 1024, Y0 + 128, 1024, 128, "band", 24, period=128)

# -- 256 px icons (y 832)
Y1 = Y0 + 256
ICONS = ["crosshair", "arrow", "roundel", "brackets", "pixels_w", "pixels_b", "warning", "colourbars"]
rng = np.random.default_rng(20261206)
for i, name in enumerate(ICONS):
    x = i * 256
    xx, yy = grid(x, Y1, 256, 256)
    X, Y = xx - 128, yy - 128
    if name == "crosshair":
        ring = np.abs(np.hypot(X, Y) - 82) - 7
        ticks = sd_lines(X, Y, [[(0, -112), (0, -50)], [(0, 50), (0, 112)], [(-112, 0), (-50, 0)], [(50, 0), (112, 0)],
                               [(0, 0), (0, 0)]], 14)
        sd, colour, stroke = np.minimum(ring, ticks), "white", 14
    elif name == "arrow":
        sd = sd_poly(X, Y, [(-24, 108), (24, 108), (24, 8), (78, 8), (0, -104), (-78, 8), (-24, 8)]) - 4
        colour, stroke = "yellow", 48
    elif name == "roundel":
        sd, colour, stroke = np.abs(np.hypot(X, Y) - 102) - 10, "white", 20
    elif name == "brackets":
        L = [[(-108, -50), (-108, -108), (-50, -108)], [(108, -50), (108, -108), (50, -108)],
             [(-108, 50), (-108, 108), (-50, 108)], [(108, 50), (108, 108), (50, 108)]]
        sd, colour, stroke = sd_lines(X, Y, L, 16), "white", 16
    elif name in ("pixels_w", "pixels_b"):
        on = rng.random((8, 8)) < 0.52
        on[0, :2] = on[:2, 0] = True   # a corner key so the block reads as a code, not noise
        sd = np.full(X.shape, 1e9)
        for r_ in range(8):
            for c_ in range(8):
                if on[r_, c_]:
                    sd = np.minimum(sd, sd_box(X, Y, -98 + c_ * 28, -98 + r_ * 28, 11, 11, 2))
        colour, stroke = ("white" if name == "pixels_w" else "black"), 22
    elif name == "warning":
        tri = [(0, -112), (118, 96), (-118, 96)]
        outer = sd_poly(X, Y, tri) - 6
        rgbc[Y1:Y1 + 256, x:x + 256] = rgb("black")
        alpha[Y1:Y1 + 256, x:x + 256] = field_alpha(outer)
        inner = sd_poly(X, Y, [(0, -66), (82, 74), (-82, 74)]) - 4
        paint(x, Y1, 256, 256, inner, "yellow", opaque=False)
        paint(x, Y1, 256, 256, sd_lines(X, Y, [[(0, -28), (0, 26)], [(0, 52), (0, 52)]], 16), "black", opaque=False)
        cell(name, x, Y1, 256, 256, "icon", 16)
        continue
    elif name == "colourbars":
        rgbc[Y1:Y1 + 256, x:x + 256] = rgb("black")
        for k, col in enumerate(("acid", "cobalt", "white", "orange")):
            paint(x, Y1, 256, 256, sd_box(X, Y, -96 + k * 64, 0, 26, 124), col, opaque=False)
        alpha[Y1:Y1 + 256, x:x + 256] = field_alpha(sd_box(X, Y, 0, 0, 126, 126))
        cell(name, x, Y1, 256, 256, "block", 52, inset=4)
        continue
    rgbc[Y1:Y1 + 256, x:x + 256] = rgb(colour)
    alpha[Y1:Y1 + 256, x:x + 256] = field_alpha(sd)
    cell(name, x, Y1, 256, 256, "icon", stroke)

# -- plates 512 x 128 (y 1088), lettering in the same alphabet
Y2 = Y1 + 256
PLATES = [("NO ENTRY", "yellow", "black"), ("KEEP OUT", "white", "black"), ("PWR 480V", "black", "yellow"),
          ("LOCKDOWN", "acid", "black"), ("EXIT >", "white", "black"), ("SERVICE", "cobalt", "white"),
          ("DOCK 04", "orange", "black"), ("LOAD BAY", "magenta", "white")]
PS, PSTROKE = 58 / 6, 1.1
for i, (label, plate, ink) in enumerate(PLATES):
    x, y = (i % 4) * 512, Y2 + (i // 4) * 128
    xx, yy = grid(x, y, 512, 128)
    body = sd_box(xx, yy, 256, 64, 252, 60, 14)
    rgbc[y:y + 128, x:x + 512] = rgb(plate)
    alpha[y:y + 128, x:x + 512] = field_alpha(body)
    w = text_width(label) * PS
    lines = text_lines(label, 256 - w / 2, 64 + 3 * PS, PS)
    paint(x, y, 512, 128, sd_lines(xx, yy, lines, PSTROKE * PS), ink, opaque=False)
    cell("plate_" + label.replace(" ", "_").replace(">", "arrow").strip("_").lower(), x, y, 512, 128, "plate",
         round(PSTROKE * PS, 1), inset=4, text=label)

# -- strips 1024 x 96 (y 1344)
Y3 = Y2 + 256
xx, yy = grid(0, Y3, 1024, 96)
rgbc[Y3:Y3 + 96, 0:1024] = rgb("white")
alpha[Y3:Y3 + 96, 0:1024] = field_alpha(sd_box(xx, yy, 512, 48, 510, 46, 6))
bars, bx = np.full(xx.shape, 1e9), 28.0
while bx < 996:
    bw = float(rng.choice([8, 8, 12, 16, 24]))
    bars = np.minimum(bars, sd_box(xx, yy, bx + bw / 2, 48, bw / 2, 34))
    bx += bw + float(rng.choice([8, 12, 16]))
paint(0, Y3, 1024, 96, bars, "black", opaque=False)
cell("barcode", 0, Y3, 1024, 96, "strip", 8, inset=4)
xx, yy = grid(1024, Y3, 1024, 96)
ticks = [[(12, 80), (1012, 80)]] + [[(16 + k * 31.25, 80), (16 + k * 31.25, 30 if k % 4 == 0 else 54)] for k in range(33)]
rgbc[Y3:Y3 + 96, 1024:2048] = rgb("white")
alpha[Y3:Y3 + 96, 1024:2048] = field_alpha(sd_lines(xx, yy, ticks, 9))
cell("ruler", 1024, Y3, 1024, 96, "strip", 9)
for k, colour in enumerate(("white", "black")):
    x = k * 1024
    xx, yy = grid(x, Y3 + 96, 1024, 96)
    sd, bx = np.full(xx.shape, 1e9), 16.0
    while bx < 1000:
        bw = float(rng.choice([24, 40, 64, 96]))
        bw = min(bw, 1008 - bx)
        if bw >= 16:
            sd = np.minimum(sd, sd_box(xx, yy, bx + bw / 2, 48, bw / 2, 20, 3))
        bx += bw + float(rng.choice([14, 20, 30]))
    rgbc[Y3 + 96:Y3 + 192, x:x + 1024] = rgb(colour)
    alpha[Y3 + 96:Y3 + 192, x:x + 1024] = field_alpha(sd)
    cell(f"databand_{colour[0]}", x, Y3 + 96, 1024, 96, "strip", 40)

# -- bleed: transparent pixels take the colour of the nearest drawn pixel
known = alpha >= 0.5
col = np.where(known[..., None], rgbc, 0.0)
for _ in range(256):
    if known.all():
        break
    acc, wsum = np.zeros_like(col), np.zeros(known.shape)
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        acc += np.roll(np.where(known[..., None], col, 0.0), (dy, dx), (0, 1))
        wsum += np.roll(known, (dy, dx), (0, 1))
    grow = ~known & (wsum > 0)
    col[grow] = acc[grow] / wsum[grow][:, None]
    known |= grow
atlas = np.concatenate([np.round(col * 255), np.round(alpha[..., None] * 255)], 2).clip(0, 255)

# ------------------------------------------------------------------ panel detail map
N = 512


def tile_noise(cells, seed):
    g = np.random.default_rng(seed).random((cells, cells))
    t = np.arange(N) * cells / N
    i0 = np.floor(t).astype(int) % cells
    i1 = (i0 + 1) % cells
    f = t - np.floor(t)
    f = f * f * (3 - 2 * f)
    rows = g[i0][:, :] * (1 - f)[:, None] + g[i1] * f[:, None]
    return rows[:, i0] * (1 - f)[None] + rows[:, i1] * f[None]


mottle = sum(a * (tile_noise(c, 7 + c) - 0.5) for a, c in ((0.030, 4), (0.018, 8), (0.010, 16), (0.006, 64)))
yy, xx = np.mgrid[0:N, 0:N].astype(np.float64) + 0.5
detail = 0.962 + mottle
for off in (64.0, 320.0):   # 2 m square panels (128 px per metre)
    for coord in (xx, yy):
        d = np.abs(np.mod(coord - off + N / 2, N) - N / 2)
        detail -= 0.10 * np.clip(1.6 - d, 0, 1)                        # seam groove (~1.5 cm)
        lit = np.mod(coord - off + N / 2, N) - N / 2
        detail += 0.018 * np.clip(1.0 - np.abs(lit - 2.6), 0, 1)        # lip catching light
for px_ in (64.0 + 14, 320.0 - 14, 320.0 + 14, 64.0 - 14 + N):
    for py_ in (64.0 + 14, 320.0 - 14, 320.0 + 14, 64.0 - 14 + N):
        dx = np.mod(xx - px_ + N / 2, N) - N / 2
        dy = np.mod(yy - py_ + N / 2, N) - N / 2
        r_ = np.hypot(dx, dy)
        detail -= 0.06 * np.clip(1 - np.abs(r_ - 3.4) / 1.1, 0, 1)      # rivet rim
        detail += 0.02 * np.clip(1 - r_ / 2.2, 0, 1)                      # rivet head
detail = np.clip(detail, 0.80, 1.0)


def wrap(coord, at):
    """Signed distance in px to the line `at`, wrapped on the tile."""
    return np.mod(coord - at + N / 2, N) - N / 2


# precast concrete (refs: grey blocks with cobalt trim): 2 m x 1 m formwork panels, tie holes, stronger
# low-frequency mottling and faint vertical run-off; still near-white so the paint factor keeps its value
concrete = 0.93 + sum(a * (tile_noise(c, 31 + c) - 0.5) for a, c in ((0.07, 4), (0.04, 8), (0.02, 16), (0.012, 64)))
streak = tile_noise(64, 91)[0:1, :].repeat(N, 0) * (0.6 + 0.4 * tile_noise(4, 92))
concrete -= 0.035 * np.clip(streak - 0.55, 0, 1) * 4
for off in (64.0, 320.0):                      # vertical joints every 2 m
    concrete -= 0.11 * np.clip(1.4 - np.abs(wrap(xx, off)), 0, 1)
for off in np.arange(0, N, 128.0) + 32.0:      # horizontal joints every 1 m
    concrete -= 0.08 * np.clip(1.2 - np.abs(wrap(yy, off)), 0, 1)
for px_ in np.arange(0, N, 64.0) + 32.0:       # form ties on a 0.5 m grid
    for py_ in np.arange(0, N, 64.0) + 64.0:
        r_ = np.hypot(wrap(xx, px_), wrap(yy, py_))
        concrete -= 0.12 * np.clip(1 - r_ / 3.0, 0, 1)
concrete = np.clip(concrete, 0.72, 1.0)

# ribbed cladding (refs: cyan / navy sheeting): vertical ribs every 25 cm, a sheet lap every 2 m
rib = 0.95 + sum(a * (tile_noise(c, 51 + c) - 0.5) for a, c in ((0.025, 4), (0.012, 16)))
phase = np.mod(xx, 32.0) / 32.0
rib += 0.035 * np.cos(phase * 2 * np.pi)                      # rolled profile: lit crest, dark valley
rib -= 0.07 * np.clip(1.5 - np.abs(np.mod(xx, 32.0) - 16.0), 0, 1)
for off in (128.0, 384.0):
    rib -= 0.09 * np.clip(1.3 - np.abs(wrap(yy, off)), 0, 1)  # horizontal sheet laps
rib = np.clip(rib, 0.78, 1.0)


def lin_mean(a):
    return round(float(np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4).mean()), 4)


OUT.mkdir(parents=True, exist_ok=True)
write_png(OUT / "panel_detail.png", np.repeat(np.round(detail * 255)[..., None], 3, 2))
write_png(OUT / "concrete_detail.png", np.repeat(np.round(concrete * 255)[..., None], 3, 2))
write_png(OUT / "ribbed_detail.png", np.repeat(np.round(rib * 255)[..., None], 3, 2))
write_png(OUT / "decal_atlas.png", atlas)
lin = np.where(detail <= 0.04045, detail / 12.92, ((detail + 0.055) / 1.055) ** 2.4)
meta = {
    "size": [AW, AH],
    "uvOrigin": "top-left (glTF); Blender UV v = 1 - y / height",
    "alphaCutoff": 0.5,
    "glyph": {"pxPerUnit": GS, "capUnits": 6, "strokeUnits": GSTROKE, "advanceUnits": ADVANCE,
              "widthUnits": 4, "cell": [GW, GH], "originPx": [G_OX, G_BASE], "chars": CHARS,
              "sets": glyph_sets},
    "cells": CELLS,
    "detail": {"size": N, "metresPerTile": 4.0, "mean": round(float(detail.mean()), 4),
               "min": round(float(detail.min()), 4), "linearMean": round(float(lin.mean()), 4)},
    "details": {name: {"file": f"{name}_detail.png", "min": round(float(a.min()), 4), "linearMean": lin_mean(a)}
                for name, a in (("panel", detail), ("concrete", concrete), ("ribbed", rib))},
}
(OUT / "decal_atlas.json").write_text(json.dumps(meta, indent=1) + "\n", encoding="utf-8")
print("detail mean", meta["detail"], "| atlas cells", len(CELLS), "glyphs", len(CHARS) * 2)
