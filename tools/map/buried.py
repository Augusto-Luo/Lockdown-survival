"""What lies buried under the level ground sheet (ground_level.py) and can go from the runtime.

ground_level.py lays one sheet at Y0 over the old ground and leaves the old slabs where they were
(it rebuilds the sheet from them on every run, so they must stay in the blend). In the game most of
them are dead weight: paving 1-5 cm under the sheet, lawns, roads, old paint, the top of the site
slab. export_runtime.py asks this module which triangles nobody can see and which support triangles
nobody can stand on, and leaves those out of the model (so also out of the ballistic mesh, which is
made from the model) and out of the support set.

A drawn triangle goes when all of this holds:
  * the whole of it lies between DEPTH under the sheet and just under it (the sides and underside of
    the site slab stay, and whatever reaches up through the sheet stays whole);
  * every point of it has level sheet straight above and keeps MARGIN away, in plan, from every open
    edge of the level sheet. An open edge is a sheet edge not shared, corner to corner, by exactly
    two level sheet triangles: the sheet's outline (stair wells, bunker entrances, the west cliff, the
    bank outside the ring, slopes) and every seam where two pieces meet without sharing corners;
  * no line of sight leaves the space under the sheet from it. The space is not sealed everywhere:
    where old paving runs out over a slope (the roads down to the W2 terrace) there is a hollow under
    the sheet that is open at the side, and you look into it from below. So rays go out from the
    triangle's front side, RAYS of them, against everything that is drawn; a ray is stopped by the
    first surface that faces along it (that surface hides the triangle from whoever is further on),
    passes surfaces that face it (the renderer culls their backs), and is given up once it has gone
    down through a floor (it is inside the ground). The triangle stays if a ray
      - gets out from under the sheet into the open (no floor top within ROOF above it: under a building
        that stands on its own base the sheet has a hole, but that is no place for an eye),
      - or passes, at eye height (EYES), over a floor that lies under the sheet deeper than
        pack_under_sheet deals with (PACKED): the physics carries a body there, head through the ground
        or under it. The old slopes down to the W2 terrace are such a place, and they are walked into
        from the terrace (about 240 m2 of them, by the collision audit's walk).
    A ray that is still under the sheet after REACH has seen nobody.
  * it is further than NEAR, in plan, from every such place under the sheet. Rays are samples, and from
    inside the stack of slots under the sheet the lines of sight are flat and many; close to a place a
    body can be, nothing is taken away at all.
Floors of SEALED objects are not such places: nothing gets to them.
The test is made against the scene as it was, with every candidate still in it: if nothing could see
a triangle then, nothing sees it once other unseen triangles are gone.

A support triangle goes when it lies under the level sheet (same cover, same margin) no deeper than
one step (STEP): a body over it is always carried by the sheet instead. Deeper ones stay: they are
what lets a body that came up a slope under the sheet step up onto it (pack_under_sheet in
export_runtime.py). Support of SEALED objects goes at any depth, where it lies wholly under the sheet. Ceilings and collision boxes are never dropped here: the underside of a slab over
such a hollow is what keeps a body from walking up through it.
"""
import math
import os

import numpy as np
from mathutils.bvhtree import BVHTree

Y0 = 0.46        # ground_level.py Y0
LEVEL = 0.004    # sheet triangles within this of Y0 are the level sheet; buried tops end this far under it
DEPTH = 0.51     # the site slab's top is 0.46 under the sheet
STEP = 0.41      # a body steps up 0.42 (campus-physics.js); floors this close under the sheet carry nobody
CELL = 0.2
MARGIN = 0.8
REACH = 60.0     # ray length; a ray that is still under the sheet after this has seen nobody
POINT = 2.5      # a triangle with an edge longer than this is also tested from the centres of its
                 # pieces, halved until none has a longer edge (the centres end up 1 to 1.5 m apart)
ROOF = 0.5       # a point with a floor top this close above it is inside a floor, not under the sky
PACKED = 0.62    # pack_under_sheet (export_runtime.py) takes floors up to this far under the sheet out of play
UNDER = 4.0      # floors further down than this are the underground, which has ceilings of its own
EYES = (0.7, 2.7)  # an eye is this far above the floor its body stands on: crouched low ... at the top of a jump
NEAR = 40.0      # nothing goes within this distance, in plan, of a place to stand under the sheet
# Floors under the sheet that nothing can get to, by object name: no place for an eye. Of their
# support, the triangles that lie wholly under the level sheet go as well.
#   H10_篮球场下混凝土顶板  the hall's concrete roof, 1.01 m under the courts: an island of its own in
#                          the nav bake (7851 nodes, no edge to any other) and never entered by the
#                          collision audit's walk (crouched capsule from every seed, 2026-12-27).
#                          Its support is a few large triangles that run on under the buildings, so
#                          none of them goes today and the nav island is still baked.
SEALED = ("H10_篮球场下混凝土顶板",)
# flat rays first: the space under the sheet is a stack of slots a few centimetres to a few decimetres high
_UP = (0.0, 0.2, 0.5, 1.5, 4.0, 10.0, 25.0)
_DOWN = (-0.2, -0.5, -1.5, -4.0, -10.0, -25.0, -55.0)
_AZIMUTHS = 24
WORKERS = max(1, min(6, (os.cpu_count() or 2) - 2))   # processes the sight lines are shared out over


def _directions():
    out = []
    for k, e in enumerate(_UP + _DOWN):
        c, s = math.cos(math.radians(e)), math.sin(math.radians(e))
        for a in range(_AZIMUTHS):
            t = 2 * math.pi * (a + 0.5 * (k % 2)) / _AZIMUTHS
            out.append((c * math.cos(t), s, c * math.sin(t)))
    return np.array(out)


RAYS = _directions()


def _samples(tri, step):
    """Points covering each triangle (tri [n,3,3]) with spacing <= step -> (points [m,3], owner [m])."""
    if not len(tri):
        return np.zeros((0, 3)), np.zeros(0, np.int64)
    a, b, c = tri[:, 0], tri[:, 1], tri[:, 2]
    edge = np.maximum.reduce([np.linalg.norm(b - a, axis=1), np.linalg.norm(c - a, axis=1),
                              np.linalg.norm(c - b, axis=1)])
    counts = np.clip(np.ceil(edge / step).astype(int), 1, 1600)
    pts, own = [], []
    for k in np.unique(counts):
        sel = np.flatnonzero(counts == k)
        i, j = np.meshgrid(np.arange(k + 1), np.arange(k + 1), indexing="ij")
        m = (i + j) <= k
        u, v = (i[m] / k)[None, :, None], (j[m] / k)[None, :, None]
        for part in np.array_split(sel, max(1, int(len(sel) * m.sum() // 2_000_000))):
            p = a[part][:, None, :] + u * (b[part] - a[part])[:, None, :] + v * (c[part] - a[part])[:, None, :]
            pts.append(p.reshape(-1, 3))
            own.append(np.repeat(part, int(m.sum())))
    return np.concatenate(pts), np.concatenate(own)


def _grow(grid, cells):
    """A plan raster grown by `cells` cells in every direction (the eight neighbours, so a little more
    than a circle)."""
    out = grid.copy()
    for _ in range(cells):
        g = out.copy()
        g[1:] |= out[:-1]
        g[:-1] |= out[1:]
        g[:, 1:] |= out[:, :-1]
        g[:, :-1] |= out[:, 1:]
        g[1:, 1:] |= out[:-1, :-1]
        g[1:, :-1] |= out[:-1, 1:]
        g[:-1, 1:] |= out[1:, :-1]
        g[:-1, :-1] |= out[1:, 1:]
        out = g
    return out


def _spread(tri, step):
    """Points spread over each triangle (tri [n,3,3]) -> (points [m,3], owner [m]): the triangle is
    halved across its longest edge until no edge is longer than `step`, and every piece gives its
    centre. A sliver gets points along its length, a broad slab one for about every step * step / 4."""
    tri = np.asarray(tri, np.float64).reshape(-1, 3, 3)
    owner = np.arange(len(tri))
    pts, own = [np.zeros((0, 3))], [np.zeros(0, np.int64)]
    while len(tri):
        edge = np.stack([np.linalg.norm(tri[:, 1] - tri[:, 0], axis=1), np.linalg.norm(tri[:, 2] - tri[:, 1], axis=1),
                         np.linalg.norm(tri[:, 0] - tri[:, 2], axis=1)], 1)
        k, long = edge.argmax(1), edge.max(1) > step
        pts.append(tri[~long].mean(1))
        own.append(owner[~long])
        tri, owner, k = tri[long], owner[long], k[long]
        row = np.arange(len(tri))
        a, b, c = tri[row, k], tri[row, (k + 1) % 3], tri[row, (k + 2) % 3]
        mid = (a + b) / 2
        tri = np.concatenate([np.stack([a, mid, c], 1), np.stack([mid, b, c], 1)])
        owner = np.concatenate([owner, owner])
    return np.concatenate(pts), np.concatenate(own)


class Cover:
    """Where the ground sheet lies (plan rasters), and the scene the sight lines are tested against."""

    def __init__(self, sheet_tris, cell=CELL, margin=MARGIN):
        every = np.asarray(sheet_tris, np.float64).reshape(-1, 3, 3)
        t = every[np.abs(every[:, :, 1] - Y0).max(1) < LEVEL]
        self.cell = cell
        self.level_triangles = len(t)
        xz = every[:, :, [0, 2]].reshape(-1, 2)
        self.lo = xz.min(0) - margin - 2 * cell
        self.shape = tuple(np.ceil((xz.max(0) + margin + 2 * cell - self.lo) / cell).astype(int) + 1)
        covered = self._raster(t)
        self.sheet = self._raster(every)      # any part of the sheet above, level or banked
        # open edges: not shared corner to corner by exactly two level triangles
        ids = np.unique(np.round(t[:, :, [0, 2]].reshape(-1, 2) * 1000).astype(np.int64), axis=0,
                        return_inverse=True)[1].reshape(-1, 3)
        e = np.concatenate([ids[:, [0, 1]], ids[:, [1, 2]], ids[:, [2, 0]]])
        ends = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])[:, :, [0, 2]]
        e.sort(1)
        key = e[:, 0] * (int(ids.max()) + 2) + e[:, 1]
        _, inverse, counts = np.unique(key, return_inverse=True, return_counts=True)
        loose = ends[(counts[inverse.reshape(-1)] != 2) & (e[:, 0] != e[:, 1])]
        self.open_edge_m = float(np.linalg.norm(loose[:, 1] - loose[:, 0], axis=1).sum()) if len(loose) else 0.0
        opened = np.zeros(self.shape, bool)
        if len(loose):
            n = np.clip(np.ceil(np.linalg.norm(loose[:, 1] - loose[:, 0], axis=1) / (cell * 0.5)).astype(int), 1, None)
            for k in np.unique(n):
                seg = loose[n == k]
                s = np.linspace(0.0, 1.0, k + 1)[None, :, None]
                p = (seg[:, :1] + s * (seg[:, 1:] - seg[:, :1])).reshape(-1, 2)
                i = np.clip(np.floor((p - self.lo) / cell).astype(int), 0, np.array(self.shape) - 1)
                opened[i[:, 0], i[:, 1]] = True
        opened |= ~covered
        for _ in range(int(np.ceil(margin / cell))):
            grown = opened.copy()
            grown[1:] |= opened[:-1]
            grown[:-1] |= opened[1:]
            grown[:, 1:] |= opened[:, :-1]
            grown[:, :-1] |= opened[:, 1:]
            grown[1:, 1:] |= opened[:-1, :-1]
            grown[1:, :-1] |= opened[:-1, 1:]
            grown[:-1, 1:] |= opened[1:, :-1]
            grown[:-1, :-1] |= opened[1:, 1:]
            opened = grown
        self.mask = covered & ~opened
        self.level_m2 = float(covered.sum()) * cell * cell
        self.safe_m2 = float(self.mask.sum()) * cell * cell
        self.bvh = None
        self.stats = {"candidates": 0, "near": 0, "seen": 0, "rays": 0}
        self.near = np.zeros(self.shape, bool)
        self.under = np.zeros(self.shape, bool)       # places under the sheet where a body could be
        self._distances()

    def _distances(self):
        """How many cells it is from each cell to the nearest one where a ray has to look again: one with
        no sheet above, or one with a place to stand under the sheet (0 there, capped). A ray under the
        sheet may run that far without another look."""
        far = np.zeros(self.shape, np.uint8)
        inner = self.sheet & ~self.under
        for _ in range(250):
            if not inner.any():
                break
            far[inner] += 1
            shrunk = inner.copy()
            shrunk[1:] &= inner[:-1]
            shrunk[:-1] &= inner[1:]
            shrunk[:, 1:] &= inner[:, :-1]
            shrunk[:, :-1] &= inner[:, 1:]
            shrunk[1:, 1:] &= inner[:-1, :-1]
            shrunk[1:, :-1] &= inner[:-1, 1:]
            shrunk[:-1, 1:] &= inner[1:, :-1]
            shrunk[:-1, :-1] &= inner[1:, 1:]
            shrunk[0] = shrunk[-1] = False
            shrunk[:, 0] = shrunk[:, -1] = False
            inner = shrunk
        self._far = far.tobytes()             # row-major bytes: a plain lookup per ray step
        self._open = (~self.sheet).tobytes()

    def _raster(self, tris):
        out = np.zeros(self.shape, bool)
        for part in np.array_split(np.arange(len(tris)), max(1, len(tris) // 4000)):
            p, _ = _samples(tris[part], self.cell * 0.5)
            i = np.clip(np.floor((p[:, [0, 2]] - self.lo) / self.cell).astype(int), 0, np.array(self.shape) - 1)
            out[i[:, 0], i[:, 1]] = True
        return out

    def _at(self, grid, x, z):
        i = np.floor((np.asarray(x) - self.lo[0]) / self.cell).astype(int)
        j = np.floor((np.asarray(z) - self.lo[1]) / self.cell).astype(int)
        ok = (i >= 0) & (j >= 0) & (i < self.shape[0]) & (j < self.shape[1])
        return ok & grid[np.clip(i, 0, self.shape[0] - 1), np.clip(j, 0, self.shape[1] - 1)]

    def covered(self, tri, top=Y0 - LEVEL, bottom=Y0 - DEPTH):
        """tri [n,3,3] -> bool: wholly between bottom and top, level sheet above every point of it,
        clear of the sheet's open edges."""
        tri = np.asarray(tri, np.float64).reshape(-1, 3, 3)
        out = np.zeros(len(tri), bool)
        y = tri[:, :, 1]
        cand = np.flatnonzero((y.max(1) < top) & (y.min(1) > bottom))
        if not len(cand):
            return out
        corners = tri[cand].reshape(-1, 3)
        cand = cand[self._at(self.mask, corners[:, 0], corners[:, 2]).reshape(-1, 3).all(1)]
        for part in np.array_split(cand, max(1, len(cand) // 20000)):
            p, own = _samples(tri[part], self.cell)
            bad = np.zeros(len(part), bool)
            bad[own[~self._at(self.mask, p[:, 0], p[:, 2])]] = True
            out[part[~bad]] = True
        return out

    # ------------------------------------------------------------------ sight lines
    def occluders(self, tris, sealed=None):
        """The scene as drawn before anything is left out: tris [n,3,3]; sealed [n] bool marks the
        triangles of SEALED objects."""
        tris = np.asarray(tris, np.float64).reshape(-1, 3, 3)
        n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
        self.normals = (n / np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None]).tolist()
        self.bvh = BVHTree.FromPolygons(tris.reshape(-1, 3).tolist(),
                                        np.arange(len(tris) * 3).reshape(-1, 3).tolist())
        # Floors under the sheet, deeper than pack_under_sheet takes out of play: the physics would let a
        # body stand there with the sheet over or through it (the old slope down to the W2 terrace runs
        # on under the paving; the concrete roof of the hall lies a metre under the courts). Whether
        # anything can get there is not known here, so each is taken for a place an eye can be.
        top = tris[:, :, 1].max(1)
        floor = (n[:, 1] > 0.5 * np.linalg.norm(n, axis=1)) & (top < Y0 - PACKED) & (top > Y0 - UNDER)
        if sealed is not None:
            floor &= ~np.asarray(sealed, bool)
        floor = tris[floor]
        lo = np.full(self.shape, np.inf, np.float32)
        hi = np.full(self.shape, -np.inf, np.float32)
        limit = np.array(self.shape) - 1
        for part in np.array_split(np.arange(len(floor)), max(1, len(floor) // 2000)):
            p, _ = _samples(floor[part], self.cell * 0.5)
            i = np.floor((p[:, [0, 2]] - self.lo) / self.cell).astype(int)
            ok = (i >= 0).all(1) & (i <= limit).all(1)
            i, y = i[ok], p[ok, 1].astype(np.float32)
            np.minimum.at(lo, (i[:, 0], i[:, 1]), y)
            np.maximum.at(hi, (i[:, 0], i[:, 1]), y)
        under = self.sheet & np.isfinite(lo)
        # a body is 0.56 m across: specks narrower than three cells are tops of buried things, not floors
        core = under.copy()
        for axis, a, b in ((0, slice(1, None), slice(None, -1)), (0, slice(None, -1), slice(1, None)),
                           (1, slice(1, None), slice(None, -1)), (1, slice(None, -1), slice(1, None))):
            shifted = np.zeros_like(under)
            if axis == 0:
                shifted[a] = under[b]
            else:
                shifted[:, a] = under[:, b]
            core &= shifted
        self.under = under & _grow(core, 1)
        self.under_m2 = float(self.under.sum()) * self.cell * self.cell
        # ... and nothing is taken away within NEAR of such a place: under the sheet sight lines run flat
        # and far, and a place this close is looked at from every side
        k = 10                                             # 2 m cells
        rows, cols = -(-self.shape[0] // k), -(-self.shape[1] // k)
        coarse = np.zeros((rows * k, cols * k), bool)
        coarse[:self.shape[0], :self.shape[1]] = self.under
        coarse = coarse.reshape(rows, k, cols, k).any((1, 3))
        coarse = _grow(coarse, int(math.ceil(NEAR / (self.cell * k))) + 1)
        self.near = np.repeat(np.repeat(coarse, k, 0), k, 1)[:self.shape[0], :self.shape[1]]
        self._lo, self._hi = lo.reshape(-1).tolist(), hi.reshape(-1).tolist()
        self._distances()

    def _free(self, origin, d):
        """True if a sight line from origin along d gets out from under the sheet."""
        cast, normals, far, opened, lo, hi = self.bvh.ray_cast, self.normals, self._far, self._open, self._lo, self._hi
        x0, z0, cell, inv, rows, cols = self.lo[0], self.lo[1], self.cell, 1.0 / self.cell, self.shape[0], self.shape[1]
        flat = math.hypot(d[0], d[2])
        x, y, z = origin
        gone = 0.0
        for _ in range(48):
            hit, _n, index, dist = cast((x, y, z), d, REACH - gone)
            span = dist if hit is not None else REACH - gone
            s = 0.0
            while True:
                i, j = int((x + d[0] * s - x0) * inv), int((z + d[2] * s - z0) * inv)
                if i < 0 or j < 0 or i >= rows or j >= cols:
                    return True
                k = i * cols + j
                clear = far[k]
                if not clear:
                    if opened[k]:
                        if not self._roofed(x + d[0] * s, y + d[1] * s, z + d[2] * s):
                            return True           # the line is out in the open
                    else:
                        at = y + d[1] * s         # under the sheet, over a floor a body could stand on
                        if lo[k] <= at - EYES[0] and hi[k] >= at - EYES[1]:
                            return True           # ... and at the height of its eyes
                if s >= span:
                    break
                # the nearest open cell is `clear` cells away in plan: go that far, less the cell we are in
                s = min(span, s + max(0.1, (clear - 1) * cell / max(flat, 1e-6)))
            if hit is None:
                return False                      # REACH gone by, under the sheet all the way
            n = normals[index]
            if n[0] * d[0] + n[1] * d[1] + n[2] * d[2] > 1e-6:
                return False                      # a surface that looks along the line: it hides what is behind
            if n[1] > 0.5 and d[1] < 0:
                return False                      # down through a floor: inside the ground from here on
            gone += dist + 1e-3
            if gone >= REACH:
                return False
            x, y, z = hit[0] + d[0] * 1e-3, hit[1] + d[1] * 1e-3, hit[2] + d[2] * 1e-3
        return True

    def _roofed(self, x, y, z):
        """Is there a floor top within ROOF above this point? Then it lies inside a slab or a building's
        base (the sheet has a hole wherever a building stands on a base of its own), not in a place an
        eye can be."""
        cast, normals = self.bvh.ray_cast, self.normals
        gone = 0.0
        for _ in range(8):
            hit, _n, index, dist = cast((x, y + gone, z), (0.0, 1.0, 0.0), ROOF - gone)
            if hit is None:
                return False
            if normals[index][1] > 0.5:
                return True
            gone += dist + 1e-3
            if gone >= ROOF:
                return False
        return False

    def hidden(self, tri):
        """tri [n,3,3] -> bool: buried under the sheet and out of every line of sight."""
        return self.hidden_all([tri])[0]

    def hidden_all(self, groups):
        """hidden() for many triangle lists at once -> one bool array per list. The verdict of a triangle
        depends on nothing but the triangle and the scene, so the sight lines are shared out over WORKERS
        processes (tens of millions of rays, minutes on one core)."""
        groups = [np.asarray(g, np.float64).reshape(-1, 3, 3) for g in groups]
        if not groups:
            return []
        tri = np.concatenate(groups)
        out = self.covered(tri)
        cand = np.flatnonzero(out)
        self.stats["candidates"] += len(cand)
        if len(cand):
            corners = tri[cand].reshape(-1, 3)
            near = self._at(self.near, corners[:, 0], corners[:, 2]).reshape(-1, 3).any(1)
            self.stats["near"] += int(near.sum())
            out[cand[near]] = False
            cand = cand[~near]
        if len(cand):
            seen, rays = self._in_sight(tri[cand])
            self.stats["seen"] += int(seen.sum())
            self.stats["rays"] += rays
            out[cand[seen]] = False
        return np.split(out, np.cumsum([len(g) for g in groups])[:-1])

    def _in_sight(self, t):
        """Triangles [n,3,3] -> (bool [n], rays cast), over WORKERS forked processes."""
        n = min(WORKERS, max(1, len(t) // 500))
        if n == 1 or not hasattr(os, "fork"):
            return self._sight(t)
        seen, rays, jobs = np.zeros(len(t), bool), 0, []
        for w in range(n):                    # every n-th triangle: neighbours cost about the same
            r, wr = os.pipe()
            pid = os.fork()
            if pid == 0:
                code = 1
                try:
                    os.close(r)
                    s, k = self._sight(t[w::n])
                    with os.fdopen(wr, "wb") as f:
                        f.write(int(k).to_bytes(8, "little") + s.tobytes())
                    code = 0
                finally:
                    os._exit(code)
            os.close(wr)
            jobs.append((w, pid, r))
        for w, pid, r in jobs:
            with os.fdopen(r, "rb") as f:
                data = f.read()
            _, status = os.waitpid(pid, 0)
            part = seen[w::n]
            if status or len(data) != 8 + len(part):   # a worker died: do its share here
                s, k = self._sight(t[w::n])
            else:
                s, k = np.frombuffer(data[8:], bool), int.from_bytes(data[:8], "little")
            seen[w::n] = s
            rays += k
        return seen, rays

    def _sight(self, t):
        """Triangles [n,3,3] -> (bool [n]: some line of sight reaches it, rays cast)."""
        count = 0
        n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
        length = np.linalg.norm(n, axis=1)
        n = n / np.maximum(length, 1e-12)[:, None]
        centre = t.mean(1)
        big = np.flatnonzero(np.maximum.reduce([np.linalg.norm(t[:, 1] - t[:, 0], axis=1),
                                                np.linalg.norm(t[:, 2] - t[:, 0], axis=1),
                                                np.linalg.norm(t[:, 2] - t[:, 1], axis=1)]) > POINT)
        more, owner = _spread(t[big], POINT)
        points = np.concatenate([centre, more])
        owner = np.concatenate([np.arange(len(t)), big[owner]])
        # corner and edge points sit on the seam to the neighbour: pull every point a little towards the
        # centre, and off the surface
        points = points + (centre[owner] - points) * 0.02 + n[owner] * 0.003
        front = (n @ RAYS.T) > 0.004
        seen = np.zeros(len(t), bool)
        rays = RAYS.tolist()
        for p, o in zip(points.tolist(), owner.tolist()):
            if seen[o] or length[o] < 1e-10:
                continue
            for r in np.flatnonzero(front[o]).tolist():
                count += 1
                if self._free(p, rays[r]):
                    seen[o] = True
                    break
        return seen, count

    def dead_floor(self, tri, sealed=False):
        """Support triangles [n,3,3] -> bool: under the level sheet and within a step of it; of a SEALED
        object, under the level sheet at any depth down to UNDER."""
        return self.covered(tri, bottom=Y0 - (UNDER if sealed else STEP))
