"""Blender object -> triangle arrays in game coordinates (runs inside Blender)."""
import hashlib

import numpy as np

from common import OFFSET_X, OFFSET_Y
from glb import vertex_keys

HELPER_WORDS = ("布尔", "辅助", "视角", "相机", "验收", "TopCam")
RENDERABLE = {"MESH", "CURVE", "FONT", "SURFACE", "META"}


def candidates(scene):
    for o in scene.objects:
        if o.type not in RENDERABLE or o.hide_render or not o.visible_get():
            continue
        if any(w in o.name for w in HELPER_WORDS):
            continue
        yield o


def _to_game(points):
    return np.stack([points[:, 0] - OFFSET_X, points[:, 2], -(points[:, 1] + OFFSET_Y)], 1)


def _dir_to_game(vectors):
    return np.stack([vectors[:, 0], vectors[:, 2], -vectors[:, 1]], 1)


def extract(obj, depsgraph, want_uv=True):
    """Triangles of the evaluated object (modifiers applied), in game coordinates.

    Returns dict(pos[V,3], tris[T,3] (indices into pos, winding fixed for mirrored
    transforms), normals[T*3,3] corner normals, uv[T*3,2] or None, mat[T] slot index,
    mats [names], key fingerprint) or None for an empty object.
    """
    ev = obj.evaluated_get(depsgraph)
    try:
        me = ev.to_mesh()
    except RuntimeError:
        return None
    if me is None:
        return None
    try:
        me.calc_loop_triangles()
        nt = len(me.loop_triangles)
        if nt == 0:
            return None
        nv = len(me.vertices)
        co = np.empty(nv * 3, np.float32)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3).astype(np.float64)
        tv = np.empty(nt * 3, np.int32)
        me.loop_triangles.foreach_get("vertices", tv)
        tl = np.empty(nt * 3, np.int32)
        me.loop_triangles.foreach_get("loops", tl)
        mi = np.empty(nt, np.int32)
        me.loop_triangles.foreach_get("material_index", mi)
        nl = len(me.loops)
        ln = np.empty(nl * 3, np.float32)
        me.corner_normals.foreach_get("vector", ln)
        ln = ln.reshape(-1, 3).astype(np.float64)
        uv = None
        if want_uv and me.uv_layers.active is not None:
            data = np.empty(nl * 2, np.float32)
            me.uv_layers.active.data.foreach_get("uv", data)
            uv = data.reshape(-1, 2)
        mats = [s.material.name if s.material else None for s in ev.material_slots] or [None]
    finally:
        ev.to_mesh_clear()
    m = np.array(ev.matrix_world, dtype=np.float64)
    world = co @ m[:3, :3].T + m[:3, 3]
    normal_m = np.linalg.inv(m[:3, :3]).T
    wn = ln @ normal_m.T
    wn /= np.maximum(np.linalg.norm(wn, axis=1, keepdims=True), 1e-12)
    tris = tv.reshape(-1, 3)
    loops = tl.reshape(-1, 3)
    if np.linalg.det(m[:3, :3]) < 0:
        tris = tris[:, [0, 2, 1]]
        loops = loops[:, [0, 2, 1]]
    pos = _to_game(world)
    normals = _dir_to_game(wn)[loops.reshape(-1)]
    uvs = uv[loops.reshape(-1)] if uv is not None else None
    mi = np.clip(mi, 0, len(mats) - 1)
    keys = np.unique(vertex_keys(pos))
    digest = hashlib.sha1(keys.tobytes())
    digest.update(repr([mats[i] for i in np.unique(mi)]).encode("utf-8"))
    digest.update(str(nt).encode())
    return {"pos": pos, "tris": tris, "normals": normals, "uv": uvs, "mat": mi, "mats": mats,
            "keys": keys, "fingerprint": digest.hexdigest()}


def instance_matrix_game(obj):
    """4x4 game-space matrix for an instanced mesh whose local vertices are axis-converted."""
    m = np.array(obj.matrix_world, dtype=np.float64)
    c = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], dtype=np.float64)  # blender -> game axes
    out = np.eye(4)
    out[:3, :3] = c @ m[:3, :3] @ c.T
    t = m[:3, 3]
    out[:3, 3] = [t[0] - OFFSET_X, t[2], -(t[1] + OFFSET_Y)]
    return out


def local_mesh_game(obj, depsgraph):
    """Mesh-local triangles with game axis order (for EXT_mesh_gpu_instancing)."""
    ev = obj.evaluated_get(depsgraph)
    me = ev.to_mesh()
    try:
        me.calc_loop_triangles()
        nv, nt, nl = len(me.vertices), len(me.loop_triangles), len(me.loops)
        co = np.empty(nv * 3, np.float32)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3).astype(np.float64)
        tv = np.empty(nt * 3, np.int32)
        me.loop_triangles.foreach_get("vertices", tv)
        tl = np.empty(nt * 3, np.int32)
        me.loop_triangles.foreach_get("loops", tl)
        mi = np.empty(nt, np.int32)
        me.loop_triangles.foreach_get("material_index", mi)
        ln = np.empty(nl * 3, np.float32)
        me.corner_normals.foreach_get("vector", ln)
        ln = ln.reshape(-1, 3).astype(np.float64)
        uv = None
        if me.uv_layers.active is not None:
            d = np.empty(nl * 2, np.float32)
            me.uv_layers.active.data.foreach_get("uv", d)
            uv = d.reshape(-1, 2)
        mats = [s.material.name if s.material else None for s in ev.material_slots] or [None]
    finally:
        ev.to_mesh_clear()
    pos = _dir_to_game(co)
    loops = tl.reshape(-1, 3)
    return {"pos": pos, "tris": tv.reshape(-1, 3), "normals": _dir_to_game(ln)[loops.reshape(-1)],
            "uv": uv[loops.reshape(-1)] if uv is not None else None,
            "mat": np.clip(mi, 0, len(mats) - 1), "mats": mats}


def matrix_to_trs(m):
    t = m[:3, 3]
    basis = m[:3, :3]
    s = np.linalg.norm(basis, axis=0)
    r = basis / np.where(s == 0, 1, s)
    if np.linalg.det(r) < 0:
        s[0] = -s[0]
        r[:, 0] = -r[:, 0]
    # rotation matrix -> quaternion (x, y, z, w)
    tr = r[0, 0] + r[1, 1] + r[2, 2]
    if tr > 0:
        q = np.sqrt(tr + 1.0) * 2
        w, x, y, z = 0.25 * q, (r[2, 1] - r[1, 2]) / q, (r[0, 2] - r[2, 0]) / q, (r[1, 0] - r[0, 1]) / q
    elif r[0, 0] > r[1, 1] and r[0, 0] > r[2, 2]:
        q = np.sqrt(1.0 + r[0, 0] - r[1, 1] - r[2, 2]) * 2
        w, x, y, z = (r[2, 1] - r[1, 2]) / q, 0.25 * q, (r[0, 1] + r[1, 0]) / q, (r[0, 2] + r[2, 0]) / q
    elif r[1, 1] > r[2, 2]:
        q = np.sqrt(1.0 + r[1, 1] - r[0, 0] - r[2, 2]) * 2
        w, x, y, z = (r[0, 2] - r[2, 0]) / q, (r[0, 1] + r[1, 0]) / q, 0.25 * q, (r[1, 2] + r[2, 1]) / q
    else:
        q = np.sqrt(1.0 + r[2, 2] - r[0, 0] - r[1, 1]) * 2
        w, x, y, z = (r[1, 0] - r[0, 1]) / q, (r[0, 2] + r[2, 0]) / q, (r[1, 2] + r[2, 1]) / q, 0.25 * q
    return t, np.array([x, y, z, w]), s
