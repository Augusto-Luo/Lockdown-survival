"""Movement data for newly exported geometry: support/ceiling triangles and collider boxes.

Mirrors what src/world/campus-physics.js consumes:
  floorTriangles   flat [ax,ay,az,bx,...] with normal.y > .55  (support)
  ceilingTriangles normal.y < -.55                              (head room)
  colliders        AABBs {id,minX..maxZ}; rails carry kind:'rail', walkable:false
"""
import numpy as np

RAIL_WORDS = ("扶手", "栏杆", "护栏", "栏板", "rail", "Rail")
NO_SOLID_WORDS = ("玻璃", "Glass", "glass", "灯罩", "光带", "灯带", "发光", "标线", "场线", "边线", "端线",
                  "中线", "发球", "编号", "贴花", "Decal", "decal", "Leaf", "Leaves", "Needles", "树冠",
                  "屋架", "桁架", "腹杆", "灯带", "警示线", "白线")
DECAL_WORDS = ("编号", "标线", "场线", "白线", "边线", "端线", "中线", "发球", "贴花", "标识", "警示线", "Decal", "decal")
FILL_WORDS = ("网", "格栅", "栅栏", "百叶")  # porous parts collide as one filled box
WALK_ONLY_WORDS = ("踏步", "楼梯", "梯段", "台阶", "平台", "楼板", "地坪", "地面", "坡道", "桥面", "铺地",
                   "铺装", "步道", "通道地面", "走道", "梯板", "斜梯", "踏板", "Landing", "Tread", "Stair")
VOXEL = 0.25


def face_normals(p, t):
    a, b, c = p[t[:, 0]], p[t[:, 1]], p[t[:, 2]]
    n = np.cross(b - a, c - a)
    area2 = np.linalg.norm(n, axis=1)
    return n / np.maximum(area2, 1e-12)[:, None], area2 * 0.5


def support_and_ceiling(p, t, name):
    """Return (floor_tris[F,9], ceiling_tris[C,9]) for one object."""
    if any(w in name for w in RAIL_WORDS) or any(w in name for w in ("玻璃", "Leaf", "Leaves", "Needles", "树冠")):
        return np.zeros((0, 9)), np.zeros((0, 9))
    if any(w in name for w in DECAL_WORDS):
        return np.zeros((0, 9)), np.zeros((0, 9))  # paint over a floor that already supports
    n, area = face_normals(p, t)
    ok = area > 1e-6
    lo, hi = p.min(0), p.max(0)
    tiny = (hi[0] - lo[0]) < 0.3 and (hi[2] - lo[2]) < 0.3
    tri = p[t].reshape(-1, 9)
    floors = tri[ok & (n[:, 1] > 0.55)] if not tiny else np.zeros((0, 9))
    wide = (hi[0] - lo[0]) > 0.8 or (hi[2] - lo[2]) > 0.8
    ceilings = tri[ok & (n[:, 1] < -0.55)] if wide else np.zeros((0, 9))
    return floors, ceilings


def loose_parts(t, nverts):
    """Connected triangle groups (shared vertex indices)."""
    parent = np.arange(nverts)

    def find(x):
        root = x
        while parent[root] != root:
            root = parent[root]
        while parent[x] != root:
            parent[x], x = root, parent[x]
        return root

    for a, b, c in t:
        ra, rb, rc = find(a), find(b), find(c)
        if ra != rb:
            parent[rb] = ra
        rc = find(c)
        ra = find(a)
        if ra != rc:
            parent[rc] = ra
    roots = np.array([find(v) for v in t[:, 0]])
    order = np.argsort(roots, kind="stable")
    splits = np.flatnonzero(np.diff(roots[order])) + 1
    return np.split(order, splits)


def _sample(tri, step):
    """Points covering each triangle (tri [n,3,3]) with spacing <= step."""
    a, b, c = tri[:, 0], tri[:, 1], tri[:, 2]
    edge = np.maximum.reduce([np.linalg.norm(b - a, axis=1), np.linalg.norm(c - a, axis=1),
                              np.linalg.norm(c - b, axis=1)])
    counts = np.clip(np.ceil(edge / step).astype(int), 1, 1600)
    out = []
    for k in np.unique(counts):
        sel = counts == k
        i, j = np.meshgrid(np.arange(k + 1), np.arange(k + 1), indexing="ij")
        m = (i + j) <= k
        u = (i[m] / k)[:, None]
        v = (j[m] / k)[:, None]
        aa, bb, cc = a[sel][:, None, :], b[sel][:, None, :], c[sel][:, None, :]
        pts = aa + u[None] * (bb - aa) + v[None] * (cc - aa)
        out.append(pts.reshape(-1, 3))
    return np.concatenate(out) if out else np.zeros((0, 3))


def _greedy(occ):
    """Fewest boxes over three growth orders (walls merge best when grown along their plane)."""
    best = None
    for perm in ((0, 1, 2), (1, 2, 0), (2, 0, 1), (0, 2, 1)):
        inv = np.argsort(perm)
        boxes = _greedy_order(np.transpose(occ, perm))
        boxes = [tuple(np.array(b[:3])[inv]) + tuple(np.array(b[3:])[inv]) for b in boxes]
        if best is None or len(boxes) < len(best):
            best = boxes
    return best


def _greedy_order(occ):
    """Greedy box merge of a boolean 3-D grid -> list of (i0,j0,k0,i1,j1,k1) exclusive ends."""
    occ = occ.copy()
    boxes = []
    nx, ny, nz = occ.shape
    for i, j, k in zip(*np.nonzero(occ)):
        if not occ[i, j, k]:
            continue
        i1 = i + 1
        while i1 < nx and occ[i1, j, k]:
            i1 += 1
        k1 = k + 1
        while k1 < nz and occ[i:i1, j, k1].all():
            k1 += 1
        j1 = j + 1
        while j1 < ny and occ[i:i1, j1, k:k1].all():
            j1 += 1
        occ[i:i1, j:j1, k:k1] = False
        boxes.append((i, j, k, i1, j1, k1))
    return boxes


def part_boxes(tri):
    """Collider boxes for one connected part (tri [n,3,3]); tight to the sampled surface."""
    pts = tri.reshape(-1, 3)
    lo, hi = pts.min(0), pts.max(0)
    size = hi - lo
    if max(size[0], size[2]) <= 2.0 or size[1] <= 0.02:
        return [(lo, hi)]
    voxel = VOXEL
    while np.prod(np.ceil(size / voxel) + 1) > 6e6:
        voxel *= 2
    samples = _sample(tri, voxel * 0.5)
    dims = (np.floor(size / voxel).astype(int) + 1)
    idx = np.clip(np.floor((samples - lo) / voxel).astype(int), 0, dims - 1)
    occ = np.zeros(dims, bool)
    occ[idx[:, 0], idx[:, 1], idx[:, 2]] = True
    boxes = _greedy(occ)
    label = np.full(dims, -1, np.int32)
    for n, (i0, j0, k0, i1, j1, k1) in enumerate(boxes):
        label[i0:i1, j0:j1, k0:k1] = n
    which = label[idx[:, 0], idx[:, 1], idx[:, 2]]
    bmin = np.full((len(boxes), 3), np.inf)
    bmax = np.full((len(boxes), 3), -np.inf)
    np.minimum.at(bmin, which, samples)
    np.maximum.at(bmax, which, samples)
    return [(bmin[n], bmax[n]) for n in range(len(boxes)) if np.isfinite(bmin[n, 0])]


def colliders_for(p, t, name, play_test):
    """Collider dicts for one object. play_test(x,z) filters to the playable footprint."""
    if any(w in name for w in NO_SOLID_WORDS):
        return []
    rail = any(w in name for w in RAIL_WORDS)
    walk_only = any(w in name for w in WALK_ONLY_WORDS) and not rail
    fill = any(w in name for w in FILL_WORDS) and not rail
    out = []
    for part in loose_parts(t, len(p)):
        tri = p[t[part]]
        pts = tri.reshape(-1, 3)
        lo, hi = pts.min(0), pts.max(0)
        if hi[1] - lo[1] < 0.45 and not rail:
            continue  # stepped over; support triangles carry it
        cx, cz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2
        if not play_test(cx, cz, lo, hi):
            continue
        if walk_only:
            n, area = face_normals(p, t[part])
            if area[n[:, 1] > 0.55].sum() > 0.3 * area.sum():
                continue  # stairs/landings: support triangles + ceilings only
        for bmin, bmax in ([(lo, hi)] if fill else part_boxes(tri)):
            box = {"id": name,
                   "minX": round(float(bmin[0]), 3), "minY": round(float(bmin[1]), 3),
                   "minZ": round(float(bmin[2]), 3), "maxX": round(float(bmax[0]), 3),
                   "maxY": round(float(bmax[1]), 3), "maxZ": round(float(bmax[2]), 3)}
            if box["maxY"] - box["minY"] < 0.02:
                continue
            for axis in "XZ":  # keep degenerate thin plates as real 4 cm slabs
                if box["max" + axis] - box["min" + axis] < 0.04:
                    mid = (box["max" + axis] + box["min" + axis]) / 2
                    box["min" + axis], box["max" + axis] = round(mid - 0.02, 3), round(mid + 0.02, 3)
            if rail:
                box["kind"] = "rail"
                box["walkable"] = False
            out.append(box)
    return out


def _segment_hits_rect(ax, az, bx, bz, x0, z0, x1, z1):
    """Liang-Barsky: does segment a-b cross the rects (arrays x0..z1)?"""
    dx, dz = bx - ax, bz - az
    t0, t1 = np.zeros(len(x0)), np.ones(len(x0))
    for p, q0, q1 in ((dx, x0 - ax, x1 - ax), (dz, z0 - az, z1 - az)):
        if abs(p) < 1e-12:
            bad = (q0 > 0) | (q1 < 0)
            t0[bad], t1[bad] = 1.0, 0.0
            continue
        u, v = q0 / p, q1 / p
        t0, t1 = np.maximum(t0, np.minimum(u, v)), np.minimum(t1, np.maximum(u, v))
    return t0 <= t1


def prune_colliders(colliders, boundary, margin=0.6):
    """Drop boxes nothing can touch, without changing movement:
      * boxes farther than `margin` outside the boundary polygon (movement is clamped to it; bullets
        use the ballistic mesh, not these boxes);
      * boxes lying wholly inside another box of the same kind (rails use a smaller radius and never
        step, so a rail is only covered by a rail and a solid only by a solid; duplicates keep the first).
    Returns (kept, {"outside": n, "contained": n})."""
    n = len(colliders)
    if not n:
        return colliders, {"outside": 0, "contained": 0}
    b = np.array([[c["minX"], c["minY"], c["minZ"], c["maxX"], c["maxY"], c["maxZ"]] for c in colliders], np.float64)
    kind = np.array([1 if c.get("walkable") is True else -1 if c.get("walkable") is False else 0 for c in colliders])
    x0, z0, x1, z1 = b[:, 0] - margin, b[:, 2] - margin, b[:, 3] + margin, b[:, 5] + margin
    poly = np.array([[p["x"], p["z"]] for p in boundary], np.float64)
    near = np.zeros(n, bool)
    for (ax, az), (bx, bz) in zip(poly, np.roll(poly, -1, 0)):
        near |= _segment_hits_rect(ax, az, bx, bz, x0, z0, x1, z1)
    cx, cz = (b[:, 0] + b[:, 3]) / 2, (b[:, 2] + b[:, 5]) / 2
    inside = np.zeros(n, bool)
    for (ax, az), (bx, bz) in zip(poly, np.roll(poly, -1, 0)):
        cross = ((az > cz) != (bz > cz)) & (cx < (bx - ax) * (cz - az) / np.where(bz == az, 1e-12, bz - az) + ax)
        inside ^= cross
    outside = ~(near | inside)

    CELL = 4.0
    grid = {}
    for i in np.flatnonzero(~outside):
        for gx in range(int(np.floor(b[i, 0] / CELL)), int(np.floor(b[i, 3] / CELL)) + 1):
            for gz in range(int(np.floor(b[i, 2] / CELL)), int(np.floor(b[i, 5] / CELL)) + 1):
                grid.setdefault((gx, gz), []).append(i)
    vol = np.prod(b[:, 3:] - b[:, :3], 1)
    contained = np.zeros(n, bool)
    eps = 1e-4
    for i in np.flatnonzero(~outside):
        for j in grid.get((int(np.floor(cx[i] / CELL)), int(np.floor(cz[i] / CELL))), ()):
            if j == i or kind[j] != kind[i] or outside[j]:
                continue
            if (b[j, :3] <= b[i, :3] + eps).all() and (b[j, 3:] >= b[i, 3:] - eps).all() \
                    and (vol[j] > vol[i] + 1e-9 or j < i):
                contained[i] = True
                break
    keep = ~(outside | contained)
    return [c for c, k in zip(colliders, keep) if k], {"outside": int(outside.sum()), "contained": int(contained.sum())}
