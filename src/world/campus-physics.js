import { Vector3 } from '../vendor/three-r180.js';
import { SpatialHash3D } from './spatial-hash.mjs';
import { createTriangleBVH } from './triangle-bvh.js';
import { createCampusNav } from './campus-nav.js';
import { carveBallistic } from './map-cuts.js';

const SAMPLES = [[0, 0], [.7, 0], [-.7, 0], [0, .7], [0, -.7]];
// Metres before a one-way pane from where there is no turning back, and past it that a body is kept.
export const CURTAIN = Object.freeze({ grip: .12, clear: .42 });
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const triangleHeight = (t, x, z) => {
  const a = ((t.bz - t.cz) * (x - t.cx) + (t.cx - t.bx) * (z - t.cz)) / t.den;
  const b = ((t.cz - t.az) * (x - t.cx) + (t.ax - t.cx) * (z - t.cz)) / t.den;
  return a >= -1e-5 && b >= -1e-5 && a + b <= 1.00001 ? a * t.ay + b * t.by + (1 - a - b) * t.cy : -Infinity;
};
/** Even-odd test against the authored play boundary ({x,z} ring). */
export function insidePolygon(poly, x, z) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
const overlap = (x, z, b, r) => (x - clamp(x, b.min.x, b.max.x)) ** 2 + (z - clamp(z, b.min.z, b.max.z)) ** 2 < r * r;

/** Campus movement uses authored support triangles; empty space has no implicit floor. */
export function createCampusPhysics(context = {}, config = {}, ballisticData = null) {
  const boxes = [], boxIndex = new SpatialHash3D({ cellSize: 8 });
  // Boxes added at run time with `ballistic: true` (a closed gate): they stop bullets and sight as well as bodies.
  const shields = [];
  // Upright panes put up for one match, exact at any angle on the map (src/raid/skirmish-arena.js):
  // a shutter stops bodies, bullets and sight, an air wall bodies alone, and a curtain (`out`: the way
  // through it) lets bodies out and never back in, and no shot or look either way.
  const panes = [], screens = [];
  const floors = new SpatialHash3D({ cellSize: 8 }), ceilings = new SpatialHash3D({ cellSize: 8 });
  const candidates = [], floorCandidates = [], ceilingCandidates = [];
  const query = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  const counters = { queries: 0, candidates: 0, triangleTests: 0, boxTests: 0 };
  const boundsConfig = config.bounds ?? { minX: -200, minZ: -200, maxX: 200, maxZ: 200 };
  // The perimeter walls are gone: the painted boundary ring is the play limit.
  const boundary = config.boundary?.length >= 3 ? config.boundary : null;
  const inPlay = boundary ? (x, z) => insidePolygon(boundary, x, z) : () => true;
  const hasFloors = Boolean(config.floorTriangles?.length || config.floorPatches?.length);
  let dirty = true, hasBoxSupport = false, floorMinimum = Infinity;
  // An arena's fence (src/raid/skirmish-arena.js): the edges of a convex ring with their inward
  // normals. A body that is inside stays inside and slides along it; bullets and sight pass.
  let fence = null;
  // Surfaces drawn across a walkable route come out first (map-cuts.js): sight and bullets then agree with movement.
  const ballistic = ballisticData?.triangles?.length ? createTriangleBVH(carveBallistic(ballisticData)) : null;
  const fallbackTriangles = ballistic ? null : createTriangleBVH({ triangles: [...(config.floorTriangles ?? []), ...(config.ceilingTriangles ?? [])] });
  function setQuery(x, z, minY, maxY, r = 0) {
    query.min.x = x - r; query.max.x = x + r; query.min.z = z - r; query.max.z = z + r;
    query.min.y = minY; query.max.y = Math.max(minY, maxY);
  }
  function collect(index, out) { index.query(query, out); counters.queries++; counters.candidates += out.length; return out; }
  function indexTriangles(data, index, down) {
    for (let i = 0; i + 8 < data.length; i += 9) {
      const ax = data[i], ay = data[i + 1], az = data[i + 2], bx = data[i + 3], by = data[i + 4], bz = data[i + 5], cx = data[i + 6], cy = data[i + 7], cz = data[i + 8];
      const ex = bx - ax, ey = by - ay, ez = bz - az, fx = cx - ax, fy = cy - ay, fz = cz - az;
      const nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz), normalY = ny / Math.hypot(nx, ny, nz);
      if (Math.abs(den) < 1e-9 || (down ? normalY > -.55 : normalY < .55)) continue;
      if (!down) floorMinimum = Math.min(floorMinimum, ay, by, cy);
      index.set(i, { min: { x: Math.min(ax, bx, cx), y: Math.min(ay, by, cy) - .005, z: Math.min(az, bz, cz) }, max: { x: Math.max(ax, bx, cx), y: Math.max(ay, by, cy) + .005, z: Math.max(az, bz, cz) } }, { ax, ay, az, bx, by, bz, cx, cy, cz, den });
    }
  }
  indexTriangles(config.floorTriangles ?? [], floors, false);
  indexTriangles(config.ceilingTriangles ?? [], ceilings, true);
  const api = {
    boxes,
    boundary,
    inPlay,
    bounds: { min: new Vector3(boundsConfig.minX, -40, boundsConfig.minZ), max: new Vector3(boundsConfig.maxX, 60, boundsConfig.maxZ), groundY: config.groundY ?? .4 },
    addBox(min, max, options = {}) {
      const a = min.isVector3 ? min : new Vector3(...min), b = max.isVector3 ? max : new Vector3(...max);
      const box = { ...options, min: new Vector3(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z)), max: new Vector3(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z)), surface: options.surface ?? 'concrete' };
      boxes.push(box); if (box.ballistic) shields.push(box); hasBoxSupport ||= box.walkable === true; dirty = true; return box;
    },
    removeBox(box) { const i = boxes.indexOf(box), j = shields.indexOf(box); if (j >= 0) shields.splice(j, 1); if (i >= 0) { boxes.splice(i, 1); dirty = true; } },
    // { a: [x, z], b: [x, z], minY, maxY, shots, out?: [x, z], surface? }
    addPane({ a, b, minY, maxY, shots = false, out = null, surface = 'metal' }) {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / length, tz = (b[1] - a[1]) / length;
      const side = out && out[0] * -tz + out[1] * tx < 0 ? -1 : 1;
      const pane = { x: a[0], z: a[1], tx, tz, nx: -tz * side, nz: tx * side, length, minY, maxY, oneWay: Boolean(out), surface };
      panes.push(pane); if (shots) screens.push(pane);
      return pane;
    },
    removePane(pane) { for (const list of [panes, screens]) { const i = list.indexOf(pane); if (i >= 0) list.splice(i, 1); } },
    build() { ensure(); api.nav.build(); },
    queryAABB(bounds, out = []) { ensure(); return boxIndex.query(bounds, out); },
    raycast(origin, direction, maxDistance = 500) {
      ensure();
      const hit = (ballistic ?? fallbackTriangles).raycast(origin, direction, maxDistance);
      let nearest = hit?.dist ?? maxDistance, record = hit;
      // A full ballistic mesh includes walls and rails with their real openings.
      // Proxy boxes are exclusively for movement when that mesh is supplied, except the few
      // run-time shields.
      if (!ballistic || shields.length) {
        let tested = shields;
        if (!ballistic) {
          setQuery(origin.x, origin.z, Math.min(origin.y, origin.y + direction.y * nearest), Math.max(origin.y, origin.y + direction.y * nearest));
          query.min.x = Math.min(origin.x, origin.x + direction.x * nearest); query.max.x = Math.max(origin.x, origin.x + direction.x * nearest);
          query.min.z = Math.min(origin.z, origin.z + direction.z * nearest); query.max.z = Math.max(origin.z, origin.z + direction.z * nearest);
          tested = collect(boxIndex, candidates);
        }
        for (const box of tested) {
          if (box.playerOnly) continue;
          let lo = 0, hi = nearest, axisHit = '', sign = 0;
          for (const axis of ['x', 'y', 'z']) {
            const v = direction[axis];
            if (Math.abs(v) < 1e-12) { if (origin[axis] < box.min[axis] || origin[axis] > box.max[axis]) { hi = -1; break; } continue; }
            let a = (box.min[axis] - origin[axis]) / v, b = (box.max[axis] - origin[axis]) / v, n = -1;
            if (a > b) { const c = a; a = b; b = c; n = 1; }
            if (a > lo) { lo = a; axisHit = axis; sign = n; } hi = Math.min(hi, b); if (lo > hi) break;
          }
          if (lo > 1e-5 && lo <= hi && lo < nearest) { nearest = lo; const normal = new Vector3(); normal[axisHit] = sign; record = { dist: lo, normal, surface: box.surface, box }; }
        }
      }
      for (const pane of screens) {
        const toward = direction.x * pane.nx + direction.z * pane.nz;
        if (Math.abs(toward) < 1e-9) continue;
        const dist = ((pane.x - origin.x) * pane.nx + (pane.z - origin.z) * pane.nz) / toward;
        if (dist <= 1e-5 || dist >= nearest) continue;
        const y = origin.y + direction.y * dist, along = (origin.x + direction.x * dist - pane.x) * pane.tx + (origin.z + direction.z * dist - pane.z) * pane.tz;
        if (y < pane.minY || y > pane.maxY || along < 0 || along > pane.length) continue;
        nearest = dist;
        record = { dist, normal: new Vector3(pane.nx, 0, pane.nz).multiplyScalar(toward > 0 ? -1 : 1), surface: pane.surface, pane };
      }
      return record ? { ...record, point: new Vector3().copy(direction).multiplyScalar(nearest).add(origin), normal: new Vector3().copy(record.normal), box: record.box ?? null } : null;
    },
    lineOfSight(from, to) { const direction = new Vector3().subVectors(to, from), length = direction.length(); return length < .001 || !api.raycast(from, direction.multiplyScalar(1 / length), Math.max(0, length - .05)); },
    groundHeight(x, z, maxY = 50) { return support(x, z, -100, maxY, 0); },
    supportHeight(x, z, maxY = 50, r = .28) { return support(x, z, -100, maxY, r); },
    supportHeights(x, z, minY = -10, maxY = 20, out = []) {
      ensure(); out.length = 0; setQuery(x, z, minY, maxY);
      for (const t of collect(floors, floorCandidates)) { counters.triangleTests++; const y = triangleHeight(t, x, z); if (y >= minY && y <= maxY && !out.some(n => Math.abs(n - y) < .08)) out.push(y); }
      for (const p of config.floorPatches ?? []) if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ && p.y >= minY && p.y <= maxY && !out.some(n => Math.abs(n - p.y) < .08)) out.push(p.y);
      if (!hasFloors && (config.groundY ?? 0) >= minY && (config.groundY ?? 0) <= maxY) out.push(config.groundY ?? 0);
      out.sort((a, b) => a - b);
      // Overlapping paving, trim, and stair treads are one step-height surface.
      // Retaining their buried lower faces produces thousands of isolated nodes.
      let write = 0;
      for (let i = 0; i < out.length; i++) if (i === out.length - 1 || out[i + 1] - out[i] > .425) out[write++] = out[i];
      out.length = write;
      return out;
    },
    canStand(pos, r = .32, h = 1.8) {
      ensure(); return headroom(pos.x, pos.z, pos.y, r, h);
    },
    moveCapsule(pos, vel, dt, r = .32, h = 1.8, step = true) {
      ensure();
      const state = { onGround: false, hitWall: false, hitCeil: false, surface: 'concrete' };
      const count = Math.max(1, Math.ceil(dt * 120), Math.ceil(Math.hypot(vel.x, vel.z) * dt / .12), Math.ceil(Math.abs(vel.y) * dt / .15));
      const subdt = dt / count;
      let grounded = step && vel.y <= 0;
      for (let i = 0; i < count; i++) {
        const oldX = pos.x, oldZ = pos.z, oldY = pos.y;
        const rise = grounded && vel.y <= 0 ? .42 : .035;
        setQuery(pos.x, pos.z, pos.y - .5, pos.y + h + Math.max(0, vel.y * subdt) + .42, r + Math.hypot(vel.x, vel.z) * subdt + .02);
        collect(boxIndex, candidates);
        moveAxis('x', vel.x * subdt, pos, vel, r, h, rise, candidates, state);
        moveAxis('z', vel.z * subdt, pos, vel, r, h, rise, candidates, state);
        pos.x = clamp(pos.x, boundsConfig.minX + r, boundsConfig.maxX - r); pos.z = clamp(pos.z, boundsConfig.minZ + r, boundsConfig.maxZ - r);
        if (boundary && !inPlay(pos.x, pos.z) && inPlay(oldX, oldZ)) {
          if (inPlay(pos.x, oldZ)) pos.z = oldZ; else if (inPlay(oldX, pos.z)) pos.x = oldX; else { pos.x = oldX; pos.z = oldZ; }
          state.hitWall = true;
        }
        if (fence) {
          for (let pass = 0; pass < 2; pass++) for (const edge of fence) {
            const depth = (pos.x - edge.x) * edge.nx + (pos.z - edge.z) * edge.nz - r;
            // Somebody already outside (a spectator's body, a prop) is not dragged in.
            if (depth >= 0 || (oldX - edge.x) * edge.nx + (oldZ - edge.z) * edge.nz - r < -.3) continue;
            pos.x -= edge.nx * depth; pos.z -= edge.nz * depth;
            const out = vel.x * edge.nx + vel.z * edge.nz;
            if (out < 0) { vel.x -= edge.nx * out; vel.z -= edge.nz * out; }
            state.hitWall = true;
          }
        }
        if (panes.length) for (let pass = 0; pass < 2; pass++) for (const pane of panes) {
          if (pos.y + h <= pane.minY || pos.y >= pane.maxY) continue;
          const along = (pos.x - pane.x) * pane.tx + (pos.z - pane.z) * pane.tz;
          if (along < -.02 || along > pane.length + .02) continue;
          const was = (oldX - pane.x) * pane.nx + (oldZ - pane.z) * pane.nz, now = (pos.x - pane.x) * pane.nx + (pos.z - pane.z) * pane.nz;
          // A curtain takes hold of a body before its eye is through, and holds it clear of the pane after.
          const least = pane.oneWay ? was >= -CURTAIN.grip ? Math.min(was, CURTAIN.clear) : -Infinity : was >= 0 ? r : -Infinity;
          const most = pane.oneWay || was >= 0 ? Infinity : -r;
          const push = Math.min(most, Math.max(least, now)) - now;
          if (Math.abs(push) < 1e-9) continue;
          pos.x += pane.nx * push; pos.z += pane.nz * push;
          const speed = vel.x * pane.nx + vel.z * pane.nz;
          if (speed * push < 0) { vel.x -= pane.nx * speed; vel.z -= pane.nz * speed; }
          state.hitWall = true;
        }
        const nextY = oldY + vel.y * subdt;
        let floor = support(pos.x, pos.z, Math.min(oldY - .5, nextY - .05), oldY + rise + .001, r);
        const targetFeet = vel.y <= 0 && floor >= oldY - (grounded ? .42 : .035) ? floor : oldY;
        if ((pos.x !== oldX || pos.z !== oldZ || targetFeet > oldY + .001) && !headroom(pos.x, pos.z, targetFeet, r, h)) {
          pos.x = oldX; pos.z = oldZ; state.hitWall = true;
          floor = support(pos.x, pos.z, Math.min(oldY - .5, nextY - .05), oldY + rise + .001, r);
        }
        const ceiling = ceilingHeight(pos.x, pos.z, oldY + h - .02, Math.max(oldY, nextY) + h, r);
        if (vel.y > 0 && nextY + h > ceiling) { pos.y = ceiling - h; vel.y = 0; state.hitCeil = true; grounded = false; }
        else if (vel.y <= 0 && Number.isFinite(floor) && (nextY <= floor + .001 || grounded && nextY - floor <= .42)) { pos.y = floor; vel.y = 0; grounded = true; }
        else { pos.y = nextY; grounded = false; }
      }
      state.onGround = grounded;
      if (grounded) state.surface = context.level?.groundSurfaceAt?.(pos.x, pos.z) ?? 'concrete';
      return state;
    },
    // ring: [{ x, z }] corners of a convex polygon, either way round; null takes the fence down.
    setFence(ring) {
      if (!ring || ring.length < 3) { fence = null; return; }
      let area = 0;
      for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; area += a.x * b.z - b.x * a.z; }
      const turn = area > 0 ? 1 : -1;
      fence = ring.map((a, i) => {
        const b = ring[(i + 1) % ring.length], dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
        return { x: a.x, z: a.z, nx: -dz / length * turn, nz: dx / length * turn };
      });
    },
    get fence() { return fence; },
    stats() { return { ...counters, indexedBoxes: boxIndex.size, floorTriangles: floors.size, ceilingTriangles: ceilings.size, occupiedCells: boxIndex.cellCount + floors.cellCount + ceilings.cellCount, ballistic: ballistic?.stats() ?? fallbackTriangles.stats(), navigation: api.nav.stats() }; },
  };
  function ensure() { if (!dirty) return; boxIndex.clear(); boxes.forEach((b, i) => boxIndex.set(i, b, b)); dirty = false; }
  function support(x, z, minY, maxY, r) {
    ensure(); let best = !hasFloors && (config.groundY ?? 0) <= maxY ? config.groundY ?? 0 : -Infinity;
    // A downward support query need not visit empty hash cells below the map.
    const floorMin = Math.max(minY, floorMinimum - .01);
    if (floorMin <= maxY) {
      setQuery(x, z, floorMin, maxY, r);
      for (const t of collect(floors, floorCandidates)) for (let i = 0; i < (r ? SAMPLES.length : 1); i++) { const [ox, oz] = SAMPLES[i]; counters.triangleTests++; const y = triangleHeight(t, x + ox * r, z + oz * r); if (y <= maxY && y >= minY) best = Math.max(best, y); }
    }
    for (const p of config.floorPatches ?? []) if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ && p.y <= maxY && p.y >= minY) best = Math.max(best, p.y);
    if (!hasFloors || hasBoxSupport) {
      setQuery(x, z, minY, maxY, r);
      for (const b of collect(boxIndex, candidates)) if (!b.bulletOnly && (!hasFloors || b.walkable === true) && b.max.y <= maxY && b.max.y >= minY && overlap(x, z, b, r || .001)) best = Math.max(best, b.max.y);
    }
    return best;
  }
  function ceilingHeight(x, z, minY, maxY, r, includeBoxes = true) {
    let best = Infinity; setQuery(x, z, minY, maxY, r);
    for (const t of collect(ceilings, ceilingCandidates)) for (const [ox, oz] of SAMPLES) { counters.triangleTests++; const y = triangleHeight(t, x + ox * r, z + oz * r); if (y >= minY && y <= maxY) best = Math.min(best, y); }
    if (includeBoxes) for (const b of collect(boxIndex, candidates)) if (!b.bulletOnly && b.min.y >= minY && b.min.y <= maxY && overlap(x, z, b, r - .005)) best = Math.min(best, b.min.y);
    return best;
  }
  function headroom(x, z, y, r, h) {
    setQuery(x, z, y + .02, y + h - .005, r);
    for (const b of collect(boxIndex, candidates)) { counters.boxTests++; if (!b.bulletOnly && !(b.walkable !== false && b.max.y <= y + .425) && b.max.y > y + .025 && b.min.y < y + h - .005 && overlap(x, z, b, (b.walkable === false ? Math.min(r, .29) : r) - .005)) return false; }
    // Adjacent stair undersides within the step allowance are beneath the lifted
    // footprint; they are not a roof over the actor's head.
    return ceilingHeight(x, z, y + .425, y + h - .005, r, false) === Infinity;
  }
  function moveAxis(axis, delta, pos, vel, r, h, rise, nearby, state) {
    if (Math.abs(delta) < 1e-10) return;
    const cross = axis === 'x' ? 'z' : 'x'; let target = pos[axis] + delta;
    for (const b of nearby) {
      counters.boxTests++;
      if (b.bulletOnly || b.min.y >= pos.y + h - .005 || b.max.y <= pos.y + .015 || b.walkable !== false && b.max.y <= pos.y + rise + .001) continue;
      // Rail proxy AABBs are conservative around diagonal segments. A 29 cm
      // radius matches the campus walk controller and preserves authored gaps.
      const wallRadius = b.walkable === false ? Math.min(r, .29) : r;
      const distance = Math.max(b.min[cross] - pos[cross], 0, pos[cross] - b.max[cross]); if (distance >= wallRadius - 1e-7) continue;
      const pad = Math.sqrt(wallRadius * wallRadius - distance * distance) + .002, near = b.min[axis] - pad, far = b.max[axis] + pad;
      if (delta > 0 && pos[axis] <= near && target > near) { target = near; vel[axis] = 0; state.hitWall = true; }
      else if (delta < 0 && pos[axis] >= far && target < far) { target = far; vel[axis] = 0; state.hitWall = true; }
      else if (pos[axis] > near && pos[axis] < far && target > near && target < far && (pos[axis] < (near + far) / 2 ? delta > 0 : delta < 0)) { target = pos[axis]; vel[axis] = 0; state.hitWall = true; }
    }
    pos[axis] = target;
  }
  for (const box of config.colliders ?? []) api.addBox([box.minX, box.minY, box.minZ], [box.maxX, box.maxY, box.maxZ], { ...box, tag: box.id, surface: box.surface ?? 'concrete' });
  api.nav = createCampusNav(api, context, config);
  return api;
}
