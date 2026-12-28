"""Step 3 — runtime export: styled blend -> campus.full.glb + public/campus/{map.json,...}.

    Blender -b ../lockdown-source/lockdown-marathon.blend --python tools/map/export_runtime.py

Delta export on top of the legacy runtime build (legacy-runtime/, baked by the original
campus-rain-preview exporter with hand corrections for P04/V41 stairs, the R05 ladders and
rail proxies):
  * objects whose fingerprint matches fingerprint_legacy.py keep their legacy triangles,
    colliders, support/ceiling triangles and shelters;
  * deleted or edited legacy objects are cut out of every legacy layer;
  * every other object is exported fresh. Inside the play polygon (and the underground
    stadium) it also gets support/ceiling triangles and collider boxes; outside it is
    decoration only, simplified and drawn with a small shared palette.
Material colours come from the blend for every material name, so palette changes made in
Blender also restyle legacy triangles that share the material.
The model goes to common.MODEL_SOURCE (campus.full.glb, beside the blends). Run
scripts/export-ballistics.py afterwards (it re-bakes bullet geometry from that model) and
scripts/diet-map.mjs (it writes the campus.glb the game loads).
"""
import bmesh
import bpy
import hashlib
import json
import math
import os
import sys
import time
from collections import defaultdict

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(__file__))
from common import (LEGACY_DIR, MAIN_RUNTIME_DIR, MODEL_SOURCE, REPO, RUNTIME_DIR, load_boundary,  # noqa: E402
                    point_in_polygon, to_game)  # noqa: E402
from glb import GLB, GLBWriter, vertex_keys  # noqa: E402
from meshdata import candidates, extract, instance_matrix_game, local_mesh_game, matrix_to_trs  # noqa: E402
from physics_gen import colliders_for, prune_colliders, support_and_ceiling  # noqa: E402
import palette  # noqa: E402
import w1_paths as W1  # noqa: E402
import west_works as WW  # noqa: E402
import link_works as LW  # noqa: E402
import ctrl_works as CW  # noqa: E402
import yard_works as YW  # noqa: E402
import e2_paths as E2  # noqa: E402
import buried as BURIED  # noqa: E402

T0 = time.time()
REVISION_ID = "lockdown-full-campus-marathon-v2"
# LOCKDOWN_REGION="x0,z0,x1,z1" (game metres): a quick look at one place. Only what reaches into the
# rectangle is read and written, buried ground stays in, and the blend need not be folded. It goes to a
# scratch folder (LOCKDOWN_RUNTIME_DIR), never to public/campus; scripts/map-chain.mjs --region drives it.
REGION = [float(v) for v in os.environ["LOCKDOWN_REGION"].split(",")] if os.environ.get("LOCKDOWN_REGION") else None
if REGION:
    assert RUNTIME_DIR != MAIN_RUNTIME_DIR, "a region export needs LOCKDOWN_RUNTIME_DIR: it is not a whole map"
    REVISION_ID += "-region"
# The game ships only the fold.py output (Inception fold of the W/N decor); an unfolded blend never
# reaches public/campus, so stray runs of the earlier pipeline cannot replace the map.
FOLDED = bool(bpy.context.scene.get("lockdown_fold"))
if FOLDED:
    REVISION_ID += "-fold"
    FOLD_HINGE = json.loads(bpy.context.scene["lockdown_fold"])["hinge"]
elif not REGION:
    assert RUNTIME_DIR != MAIN_RUNTIME_DIR, "public/campus takes only the folded blend (run fold.py, then export lockdown-fold.blend)"
# fold.py folds or trims everything that crosses a hinge, and no flat object reaches more than ~6 m
# behind a wall, so any legacy triangle reaching further is stale ground the key match missed
FOLD_STALE = 7.0
POLY = load_boundary()
STADIUM_ROOTS = ("25_V10_地下体育场", "UG_STADIUM")
PLAY_CELL, DECOR_CELL = 32.0, 96.0
# Draw calls, not triangles, set the frame time on a desktop GPU: the 32 m cells are only the first
# sort. Play batches are then joined per material into MERGE_CELL squares, and a material with fewer
# than SMALL_TRIS triangles on its level into SMALL_CELL squares (most materials are that small).
MERGE_CELL, SMALL_CELL, SMALL_TRIS = 64.0, 128.0, 20000
DECOR_SKIP_WORDS = ("座椅", "扶手", "栏杆", "护栏", "栏板", "窗框", "窗格", "格栅", "百叶", "分缝", "场线", "边线",
                    "端线", "中线", "发球", "标线", "编号", "螺栓", "灯罩", "灯杆", "排水", "检修", "铭牌", "标识",
                    "_座", "支座", "浮标", "警示线", "立柱", "柱脚", "竖梃", "支架", "横槽", "窗带", "rope", "踏步")
DECOR_TREE_RATIO = 0.3  # decor-only tree meshes are decimated; play-area trees keep full detail
LEAF_WORDS = ("Leaf", "Leaves", "Needles", "Branch")
TREE_WORDS = ("Leaf", "Leaves", "Needles", "Bark", "Branch")
WET_WORDS = ("地坪", "地面", "道路", "步道", "铺装", "铺地", "广场", "草", "跑道", "沥青", "路", "绿地", "庭园",
             "用地", "Ground", "ground", "path", "地块", "林地", "绿带", "场区", "硬地", "球场")
ROOF_WORDS = ("屋顶", "屋面", "顶板", "雨棚", "瓦顶", "膜棚", "Roof", "roof", "穹顶")
GLASS_WORDS = ("玻璃", "Glass", "glass", "GLASS")


def log(*a):
    print(f"[export {time.time() - T0:6.1f}s]", *a, flush=True)


def in_region(lo, hi, pad=0.0):
    """Do these bounds (3 values each, or arrays [n,3]) reach into the region? Always, without one."""
    if REGION is None:
        return np.ones(np.shape(lo)[:-1], bool)
    lo, hi = np.asarray(lo), np.asarray(hi)
    return (lo[..., 0] <= REGION[2] + pad) & (hi[..., 0] >= REGION[0] - pad) \
        & (lo[..., 2] <= REGION[3] + pad) & (hi[..., 2] >= REGION[1] - pad)


def dist_to_poly(x, z):
    best = math.inf
    for i in range(len(POLY)):
        (x1, z1), (x2, z2) = POLY[i], POLY[(i + 1) % len(POLY)]
        dx, dz = x2 - x1, z2 - z1
        t = max(0.0, min(1.0, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz or 1)))
        best = min(best, math.hypot(x - (x1 + t * dx), z - (z1 + t * dz)))
    return best


def in_play(x, z, margin=0.0):
    return point_in_polygon(x, z, POLY) or (margin > 0 and dist_to_poly(x, z) <= margin)


def collection_tree(name):
    root = bpy.data.collections.get(name)
    out = set()
    stack = [root] if root else []
    while stack:
        c = stack.pop()
        out.add(c.name)
        stack.extend(c.children)
    return out


STADIUM_COLLS = set().union(*[collection_tree(n) for n in STADIUM_ROOTS])


def is_tree(o):
    if o.type != "MESH" or o.data is None or o.data.users < 2:
        return False
    names = [s.material.name for s in o.material_slots if s.material]
    return any(w in n for n in names for w in TREE_WORDS)


def category(obj_name, mat_name):
    m = mat_name or ""
    if any(w in m for w in LEAF_WORDS):
        return "LEAF"
    if any(w in m for w in GLASS_WORDS) or any(w in obj_name for w in GLASS_WORDS):
        return "GLASS"
    if any(w in obj_name for w in ROOF_WORDS):
        return "ROOF"
    if any(w in obj_name for w in WET_WORDS) or any(w in m for w in ("沥青", "path", "base", "步道", "铺地")):
        return "WET"
    return "DRY"


# ---------------------------------------------------------------- legacy inputs
legacy = GLB(str(LEGACY_DIR / "campus.glb"))
LEGACY_GLB_SHA = hashlib.sha256((LEGACY_DIR / "campus.glb").read_bytes()).hexdigest()
legacy_map = json.loads((LEGACY_DIR / "map.json").read_text(encoding="utf-8"))
legacy_sources = json.loads((LEGACY_DIR / "floor-sources.json").read_text(encoding="utf-8"))
FP = json.loads((LEGACY_DIR / "fingerprints.json").read_text(encoding="utf-8"))
_npz = np.load(LEGACY_DIR / "fingerprints.npz")
FP_KEYS, FP_OFF = _npz["keys"], _npz["offsets"]


def legacy_keys(name):
    s = FP[name]["slot"]
    return FP_KEYS[FP_OFF[s]:FP_OFF[s + 1]]


# ---------------------------------------------------------------- scan the blend
dg = bpy.context.evaluated_depsgraph_get()
# material recipe (recipe.py): weld + bevel modifiers only change what is drawn; physics, support and
# ceilings come from the same objects with those modifiers switched off, so they do not move
RCP_MODS = [(o, m) for o in candidates(bpy.context.scene) for m in o.modifiers
            if m.name.startswith("RCP_") and m.show_viewport]
phys_plain = {}
if RCP_MODS:
    for _, m in RCP_MODS:
        m.show_viewport = False
    dg.update()
    for o in {o for o, _ in RCP_MODS}:
        phys_plain[o.name] = extract(o, dg, want_uv=False)
    for _, m in RCP_MODS:
        m.show_viewport = True
    dg.update()
log(f"recipe modifiers {len(RCP_MODS)} on {len(phys_plain)} objects; physics reads them unmodified")
kept, fresh, trees = set(), [], defaultdict(list)
# Street-level legacy ground (plazas, courts, roads, lawns) that the legacy runtime never gave floor
# support: feet stood on the base slab 0.15-0.4 m below the visible surface, which plays as a pit.
# Unchanged objects keep their legacy triangles; only their up-facing faces are added as support.
LEGACY_FLOORED = {s[0] for s in legacy_sources}
SUNKEN_ZONES = [z["poly"] for z in json.loads((REPO / "docs/artbook/regions.json").read_text(encoding="utf-8"))["zones"]
                if z["code"] in ("S1", "W2")]   # sunken courts by design
ground_fill = []
for obj in candidates(bpy.context.scene):
    if REGION is not None and obj.type == "MESH":
        _box = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
        _box = np.array([to_game(*c) for c in _box])
        if not in_region(_box.min(0), _box.max(0), 1.0):
            if obj.name in FP:
                kept.add(obj.name)      # neither here nor there: its legacy parts are cut by the region
            continue
    data = extract(obj, dg)
    if data is None:
        continue
    info = FP.get(obj.name)
    hidden_render = obj.get("lockdown_render") == "none"   # recipe.py redrew it as decals; physics stays
    if info and info["fingerprint"] == data["fingerprint"] and not hidden_render:
        kept.add(obj.name)
        lo, hi = data["pos"].min(0), data["pos"].max(0)
        if obj.name not in LEGACY_FLOORED and -3.5 <= lo[1] and hi[1] <= 0.75 and not is_tree(obj):
            ground_fill.append((obj.name, data["pos"], data["tris"]))
        continue
    stadium = any(c.name in STADIUM_COLLS for c in obj.users_collection)
    lo, hi = data["pos"].min(0), data["pos"].max(0)
    # fold.py trims ground at the hinge; play / touches still follow the untrimmed footprint
    x0, z0, x1, z1 = obj.get("lockdown_play_ref", (lo[0], lo[2], hi[0], hi[2]))
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    # ground_level.py: the level sheet banks down a few metres outside the ring; its pieces are play ground
    # (what fold.py stood up is scenery wherever it leans: big cells, no part in the play area's batches)
    play = (stadium or in_play(cx, cz) or obj.name.startswith("GL_")) and not obj.get("lockdown_fold")
    touches = play or any(in_play(x, z) for x, z in ((x0, z0), (x0, z1), (x1, z0), (x1, z1)))
    if is_tree(obj):
        trees[obj.data.name].append(obj)
        continue
    if not play and not touches and not obj.get("lockdown_recipe"):
        size = hi - lo
        if max(size) < 0.6 or any(w in obj.name for w in DECOR_SKIP_WORDS):
            continue
    plain = phys_plain.get(obj.name) or data
    # judged where the legacy map had it: a station crate that ground_level.py set 8 cm lower with its
    # pad is still a crate, not ground
    moved = float(obj.get("lockdown_physics_dy", 0.0))
    if obj.get("lockdown_physics") == "legacy" and obj.name not in LEGACY_FLOORED \
            and -3.5 <= lo[1] - moved and hi[1] - moved <= 0.75:
        ground_fill.append((obj.name, plain["pos"], plain["tris"]))   # hidden-face edit of unsupported ground
    del data["keys"]
    # fold.py: trimmed ground keeps its untrimmed original (hidden) as the physics source
    src = obj.get("lockdown_physics_source")
    phys_data = extract(bpy.data.objects[src], dg, want_uv=False) if src and src in bpy.data.objects \
        else phys_plain.get(obj.name)
    fresh.append({"name": obj.name, "data": data, "phys_data": phys_data, "play": play, "touches": touches,
                  "render": not hidden_render,
                  "stadium": stadium,
                  "cap": obj.get("lockdown_collide_max"),
                  # a region skips fold.py, which is what trims the site slab and keeps its old physics
                  "phys": obj.get("lockdown_physics") or ("legacy" if REGION is not None and obj.name.startswith("校园用地") else None),
                  "phys_dy": float(obj.get("lockdown_physics_dy", 0.0)),
                  "fold": obj.get("lockdown_fold")})
removed = [n for n in FP if n not in kept]
log(f"kept legacy {len(kept)}, removed/edited legacy {len(removed)}, fresh {len(fresh)}, tree meshes {len(trees)}")
# buried.py: what the level ground sheet (ground_level.py, GL_*) hides for good leaves the runtime
_sheet = [f["data"]["pos"][f["data"]["tris"]] for f in fresh if f["name"].startswith("GL_") and f["render"]]
COVER = BURIED.Cover(np.concatenate(_sheet)) if _sheet and not REGION \
    and not os.environ.get("LOCKDOWN_KEEP_BURIED") else None
BURIED_N = {"legacyTriangles": 0, "freshTriangles": 0, "freshObjectsGone": 0, "freshObjectsTrimmed": 0,
            "floorTriangles": 0}
if COVER is not None:
    log(f"ground sheet: {COVER.level_triangles} level triangles, {COVER.level_m2:.0f} m2, open edges "
        f"{COVER.open_edge_m:.0f} m, buried zone {COVER.safe_m2:.0f} m2")
log("low-match removed:", [(n, FP[n]["match"]) for n in removed if FP[n]["match"] < 0.6][:40])

# ---------------------------------------------------------------- legacy filtering
kept_union = np.unique(np.concatenate([legacy_keys(n) for n in kept])) if kept else np.zeros(0, np.int64)
removed_union = np.unique(np.concatenate([legacy_keys(n) for n in removed])) if removed else np.zeros(0, np.int64)
removed_boxes = [(n, np.array(FP[n]["min"]) - 0.03, np.array(FP[n]["max"]) + 0.03, FP[n]["match"]) for n in removed]
removed_names = set(removed)
# massing.py hidden-face pass: these lost only faces nobody can see, so their legacy colliders,
# floor sources, ceilings and shelters stay and no new physics is generated for them
legacy_phys = {f["name"] for f in fresh if f["phys"] == "legacy" and f["name"] in FP}
phys_removed = [n for n in removed if n not in legacy_phys]
phys_removed_names = set(phys_removed)
phys_union = np.unique(np.concatenate([legacy_keys(n) for n in phys_removed])) if phys_removed else np.zeros(0, np.int64)
phys_boxes = [b for b in removed_boxes if b[0] in phys_removed_names]
log(f"hidden-face edits keeping legacy physics: {len(legacy_phys)}")
# ground_level.py moves legacy objects up or down as they are (a machine with its pad, a bench with the
# ground under it). Their legacy colliders, floor sources, ceilings and shelters move by the same amount
# (lockdown_physics_dy), so nothing about how they play changes but the height.
PHYS_DY = {f["name"]: f["phys_dy"] for f in fresh if f["name"] in legacy_phys and abs(f["phys_dy"]) > 1e-6}
log(f"  of which moved with their legacy physics: {len(PHYS_DY)}")


def among(keys, union):
    """np.isin for a sorted, unique `union` (it is asked thousands of times about the same few unions)."""
    if not len(union):
        return np.zeros(len(keys), bool)
    return union[np.minimum(np.searchsorted(union, keys), len(union) - 1)] == keys


def owned_by_removed(tri, union=None, boxes=None):
    """tri [T,3,3] positions -> bool mask of triangles that belong to removed objects."""
    union = removed_union if union is None else union
    boxes = removed_boxes if boxes is None else boxes
    mask = np.zeros(len(tri), bool)
    if not len(tri) or not boxes:
        return mask
    keys = vertex_keys(tri.reshape(-1, 3))
    all_removed = among(keys, union).reshape(-1, 3).all(1)
    all_kept = among(keys, kept_union).reshape(-1, 3).all(1)
    cent = tri.mean(1)
    lo, hi = np.array([b[1] for b in boxes]), np.array([b[2] for b in boxes])
    near = np.flatnonzero(((lo <= cent.max(0)) & (hi >= cent.min(0))).all(1))   # the rest cannot hold any centre
    cand = np.flatnonzero(all_removed & ~all_kept)
    if len(cand):
        c = cent[cand]
        hit = np.zeros(len(cand), bool)
        for i in near:
            hit |= ((c >= lo[i]) & (c <= hi[i])).all(1)
        mask[cand[hit]] = True
    for i in near:
        if boxes[i][3] < 0.6:
            mask |= ((cent >= lo[i]) & (cent <= hi[i])).all(1) & ~all_kept
    return mask


# W1 junction posts / stringers: hand-placed in the legacy runtime only (w1_paths.py)
W1_IDS, W1_BOXES = W1.legacy_drop(legacy_map["colliders"], FP)
log(f"W1 legacy drops: {len(W1_IDS)} collider ids, {len(W1_BOXES)} boxes")
# the rail that crossed the cloud ladder at the B08 stair top: same case (e2_paths.py)
E2_IDS, E2_BOXES = E2.legacy_drop(legacy_map["colliders"], FP)
W1_IDS, W1_BOXES = W1_IDS | E2_IDS, np.concatenate([W1_BOXES, E2_BOXES])
log(f"E2 legacy drops: {len(E2_IDS)} collider ids, {len(E2_BOXES)} boxes")
# posts of the gangway rails that west_works.py rebuilt: same case
WW_IDS, WW_BOXES = WW.legacy_drop(legacy_map["colliders"])
W1_IDS, W1_BOXES = W1_IDS | WW_IDS, np.concatenate([W1_BOXES, WW_BOXES])
log(f"West legacy drops: {len(WW_IDS)} collider ids, {len(WW_BOXES)} boxes")
# small parts of the old B12 link that link_works.py replaced: same case
LW_IDS, LW_BOXES = LW.legacy_drop(legacy_map["colliders"])
W1_IDS, W1_BOXES = W1_IDS | LW_IDS, np.concatenate([W1_BOXES, LW_BOXES])
log(f"Link legacy drops: {len(LW_IDS)} collider ids, {len(LW_BOXES)} boxes")
# faces of the old teaching block that ctrl_works.py replaced: same case
CW_IDS, CW_BOXES = CW.legacy_drop(legacy_map["colliders"])
W1_IDS, W1_BOXES = W1_IDS | CW_IDS, np.concatenate([W1_BOXES, CW_BOXES])
# posts, edges and small parts of the array field and the bunker shafts that yard_works.py and shaft_works.py hid
for _coll in (YW.COLL, YW.SHAFTS):
    _ids, _boxes = YW.legacy_drop(FP, _coll)
    W1_IDS, W1_BOXES = W1_IDS | _ids, np.concatenate([W1_BOXES, _boxes])
    log(f"{_coll} legacy drops: {len(_ids)} collider ids, {len(_boxes)} boxes")

legacy_prims, legacy_instanced = [], []
cut_tris = w1_tris = 0
for ni, node in enumerate(legacy.json["nodes"]):
    if "mesh" not in node:
        continue
    for prim in legacy.json["meshes"][node["mesh"]]["primitives"]:
        attrs = prim["attributes"]
        if "extensions" in node:
            legacy_instanced.append((node, prim))
            continue
        pos = legacy.accessor(attrs["POSITION"]).astype(np.float64)
        nrm = legacy.accessor(attrs["NORMAL"])
        uv = legacy.accessor(attrs["TEXCOORD_0"]) if "TEXCOORD_0" in attrs else None
        idx = legacy.accessor(prim["indices"]).reshape(-1, 3).astype(np.int64)
        drop = owned_by_removed(pos[idx])
        if len(W1_BOXES):
            w1 = W1.inside_any(pos[idx], W1_BOXES) & ~drop
            w1_tris += int(w1.sum())
            drop |= w1
        if FOLDED:
            tri = pos[idx]
            drop |= ((tri[:, :, 0].min(1) < FOLD_HINGE["x"] - FOLD_STALE)
                     | (tri[:, :, 2].min(1) < FOLD_HINGE["z"] - FOLD_STALE))
        if REGION:
            tri = pos[idx]
            drop |= ~in_region(tri.min(1), tri.max(1))
        cut_tris += int(drop.sum())
        idx = idx[~drop]
        if not len(idx):
            continue
        used = np.unique(idx)
        remap = np.full(len(pos), -1, np.int64)
        remap[used] = np.arange(len(used))
        legacy_prims.append({"name": node.get("name", f"legacy{ni}"), "material": prim["material"],
                             "pos": pos[used], "nrm": nrm[used], "uv": uv[used] if uv is not None else None,
                             "idx": remap[idx]})
log(f"legacy visual triangles cut: {cut_tris} (W1 posts / stringers {w1_tris})")

colliders = [c for c in legacy_map["colliders"] if c["id"] not in phys_removed_names and c["id"] not in W1_IDS]
# a legacy tree's trunk collides as "<tree>_trunk", which no removed name ever matched: the post stayed
# after its tree had gone (declutter.py removes every tree in the play area). It goes with the tree now.
live_trees = {o.name for objs in trees.values() for o in objs} | set(kept)
n_before = len(colliders)
colliders = [c for c in colliders if not (c["id"].endswith("_trunk") and c["id"][:-len("_trunk")] not in live_trees)]
log(f"trunk colliders dropped with their trees: {n_before - len(colliders)}")
colliders = [{**c, "minY": round(c["minY"] + PHYS_DY[c["id"]], 4), "maxY": round(c["maxY"] + PHYS_DY[c["id"]], 4)}
             if c["id"] in PHYS_DY else c for c in colliders]
if REGION:
    colliders = [c for c in colliders if in_region((c["minX"], 0, c["minZ"]), (c["maxX"], 0, c["maxZ"]))]
floor_parts, sources, start = [], [], 0
floors_legacy = np.array(legacy_map["floorTriangles"], dtype=np.float64).reshape(-1, 9)
for name, s, count, kind in legacy_sources:
    if name in phys_removed_names:
        continue
    if REGION and not in_region(floors_legacy[s:s + count].reshape(-1, 3).min(0), floors_legacy[s:s + count].reshape(-1, 3).max(0)):
        continue
    floor_parts.append(floors_legacy[s:s + count] + (np.tile([0.0, PHYS_DY[name], 0.0], 3) if name in PHYS_DY else 0.0))
    sources.append([name, start, count, kind])
    start += count
def merge_flat(f, angle=math.radians(0.5)):
    """Support triangles [F,9] -> the same surface with coplanar runs merged (dense road meshes
    cost nav-build time per triangle, not per square metre)."""
    bm = bmesh.new()
    verts = [bm.verts.new(v) for v in f.reshape(-1, 3)]
    for i in range(len(f)):
        try:
            bm.faces.new(verts[3 * i:3 * i + 3])
        except ValueError:
            pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    bmesh.ops.dissolve_limit(bm, angle_limit=angle, use_dissolve_boundaries=False, verts=bm.verts, edges=bm.edges)
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method="BEAUTY", ngon_method="BEAUTY")
    out = np.array([[c for v in face.verts for c in v.co] for face in bm.faces], np.float64).reshape(-1, 9)
    bm.free()
    if not len(out):
        return f
    e1, e2 = out[:, 3:6] - out[:, 0:3], out[:, 6:9] - out[:, 0:3]
    n = np.cross(e1, e2)
    flip = n[:, 1] < 0   # keep the up-facing winding the physics expects
    out[flip] = out[flip][:, [0, 1, 2, 6, 7, 8, 3, 4, 5]]
    return out


filled = filled_area = 0.0
for name, pos, tris in ground_fill:
    lo, hi = pos.min(0), pos.max(0)
    if any(point_in_polygon((lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2, zp) for zp in SUNKEN_ZONES):
        continue   # whole objects only, so no new step appears at a zone line
    f, _ = support_and_ceiling(pos, tris, name)
    if not len(f):
        continue
    cx, cz = (f[:, 0] + f[:, 3] + f[:, 6]) / 3, (f[:, 2] + f[:, 5] + f[:, 8]) / 3
    f = f[np.array([in_play(x, z, 1.0) for x, z in zip(cx, cz)], bool)]
    e1, e2 = f[:, 3:6] - f[:, 0:3], f[:, 6:9] - f[:, 0:3]
    area = 0.5 * np.linalg.norm(np.cross(e1, e2), axis=1).sum() if len(f) else 0.0
    if area < 0.5 or (lo[1] < -0.3 and (area < 50.0 or any(w in name for w in ("UG", "H10", "地堡", "体育场")))):
        continue   # below-grade parts only for big walk surfaces that ramp down (roads into W2), not stair-well trims
    if len(f) > 200:
        n0, f = len(f), merge_flat(f)
        log(f"  {name}: support {n0} -> {len(f)} triangles")
    floor_parts.append(f)
    sources.append([name, start, len(f), "ground"])
    start += len(f)
    filled += 1
    filled_area += area
log(f"legacy ground given support: {int(filled)} objects, {filled_area:.0f} m2")
ceil_legacy = np.array(legacy_map["ceilingTriangles"], dtype=np.float64).reshape(-1, 9)
ceil_keep = ~owned_by_removed(ceil_legacy.reshape(-1, 3, 3), phys_union, phys_boxes) if len(ceil_legacy) else np.zeros(0, bool)
for dy in sorted(set(PHYS_DY.values())):   # ceilings carry no names: they follow by vertex ownership
    names = [n for n, v in PHYS_DY.items() if v == dy]
    mine = owned_by_removed(ceil_legacy.reshape(-1, 3, 3), np.unique(np.concatenate([legacy_keys(n) for n in names])),
                            [b for b in removed_boxes if b[0] in set(names)]) & ceil_keep
    ceil_legacy[mine] += np.tile([0.0, dy, 0.0], 3)
ceiling_parts = [ceil_legacy[ceil_keep]]
shelters = [s for s in legacy_map["shelters"] if s["id"] not in phys_removed_names and s["id"] not in CW_IDS]
shelters = [{**s, "min": [s["min"][0], round(s["min"][1] + PHYS_DY[s["id"]], 3), s["min"][2]],
             "max": [s["max"][0], round(s["max"][1] + PHYS_DY[s["id"]], 3), s["max"][2]]}
            if s["id"] in PHYS_DY else s for s in shelters]
log(f"legacy colliders {len(colliders)}/{len(legacy_map['colliders'])}, "
    f"floor sources {len(sources)}/{len(legacy_sources)}, ceilings {int(ceil_keep.sum())}/{len(ceil_legacy)}, "
    f"shelters {len(shelters)}")

# ---------------------------------------------------------------- materials
writer = GLBWriter()
gj = writer.json
material_index = {}
legacy_material_remap = {}
restyled_legacy = 0
pending_legacy = list(enumerate(legacy.json["materials"]))
image_cache = {}
gj["images"], gj["textures"] = [], []


def texture_for(image):
    """Embed a packed or on-disk Blender image once; returns a texture index or None."""
    if image is None:
        return None
    if image.name in image_cache:
        return image_cache[image.name]
    data = None
    if image.packed_file is not None:
        data = bytes(image.packed_file.data)
    else:
        path = bpy.path.abspath(image.filepath)
        if path and os.path.exists(path):
            data = open(path, "rb").read()
    mime = None
    if data:
        mime = "image/png" if data[:4] == b"\x89PNG" else "image/jpeg" if data[:2] == b"\xff\xd8" else None
    if mime is None:
        image_cache[image.name] = None
        return None
    view = writer.raw_view(data)
    gj["images"].append({"name": image.name, "mimeType": mime, "bufferView": view})
    gj["textures"].append({"source": len(gj["images"]) - 1, "sampler": 0})
    image_cache[image.name] = len(gj["textures"]) - 1
    return image_cache[image.name]


gj["samplers"] = json.loads(json.dumps(legacy.json.get("samplers", [{"magFilter": 9729, "minFilter": 9987}])))
for img in legacy.json.get("images", []):
    view = writer.raw_view(legacy.view_bytes(img["bufferView"]))
    gj["images"].append({"name": img.get("name", ""), "mimeType": img["mimeType"], "bufferView": view})
for tex in legacy.json.get("textures", []):
    gj["textures"].append(json.loads(json.dumps(tex)))
for i, mat in enumerate(legacy.json["materials"]):
    mat = json.loads(json.dumps(mat))
    base = mat["name"].split("_", 1)[1]
    bmat = bpy.data.materials.get(base)
    if bmat is not None and bmat.get(palette.STYLE_PROP):
        params = palette.material_params(bmat, mat["name"].split("_", 1)[0])
        if params["image"] is not None and "baseColorTexture" not in mat.get("pbrMetallicRoughness", {}):
            tex = texture_for(params["image"])
            if tex is not None:
                mat.setdefault("pbrMetallicRoughness", {})["baseColorTexture"] = {"index": tex}
        elif params["image"] is None:
            mat.get("pbrMetallicRoughness", {}).pop("baseColorTexture", None)
        palette.apply_params(mat, params)
        restyled_legacy += 1
    gj["materials"].append(mat)
    material_index[mat["name"]] = len(gj["materials"]) - 1
    legacy_material_remap[i] = material_index[mat["name"]]

RECIPE_PAINT, RECIPE_DECAL = set(), set()
RECIPE_TILE = 4.0   # metres per detail-map tile, the same on every object


def material_for(cat, bmat_name, decor):
    bmat = bpy.data.materials.get(bmat_name) if bmat_name else None
    recipe = bmat.get("lockdown_recipe") if bmat is not None else None
    if decor and cat != "LEAF" and not recipe:
        key = palette.decor_key(bmat, cat)
        name = f"{cat}_DECOR_{key}"
        if name not in material_index:
            gj["materials"].append(palette.decor_material(name, key, cat))
            material_index[name] = len(gj["materials"]) - 1
        return material_index[name]
    name = f"{cat}_{bmat_name or 'base'}"
    if name in material_index:
        return material_index[name]
    bmat = bpy.data.materials.get(bmat_name) if bmat_name else None
    mat = {"name": name, "pbrMetallicRoughness": {}}
    if bmat is not None:
        params = palette.material_params(bmat, cat)
        palette.apply_params(mat, params)
        tex = texture_for(params.get("image"))
        if tex is not None:
            mat["pbrMetallicRoughness"]["baseColorTexture"] = {"index": tex}
            if cat == "LEAF":
                mat["alphaMode"], mat["alphaCutoff"] = "MASK", 0.4
    else:
        palette.apply_params(mat, {"color": (0.6, 0.6, 0.6, 1), "metallic": 0, "roughness": 0.8})
    mat["doubleSided"] = cat in ("LEAF", "GLASS", "ROOF")
    if recipe:   # recipe paints and decals are single-sided; the rain shader reads the profile
        mat["doubleSided"] = recipe == "cloth"
        mat["extras"] = {"weatherProfile": "decal" if recipe == "decal" else "recipe"}
        if recipe == "decal":
            mat["alphaMode"], mat["alphaCutoff"] = "MASK", 0.5
    gj["materials"].append(mat)
    material_index[name] = len(gj["materials"]) - 1
    if recipe == "paint":
        RECIPE_PAINT.add(material_index[name])
    elif recipe in ("decal", "hero"):   # heroes.py GLB paints keep their authored UVs (flipped back like decals)
        RECIPE_DECAL.add(material_index[name])
    return material_index[name]


def box_uv(p):
    """World-space box projection [3k,3] -> [3k,2]: each triangle maps along its dominant axis at
    RECIPE_TILE metres per tile (walls keep v running up the image)."""
    t = p.reshape(-1, 3, 3)
    ax = np.argmax(np.abs(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])), 1)
    ax = np.repeat(ax, 3)
    uv = np.where((ax == 0)[:, None], np.stack([p[:, 2], -p[:, 1]], 1),
                  np.where((ax == 1)[:, None], np.stack([p[:, 0], p[:, 2]], 1), np.stack([p[:, 0], -p[:, 1]], 1)))
    return uv / RECIPE_TILE


def is_open(pos, tris):
    """True when the (evaluated) mesh has boundary edges, i.e. it is a sheet seen from both sides."""
    _, vid = np.unique(np.round(pos[tris].reshape(-1, 3) * 1000).astype(np.int64), axis=0, return_inverse=True)
    vid = vid.reshape(-1, 3)
    e = np.sort(np.concatenate([vid[:, [0, 1]], vid[:, [1, 2]], vid[:, [2, 0]]]), 1)
    _, cnt = np.unique(e, axis=0, return_counts=True)
    return bool((cnt == 1).any())


# ---------------------------------------------------------------- batch fresh geometry
batches = defaultdict(lambda: {"pos": [], "nrm": [], "uv": [], "idx": [], "count": 0, "has_uv": False})
new_floors, new_ceilings, new_colliders = [], [], []
# Underground visibility sets. The hall is sealed under the array yard: nothing on the surface can be
# seen from inside it, and it cannot be seen from the surface. Triangles of the stadium and west-shaft
# objects below the hall roof therefore go to batches of their own, so the game can drop a whole set by
# where the camera is: level 1 "h" inside the hall shell, level 2 "u" in the shafts and corridors around
# it (seen from both sides, always drawn). Batch names carry the letter: playh..., playu....
HALL = None
if any(f["stadium"] for f in fresh) and bpy.data.objects.get("H10_主馆整片基础地坪") is not None:
    from ug_layout import Hall  # noqa: E402
    HALL = Hall()
UG_TOP = -0.9   # the underside of the hall roof is at -1.0
UG_REACH = 16.0  # shafts, corridors and the cliff doorways lie within this of the hall shell


def level_of(cent):
    """0 surface, 1 inside the hall shell (hidden from the surface), 2 shafts and corridors around it
    (always drawn). By triangle centre, whatever object it belongs to: the old stair wells count too."""
    lv = np.zeros(len(cent), np.int8)
    if HALL is None or not len(cent):
        return lv
    below = cent[:, 1] < UG_TOP
    q = cent[:, [0, 2]] - HALL.C
    s_, r_ = q @ HALL.A, q @ HALL.B

    def within(m):
        return (s_ > HALL.S0 - m) & (s_ < HALL.S1 + m) & (r_ > HALL.R0 - m) & (r_ < HALL.R1 + m)
    lv[below & within(UG_REACH)] = 2
    lv[below & within(0.05)] = 1
    return lv


if COVER is not None:
    # buried.py: sight lines are tested against everything drawn, as it stands before anything goes
    _t0 = time.time()
    _drawn = [f for f in fresh if f["render"]]
    COVER.occluders(np.concatenate([p["pos"][p["idx"]] for p in legacy_prims]
                                   + [f["data"]["pos"][f["data"]["tris"]] for f in _drawn]),
                    sealed=np.concatenate([np.zeros(len(p["idx"]), bool) for p in legacy_prims]
                                          + [np.full(len(f["data"]["tris"]), f["name"] in BURIED.SEALED) for f in _drawn]))
    log(f"places to stand under the ground sheet: {COVER.under_m2:.0f} m2; nothing goes within {BURIED.NEAR:.0f} m "
        f"of them ({float(COVER.near.sum()) * COVER.cell ** 2:.0f} m2)")
    _asked = [item for item in fresh if item["render"] and not item["name"].startswith("GL_")]
    _gone = COVER.hidden_all([p["pos"][p["idx"]] for p in legacy_prims]
                             + [f["data"]["pos"][f["data"]["tris"]] for f in _asked])
    for p, gone in zip(legacy_prims, _gone):
        BURIED_N["legacyTriangles"] += int(gone.sum())
        p["idx"] = p["idx"][~gone]
    for item, gone in zip(_asked, _gone[len(legacy_prims):]):
        if gone.any():
            item["shown"] = ~gone
            BURIED_N["freshTriangles"] += int(gone.sum())
            BURIED_N["freshObjectsGone" if gone.all() else "freshObjectsTrimmed"] += 1
    BURIED_N.update({"underTheSheet": COVER.stats["candidates"], "nearAPlaceToStand": COVER.stats["near"],
                     "inSight": COVER.stats["seen"], "rays": COVER.stats["rays"]})
    log(f"buried under the ground sheet: {COVER.stats['candidates']} drawn triangles lie under it, "
        f"{COVER.stats['near']} kept for being near a place to stand under it, {COVER.stats['seen']} kept for being "
        f"in some line of sight, {COVER.stats['rays']} rays, {time.time() - _t0:.0f} s")
phys_objects = 0
SHEET_NAMES = set()
if REGION:      # the big sheets reach far beyond: only their triangles in here
    for item in fresh:
        _t = item["data"]["pos"][item["data"]["tris"]]
        item["shown"] = in_region(_t.min(1), _t.max(1))
for item in fresh:
    d, name = item["data"], item["name"]
    pos, tris, nrm, uv, mi, mats = d["pos"], d["tris"], d["normals"], d["uv"], d["mat"], d["mats"]
    decor = not item["play"]
    cell = DECOR_CELL if decor else PLAY_CELL
    cent = pos[tris].mean(1)
    level = level_of(cent)
    if HALL is not None and item["name"].startswith("SW_"):   # shaft_works.py: the entrances are seen up their
        level[(cent[:, 1] < 0) & (level == 0)] = 2            # chutes from below, where the surface is off
    sheet = None
    shown = item.get("shown", np.ones(len(tris), bool))
    for slot in (np.unique(mi) if item["render"] else []):
        sel = np.flatnonzero((mi == slot) & shown)
        if not len(sel):
            continue
        bname = mats[slot]
        cat = category(name, bname)
        if item.get("fold") and cat == "WET":
            cat = "DRY"   # rain puddles and the planar reflection assume level ground
        bm_ = bpy.data.materials.get(bname) if bname else None
        recipe_paint = bm_ is not None and bm_.get("lockdown_recipe") == "paint"
        # recipe paints are single-sided everywhere, so roofs share the wall material (one draw, not two)
        mat = material_for("DRY" if recipe_paint and cat == "ROOF" else cat, bname, decor)
        need_uv = uv is not None and "baseColorTexture" in gj["materials"][mat].get("pbrMetallicRoughness", {})
        need_uv = need_uv or mat in RECIPE_PAINT
        backs = False
        if mat in RECIPE_PAINT and cat == "ROOF":   # was double-sided: open roof sheets get real backs
            sheet = is_open(pos, tris) if sheet is None else sheet
            backs = sheet
        cx = np.floor(cent[sel, 0] / cell).astype(int)
        cz = np.floor(cent[sel, 2] / cell).astype(int)
        lv = level[sel]
        for key in set(zip(cx.tolist(), cz.tolist(), lv.tolist())):
            part = sel[(cx == key[0]) & (cz == key[1]) & (lv == key[2])]
            corners = (part[:, None] * 3 + np.arange(3)[None]).reshape(-1)
            p = pos[tris[part]].reshape(-1, 3)
            n = nrm[corners]
            if backs:
                p = np.concatenate([p, p.reshape(-1, 3, 3)[:, ::-1].reshape(-1, 3)])
                n = np.concatenate([n, -n.reshape(-1, 3, 3)[:, ::-1].reshape(-1, 3)])
            if mat in RECIPE_PAINT:
                u = box_uv(p)
            elif need_uv:
                u = uv[corners]
                if mat in RECIPE_DECAL:   # Blender UVs (v up) -> glTF (v down) for the atlas
                    u = np.stack([u[:, 0], 1.0 - u[:, 1]], 1)
            else:
                u = None
            q = np.concatenate([np.round(p * 1000), np.round(n * 500)] + ([np.round(u * 4096)] if need_uv else []), 1)
            uniq, inv = np.unique(q, axis=0, return_inverse=True)
            first = np.zeros(len(uniq), np.int64)
            first[inv.reshape(-1)] = np.arange(len(inv))
            b = batches[(decor, key, mat, bool(need_uv))]
            b["pos"].append(p[first])
            b["nrm"].append(n[first])
            b["uv"].append(u[first] if need_uv else None)
            b["idx"].append(inv.reshape(-1, 3) + b["count"])
            b["count"] += len(uniq)
            b["has_uv"] |= need_uv
    if (item["play"] or item["touches"]) and item["phys"] not in ("none", "legacy"):   # massing.py tags
        phys_objects += 1
        if item.get("phys_data") is not None:
            pos, tris = item["phys_data"]["pos"], item["phys_data"]["tris"]
        f, c = support_and_ceiling(pos, tris, name)
        if not item["play"]:
            keep_f = np.array([in_play(t[0::3].mean(), t[2::3].mean(), 1.0) for t in f], bool) if len(f) else []
            f = f[keep_f] if len(f) else f
            keep_c = np.array([in_play(t[0::3].mean(), t[2::3].mean(), 1.0) for t in c], bool) if len(c) else []
            c = c[keep_c] if len(c) else c
        if len(f):
            new_floors.append(f)
            sources.append([name, start, len(f), "ground" if category(name, None) == "WET" else "slab"])
            start += len(f)
        if len(c) and item["phys"] != "floor":
            new_ceilings.append(c)
        if item["phys"] == "sheet":
            SHEET_NAMES.add(name)   # ground_level.py: packed from below after the floors are joined
        if item["phys"] in ("support", "floor", "sheet"):
            continue   # flush ground patches: support triangles only; "floor" (ground_level.py, paint
            #            draped over a gap in the sheet): not even an underside
        boxes = colliders_for(
            pos, tris, name, (lambda x, z, lo, hi: True) if item["play"] else (lambda x, z, lo, hi: in_play(x, z, 2.0)))
        if item["cap"] is not None:   # unreachable upper volumes: bullets use triangles, feet never get there
            boxes = [b for b in boxes if b["minY"] < float(item["cap"])]
        new_colliders.extend(boxes)
log(f"fresh batches {len(batches)}, physics objects {phys_objects}, colliders +{len(new_colliders)}")

# ---------------------------------------------------------------- write geometry
# the legacy runtime's own cells go into the same sort, so one material is one batch per square
n_fresh = len(batches)
TEXTURED = [("Texture" in json.dumps(m)) or i in RECIPE_PAINT for i, m in enumerate(gj["materials"])]
for p in legacy_prims:
    mat = legacy_material_remap[p["material"]]
    if p["uv"] is not None and not TEXTURED[mat]:
        p["uv"] = None   # nothing samples it; without it the triangles join the fresh batch of the material
    tri = p["idx"]
    cent = p["pos"][tri].mean(1)
    cx = np.floor(cent[:, 0] / PLAY_CELL).astype(int)
    cz = np.floor(cent[:, 2] / PLAY_CELL).astype(int)
    lv = level_of(cent)
    for key in set(zip(cx.tolist(), cz.tolist(), lv.tolist())):
        part = tri[(cx == key[0]) & (cz == key[1]) & (lv == key[2])]
        used, inv = np.unique(part, return_inverse=True)
        b = batches[(False, key, mat, p["uv"] is not None)]
        b["pos"].append(p["pos"][used])
        b["nrm"].append(p["nrm"][used])
        b["uv"].append(p["uv"][used] if p["uv"] is not None else None)
        b["idx"].append(inv.reshape(-1, 3) + b["count"])
        b["count"] += len(used)
        b["has_uv"] |= p["uv"] is not None
level_tris = defaultdict(int)
for (decor, key, mat, has_uv), b in batches.items():
    if not decor:
        level_tris[(key[2], mat, has_uv)] += sum(len(i) for i in b["idx"])
merged = defaultdict(lambda: {"pos": [], "nrm": [], "uv": [], "idx": [], "count": 0})
for (decor, key, mat, has_uv), b in sorted(batches.items(), key=lambda kv: kv[0]):
    if decor:
        mk = (True, 0, key[0], key[1], int(DECOR_CELL), mat, has_uv)
    else:
        size = MERGE_CELL if level_tris[(key[2], mat, has_uv)] > SMALL_TRIS else SMALL_CELL
        step = int(size // PLAY_CELL)
        mk = (False, key[2], key[0] // step, key[1] // step, int(size), mat, has_uv)
    m = merged[mk]
    m["pos"] += b["pos"]
    m["nrm"] += b["nrm"]
    m["uv"] += b["uv"]
    m["idx"].append(np.concatenate(b["idx"]) + m["count"])
    m["count"] += b["count"]
for (decor, lv, cx, cz, size, mat, has_uv), m in sorted(merged.items(), key=lambda kv: kv[0]):
    uv = np.concatenate(m["uv"]) if has_uv else None
    tag = "decor" if decor else "play" + ("", "h", "u")[lv]
    writer.add_primitive_mesh(f"{tag}{size}_{cx}_{cz}_m{mat}{'t' if has_uv else ''}", mat,
                              np.concatenate(m["pos"]), np.concatenate(m["nrm"]), np.concatenate(m["idx"]), uv)
log(f"batches: {n_fresh} fresh + {len(legacy_prims)} legacy primitives -> {len(batches)} cells -> {len(merged)} drawn "
    f"(surface {sum(1 for k in merged if not k[0] and k[1] == 0)}, hall {sum(1 for k in merged if k[1] == 1)}, "
    f"shafts {sum(1 for k in merged if k[1] == 2)}, decor {sum(1 for k in merged if k[0])})")

gj.setdefault("extensionsUsed", [])
if any("KHR_materials_emissive_strength" in m.get("extensions", {}) for m in gj["materials"]):
    gj["extensionsUsed"].append("KHR_materials_emissive_strength")
log(f"materials {len(gj['materials'])} (legacy restyled {restyled_legacy}), images {len(gj['images'])}")
if legacy_instanced or trees:
    gj["extensionsUsed"].append("EXT_mesh_gpu_instancing")


def add_instanced(name, mesh_prims, trs):
    """mesh_prims: list of (material, pos, nrm, idx, uv); trs: (T[n,3], R[n,4], S[n,3])."""
    prims = []
    for mat, pos, nrm, idx, uv in mesh_prims:
        attrs = {"POSITION": writer.accessor(pos.astype(np.float32), "VEC3", 34962, bounds=True),
                 "NORMAL": writer.accessor(nrm.astype(np.float32), "VEC3", 34962)}
        if uv is not None:
            attrs["TEXCOORD_0"] = writer.accessor(uv.astype(np.float32), "VEC2", 34962)
        prims.append({"attributes": attrs, "material": mat,
                      "indices": writer.accessor(idx.astype(np.uint32).reshape(-1), "SCALAR", 34963)})
    gj["meshes"].append({"primitives": prims})
    t, r, s = trs
    ext = {"attributes": {"TRANSLATION": writer.accessor(t.astype(np.float32), "VEC3"),
                          "ROTATION": writer.accessor(r.astype(np.float32), "VEC4"),
                          "SCALE": writer.accessor(s.astype(np.float32), "VEC3")}}
    gj["nodes"].append({"name": name, "mesh": len(gj["meshes"]) - 1,
                        "extensions": {"EXT_mesh_gpu_instancing": ext}})
    gj["scenes"][0]["nodes"].append(len(gj["nodes"]) - 1)


# legacy tree instances: copied, minus the trees that were deleted or re-exported fresh. A removed
# tree-sized legacy object whose box centre and base sit on an instance's trunk owns that instance.
# (a lopsided crown puts the box centre off the trunk: the reach grows with the crown, 0.8 to 1.5 m)
removed_tree_bases = np.array([[(FP[n]["min"][0] + FP[n]["max"][0]) / 2, FP[n]["min"][1],
                                (FP[n]["min"][2] + FP[n]["max"][2]) / 2,
                                min(1.5, max(0.8, 0.2 * max(FP[n]["max"][0] - FP[n]["min"][0],
                                                            FP[n]["max"][2] - FP[n]["min"][2])))] for n in removed
                               if FP[n]["max"][1] - FP[n]["min"][1] > 2.5
                               and max(FP[n]["max"][0] - FP[n]["min"][0], FP[n]["max"][2] - FP[n]["min"][2]) < 30]
                              ).reshape(-1, 4)
dropped_tree_instances = []
instanced_by_node = defaultdict(list)
for node, prim in legacy_instanced:
    instanced_by_node[id(node)].append((node, prim))
for group in instanced_by_node.values():
    node = group[0][0]
    inst = node["extensions"]["EXT_mesh_gpu_instancing"]["attributes"]
    t_, r_, s_ = (legacy.accessor(inst[k]) for k in ("TRANSLATION", "ROTATION", "SCALE"))
    keep = np.ones(len(t_), bool)
    if len(removed_tree_bases):
        d = np.abs(t_[:, None, :] - removed_tree_bases[None, :, :3])
        reach = removed_tree_bases[None, :, 3]
        keep = ~((d[:, :, 0] < reach) & (d[:, :, 2] < reach) & (d[:, :, 1] < 0.5)).any(1)
    dropped_tree_instances += [tuple(round(float(v), 1) for v in t_[i]) for i in np.flatnonzero(~keep)]
    if not keep.any():
        continue
    prims = []
    for _, prim in group:
        a = prim["attributes"]
        prims.append((legacy_material_remap[prim["material"]], legacy.accessor(a["POSITION"]),
                      legacy.accessor(a["NORMAL"]), legacy.accessor(prim["indices"]).astype(np.uint32),
                      legacy.accessor(a["TEXCOORD_0"]) if "TEXCOORD_0" in a else None))
    add_instanced(node["name"], prims, (t_[keep], r_[keep], s_[keep]))
log(f"legacy tree instances dropped with their objects: {len(dropped_tree_instances)}", dropped_tree_instances)

tree_instances = 0
decimated_trees = 0


def decimated_local(obj, ratio):
    tmp = bpy.data.objects.new("__decor_tree_tmp", obj.data)
    bpy.context.scene.collection.objects.link(tmp)
    mod = tmp.modifiers.new("decimate", "DECIMATE")
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    dg2 = bpy.context.evaluated_depsgraph_get()
    dg2.update()
    try:
        return local_mesh_game(tmp, dg2)
    finally:
        bpy.data.objects.remove(tmp)


for mesh_name, objs in trees.items():
    # declutter.py takes the trees out of the play area; the same trees further out keep the mesh they
    # were drawn with (lockdown_tree_detail), so the backdrop does not get coarser for it
    decor_only = not any(in_play(*instance_matrix_game(o)[[0, 2], 3]) for o in objs) \
        and not objs[0].data.get("lockdown_tree_detail")
    if decor_only:
        local = decimated_local(objs[0], DECOR_TREE_RATIO)
        decimated_trees += 1
    else:
        local = local_mesh_game(objs[0], dg)
    prims = []
    for slot in np.unique(local["mat"]):
        sel = np.flatnonzero(local["mat"] == slot)
        bname = local["mats"][slot]
        mat = material_for(category(objs[0].name, bname), bname, False)
        corners = (sel[:, None] * 3 + np.arange(3)[None]).reshape(-1)
        p = local["pos"][local["tris"][sel]].reshape(-1, 3)
        prims.append((mat, p, local["normals"][corners], np.arange(len(p)).reshape(-1, 3),
                      local["uv"][corners] if local["uv"] is not None else None))
    by_cell = defaultdict(list)
    for o in objs:
        m = instance_matrix_game(o)
        by_cell[(int(m[0, 3] // DECOR_CELL), int(m[2, 3] // DECOR_CELL))].append(m)
    for key, mats in by_cell.items():
        trs = [matrix_to_trs(m) for m in mats]
        add_instanced(f"TREES_new_{mesh_name}_{key[0]}_{key[1]}", prims,
                      (np.array([t for t, _, _ in trs]), np.array([r for _, r, _ in trs]),
                       np.array([s for _, _, s in trs])))
        tree_instances += len(mats)
log(f"new tree instances {tree_instances} ({decimated_trees} decor-only meshes decimated)")

RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
glb_path = MODEL_SOURCE
size = writer.write(str(glb_path))
glb_sha = hashlib.sha256(glb_path.read_bytes()).hexdigest()
log(f"{glb_path.name} {size / 1e6:.1f} MB")

# ---------------------------------------------------------------- map.json
floors = np.concatenate(floor_parts + new_floors) if floor_parts or new_floors else np.zeros((0, 9))


def pack_under_sheet(floors, sources, names, gap=0.40, deepest=0.62, spacing=0.5):
    """ground_level.py lays the level sheet 0.46 over the buried site slab. A step is 0.42: feet on a
    buried lawn or road rise onto the sheet by themselves, feet on the slab do not, so a body that got
    there (a side step off the top treads of the cliff stairs, where the old ground was the bare slab)
    walked about under the ground with its head through it, and the nav bake put 28 000 nodes there.
    Every floor triangle that lies wholly under the sheet, more than a step and at most `deepest` below
    it, is packed up to `gap` under the sheet: nothing can stand there any more without coming up.
    Deeper floors stay (the slab's slopes under the S1 paving, as before). A ceiling would do it too,
    but the game cannot move a body that has no headroom, and one hop into the sheet's edge would
    leave a player stuck for good."""
    sheet = np.zeros(len(floors), bool)
    for name, s, count, _ in sources:
        if name in names:
            sheet[s:s + count] = True
    if not sheet.any():
        return 0, 0
    tri = floors[sheet].reshape(-1, 3)
    bvh = BVHTree.FromPolygons([Vector(v) for v in tri], [(3 * i, 3 * i + 1, 3 * i + 2) for i in range(len(tri) // 3)])
    top = floors[sheet][:, 1::3].max()
    ys = floors[:, 1::3]
    rows = np.flatnonzero(~sheet & (ys.max(1) < top - 0.42) & (ys.min(1) >= top - deepest - 1.5))
    up = Vector((0.0, 1.0, 0.0))

    def above(q):
        """How far the sheet lies over a point of a buried floor, or None."""
        hit = bvh.ray_cast(Vector((q[0], q[1] + 0.02, q[2])), up, deepest + 0.1)[0]
        return None if hit is None else hit.y - q[1]

    packed = 0
    for r in rows:
        a, b, c = floors[r].reshape(3, 3)
        centre = (a + b + c) / 3.0
        side = max(np.hypot(*(b - a)[[0, 2]]), np.hypot(*(c - a)[[0, 2]]), np.hypot(*(c - b)[[0, 2]]))
        k = int(min(max(math.ceil(side / spacing), 1), 40))
        gaps = {}
        for i in range(k + 1):
            for j in range(k + 1 - i):
                q = a + (b - a) * (i / k) + (c - a) * (j / k)
                # a hair off the triangle's own edges, which the sheet shares
                g = above(q + (centre - q) * 0.002)
                if g is None or not 0.42 < g <= deepest:
                    gaps = None
                    break
                gaps[(i, j)] = g
            if gaps is None:
                break
        if gaps is None:
            continue
        floors[r, 1] += gaps[(0, 0)] - gap
        floors[r, 4] += gaps[(k, 0)] - gap
        floors[r, 7] += gaps[(0, k)] - gap
        packed += 1
    return packed, len(rows)


ceilings = np.concatenate(ceiling_parts + new_ceilings) if new_ceilings else ceiling_parts[0]
if COVER is not None:
    # the sheet is the floor wherever it covers: support within a step under it carries nobody
    keep_floor = ~COVER.dead_floor(floors.reshape(-1, 3, 3))
    BURIED_N["sealedFloorTriangles"] = 0
    for _name, _s, _count, _kind in sources:
        if _name in BURIED.SEALED:      # nothing gets to it: no support at any depth under the sheet
            _dead = COVER.dead_floor(floors[_s:_s + _count].reshape(-1, 3, 3), sealed=True)
            BURIED_N["sealedFloorTriangles"] += int((_dead & keep_floor[_s:_s + _count]).sum())
            keep_floor[_s:_s + _count] &= ~_dead
    _sources, _start = [], 0
    for _name, _s, _count, _kind in sources:
        _k = int(keep_floor[_s:_s + _count].sum())
        if _k:
            _sources.append([_name, _start, _k, _kind])
            _start += _k
    BURIED_N["floorTriangles"] = int((~keep_floor).sum())
    floors, sources = floors[keep_floor], _sources
if REGION:      # legacy sheets and the floors of big pieces: whole triangles that reach in, no more
    _t = floors.reshape(-1, 3, 3)
    _keep = in_region(_t.min(1), _t.max(1))
    _sources, _start = [], 0
    for _name, _s, _count, _kind in sources:
        _k = int(_keep[_s:_s + _count].sum())
        if _k:
            _sources.append([_name, _start, _k, _kind])
            _start += _k
    floors, sources = floors[_keep], _sources
    _t = ceilings.reshape(-1, 3, 3)
    ceilings = ceilings[in_region(_t.min(1), _t.max(1))]
    colliders = [c for c in colliders if in_region((c["minX"], 0, c["minZ"]), (c["maxX"], 0, c["maxZ"]))]
_packed = pack_under_sheet(floors, sources, SHEET_NAMES)
log(f"floors packed up under the ground sheet: {_packed[0]} of {_packed[1]} shallow buried triangles")
extra = json.loads(bpy.context.scene.get("lockdown_runtime_extra", "{}"))
shelters.extend(extra.get("shelters", []))
stadium_items = [f for f in fresh if f["stadium"]]
if stadium_items and not any(s["id"].startswith("UG_STADIUM") for s in shelters):
    lo = np.min([f["data"]["pos"].min(0) for f in stadium_items], 0)
    hi = np.max([f["data"]["pos"].max(0) for f in stadium_items], 0)
    shelters.append({"id": "UG_STADIUM_顶板", "min": [round(float(lo[0]), 3), round(float(lo[1]), 3), round(float(lo[2]), 3)],
                     "max": [round(float(hi[0]), 3), 0.4, round(float(hi[2]), 3)], "authoredLight": True})
    out_stadium_box = {"min": [float(v) for v in lo], "max": [float(v) for v in hi]}
else:
    out_stadium_box = None
colliders.extend(new_colliders)
if COVER is not None:
    log(f"buried under the ground sheet, left out: {BURIED_N}")
blend_path = bpy.data.filepath
blend_sha = hashlib.sha256(open(blend_path, "rb").read()).hexdigest()
out = dict(legacy_map)
out["source"] = "lockdown-source/" + os.path.basename(blend_path)
# the play ring is common.load_boundary() (legacy ring + the WG04 bump); bounds follow it
out["boundary"] = [{"x": round(float(x), 3), "z": round(float(z), 3)} for x, z in POLY]
out["bounds"] = {**legacy_map["bounds"],
                 "minX": round(min(legacy_map["bounds"]["minX"], min(x for x, _ in POLY)), 4),
                 "maxX": round(max(legacy_map["bounds"]["maxX"], max(x for x, _ in POLY)), 4),
                 "minZ": round(min(legacy_map["bounds"]["minZ"], min(z for _, z in POLY)), 4),
                 "maxZ": round(max(legacy_map["bounds"]["maxZ"], max(z for _, z in POLY)), 4)}
# boxes outside the boundary ring or wholly inside another box of the same kind never touch anything
colliders, pruned = prune_colliders(colliders, out["boundary"])
log(f"colliders pruned (unreachable / redundant): {pruned} -> {len(colliders)}")
out["colliders"] = colliders
out["floorTriangles"] = [round(float(v), 4) for v in floors.reshape(-1)]
out["ceilingTriangles"] = [round(float(v), 4) for v in ceilings.reshape(-1)]
out["shelters"] = shelters[:64]
if REGION:
    # campus-level.js will not start without ground under its default place in the west yard
    out["floorTriangles"] += [v for t in (((-91, -17), (-91, -11), (-85, -11)), ((-91, -17), (-85, -11), (-85, -17)))
                              for x, z in t for v in (x, 0.42, z)]
out["landmarks"] = legacy_map["landmarks"] + extra.get("landmarks", [])
out["ladders"] = legacy_map["ladders"]
out["navMinY"] = -15 if stadium_items else -5
if out_stadium_box:
    out["undergroundStadium"] = {k: [round(v, 3) for v in out_stadium_box[k]] for k in ("min", "max")}
    if HALL is not None:       # the hall shell in its own frame: the game culls by it (campus-level.js)
        out["undergroundStadium"]["hall"] = {
            "centre": [round(float(v), 3) for v in HALL.C], "axis": [round(float(v), 5) for v in HALL.A],
            "across": [round(float(v), 5) for v in HALL.B],
            "s": [round(HALL.S0, 2), round(HALL.S1, 2)], "r": [round(HALL.R0, 2), round(HALL.R1, 2)], "top": UG_TOP}
    probe = (bpy.data.collections.get("UG_STADIUM") or {}).get("lockdown_probe")
    if probe is not None:      # ug_layout.py: the point the game captures the hall's ambient light from
        out["undergroundStadium"]["probe"] = [round(float(v), 2) for v in probe]
    lamps = (bpy.data.collections.get("UG_STADIUM") or {}).get("lockdown_lamps")
    if lamps is not None:      # ug_layout.py: the lamp panels, for the game's pool of real lights
        flat_ = [round(float(v), 2) for v in lamps]
        out["undergroundStadium"]["lamps"] = [flat_[i:i + 3] for i in range(0, len(flat_), 3)]
out["build"] = {
    "pipeline": "tools/map/export_runtime.py (delta on legacy-runtime)",
    "sourceSHA256": blend_sha,
    "legacySourceSHA256": legacy_map["build"]["sourceSHA256"],
    "legacyModelSHA256": legacy_map["build"]["runtimeAdaptation"]["modelSHA256"],
    "runtimeAdaptation": {
        "id": REVISION_ID,
        "script": "tools/map/export_runtime.py",
        "reason": "Full campus restored around the Lockdown play polygon; perimeter walls removed; "
                  "underground stadium joined; Marathon-style restyle of the play area.",
        "upstreamGLBSHA256": LEGACY_GLB_SHA,
        "modelSHA256": glb_sha,
        "legacy": legacy_map["build"]["runtimeAdaptation"],
    },
    "prunedColliders": pruned,
    "buriedUnderGroundSheet": BURIED_N if COVER is not None else None,
    "keptLegacyObjects": len(kept),
    "replacedLegacyObjects": len(removed),
    "freshObjects": len(fresh),
    "freshTreeInstances": tree_instances,
    "legacyTrianglesCut": cut_tris,
    "collisionBoxes": len(colliders),
    "floorTriangleCount": len(floors),
    "ceilingTriangleCount": len(ceilings),
    "shelters": len(out["shelters"]),
    "bytes": size,
    "modelSHA256": glb_sha,
}
(RUNTIME_DIR / "map.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
(RUNTIME_DIR / "floor-sources.json").write_text(json.dumps(sources, ensure_ascii=False, separators=(",", ":")),
                                               encoding="utf-8")
(RUNTIME_DIR / "build-report.json").write_text(json.dumps(out["build"], ensure_ascii=False, indent=2) + "\n",
                                              encoding="utf-8")
def digest(name):
    data = (RUNTIME_DIR / name).read_bytes()
    return hashlib.sha256(data.replace(b"\r\n", b"\n") if name.endswith(".json") else data).hexdigest()


revision_path = RUNTIME_DIR / "revision.json"
old_rev = json.loads(revision_path.read_text(encoding="utf-8")) if revision_path.exists() else {"files": {}}
revision = {
    "revision": REVISION_ID,
    "source": out["source"],
    "sourceSHA256": blend_sha,
    "modelSourceSHA256": glb_sha,
    "files": {n: digest(n) for n in ("map.json", "floor-sources.json", "build-report.json")},
    "runtimeAdaptation": REVISION_ID,
    "upstreamGLBSHA256": LEGACY_GLB_SHA,
}
revision["files"]["ballistic.bin"] = old_rev["files"].get("ballistic.bin", "")  # export-ballistics.py refreshes it
for name in ("campus.glb", "diet-report.json"):  # scripts/diet-map.mjs refreshes them
    revision["files"][name] = old_rev["files"].get(name, "")
revision_path.write_text(json.dumps(revision, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
log("map.json written", json.dumps({k: v for k, v in out["build"].items() if isinstance(v, int)}))
