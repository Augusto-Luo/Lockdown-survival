"""Step 1 — full-size campus with an open Lockdown play area.

    Blender -b ../campus-party/campus-lowrise-upperdeck/campus-lowrise-upperdeck.blend \
        --python tools/map/build_full.py

Starts from the Lockdown source (campus-lowrise-upperdeck.blend, sha 2535f1a7…) and:
  1. deletes everything that fenced the play area in: V48 boundary props + low-poly
     backdrop boxes, V49 guard houses, V50 edge fence + 4 watchtowers, V51 tunnel end doors;
  2. un-archives the original campus that V48 hid as "out of range" (west/north half),
     keeping archive items that sit inside the play polygon hidden;
  3. appends the underground stadium (H10, V10) and the west cliff entrances (W13, V13)
     from campus-current/campus.blend, shafts, stairs and connecting corridors included: WG01-04
     are four more ways into the hall (only the inspection cameras are skipped).
Writes ../lockdown-source/lockdown-full.blend and a JSON report next to it.
"""
import bpy
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from common import (CAMPUS_BLEND, FULL_BLEND, SOURCE_DIR, iter_collection_objects,  # noqa: E402
                    load_boundary, point_in_polygon, remove_collection_tree, world_bounds_game)

REMOVE = [
    "69_V48_可游览边界与低模外围",
    "70_V49_多样化实体边界",
    "71_V50_地图边缘与多高度瞭望塔",
    "72_V51_入口末端封闭",
]
ARCHIVE = "96_V48_范围外高成本对象归档"
APPEND = ["25_V10_地下体育场", "28_V13_西侧地下入口与外机房"]
# Helper views only. The west shafts (W13_02 shells, W13_03 stairs, W13_04 rails, W13_05 corridors)
# were dropped as "unseen" at first, which left WG01-04 as doorways onto a blank wall.
DROP_APPENDED = ["W13_90_检查视角", "H10_90_验收相机"]

HELPER_WORDS = ("布尔", "辅助", "视角", "相机", "验收")

report = {"removed": {}, "restored": 0, "keptArchived": [], "appended": {}}
scene = bpy.context.scene
poly = load_boundary(legacy=True)

# 1. Clear the fence-in.
for name in REMOVE:
    coll = bpy.data.collections.get(name)
    if coll is None:
        continue
    objs = list(iter_collection_objects(coll))
    report["removed"][name] = len(objs)
    remove_collection_tree(coll)

# 2. Restore the archived campus.
arch = bpy.data.collections[ARCHIVE]
arch.hide_render = False
arch.hide_viewport = False
bpy.context.view_layer.update()
still = bpy.data.collections.new("96_V48_范围内仍归档")
still.hide_render = True
still.hide_viewport = True
scene.collection.children.link(still)
for o in list(arch.objects):
    if o.name.startswith("H10_"):
        # The complete stadium is appended from campus-current below.
        bpy.data.objects.remove(o, do_unlink=True)
        continue
    if o.type in {"MESH", "CURVE", "FONT"}:
        lo, hi = world_bounds_game(o)
        if point_in_polygon((lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2, poly):
            arch.objects.unlink(o)
            still.objects.link(o)
            report["keptArchived"].append(o.name)
            continue
    # V48 also switched every archived object off individually. In campus-current all of
    # them were visible, so only editing helpers stay hidden.
    helper = any(k in o.name for k in HELPER_WORDS)
    o.hide_render = helper
    o.hide_viewport = helper
    report["restored"] += 1
arch.name = "80_外围校园恢复_装饰"

# 3. Append the underground stadium and west entrances from the full campus.
with bpy.data.libraries.load(str(CAMPUS_BLEND), link=False) as (src, dst):
    dst.collections = [c for c in src.collections if c in APPEND]
for coll in dst.collections:
    scene.collection.children.link(coll)
    report["appended"][coll.name] = len(list(iter_collection_objects(coll)))
for name in DROP_APPENDED:
    coll = bpy.data.collections.get(name)
    if coll is not None:
        remove_collection_tree(coll)
# Appended cameras/lights from inspection views are not part of the map.
for coll_name in APPEND:
    coll = bpy.data.collections.get(coll_name)
    for o in list(iter_collection_objects(coll)) if coll else []:
        if o.type == "CAMERA":
            bpy.data.objects.remove(o, do_unlink=True)

bpy.context.view_layer.update()
SOURCE_DIR.mkdir(parents=True, exist_ok=True)
from common import repair_stadium_booleans, widen_west_hall_doors  # noqa: E402
report["repairedBooleans"] = repair_stadium_booleans()
report["westHallDoors"] = widen_west_hall_doors()
bpy.ops.wm.save_as_mainfile(filepath=str(FULL_BLEND), compress=True)
report["objects"] = len(scene.objects)
(SOURCE_DIR / "lockdown-full.report.json").write_text(
    json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
print("BUILD_FULL", json.dumps({k: (v if not isinstance(v, list) else len(v)) for k, v in report.items()},
                               ensure_ascii=False))
