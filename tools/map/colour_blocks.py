"""Facade colour blocking for the Lockdown play area (refs/exterior), used by stylize_play.py inside Blender.

Every scanned exterior facade gets a colour plan from its zone's families: a base paint (facades of one
building alternate between the family's bases, so each side reads differently) and one or two accent
fields (plinth, cap, belt, end block, thirds). The plan is made before the facade dressing, so decal ink
and numeral plates can contrast with the paint behind them, and applied at the very end:

  * the wall faces of the facade plane are bisected along the field edges and re-pointed at shared
    RCP_ paints (recipe.py), so the colours are real geometry, not overlays (no depth fighting);
  * physics never moves: objects the legacy runtime carried keep its colliders
    ("lockdown_physics" = "legacy"), every other cut object keeps its uncut mesh as a hidden physics
    source ("lockdown_physics_source"), exactly as fold.py does for trimmed ground.
"""
import hashlib
import json
import math
from collections import defaultdict

import bmesh
import bpy
import numpy as np

from common import LEGACY_DIR, OFFSET_X, OFFSET_Y, REPO, load_boundary, point_in_polygon, world_matrix
from meshdata import candidates, extract
import palette
import recipe as RCP

# families: (bases, accents). Bases alternate around a building; accents fill the fields.
FAMILIES = {
    "bone": (("bone", "white"), ("fluoro", "black", "orange")),          # bone cladding, fluoro insets
    "precast": (("concrete", "charcoal"), ("cobalt", "bone", "acid")),   # grey blocks, cobalt trim
    "cyan": (("cyan", "charcoal"), ("ice", "magenta", "acid")),          # cyan sheeting, magenta strip
    "navy": (("navy", "cobalt"), ("white", "orange", "ice")),            # navy crane arms
    "module": (("black", "charcoal"), ("orange", "bone", "yellow")),     # matte black modules
    "acid": (("acid", "white"), ("black", "cobalt")),
    "signal": (("red", "bone"), ("black", "white", "concrete")),         # red-orange carts
    "frost": (("ice", "light"), ("teal", "charcoal", "magenta")),
    "teal": (("teal", "concrete"), ("bone", "black", "yellow")),
    "dusk": (("charcoal", "magenta"), ("white", "cyan")),
    "hazard": (("yellow", "black"), ("black", "white")),
    "orange": (("orange", "black"), ("bone", "black", "ice")),
}
# each zone leans on a few families, so districts stay recognisable while buildings differ
ZONE_FAMILIES = {
    "N1": ("bone", "module", "acid", "orange"), "N2": ("module", "precast", "hazard"),
    "C1": ("signal", "precast", "hazard", "bone"), "E1": ("navy", "frost", "orange", "bone"),
    "E2": ("cyan", "dusk", "teal", "signal"), "E3": ("precast", "hazard", "module"),
    "S1": ("acid", "bone", "signal", "navy"), "S2": ("frost", "bone", "teal"),
    "W1": ("precast", "teal", "module"), "W2": ("precast", "cyan", "orange"), "W3": ("frost", "module", "teal"),
    "E4": ("frost", "precast"),
}
PATTERNS = (("solid", 0.08), ("plinth", 0.14), ("cap", 0.08), ("plinth_cap", 0.16), ("block", 0.12),
            ("block_plinth", 0.16), ("belt_plinth", 0.12), ("thirds", 0.08), ("block_cap", 0.06))
SKIP_OBJ_WORDS = ("玻璃", "幕墙", "栏杆", "扶手", "护栏", "栏板", "竖梃", "格栅", "百叶", "窗框", "窗格", "门框", "灯",
                  "贴花", "编号", "标识", "Glass", "地面找平", "校园用地", "布尔", "辅助", "物理源", "Leaf", "Bark")
SKIP_MAT_WORDS = ("灯", "发光", "屏", "标签", "labels", "斜纹", "棋盘", "hazard", "checker")
KEEP_RECIPE = {RCP.PAINTS["steel"][0], RCP.PAINTS["brushed"][0], RCP.CABLE[0], RCP.DECAL_MAT}
STYLE_COLLS = ("90_MARATHON_风格化", "UG_STADIUM", "25_V10_地下体育场", "92_HERO_地标")
ZONES = {z["code"]: z["poly"] for z in json.loads((REPO / "docs/artbook/regions.json").read_text(encoding="utf-8"))["zones"]}
COS15 = math.cos(math.radians(15))


def h01(*key):
    return int(hashlib.md5(repr(key).encode()).hexdigest()[:8], 16) / 0xFFFFFFFF


def zone_of(x, z):
    return next((k for k, p in ZONES.items() if point_in_polygon(x, z, p)), None)


def paintable(m):
    if m is None:
        return True
    n = m.name
    if m.get("lockdown_recipe"):
        return m.get("lockdown_recipe") == "paint" and n not in KEEP_RECIPE
    if any(w in n for w in RCP.KEEP_WORDS + SKIP_MAT_WORDS):
        return False
    p = palette.material_params(m)
    if p["emissive_strength"] > 0 or p["color"][3] < 0.999 or p["metallic"] >= 0.5:
        return False
    if p["image"] is not None and (p["image"].name.startswith("MX_") or m.get("lockdown_tint") is None):
        return False
    return True


# ------------------------------------------------------------------ mesh arrays in game space
def _excluded_names():
    out = set()
    for cn in STYLE_COLLS:
        c = bpy.data.collections.get(cn)
        if c:
            out |= {o.name for o in c.all_objects}
    return out


def _arrays(o):
    me = o.data
    nv, npoly = len(me.vertices), len(me.polygons)
    if nv == 0 or npoly == 0:
        return None
    M = np.array(world_matrix(o))
    co = np.empty(nv * 3)
    me.vertices.foreach_get("co", co)
    w = co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]
    g = np.stack([w[:, 0] - OFFSET_X, w[:, 2], -(w[:, 1] + OFFSET_Y)], 1)
    if g[:, 1].max() - g[:, 1].min() < 2.5:
        return None
    ls = np.empty(npoly, np.int64)
    lt = np.empty(npoly, np.int64)
    me.polygons.foreach_get("loop_start", ls)
    me.polygons.foreach_get("loop_total", lt)
    lv = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get("vertex_index", lv)
    mi = np.empty(npoly, np.int64)
    me.polygons.foreach_get("material_index", mi)
    nl = np.empty(npoly * 3)
    me.polygons.foreach_get("normal", nl)
    inv_t = np.linalg.inv(M[:3, :3]).T
    nw = nl.reshape(-1, 3) @ inv_t.T
    nw /= np.linalg.norm(nw, axis=1, keepdims=True) + 1e-12
    ng = np.stack([nw[:, 0], nw[:, 2], -nw[:, 1]], 1)
    owner = np.repeat(np.arange(npoly), lt)
    cent = np.zeros((npoly, 3))
    np.add.at(cent, owner, g[lv])
    cent /= lt[:, None]
    area = np.empty(npoly)
    me.polygons.foreach_get("area", area)
    area *= abs(np.linalg.det(M[:3, :3])) ** (2 / 3)
    ok_slot = np.array([paintable(s.material) for s in o.material_slots] or [True])
    good = ok_slot[np.clip(mi, 0, len(ok_slot) - 1)] & (np.abs(ng[:, 1]) < 0.25) & (area > 0.05)
    return {"g": g, "lv": lv, "owner": owner, "ls": ls, "lt": lt, "ng": ng, "cent": cent, "area": area,
            "good": good, "lo": g.min(0), "hi": g.max(0)}


def _objects():
    skip = _excluded_names()
    out = {}
    for o in candidates(bpy.context.scene):
        if o.type != "MESH" or o.name in skip or o.name.startswith(("MX_", "RCP_")):
            continue
        if any(w in o.name for w in SKIP_OBJ_WORDS) or o.get("lockdown_render") == "none" \
                or o.get("lockdown_physics") == "none":
            continue
        a = _arrays(o)
        if a is not None and a["good"].any():
            out[o.name] = a
    return out


def _select(a, f):
    """Wall faces of mesh arrays `a` on facade f's plane -> (poly indices, vertex t, vertex y)."""
    n2, u2, o2 = f["n"], f["u"], f["o"]
    off = float(o2 @ n2)
    c = a["cent"]
    ng = a["ng"]
    nh = ng[:, [0, 2]]
    nh = nh / (np.linalg.norm(nh, axis=1, keepdims=True) + 1e-12)
    cand = a["good"] & (np.abs(nh @ n2) > COS15) & (np.abs(c[:, [0, 2]] @ n2 - off) < 0.45) \
        & (c[:, 1] > f["ground"] - 2.0) & (c[:, 1] < f["top"] + 2.0)
    idx = np.flatnonzero(cand)
    if not len(idx):
        return idx, None, None
    vt = (a["g"][:, [0, 2]] - o2) @ u2
    loops_t = vt[a["lv"]]
    tmin = np.full(len(a["ls"]), 1e9)
    tmax = np.full(len(a["ls"]), -1e9)
    np.minimum.at(tmin, a["owner"], loops_t)
    np.maximum.at(tmax, a["owner"], loops_t)
    idx = idx[(tmin[idx] < f["t1"] + 0.5) & (tmax[idx] > f["t0"] - 0.5)]
    return idx, vt, a["g"][:, 1]


def _bbox_hit(a, f):
    p0 = f["o"] + f["u"] * (f["t0"] - 2) - f["n"] * 0.6
    p1 = f["o"] + f["u"] * (f["t1"] + 2) + f["n"] * 0.6
    p2 = f["o"] + f["u"] * (f["t0"] - 2) + f["n"] * 0.6
    p3 = f["o"] + f["u"] * (f["t1"] + 2) - f["n"] * 0.6
    xs, zs = (p0[0], p1[0], p2[0], p3[0]), (p0[1], p1[1], p2[1], p3[1])
    return not (a["hi"][0] < min(xs) or a["lo"][0] > max(xs) or a["hi"][2] < min(zs) or a["lo"][2] > max(zs)
                or a["hi"][1] < f["ground"] - 2 or a["lo"][1] > f["top"] + 2)


def _extra_facades(objs, claimed, play_poly):
    """Wall planes the ray scan never reached (covered, angled, short runs): unclaimed paintable faces of
    one object grouped by orientation (5°) and plane (1 m), as paint-only facades (no dressing)."""
    out = []
    for name, a in objs.items():
        idx = np.array([i for i in np.flatnonzero(a["good"]).tolist() if i not in claimed[name]], np.int64)
        if not len(idx):
            continue
        c = a["cent"][idx]
        keep = (c[:, 1] > -1.0) & np.array([point_in_polygon(float(x), float(z), play_poly) for x, z in c[:, [0, 2]]])
        idx = idx[keep]
        if not len(idx):
            continue
        nh = a["ng"][idx][:, [0, 2]]
        nh = nh / (np.linalg.norm(nh, axis=1, keepdims=True) + 1e-12)
        ang = np.degrees(np.arctan2(nh[:, 1], nh[:, 0])) % 360
        groups = defaultdict(list)
        for k, i in enumerate(idx.tolist()):
            ab = int(round(ang[k] / 5.0)) % 72
            n2 = np.array([math.cos(math.radians(ab * 5)), math.sin(math.radians(ab * 5))])
            groups[(ab, int(round(float(a["cent"][i][[0, 2]] @ n2))))].append(i)
        for (ab, _), ids in groups.items():
            ids = np.array(ids)
            if a["area"][ids].sum() < 25.0:
                continue
            n2 = nh[np.searchsorted(idx, ids)].mean(0)
            n2 /= np.linalg.norm(n2)
            u2 = np.array([-n2[1], n2[0]])
            off = float(np.median(a["cent"][ids][:, [0, 2]] @ n2))
            loops = np.concatenate([a["lv"][a["ls"][i]:a["ls"][i] + a["lt"][i]] for i in ids])
            g = a["g"][loops]
            t = (g[:, [0, 2]] - n2 * off) @ u2
            if g[:, 1].max() - g[:, 1].min() < 4.0 or t.max() - t.min() < 4.0:
                continue
            out.append({"n": n2, "u": u2, "o": n2 * off, "t0": float(t.min()), "t1": float(t.max()),
                        "ground": float(g[:, 1].min()), "top": float(g[:, 1].max()),
                        "angle": round(math.degrees(math.atan2(n2[1], n2[0])) % 360, 1), "extra": name})
    return out


def _gather(facades, objs, claimed=None):
    """facade index -> {object name: poly indices}, first facade claims a face; plus (t, y) extents."""
    claimed = defaultdict(set) if claimed is None else claimed
    sel, ext = {}, {}
    for fi, f in enumerate(facades):
        lo_t = lo_y = 1e9
        hi_t = hi_y = -1e9
        per, area = {}, defaultdict(float)
        for name, a in objs.items():
            if not _bbox_hit(a, f):
                continue
            idx, vt, vy = _select(a, f)
            idx = np.array([i for i in idx.tolist() if i not in claimed[name]], np.int64)
            if not len(idx):
                continue
            per[name] = idx
            claimed[name].update(idx.tolist())
            area[name] += float(a["area"][idx].sum())
            loops = np.concatenate([a["lv"][a["ls"][i]:a["ls"][i] + a["lt"][i]] for i in idx])
            lo_t, hi_t = min(lo_t, float(vt[loops].min())), max(hi_t, float(vt[loops].max()))
            lo_y, hi_y = min(lo_y, float(vy[loops].min())), max(hi_y, float(vy[loops].max()))
        if per and sum(area.values()) >= 15.0:
            sel[fi] = per
            ext[fi] = (lo_t, hi_t, lo_y, hi_y, max(area, key=area.get))
    return sel, ext


# ------------------------------------------------------------------ plan
class Plan:
    def __init__(self):
        self.facades = {}

    def colour_at(self, fi, t, y):
        p = self.facades.get(fi)
        if p is None:
            return None
        for t0, t1, y0, y1, key in p["rects"]:
            if t0 - 1e-3 <= t <= t1 + 1e-3 and y0 - 1e-3 <= y <= y1 + 1e-3:
                return key
        return p["base"]


def _building(name):
    import re
    m = re.search(r"B\d{2}", name)
    return m.group(0) if m else name


def _rects(pattern, ext, ground, key, a1, a2):
    t0, t1, y0, y1 = ext
    H, L = y1 - y0, t1 - t0
    pt = min(ground + 3.0, y0 + 0.45 * H)                  # plinth: up to the ground-floor light strip
    plinth_ok = pt - y0 >= 1.5 and y1 - pt >= 2.5
    hc = float(np.clip(0.2 * H, 1.6, 4.0))
    cap_ok = H - hc >= 3.0
    w = float(np.clip(L * (0.3 + 0.15 * h01(key, "bw")), 3.0, 16.0))
    left = h01(key, "side") < 0.5
    block_ok = L >= 9.0
    b0, b1 = (t0, t0 + w) if left else (t1 - w, t1)
    rest = (b1, t1) if left else (t0, b0)
    yb = y0 + 0.55 * H
    hb = float(np.clip(0.12 * H, 1.2, 2.4))
    out = []
    if pattern == "plinth" and plinth_ok:
        out = [(t0, t1, y0, pt, a1)]
    elif pattern == "cap" and cap_ok:
        out = [(t0, t1, y1 - hc, y1, a1)]
    elif pattern == "plinth_cap" and plinth_ok and cap_ok and y1 - hc > pt + 1.0:
        out = [(t0, t1, y0, pt, a1), (t0, t1, y1 - hc, y1, a2)]
    elif pattern == "block" and block_ok:
        out = [(b0, b1, y0, y1, a1)]
    elif pattern == "block_plinth" and block_ok and plinth_ok:
        out = [(b0, b1, y0, y1, a1), (rest[0], rest[1], y0, pt, a2)]
    elif pattern == "belt_plinth" and plinth_ok and yb > pt + 1.0 and yb + hb < y1 - 1.0:
        out = [(t0, t1, yb, yb + hb, a1), (t0, t1, y0, pt, a2)]
    elif pattern == "thirds" and L >= 18.0:
        c1, c2 = t0 + L / 3, t0 + 2 * L / 3
        out = [(c1, c2, y0, y1, a1), (c2, t1, y0, y1, a2)]
    elif pattern == "block_cap" and block_ok and cap_ok:
        out = [(b0, b1, y0, y1, a1), (rest[0], rest[1], y1 - hc, y1, a2)]
    elif pattern != "solid":
        return _rects("plinth" if plinth_ok else "block" if block_ok else "solid", ext, ground, key, a1, a2)
    return out


def plan(facades, theta, log):
    """Colour plan per facade (before the dressing pass, which reads it for ink and plate colours)."""
    RCP.materials()
    objs = _objects()
    claimed = defaultdict(set)
    sel, ext = _gather(facades, objs, claimed)
    extra = _extra_facades(objs, claimed, load_boundary())
    sel2, ext2 = _gather(extra, objs, claimed)
    P = Plan()
    P.all = list(facades) + extra
    ext.update({len(facades) + k: v for k, v in ext2.items()})
    facades = P.all
    weights = np.array([w for _, w in PATTERNS])
    cum = np.cumsum(weights / weights.sum())
    tdeg = math.degrees(theta)
    for fi, (lo_t, hi_t, lo_y, hi_y, main) in ext.items():
        f = facades[fi]
        mid = f["o"] + f["u"] * (lo_t + hi_t) / 2
        zone = zone_of(float(mid[0]), float(mid[1])) or "C1"
        bkey = _building(main)
        fams = ZONE_FAMILIES.get(zone, ("precast",))
        d = int(round(((f["angle"] - tdeg) % 360) / 90.0)) % 4
        # a building shows two families: its primary on one pair of opposite sides, a second on the other
        i0 = int(h01(bkey, "fam") * len(fams))
        step = 1 + int(h01(bkey, "fam2") * (len(fams) - 1)) if len(fams) > 1 else 0
        fam = fams[(i0 + (d % 2) * step) % len(fams)]
        bases, accents = FAMILIES[fam]
        base = bases[(d + int(h01(bkey, "b") * 7)) % len(bases)]
        key = (bkey, d, round(float(f["o"] @ f["n"]), 0), round(lo_t, 0))
        acc = [a for a in accents if a != base]
        a1 = acc[int(h01(key, "a1") * len(acc))]
        rest = [a for a in accents + tuple(bases) if a not in (base, a1)]
        a2 = rest[int(h01(key, "a2") * len(rest))] if rest else a1
        pattern = PATTERNS[int(np.searchsorted(cum, h01(key, "pat")))][0]
        rects = _rects(pattern, (lo_t, hi_t, lo_y, hi_y), f["ground"], key, a1, a2)
        P.facades[fi] = {"base": base, "rects": rects, "ext": (lo_t, hi_t, lo_y, hi_y), "family": fam,
                         "pattern": pattern if rects or pattern == "solid" else "solid", "zone": zone,
                         "building": bkey}
    fam_count = defaultdict(int)
    for p in P.facades.values():
        fam_count[p["family"]] += 1
    log(f"colour plan: {len(P.facades)} facades ({len(ext2)} unscanned wall planes) over {len(objs)} wall objects, "
        f"families {dict(fam_count)}")
    return P


# ------------------------------------------------------------------ apply
def _to_local(Minv, M3t, p_game, n_game):
    from mathutils import Vector
    pw = Vector((p_game[0] + OFFSET_X, -p_game[2] - OFFSET_Y, p_game[1]))
    nw = Vector((n_game[0], -n_game[2], n_game[1]))
    return Minv @ pw, (M3t @ nw).normalized()


def _proxy(o):
    """Keep the uncut mesh (without RCP_ render modifiers) as the hidden physics source of `o`."""
    p = o.copy()
    p.name = f"{o.name}·物理源"
    for m in list(p.modifiers):
        if m.name.startswith("RCP_"):
            p.modifiers.remove(m)
    p.hide_render = True
    for c in o.users_collection:
        c.objects.link(p)
    o.data = o.data.copy()
    o["lockdown_physics_source"] = p.name
    return p.name


def _slot(o, mat):
    for i, s in enumerate(o.material_slots):
        if s.material == mat:
            return i
    o.data.materials.append(mat)
    return len(o.material_slots) - 1


def apply(facades, P, log):
    mats = RCP.materials()
    objs = _objects()
    facades = P.all                      # scanned facades, then the unscanned wall planes
    sel, _ = _gather(facades, objs)
    FP = json.loads((LEGACY_DIR / "fingerprints.json").read_text(encoding="utf-8"))
    dg = bpy.context.evaluated_depsgraph_get()
    per_obj = defaultdict(list)
    for fi, per in sel.items():
        if fi in P.facades:
            for name, idx in per.items():
                per_obj[name].append((fi, idx))
    rep = {"facades": len(P.facades), "objects": 0, "legacyPinned": 0, "physicsProxies": 0, "facesBefore": 0,
           "facesAfter": 0, "paint": defaultdict(float), "patterns": defaultdict(int), "families": defaultdict(int)}
    for p in P.facades.values():
        rep["patterns"][p["pattern"]] += 1
        rep["families"][p["family"]] += 1
    for name, items in per_obj.items():
        o = bpy.data.objects[name]
        if o.get("lockdown_physics") != "legacy" and not o.get("lockdown_physics_source"):
            d = extract(o, dg, want_uv=False)
            if d is not None and name in FP and FP[name]["fingerprint"] == d["fingerprint"]:
                o["lockdown_physics"] = "legacy"
                rep["legacyPinned"] += 1
            else:
                _proxy(o)
                rep["physicsProxies"] += 1
        if o.data.users > 1:
            o.data = o.data.copy()
        me = o.data
        M = world_matrix(o)
        Minv = M.inverted()
        M3t = M.to_3x3().transposed()
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.faces.ensure_lookup_table()
        lay = bm.faces.layers.int.new("rcp_fc")
        for fi, idx in items:
            for i in idx.tolist():
                if i < len(bm.faces):
                    bm.faces[i][lay] = fi + 1
        rep["facesBefore"] += sum(len(idx) for _, idx in items)
        for fi, idx in items:
            p, f = P.facades[fi], facades[fi]
            t0, t1, y0, y1 = p["ext"]
            cuts = set()
            for rt0, rt1, ry0, ry1, _ in p["rects"]:
                for v in (ry0, ry1):
                    if y0 + 0.05 < v < y1 - 0.05:
                        cuts.add(("y", round(v, 4)))
                for v in (rt0, rt1):
                    if t0 + 0.05 < v < t1 - 0.05:
                        cuts.add(("t", round(v, 4)))
            for kind, v in sorted(cuts):
                faces = [fa for fa in bm.faces if fa[lay] == fi + 1]
                if not faces:
                    break
                if kind == "y":
                    pg, ngm = np.array([f["o"][0], v, f["o"][1]]), (0.0, 1.0, 0.0)
                else:
                    q = f["o"] + f["u"] * v
                    pg, ngm = np.array([q[0], 0.0, q[1]]), (f["u"][0], 0.0, f["u"][1])
                co, no = _to_local(Minv, M3t, pg, ngm)
                edges = {e for fa in faces for e in fa.edges}
                verts = {vv for fa in faces for vv in fa.verts}
                bmesh.ops.bisect_plane(bm, geom=faces + list(edges) + list(verts), dist=1e-4,
                                       plane_co=co, plane_no=no)
            slots = {}
            for fa in bm.faces:
                if fa[lay] != fi + 1:
                    continue
                c = M @ fa.calc_center_median()
                g = np.array([c.x - OFFSET_X, c.z, -(c.y + OFFSET_Y)])
                t = float((g[[0, 2]] - f["o"]) @ f["u"])
                key = P.colour_at(fi, t, float(g[1]))
                if key not in slots:
                    slots[key] = _slot(o, mats[key])
                fa.material_index = slots[key]
                rep["paint"][key] += fa.calc_area()
                rep["facesAfter"] += 1
        bm.faces.layers.int.remove(lay)
        bm.to_mesh(me)
        bm.free()
        me.update()
        if not o.get("lockdown_recipe"):
            o["lockdown_recipe"] = "colour"
        rep["objects"] += 1
    rep["paint"] = {k: round(v) for k, v in sorted(rep["paint"].items(), key=lambda kv: -kv[1])}
    rep["patterns"] = dict(rep["patterns"])
    rep["families"] = dict(rep["families"])
    rep["plan"] = [{"facade": f"MX_F{fi:03d}" if "extra" not in facades[fi] else f"wall:{facades[fi]['extra']}",
                    "zone": p["zone"], "building": p["building"], "family": p["family"],
                    "pattern": p["pattern"], "base": p["base"], "accents": sorted({r[4] for r in p["rects"]})}
                   for fi, p in sorted(P.facades.items())]
    log("colour blocks:", {k: v for k, v in rep.items() if k != "plan"})
    return rep
