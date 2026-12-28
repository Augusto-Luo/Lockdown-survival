// Movement-collision audit for the shipped map. Run after export-ballistics.py and before bake-nav.mjs:
//
//   node scripts/audit-collision.mjs            report only
//   node scripts/audit-collision.mjs --apply    also rewrite public/campus/map.json
//   ... --apply --defer-check                   leave the last walk out ...
//   node scripts/audit-collision.mjs --check-walk   ... and do it on the written map.json (another process
//                                               can bake the nav mesh meanwhile; scripts/map-chain.mjs does)
//
// It walks the map with the game's own capsule physics (0.25 m grid, crouch height, steps, drops,
// ladders) and compares where a body can stand with the visible solid geometry (ballistic.bin):
//
//   holes   solid surfaces a standing body passes through, with no collider box around them.
//           Connected uncovered surfaces big enough to be a wall are voxelised into new boxes
//           (id "AUDIT_<zone>_<n>").
//   prune   boxes and support/ceiling triangles nothing can touch: farther than a jump (apex and
//           air travel, walls ignored) from every floor a body can stand on.
//
// Hand corrections live in scripts/collision-fixes.json: boxes to drop or trim by id and bounds.
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createCampusPhysics } from "../src/world/campus-physics.js";
import { addCampusOriginalSolids, CAMPUS_ARENA } from "../src/world/campus-level.js";
import { locationLabel, zoneAt } from "../src/world/region-query.js";
import { carveBallistic } from "../src/world/map-cuts.js";
import { decodeBallistic } from "../src/world/ballistic-data.js";

const APPLY = process.argv.includes("--apply");
// LOCKDOWN_RUNTIME_DIR (absolute, or relative to the working directory) points at a staged export
const folder = process.env.LOCKDOWN_RUNTIME_DIR
  ? pathToFileURL(resolve(process.env.LOCKDOWN_RUNTIME_DIR) + "/")
  : new URL("../public/campus/", import.meta.url);
const fixesUrl = new URL("collision-fixes.json", import.meta.url);
const text = readFileSync(new URL("map.json", folder), "utf8");
const map = JSON.parse(text);
// the same cuts the game applies at load: a surface carved out of a route is not a hole to fill
const ballistic = carveBallistic(await decodeBallistic(readFileSync(new URL("ballistic.bin", folder))));
const fixes = existsSync(fixesUrl) ? JSON.parse(readFileSync(fixesUrl, "utf8")) : { drop: [], add: [] };
const log = (...a) => console.log(`[audit ${((performance.now() - T0) / 1000).toFixed(1).padStart(6)}s]`, ...a);
const T0 = performance.now();

const RADIUS = 0.32, STAND = 1.8, CROUCH = 1.15, STEP = 0.25;
const JUMP_APEX = 5.2, JUMP_REACH = 9.5; // player.js: apex height, and air travel at sprint speed with margin
const AUDIT_PREFIX = "AUDIT_";
const MIN_HEIGHT = 1; // metres of unbroken height in one voxel column that make a surface a wall
// --only=minX,minZ,maxX,maxZ confines the walk to a rectangle for a quick look at one place (never applies).
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").map(Number);
const CONFINED = ONLY.length === 4;
// a region export (scripts/map-chain.mjs): the same rectangle for the walk, routes that leave it are not
// probed and nothing is pruned (that only makes the shipped file smaller)
const REGION = (process.env.LOCKDOWN_REGION || "").split(",").map(Number);
const RECT = CONFINED ? ONLY : REGION.length === 4 ? REGION : null;
const PRUNE = !process.argv.includes("--no-prune") && !RECT;

// ---------------------------------------------------------------- hand fixes, then the physics the game builds
const inBox = (c, b) => c.minX >= b.minX - 1e-6 && c.maxX <= b.maxX + 1e-6 && c.minY >= b.minY - 1e-6 &&
  c.maxY <= b.maxY + 1e-6 && c.minZ >= b.minZ - 1e-6 && c.maxZ <= b.maxZ + 1e-6;
const before = map.colliders.length;
map.colliders = map.colliders.filter((c) => !String(c.id).startsWith(AUDIT_PREFIX) && !c.fix);
const regenerated = before - map.colliders.length;
let dropped = 0;
for (const rule of fixes.drop || []) {
  const keep = map.colliders.filter((c) => !(String(c.id).includes(rule.id) && (!rule.within || inBox(c, rule.within))));
  rule.matched = map.colliders.length - keep.length;
  dropped += rule.matched;
  map.colliders = keep;
}
// cut: remove the slice of matching boxes between two planes on one axis (an opening in a rail)
let cutCount = 0;
for (const rule of fixes.cut || []) {
  const lo = `min${rule.axis}`, hi = `max${rule.axis}`, next = [];
  rule.matched = 0;
  for (const c of map.colliders) {
    const touches = String(c.id).includes(rule.id) && c[hi] > rule.from && c[lo] < rule.to &&
      (!rule.within || (c.maxX > rule.within.minX && c.minX < rule.within.maxX && c.maxY > rule.within.minY && c.minY < rule.within.maxY && c.maxZ > rule.within.minZ && c.minZ < rule.within.maxZ));
    if (!touches) { next.push(c); continue; }
    rule.matched++;
    if (c[lo] < rule.from - 0.02) next.push({ ...c, [hi]: rule.from });
    if (c[hi] > rule.to + 0.02) next.push({ ...c, [lo]: rule.to });
  }
  cutCount += rule.matched;
  map.colliders = next;
}
for (const box of fixes.add || []) map.colliders.push({ ...box, fix: true });
// openCeilings: cut a rectangular hole (x, z) out of the ceiling triangles in a height band, for a
// stair that rises through a slab the source mesh never notched.
function clip(polygon, axis, limit, keepBelow) {
  const out = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const ina = keepBelow ? a[axis] <= limit : a[axis] >= limit, inb = keepBelow ? b[axis] <= limit : b[axis] >= limit;
    if (ina) out.push(a);
    if (ina !== inb) { const t = (limit - a[axis]) / (b[axis] - a[axis]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
  }
  return out;
}
let ceilingCuts = 0;
for (const rule of fixes.openCeilings || []) {
  const src = map.ceilingTriangles, out = [];
  rule.matched = 0;
  for (let o = 0; o + 8 < src.length; o += 9) {
    const poly = [[src[o], src[o + 1], src[o + 2]], [src[o + 3], src[o + 4], src[o + 5]], [src[o + 6], src[o + 7], src[o + 8]]];
    const ys = poly.map((v) => v[1]), xs = poly.map((v) => v[0]), zs = poly.map((v) => v[2]);
    if (Math.max(...ys) < rule.minY || Math.min(...ys) > rule.maxY || Math.max(...xs) <= rule.minX || Math.min(...xs) >= rule.maxX || Math.max(...zs) <= rule.minZ || Math.min(...zs) >= rule.maxZ) {
      for (let i = 0; i < 9; i++) out.push(src[o + i]);
      continue;
    }
    rule.matched++;
    const middle = clip(clip(poly, 0, rule.minX, false), 0, rule.maxX, true);
    for (const piece of [clip(poly, 0, rule.minX, true), clip(poly, 0, rule.maxX, false), clip(middle, 2, rule.minZ, true), clip(middle, 2, rule.maxZ, false)])
      for (let i = 1; i + 1 < piece.length; i++) {
        const tri3 = [piece[0], piece[i], piece[i + 1]];
        const area = Math.hypot((tri3[1][0] - tri3[0][0]) * (tri3[2][2] - tri3[0][2]) - (tri3[1][2] - tri3[0][2]) * (tri3[2][0] - tri3[0][0]));
        if (area > 1e-6) for (const v of tri3) out.push(Math.round(v[0] * 1e4) / 1e4, Math.round(v[1] * 1e4) / 1e4, Math.round(v[2] * 1e4) / 1e4);
      }
  }
  ceilingCuts += rule.matched;
  map.ceilingTriangles = out;
}
log(`colliders ${before}; removed ${regenerated} from an earlier audit; hand fixes dropped ${dropped}, added ${(fixes.add || []).length}`);
for (const rule of [...(fixes.drop || []), ...(fixes.cut || []), ...(fixes.openCeilings || [])]) if (!rule.matched) log(`  note: fix rule matched nothing (already applied to this map.json, or stale): ${rule.why || JSON.stringify(rule)}`);
log(`  cut rules trimmed ${cutCount} boxes; ceiling openings cut ${ceilingCuts} triangles`);

function buildPhysics(colliders) {
  const config = { ...map, colliders: colliders.map((c) => ({ ...c })), bounds: map.bounds || CAMPUS_ARENA, navData: null };
  addCampusOriginalSolids(config);
  return createCampusPhysics({}, config);
}

// ---------------------------------------------------------------- walk the map
const key = (ix, iz) => (ix + 4096) * 8192 + (iz + 4096);
function walk(physics, seeds) {
  const columns = new Map(); // key -> [y, ...]
  const nodes = []; // [x, y, z]
  const queue = [];
  const pos = { x: 0, y: 0, z: 0 }, vel = { x: 0, y: 0, z: 0 };
  function visit(ix, iz, y) {
    if (RECT && (ix * STEP < RECT[0] || iz * STEP < RECT[1] || ix * STEP > RECT[2] || iz * STEP > RECT[3])) return;
    const k = key(ix, iz);
    let ys = columns.get(k);
    if (!ys) columns.set(k, (ys = []));
    for (const other of ys) if (Math.abs(other - y) < 0.3) return;
    ys.push(y);
    nodes.push(ix * STEP, y, iz * STEP);
    queue.push(ix, iz, y);
  }
  for (const seed of seeds) {
    const ix = Math.round(seed.x / STEP), iz = Math.round(seed.z / STEP);
    const y = physics.supportHeight(ix * STEP, iz * STEP, seed.y + 0.6, RADIUS);
    if (Number.isFinite(y) && physics.canStand({ x: ix * STEP, y, z: iz * STEP }, RADIUS, CROUCH)) visit(ix, iz, y);
  }
  const ladders = (map.ladders || []).map((l) => ({
    bottom: { x: l.x, y: l.bottom, z: l.z }, top: { x: l.exitX, y: l.top, z: l.exitZ }, radius: l.radius + 0.4,
  }));
  for (let head = 0; head < queue.length; head += 3) {
    const ix = queue[head], iz = queue[head + 1], y = queue[head + 2];
    const x = ix * STEP, z = iz * STEP;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      pos.x = x; pos.y = y; pos.z = z;
      vel.x = dx * 12; vel.y = 0; vel.z = dz * 12;
      const state = physics.moveCapsule(pos, vel, STEP / 12, RADIUS, CROUCH, true);
      if (Math.abs(pos.x - (x + dx * STEP)) > 0.02 || Math.abs(pos.z - (z + dz * STEP)) > 0.02) continue;
      let ny = pos.y;
      if (!state.onGround) {
        ny = physics.supportHeight(pos.x, pos.z, pos.y + 0.01, RADIUS);
        if (!Number.isFinite(ny) || ny < -60 || !physics.canStand({ x: pos.x, y: ny, z: pos.z }, RADIUS, CROUCH)) continue;
      }
      visit(ix + dx, iz + dz, ny);
    }
    for (const ladder of ladders)
      for (const [from, to] of [[ladder.bottom, ladder.top], [ladder.top, ladder.bottom]])
        if (Math.hypot(from.x - x, from.z - z) < ladder.radius && Math.abs(from.y - y) < 1.2) {
          const tx = Math.round(to.x / STEP), tz = Math.round(to.z / STEP);
          const ty = physics.supportHeight(tx * STEP, tz * STEP, to.y + 0.6, RADIUS);
          if (Number.isFinite(ty)) visit(tx, tz, ty);
        }
  }
  return { columns, nodes: Float32Array.from(nodes) };
}

// Routes that must stay walkable (collision-fixes.json "probes"): the capsule is steered along the
// waypoints at walking speed, standing height; a probe fails when it stops short of the last one.
function probe(physics, route) {
  const pos = { x: route.path[0][0], y: route.path[0][1], z: route.path[0][2] }, vel = { x: 0, y: 0, z: 0 };
  pos.y = physics.supportHeight(pos.x, pos.z, pos.y + 0.6, RADIUS);
  for (const [tx, , tz] of route.path.slice(1)) {
    for (let tick = 0; tick < 2400; tick++) {
      const dx = tx - pos.x, dz = tz - pos.z, d = Math.hypot(dx, dz);
      if (d < 0.15) break;
      vel.x = (dx / d) * 3.8; vel.z = (dz / d) * 3.8; vel.y = Math.min(vel.y, 0) - 21 / 60;
      const state = physics.moveCapsule(pos, vel, 1 / 60, RADIUS, STAND, true);
      if (state.onGround) vel.y = 0;
    }
    if (Math.hypot(tx - pos.x, tz - pos.z) >= 0.3) return { ok: false, at: [pos.x, pos.y, pos.z].map((v) => Math.round(v * 100) / 100), target: [tx, tz] };
  }
  return { ok: true, at: [pos.x, pos.y, pos.z].map((v) => Math.round(v * 100) / 100) };
}
function runProbes(physics, label) {
  const inside = ([x, , z]) => !RECT || (x > RECT[0] + 1 && x < RECT[2] - 1 && z > RECT[1] + 1 && z < RECT[3] - 1);
  const results = (fixes.probes || []).filter((route) => route.path.every(inside)).map((route) => ({ name: route.name, ...probe(physics, route) }));
  for (const r of results) log(`  probe [${label}] ${r.ok ? "ok     " : "BLOCKED"} ${r.name} -> ${r.at}${r.ok ? "" : ` (heading for ${r.target})`}`);
  return results;
}

const seeds = [map.spawn, ...(map.landmarks || []), ...(map.ladders || []).map((l) => ({ x: l.exitX, y: l.top, z: l.exitZ })),
  ...(fixes.seeds || []).map(([x, y, z]) => ({ x, y, z }))];
if (RECT) for (let x = RECT[0] + 0.5; x < RECT[2]; x += 1) for (let z = RECT[1] + 0.5; z < RECT[3]; z += 1) for (const y of [-14, -4, 0, 4, 8]) seeds.push({ x, y, z });
if (process.argv.includes("--check-walk")) {
  // map.json as written, no hand fixes on top: pruning must not have changed where a body can walk
  const written = JSON.parse(text);
  const expected = JSON.parse(readFileSync(new URL("collision-audit.json", folder), "utf8")).walkCells[1];
  addCampusOriginalSolids(written);
  const cells = walk(createCampusPhysics({}, { ...written, bounds: written.bounds || CAMPUS_ARENA, navData: null }), seeds).nodes.length / 3;
  log(`walk check after prune: ${expected} -> ${cells} standing cells`);
  if (cells !== expected) throw new Error("pruning changed where a body can walk");
  process.exit(0);
}
let physics = buildPhysics(map.colliders);
if (process.argv.includes("--probes-only")) {
  const original = JSON.parse(text);
  addCampusOriginalSolids(original);
  runProbes(createCampusPhysics({}, { ...original, bounds: original.bounds || CAMPUS_ARENA, navData: null }), "shipped");
  runProbes(physics, "fixed");
  process.exit(0);
}
let reach = walk(physics, seeds);
log(`walkable: ${reach.nodes.length / 3} standing cells from ${seeds.length} seeds`);

// ---------------------------------------------------------------- visible solid geometry
const tri = ballistic.triangles, surfaces = ballistic.surfaces, triCount = tri.length / 9;
const CELL = 2;
function boxHash(colliders, pad) {
  const grid = new Map();
  colliders.forEach((c, i) => {
    for (let gx = Math.floor((c.minX - pad) / CELL); gx <= Math.floor((c.maxX + pad) / CELL); gx++)
      for (let gz = Math.floor((c.minZ - pad) / CELL); gz <= Math.floor((c.maxZ + pad) / CELL); gz++) {
        const k = key(gx, gz);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(i);
      }
  });
  return grid;
}
function covered(colliders, grid, x, y, z, pad) {
  for (const i of grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) || []) {
    const c = colliders[i];
    if (x >= c.minX - pad && x <= c.maxX + pad && y >= c.minY - pad && y <= c.maxY + pad && z >= c.minZ - pad && z <= c.maxZ + pad)
      return true;
  }
  return false;
}
// keepOpen (collision-fixes.json): visible surfaces the game is meant to let a body through.
const keepOpen = fixes.keepOpen || [];
// wall-like triangles (not support, not ceiling) no collider box encloses
function uncoveredWalls(colliders) {
  const grid = boxHash(colliders, 0.3);
  const out = [];
  const b = map.bounds;
  for (let t = 0; t < triCount; t++) {
    const o = t * 9;
    const ax = tri[o], ay = tri[o + 1], az = tri[o + 2], bx = tri[o + 3], by = tri[o + 4], bz = tri[o + 5], cx = tri[o + 6], cy = tri[o + 7], cz = tri[o + 8];
    const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3, mz = (az + bz + cz) / 3;
    if (mx < b.minX || mx > b.maxX || mz < b.minZ || mz > b.maxZ) continue;
    if (keepOpen.some((k) => mx >= k.minX && mx <= k.maxX && my >= k.minY && my <= k.maxY && mz >= k.minZ && mz <= k.maxZ)) continue;
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az), nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-9 || Math.abs(ny / length) > 0.55) continue;
    let open = !covered(colliders, grid, mx, my, mz, 0.3);
    for (let v = 0; v < 3 && !open; v++)
      open = !covered(colliders, grid, mx + (tri[o + v * 3] - mx) * 0.85, my + (tri[o + v * 3 + 1] - my) * 0.85, mz + (tri[o + v * 3 + 2] - mz) * 0.85, 0.3);
    if (open) out.push(t);
  }
  return out;
}

// Triangle against an axis-aligned box (separating axes: box faces, triangle normal, edge crosses).
function triangleInBox(o, cx, cy, cz, hx, hy, hz) {
  const v = [tri[o] - cx, tri[o + 1] - cy, tri[o + 2] - cz, tri[o + 3] - cx, tri[o + 4] - cy, tri[o + 5] - cz, tri[o + 6] - cx, tri[o + 7] - cy, tri[o + 8] - cz];
  const h = [hx, hy, hz];
  for (let a = 0; a < 3; a++) if (Math.min(v[a], v[a + 3], v[a + 6]) > h[a] || Math.max(v[a], v[a + 3], v[a + 6]) < -h[a]) return false;
  const e = [[v[3] - v[0], v[4] - v[1], v[5] - v[2]], [v[6] - v[3], v[7] - v[4], v[8] - v[5]], [v[0] - v[6], v[1] - v[7], v[2] - v[8]]];
  const n = [e[0][1] * e[1][2] - e[0][2] * e[1][1], e[0][2] * e[1][0] - e[0][0] * e[1][2], e[0][0] * e[1][1] - e[0][1] * e[1][0]];
  const d = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
  if (Math.abs(d) > hx * Math.abs(n[0]) + hy * Math.abs(n[1]) + hz * Math.abs(n[2])) return false;
  for (const edge of e)
    for (let a = 0; a < 3; a++) {
      const axis = a === 0 ? [0, -edge[2], edge[1]] : a === 1 ? [edge[2], 0, -edge[0]] : [-edge[1], edge[0], 0];
      const p0 = axis[0] * v[0] + axis[1] * v[1] + axis[2] * v[2], p1 = axis[0] * v[3] + axis[1] * v[4] + axis[2] * v[5], p2 = axis[0] * v[6] + axis[1] * v[7] + axis[2] * v[8];
      const r = hx * Math.abs(axis[0]) + hy * Math.abs(axis[1]) + hz * Math.abs(axis[2]);
      if (Math.min(p0, p1, p2) > r || Math.max(p0, p1, p2) < -r) return false;
    }
  return true;
}

// Uncovered walls a standing body's core passes through, grouped into connected surfaces.
function findHoles(colliders, nodes) {
  const open = uncoveredWalls(colliders);
  const grid = new Map();
  for (const t of open) {
    const o = t * 9;
    const x0 = Math.min(tri[o], tri[o + 3], tri[o + 6]), x1 = Math.max(tri[o], tri[o + 3], tri[o + 6]);
    const z0 = Math.min(tri[o + 2], tri[o + 5], tri[o + 8]), z1 = Math.max(tri[o + 2], tri[o + 5], tri[o + 8]);
    for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++)
      for (let gz = Math.floor(z0 / CELL); gz <= Math.floor(z1 / CELL); gz++) {
        const k = key(gx, gz);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(t);
      }
  }
  const hit = new Set();
  for (let n = 0; n < nodes.length; n += 3) {
    const x = nodes[n], y = nodes[n + 1], z = nodes[n + 2];
    for (const t of grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) || [])
      if (!hit.has(t) && triangleInBox(t * 9, x, y + 0.72, z, 0.1, 0.3, 0.1)) hit.add(t);
  }
  // connected surfaces among the uncovered walls (shared corners, 1 cm)
  const parent = new Map(open.map((t) => [t, t]));
  const find = (t) => {
    let root = t;
    while (parent.get(root) !== root) root = parent.get(root);
    while (parent.get(t) !== root) { const next = parent.get(t); parent.set(t, root); t = next; }
    return root;
  };
  const corner = new Map();
  for (const t of open)
    for (let v = 0; v < 3; v++) {
      const o = t * 9 + v * 3;
      const k = `${Math.round(tri[o] * 100)},${Math.round(tri[o + 1] * 100)},${Math.round(tri[o + 2] * 100)}`;
      const other = corner.get(k);
      if (other === undefined) corner.set(k, t);
      else parent.set(find(t), find(other));
    }
  const groups = new Map();
  for (const t of open) {
    const root = find(t);
    if (!groups.has(root)) groups.set(root, { triangles: [], hits: 0, area: 0, glass: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
    const g = groups.get(root), o = t * 9;
    g.triangles.push(t);
    if (hit.has(t)) g.hits++;
    if (surfaces[t] === "glass") g.glass++;
    const ux = tri[o + 3] - tri[o], uy = tri[o + 4] - tri[o + 1], uz = tri[o + 5] - tri[o + 2], wx = tri[o + 6] - tri[o], wy = tri[o + 7] - tri[o + 1], wz = tri[o + 8] - tri[o + 2];
    g.area += Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
    for (let v = 0; v < 3; v++) for (let a = 0; a < 3; a++) {
      g.min[a] = Math.min(g.min[a], tri[o + v * 3 + a]);
      g.max[a] = Math.max(g.max[a], tri[o + v * 3 + a]);
    }
  }
  return { open: open.length, hits: hit.size, groups: [...groups.values()].filter((g) => g.hits > 0) };
}

// Sampled voxel fill of a triangle set, merged greedily into boxes (physics_gen.py part_boxes).
function boxesFor(triangles) {
  const VOXEL = 0.25, cells = new Map();
  for (const t of triangles) {
    const o = t * 9;
    const edge = Math.max(Math.hypot(tri[o + 3] - tri[o], tri[o + 4] - tri[o + 1], tri[o + 5] - tri[o + 2]), Math.hypot(tri[o + 6] - tri[o], tri[o + 7] - tri[o + 1], tri[o + 8] - tri[o + 2]), Math.hypot(tri[o + 6] - tri[o + 3], tri[o + 7] - tri[o + 4], tri[o + 8] - tri[o + 5]));
    const k = Math.max(1, Math.ceil(edge / (VOXEL * 0.5)));
    for (let i = 0; i <= k; i++)
      for (let j = 0; i + j <= k; j++) {
        const u = i / k, w = j / k;
        const x = tri[o] + u * (tri[o + 3] - tri[o]) + w * (tri[o + 6] - tri[o]);
        const y = tri[o + 1] + u * (tri[o + 4] - tri[o + 1]) + w * (tri[o + 7] - tri[o + 1]);
        const z = tri[o + 2] + u * (tri[o + 5] - tri[o + 2]) + w * (tri[o + 8] - tri[o + 2]);
        const ck = `${Math.floor(x / VOXEL)},${Math.floor(y / VOXEL)},${Math.floor(z / VOXEL)}`;
        const cell = cells.get(ck);
        if (!cell) cells.set(ck, [x, y, z, x, y, z]);
        else {
          cell[0] = Math.min(cell[0], x); cell[1] = Math.min(cell[1], y); cell[2] = Math.min(cell[2], z);
          cell[3] = Math.max(cell[3], x); cell[4] = Math.max(cell[4], y); cell[5] = Math.max(cell[5], z);
        }
      }
  }
  // Keep what stands at least a metre tall in its own column: walls, posts and columns. Cables,
  // kerbs, low parapets, slab edges and truss diagonals fall short of that and stay passable.
  const columnRuns = new Map();
  for (const ck of cells.keys()) {
    const [i, j, k] = ck.split(",").map(Number);
    const column = `${i},${k}`;
    if (!columnRuns.has(column)) columnRuns.set(column, []);
    columnRuns.get(column).push(j);
  }
  for (const [column, js] of columnRuns) {
    js.sort((a, b) => a - b);
    const [i, k] = column.split(",").map(Number);
    for (let start = 0; start < js.length; ) {
      let end = start;
      while (end + 1 < js.length && js[end + 1] === js[end] + 1) end++;
      const height = cells.get(`${i},${js[end]},${k}`)[4] - cells.get(`${i},${js[start]},${k}`)[1];
      if (height < MIN_HEIGHT) for (let n = start; n <= end; n++) cells.delete(`${i},${js[n]},${k}`);
      start = end + 1;
    }
  }
  const taken = new Set(), boxes = [];
  const has = (i, j, k) => cells.has(`${i},${j},${k}`) && !taken.has(`${i},${j},${k}`);
  const sorted = [...cells.keys()].map((k) => k.split(",").map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0] || a[2] - b[2]);
  for (const [i, j, k] of sorted) {
    if (taken.has(`${i},${j},${k}`)) continue;
    // grow up first (walls are tall), then along x, then along z
    let j1 = j + 1;
    while (has(i, j1, k)) j1++;
    let i1 = i + 1;
    grow: for (;;) { for (let jj = j; jj < j1; jj++) if (!has(i1, jj, k)) break grow; i1++; }
    let k1 = k + 1;
    grow: for (;;) { for (let ii = i; ii < i1; ii++) for (let jj = j; jj < j1; jj++) if (!has(ii, jj, k1)) break grow; k1++; }
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let ii = i; ii < i1; ii++) for (let jj = j; jj < j1; jj++) for (let kk = k; kk < k1; kk++) {
      const ck = `${ii},${jj},${kk}`, cell = cells.get(ck);
      taken.add(ck);
      for (let a = 0; a < 3; a++) { box[a] = Math.min(box[a], cell[a]); box[a + 3] = Math.max(box[a + 3], cell[a + 3]); }
    }
    boxes.push(box);
  }
  return boxes;
}

const round = (v) => Math.round(v * 1000) / 1000;
// A new box matters only where a body can come near it: within a metre of a standing cell, from
// knee height up to the top of a jump. Buried slab sides and far-off wall tops are left out.
const nearBody = (b) => nearBodyIn(reach, b);
function nearBodyIn(reach, b) {
  for (let ix = Math.floor((b[0] - 1) / STEP); ix <= Math.ceil((b[3] + 1) / STEP); ix++)
    for (let iz = Math.floor((b[2] - 1) / STEP); iz <= Math.ceil((b[5] + 1) / STEP); iz++)
      for (const y of reach.columns.get(key(ix, iz)) || []) if (b[4] >= y + 0.3 && b[1] <= y + STAND + JUMP_APEX) return true;
  return false;
}
const report = { holes: [], skipped: [] };
const filled = [];
let holes = findHoles(map.colliders, reach.nodes);
log(`uncovered wall triangles ${holes.open}; ${holes.hits} pass through a standing body; ${holes.groups.length} connected surfaces`);
const counters = {};
for (const g of holes.groups.sort((a, b) => b.area - a.area)) {
  const size = [g.max[0] - g.min[0], g.max[1] - g.min[1], g.max[2] - g.min[2]];
  const cx = (g.min[0] + g.max[0]) / 2, cz = (g.min[2] + g.max[2]) / 2;
  const entry = {
    where: locationLabel(cx, cz, g.min[1]) || "outside zones", centre: [round(cx), round(cz)], min: g.min.map(round), max: g.max.map(round),
    area: round(g.area), triangles: g.triangles.length, bodyHits: g.hits, glass: g.glass,
  };
  const zone = zoneAt(cx, cz, g.min[1])?.code || "XX";
  const boxes = boxesFor(g.triangles).filter((b) => b[4] - b[1] >= 0.02 && nearBody(b));
  if (!boxes.length) { report.skipped.push(entry); continue; }
  counters[zone] = (counters[zone] || 0) + 1;
  const id = `${AUDIT_PREFIX}${zone}_${String(counters[zone]).padStart(2, "0")}`;
  for (const b of boxes) {
    for (const a of [0, 2]) if (b[a + 3] - b[a] < 0.04) { const mid = (b[a] + b[a + 3]) / 2; b[a] = mid - 0.02; b[a + 3] = mid + 0.02; }
    filled.push({ id, minX: round(b[0]), maxX: round(b[3]), minY: round(b[1]), maxY: round(b[4]), minZ: round(b[2]), maxZ: round(b[5]) });
  }
  report.holes.push({ id, ...entry, boxes: boxes.length });
}
log(`filled ${report.holes.length} surfaces with ${filled.length} boxes; skipped ${report.skipped.length} small ones`);
for (const h of report.holes) log(`  ${h.id}  ${h.where}  area ${h.area} m2  ${h.min.map((v) => v.toFixed(1))} .. ${h.max.map((v) => v.toFixed(1))}  boxes ${h.boxes}${h.glass ? `  glass ${h.glass}/${h.triangles}` : ""}`);

// ---------------------------------------------------------------- what nothing can touch
let colliders = [...map.colliders, ...filled];
physics = buildPhysics(colliders);
const firstReach = reach;
reach = walk(physics, seeds);
report.probes = runProbes(physics, "filled");
if (!CONFINED && report.probes.some((r) => !r.ok)) throw new Error("a route that must stay walkable is blocked");
log(`walkable after the fill: ${reach.nodes.length / 3} standing cells`);
// Standing cells lost to the fill: inside or beside a new box is expected, anything else was cut off.
{
  const grid = boxHash(filled, 1.2);
  const lost = [];
  for (let n = 0; n < firstReach.nodes.length; n += 3) {
    const x = firstReach.nodes[n], y = firstReach.nodes[n + 1], z = firstReach.nodes[n + 2];
    const ys = reach.columns.get(key(Math.round(x / STEP), Math.round(z / STEP)));
    if (ys && ys.some((other) => Math.abs(other - y) < 0.3)) continue;
    if (!covered(filled, grid, x, y + 0.9, z, 1.2)) lost.push([x, y, z]);
  }
  // cluster the cut-off cells on a 4 m grid for the report
  const clusters = new Map();
  for (const [x, y, z] of lost) {
    const k = `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
    if (!clusters.has(k)) clusters.set(k, { cells: 0, x: 0, y: 0, z: 0 });
    const c = clusters.get(k);
    c.cells++; c.x += x; c.y += y; c.z += z;
  }
  // sealed (collision-fixes.json): rooms the fill is meant to close, such as a hall with no doorway.
  const sealedIn = (x, z) => (fixes.sealed || []).find((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);
  report.cutOff = [...clusters.values()].map((c) => ({ cells: c.cells, at: [round(c.x / c.cells), round(c.y / c.cells), round(c.z / c.cells)], where: locationLabel(c.x / c.cells, c.z / c.cells, c.y / c.cells), sealed: sealedIn(c.x / c.cells, c.z / c.cells)?.name })).sort((a, b) => b.cells - a.cells);
  const stray = report.cutOff.filter((c) => !c.sealed);
  report.strayCutOffCells = stray.reduce((sum, c) => sum + c.cells, 0);
  log(`standing cells: ${firstReach.nodes.length / 3} -> ${reach.nodes.length / 3}; cut off away from new boxes: ${lost.length} in ${clusters.size} 4 m cells, ${report.strayCutOffCells} cells outside the rooms meant to be sealed`);
  for (const c of stray.slice(0, 40)) log(`  cut off: ${c.cells} cells near ${c.at}  ${c.where}`);
}
const recheck = findHoles(colliders, reach.nodes);
report.remaining = recheck.groups.filter((g) => boxesFor(g.triangles).some((b) => nearBodyIn(reach, b))).length;
log(`wall surfaces still passable after the fill: ${report.remaining}`);

let keptBoxes = colliders, floors = map.floorTriangles, ceilings = map.ceilingTriangles;
if (PRUNE) {
// Every floor a jump chain can reach, walls ignored: 1 m cells, each with the standing heights found
// on support triangles. A cell height is reachable when some reachable height within the air travel
// distance is no more than a jump apex below it (falls are free).
function jumpEnvelope() {
  const COARSE = 1, heights = new Map();
  const add = (x, y, z) => {
    const k = key(Math.floor(x / COARSE), Math.floor(z / COARSE));
    let ys = heights.get(k);
    if (!ys) heights.set(k, (ys = []));
    if (!ys.some((other) => Math.abs(other - y) < 0.5)) ys.push(y);
  };
  const f = map.floorTriangles;
  for (let o = 0; o + 8 < f.length; o += 9) {
    const x0 = Math.min(f[o], f[o + 3], f[o + 6]), x1 = Math.max(f[o], f[o + 3], f[o + 6]);
    const z0 = Math.min(f[o + 2], f[o + 5], f[o + 8]), z1 = Math.max(f[o + 2], f[o + 5], f[o + 8]);
    const y = (f[o + 1] + f[o + 4] + f[o + 7]) / 3;
    add((f[o] + f[o + 3] + f[o + 6]) / 3, y, (f[o + 2] + f[o + 5] + f[o + 8]) / 3); // narrow treads and ledges
    for (let x = Math.floor(x0) + 0.5; x < x1 + 1; x += 1) for (let z = Math.floor(z0) + 0.5; z < z1 + 1; z += 1) {
      const h = physics.supportHeight(x, z, y + 0.6, 0);
      if (Number.isFinite(h) && Math.abs(h - y) < 1.5) add(x, h, z);
    }
  }
  const reachable = new Map(); // key -> [y...]
  const queue = [];
  const mark = (ix, iz, y) => {
    const k = key(ix, iz);
    let ys = reachable.get(k);
    if (!ys) reachable.set(k, (ys = []));
    if (ys.some((other) => Math.abs(other - y) < 0.5)) return;
    ys.push(y);
    queue.push(ix, iz, y);
  };
  for (let n = 0; n < reach.nodes.length; n += 3) {
    const ix = Math.floor(reach.nodes[n] / COARSE), iz = Math.floor(reach.nodes[n + 2] / COARSE);
    mark(ix, iz, reach.nodes[n + 1]);
  }
  const R = Math.ceil(JUMP_REACH / COARSE);
  for (let head = 0; head < queue.length; head += 3) {
    const ix = queue[head], iz = queue[head + 1], y = queue[head + 2];
    for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) {
      if (dx * dx + dz * dz > R * R) continue;
      for (const h of heights.get(key(ix + dx, iz + dz)) || []) if (h <= y + JUMP_APEX) mark(ix + dx, iz + dz, h);
    }
  }
  return { reachable, COARSE };
}
const envelope = jumpEnvelope();
log(`jump envelope: ${[...envelope.reachable.values()].reduce((s, ys) => s + ys.length, 0)} reachable floor cells`);

// The highest a body gets over one cell, from any reachable floor within the air travel distance.
const topOf = new Map(), topCache = new Map();
for (const [k, ys] of envelope.reachable) topOf.set(k, Math.max(...ys.map((y) => y + JUMP_APEX + STAND)));
function topNear(ix, iz) {
  const k = key(ix, iz);
  let top = topCache.get(k);
  if (top === undefined) {
    const R = Math.ceil(JUMP_REACH / envelope.COARSE);
    top = -Infinity;
    for (let dx = -R; dx <= R; dx += 1) for (let dz = -R; dz <= R; dz += 1) {
      if (dx * dx + dz * dz > R * R) continue;
      const here = topOf.get(key(ix + dx, iz + dz));
      if (here > top) top = here;
    }
    topCache.set(k, top);
  }
  return top;
}

// Highest and lowest point a body can occupy over a footprint (padded by a body width).
function bodySpan(minX, minZ, maxX, maxZ) {
  const pad = RADIUS + 0.7, C = envelope.COARSE;
  let lo = Infinity, hi = -Infinity;
  for (let ix = Math.floor((minX - pad) / C); ix <= Math.floor((maxX + pad) / C); ix++)
    for (let iz = Math.floor((minZ - pad) / C); iz <= Math.floor((maxZ + pad) / C); iz++) {
      // any reachable floor within the air travel distance lifts a body to its apex above here
      hi = Math.max(hi, topNear(ix, iz));
      for (const y of envelope.reachable.get(key(ix, iz)) || []) lo = Math.min(lo, y);
    }
  return { lo, hi };
}
// A falling body passes every height between its launch floor and its landing floor, so the low end
// of the span over a footprint is the lowest reachable floor near it; with none, the footprint is
// only crossed in the air above `hi`'s launch floors and nothing below can be touched.
const spanCache = new Map();
function touchable(minX, minY, minZ, maxX, maxY, maxZ) {
  const k = `${Math.floor(minX)},${Math.floor(minZ)},${Math.ceil(maxX)},${Math.ceil(maxZ)}`;
  let span = spanCache.get(k);
  if (!span) spanCache.set(k, (span = bodySpan(Math.floor(minX), Math.floor(minZ), Math.ceil(maxX), Math.ceil(maxZ))));
  if (span.hi === -Infinity) return false;
  const lo = span.lo === Infinity ? span.hi - JUMP_APEX - STAND - 60 : span.lo;
  return maxY >= lo - 0.6 && minY <= span.hi + 0.2;
}
keptBoxes = colliders.filter((c) => touchable(c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ));
function keepTriangles(data) {
  const out = [];
  for (let o = 0; o + 8 < data.length; o += 9) {
    const minX = Math.min(data[o], data[o + 3], data[o + 6]), maxX = Math.max(data[o], data[o + 3], data[o + 6]);
    const minY = Math.min(data[o + 1], data[o + 4], data[o + 7]), maxY = Math.max(data[o + 1], data[o + 4], data[o + 7]);
    const minZ = Math.min(data[o + 2], data[o + 5], data[o + 8]), maxZ = Math.max(data[o + 2], data[o + 5], data[o + 8]);
    if (touchable(minX, minY, minZ, maxX, maxY, maxZ)) for (let i = 0; i < 9; i++) out.push(data[o + i]);
  }
  return out;
}
floors = keepTriangles(map.floorTriangles);
ceilings = keepTriangles(map.ceilingTriangles);
report.prune = {
  colliders: [colliders.length, keptBoxes.length],
  floorTriangles: [map.floorTriangles.length / 9, floors.length / 9],
  ceilingTriangles: [map.ceilingTriangles.length / 9, ceilings.length / 9],
};
log(`prune: colliders ${colliders.length} -> ${keptBoxes.length}, support triangles ${map.floorTriangles.length / 9} -> ${floors.length / 9}, ceiling triangles ${map.ceilingTriangles.length / 9} -> ${ceilings.length / 9}`);
const byId = {};
for (const c of colliders) if (!keptBoxes.includes(c)) byId[c.id] = (byId[c.id] || 0) + 1;
report.prunedIds = Object.entries(byId).sort((a, b) => b[1] - a[1]).slice(0, 40);

// the walk must not change when the untouchable data is gone
const after = process.argv.includes("--defer-check") ? reach : walk(createCampusPhysics({}, (() => {
  const config = { ...map, colliders: keptBoxes.map((c) => ({ ...c })), floorTriangles: floors, ceilingTriangles: ceilings, bounds: map.bounds || CAMPUS_ARENA, navData: null };
  addCampusOriginalSolids(config);
  return config;
})()), seeds);
report.walkCells = [reach.nodes.length / 3, after.nodes.length / 3];
if (after !== reach) log(`walk check after prune: ${reach.nodes.length / 3} -> ${after.nodes.length / 3} standing cells`);
if (after.nodes.length !== reach.nodes.length) throw new Error("pruning changed where a body can walk");

}
if (!CONFINED) writeFileSync(new URL("collision-audit.json", folder), `${JSON.stringify(report, null, 1)}\n`);
if (APPLY && !CONFINED) {
  map.colliders = keptBoxes;
  map.floorTriangles = floors;
  map.ceilingTriangles = ceilings;
  // Hand cuts, ceiling openings and pruning are permanent once written, so a second run finds nothing
  // left to do there: carry the earlier totals forward instead of recording zeros.
  const earlier = map.build?.collisionAudit || {};
  const removed = (pair) => (pair ? pair[0] - pair[1] : 0);
  map.build = { ...map.build, collisionAudit: {
    filledSurfaces: report.holes.length, filledBoxes: filled.length, handDropped: dropped + (earlier.handDropped || 0),
    handCut: cutCount + (earlier.handCut || 0), ceilingOpenings: ceilingCuts + (earlier.ceilingOpenings || 0), handAdded: (fixes.add || []).length,
    pruned: {
      colliders: removed(report.prune?.colliders) + (earlier.pruned?.colliders || 0),
      floorTriangles: removed(report.prune?.floorTriangles) + (earlier.pruned?.floorTriangles || 0),
      ceilingTriangles: removed(report.prune?.ceilingTriangles) + (earlier.pruned?.ceilingTriangles || 0),
    },
  } };
  const out = JSON.stringify(map);
  writeFileSync(new URL("map.json", folder), out);
  const revisionUrl = new URL("revision.json", folder);
  const revision = JSON.parse(readFileSync(revisionUrl, "utf8"));
  revision.files["map.json"] = createHash("sha256").update(out).digest("hex");
  revision.files["collision-audit.json"] = createHash("sha256").update(readFileSync(new URL("collision-audit.json", folder))).digest("hex");
  delete revision.files["nav.bin"]; // stale until bake-nav.mjs runs
  writeFileSync(revisionUrl, `${JSON.stringify(revision, null, 2)}\n`);
  log("map.json rewritten; run scripts/bake-nav.mjs next");
} else log("report only (pass --apply to rewrite map.json)");
