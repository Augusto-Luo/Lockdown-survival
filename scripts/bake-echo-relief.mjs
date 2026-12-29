// Bakes the campus in miniature that an echo post draws in the air: src/raid/echo-relief.js.
//
//   node scripts/bake-echo-relief.mjs        after the map's buildings have changed
//
// The map's own collision is looked at from above, a ray every 1.5 m. What is thinner than that
// (guys, cables, rails) is dropped; what is left is outlined at a few heights, and its roofs are cut
// into rows of short bars. The bunker is outlined by the floor there is to walk on. Whole decimetres.
import { writeFileSync } from "node:fs";
import { insidePolygon } from "../src/world/campus-physics.js";
import { campus, v } from "../tests/bounty-arena.mjs";

const CELL = 1.5, TOP = 60;
const LEVELS = [3, 8, 13, 18, 24, 32, 44];
const ROW = 3; // metres from one row of bars to the next
const HALL = -14; // the bunker's floor
const LEAST = 26, STRAIGHT = 1; // square metres an outline has to hold, metres it may be off

const { physics } = await campus(7), { boundary } = physics;
const xs = boundary.map((p) => p.x), zs = boundary.map((p) => p.z);
const x0 = Math.min(...xs) - CELL * 2, z0 = Math.min(...zs) - CELL * 2;
const nx = Math.ceil((Math.max(...xs) - x0) / CELL) + 2, nz = Math.ceil((Math.max(...zs) - z0) / CELL) + 2;

const from = v(), down = v(0, -1, 0), raw = new Float32Array(nx * nz);
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
  from.set(x0 + (i + 0.5) * CELL, TOP, z0 + (j + 0.5) * CELL);
  if (insidePolygon(boundary, from.x, from.z)) raw[j * nx + i] = Math.max(0, TOP - (physics.raycast(from, down, TOP + 4)?.dist ?? TOP));
}
const around = (field, i, j) => {
  const list = [];
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) list.push(field[Math.min(nz - 1, Math.max(0, j + b)) * nx + Math.min(nx - 1, Math.max(0, i + a))]);
  return list;
};
const height = raw.map((_, k) => around(raw, k % nx, Math.floor(k / nx)).sort((a, b) => a - b)[4]);

// Outlines of everything a mask of ones and zeros has: marching squares over it, softened, joined into loops.
function outlines(mask) {
  const soft = mask.map((_, k) => {
    const w = [1, 2, 1, 2, 4, 2, 1, 2, 1];
    return around(mask, k % nx, Math.floor(k / nx)).reduce((sum, value, n) => sum + value * w[n], 0) / 16;
  });
  const next = new Map(), at = (i, j) => soft[j * nx + i];
  const edge = (i, j, a, b) => { // where the line crosses between two corners of a square, and that side's name
    const [ia, ja] = a, [ib, jb] = b, fa = at(i + ia, j + ja), fb = at(i + ib, j + jb), t = (0.5 - fa) / (fb - fa);
    return { at: [i + ia + (ib - ia) * t, j + ja + (jb - ja) * t], key: `${2 * i + ia + ib},${2 * j + ja + jb}` };
  };
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let j = 0; j + 1 < nz; j++) for (let i = 0; i + 1 < nx; i++) {
    const inside = corners.map(([a, b]) => at(i + a, j + b) >= 0.5), enter = [], leave = [];
    for (let c = 0; c < 4; c++) {
      const d = (c + 1) % 4;
      if (inside[c] !== inside[d]) (inside[c] ? leave : enter).push(edge(i, j, corners[c], corners[d]));
    }
    leave.forEach((p, n) => next.set(p.key, [p, enter[n]]));
  }
  const loops = [];
  while (next.size) {
    const loop = [];
    for (let step = next.values().next().value; step; step = next.get(step[1].key)) {
      loop.push(step[0].at);
      next.delete(step[0].key);
    }
    loops.push(loop.map(([i, j]) => [x0 + (i + 0.5) * CELL, z0 + (j + 0.5) * CELL]));
  }
  return loops;
}
const area = (loop) => Math.abs(loop.reduce((sum, [x, z], i) => { const [u, w] = loop[(i + 1) % loop.length]; return sum + x * w - u * z; }, 0)) / 2;
function straighten(points) { // Douglas and Peucker
  if (points.length < 3) return points;
  const [ax, az] = points[0], [bx, bz] = points[points.length - 1], length = Math.hypot(bx - ax, bz - az);
  let far = 0, where = 0;
  for (let i = 1; i + 1 < points.length; i++) {
    const [x, z] = points[i], off = length > 1e-6 ? Math.abs((bx - ax) * (z - az) - (bz - az) * (x - ax)) / length : Math.hypot(x - ax, z - az);
    if (off > far) { far = off; where = i; }
  }
  return far <= STRAIGHT ? [points[0], points[points.length - 1]] : [...straighten(points.slice(0, where + 1)).slice(0, -1), ...straighten(points.slice(where))];
}
const dm = (n) => Math.round(n * 10);
const trace = (level, mask) => outlines(mask).filter((loop) => area(loop) >= LEAST)
  .map((loop) => [dm(level), ...straighten([...loop, loop[0]]).slice(0, -1).flat().map(dm)]).filter((ring) => ring.length > 6);
const rings = LEVELS.flatMap((level) => trace(level, height.map((h) => (h > level ? 1 : 0))));

const floor = new Float32Array(nx * nz);
for (const { x, y, z } of physics.nav.nodes.map((node) => node.pos || node)) {
  if (Math.abs(y - HALL) < 1.5) floor[Math.floor((z - z0) / CELL) * nx + Math.floor((x - x0) / CELL)] = 1;
}
const under = trace(HALL, floor.map((_, k) => (around(floor, k % nx, Math.floor(k / nx)).some(Boolean) ? 1 : 0)));

const roofs = [];
for (let z = z0 + ROW; z < z0 + nz * CELL; z += ROW) {
  const j = Math.floor((z - z0) / CELL);
  let start = -1, h = 0;
  for (let i = 0; i <= nx; i++) {
    const here = i < nx ? height[j * nx + i] : 0, on = here > LEVELS[0];
    if (start >= 0 && (!on || Math.abs(here - h) > 2.5)) {
      if (i - start > 2) roofs.push([dm(x0 + start * CELL), dm(x0 + i * CELL), dm(z), dm(h)]);
      start = -1;
    }
    if (on && start < 0) { start = i; h = here; }
  }
}

const lines = (list) => list.map((entry) => `  [${entry.join(",")}],`).join("\n");
writeFileSync(new URL("../src/raid/echo-relief.js", import.meta.url), `// Written by scripts/bake-echo-relief.mjs from the map's collision; do not edit. Decimetres.
// The play area's edge: x, z, x, z, ...
export const EDGE = [${boundary.flatMap((p) => [dm(p.x), dm(p.z)]).join(",")}];
// Outlines of what stands on it: the height it is cut at, then x, z, x, z, ...
export const RINGS = [
${lines(rings)}
];
// Its roofs in rows: from x to x, z, height.
export const ROOFS = [
${lines(roofs)}
];
// The bunker's floor, as RINGS.
export const UNDER = [
${lines(under)}
];
`);
console.log(`${rings.length} outlines, ${rings.reduce((n, ring) => n + (ring.length - 1) / 2, 0)} corners; ${roofs.length} bars; ${under.length} below`);
