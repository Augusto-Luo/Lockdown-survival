"""Fingerprint every renderable object of the Lockdown source blend (run once).

    Blender -b ../campus-party/campus-lowrise-upperdeck/campus-lowrise-upperdeck.blend \
        --python tools/map/fingerprint_legacy.py

The legacy runtime export (legacy-runtime/campus.glb + map.json) was baked from this exact
file. export_runtime.py compares the styled blend against these fingerprints: unchanged
objects keep their legacy triangles and hand-corrected physics; deleted or edited objects
are cut out of the legacy data and re-exported.
"""
import bpy
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import LEGACY_DIR  # noqa: E402
from glb import GLB, vertex_keys  # noqa: E402
from meshdata import candidates, extract  # noqa: E402

legacy = GLB(str(LEGACY_DIR / "campus.glb"))
legacy_keys = []
for node in legacy.json["nodes"]:
    if "mesh" not in node or "extensions" in node:
        continue
    for prim in legacy.json["meshes"][node["mesh"]]["primitives"]:
        legacy_keys.append(vertex_keys(legacy.accessor(prim["attributes"]["POSITION"])))
legacy_keys = np.unique(np.concatenate(legacy_keys))

dg = bpy.context.evaluated_depsgraph_get()
meta, keys, offsets = {}, [], [0]
for obj in candidates(bpy.context.scene):
    data = extract(obj, dg, want_uv=False)
    if data is None:
        continue
    k = data["keys"]
    meta[obj.name] = {
        "fingerprint": data["fingerprint"],
        "min": data["pos"].min(0).round(3).tolist(),
        "max": data["pos"].max(0).round(3).tolist(),
        "match": round(float(np.isin(k, legacy_keys).mean()), 4),
        "slot": len(offsets) - 1,
    }
    keys.append(k)
    offsets.append(offsets[-1] + len(k))
np.savez_compressed(LEGACY_DIR / "fingerprints.npz", keys=np.concatenate(keys),
                    offsets=np.array(offsets, dtype=np.int64))
(LEGACY_DIR / "fingerprints.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
print("FINGERPRINTS", len(meta))
