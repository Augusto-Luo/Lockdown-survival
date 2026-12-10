// Surfaces the map source draws across a route a body is meant to walk. Left alone they are seen,
// stop bullets and block sight, yet a capsule passes straight through. Each cut removes the part of
// every matching surface that lies inside its box, from the render meshes (carveGeometry), from the
// ballistic triangles (carveBallistic) and so from the collision audit, which reads the same data.
// The list is applied at load, so a fresh map export needs nothing redone.
import { BufferAttribute } from "../vendor/three-r180.js";

// The four bunker stairs (UG01-04) are copies of one another, this far apart in x and z.
const SHAFT_STEP = [-5.688, -24];
const END_WALL = [0.23, 0, 0.973]; // faces up the first flight
const HALL_WALL = [0.973, 0, -0.23]; // the hall's east wall, facing the hall
const SLAB_UNDERSIDE = [0, -1, 0];
const perShaft = (why, min, max, normal) => [0, 1, 2, 3].map((n) => ({
  why: `UG0${n + 1}: ${why}`,
  min: [min[0] + n * SHAFT_STEP[0], min[1], min[2] + n * SHAFT_STEP[1]],
  max: [max[0] + n * SHAFT_STEP[0], max[1], max[2] + n * SHAFT_STEP[1]],
  normal,
  minDot: 0.95,
}));

export const MAP_CUTS = [
  // One-sided end wall of the old stair, standing on the -3.6 m landing the route now crosses.
  // The strip above head height stays as a lintel.
  ...perShaft("end wall across the first landing", [-35.4, -4.7, -3.7], [-31.3, -1, -2.2], END_WALL),
  // The paint band along the hall's east wall runs unbroken over the corridor openings.
  ...perShaft("paint band across the corridor mouth", [-38.6, -13.65, -0.45], [-36.3, -11.15, 2.65], HALL_WALL),
  // The underside of the ground slab, 5 m down, has no opening where the second flight goes
  // through it: a ceiling that rises out of the steps as one walks down. Three boxes follow the
  // flight, which runs 13 degrees off the z axis.
  ...perShaft("ground slab across the second flight", [-31.05, -5.1, -2.0], [-29.0, -4.9, -0.1], SLAB_UNDERSIDE),
  ...perShaft("ground slab across the second flight", [-30.6, -5.1, -0.1], [-28.5, -4.9, 1.8], SLAB_UNDERSIDE),
  ...perShaft("ground slab across the second flight", [-30.1, -5.1, 1.8], [-27.75, -4.9, 3.8], SLAB_UNDERSIDE),
];

// Keeps the part of a convex polygon where sign * (v[axis] - value) >= 0. Vertices are plain arrays;
// everything after x, y, z rides along and is interpolated.
function clip(polygon, axis, value, sign) {
  const out = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const da = sign * (a[axis] - value), db = sign * (b[axis] - value);
    if (da >= 0) out.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const t = da / (da - db);
      out.push(a.map((v, k) => v + (b[k] - v) * t));
    }
  }
  return out.length >= 3 ? out : null;
}

function area(polygon) {
  let x = 0, y = 0, z = 0;
  const o = polygon[0];
  for (let i = 1; i + 1 < polygon.length; i++) {
    const a = polygon[i], b = polygon[i + 1];
    const ex = a[0] - o[0], ey = a[1] - o[1], ez = a[2] - o[2], fx = b[0] - o[0], fy = b[1] - o[1], fz = b[2] - o[2];
    x += ey * fz - ez * fy; y += ez * fx - ex * fz; z += ex * fy - ey * fx;
  }
  return Math.hypot(x, y, z) / 2;
}

// What is left of a convex polygon once the inside of a box is taken away: convex pieces, or null
// when the box takes nothing worth the name.
export function outsideBox(polygon, min, max) {
  const pieces = [];
  let rest = polygon;
  for (let axis = 0; axis < 3 && rest; axis++) {
    const below = clip(rest, axis, min[axis], -1);
    if (below) pieces.push(below);
    rest = clip(rest, axis, min[axis], 1);
    if (!rest) break;
    const above = clip(rest, axis, max[axis], 1);
    if (above) pieces.push(above);
    rest = clip(rest, axis, max[axis], -1);
  }
  if (!rest || area(rest) < 1e-5) return null;
  return pieces.filter((piece) => area(piece) > 1e-7);
}

// What the cuts leave of one triangle: convex pieces (none when it is taken whole), or null when
// no cut touches it. A surface is matched by where it is and which way it faces; one triangle can
// run through several boxes, so every matching cut gets its turn at whatever is left.
function carveTriangle(a, b, c, cuts) {
  const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], fx = c[0] - a[0], fy = c[1] - a[1], fz = c[2] - a[2];
  const nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx, length = Math.hypot(nx, ny, nz);
  if (length < 1e-12) return null;
  let pieces = [[a, b, c]], changed = false;
  for (const cut of cuts) {
    const { min, max, normal } = cut;
    if (Math.max(a[0], b[0], c[0]) <= min[0] || Math.min(a[0], b[0], c[0]) >= max[0] ||
      Math.max(a[1], b[1], c[1]) <= min[1] || Math.min(a[1], b[1], c[1]) >= max[1] ||
      Math.max(a[2], b[2], c[2]) <= min[2] || Math.min(a[2], b[2], c[2]) >= max[2]) continue;
    if (Math.abs(nx * normal[0] + ny * normal[1] + nz * normal[2]) / length < cut.minDot) continue;
    const next = [];
    for (const piece of pieces) {
      const left = outsideBox(piece, min, max);
      if (left) changed = true;
      next.push(...(left || [piece]));
    }
    pieces = next;
  }
  return changed ? pieces : null;
}

// data: { triangles: flat xyz * 3 per triangle, surfaces: one entry per triangle }. Edited in place:
// a cut triangle becomes its first remaining piece and the others are appended, so indices of
// untouched triangles stay put. Running it twice changes nothing more.
export function carveBallistic(data, cuts = MAP_CUTS) {
  const T = data?.triangles;
  if (!T?.length || !cuts.length) return data;
  const surfaces = data.surfaces, end = T.length;
  let changed = 0;
  for (let i = 0; i + 8 < end; i += 9) {
    const a = [T[i], T[i + 1], T[i + 2]], b = [T[i + 3], T[i + 4], T[i + 5]], c = [T[i + 6], T[i + 7], T[i + 8]];
    const pieces = carveTriangle(a, b, c, cuts);
    if (!pieces) continue;
    changed++;
    const fan = [];
    for (const piece of pieces) for (let k = 1; k + 1 < piece.length; k++) fan.push(piece[0], piece[k], piece[k + 1]);
    // nothing left: collapse the triangle onto its own first corner
    if (!fan.length) fan.push(a, a, a);
    for (let k = 0; k < 3; k++) for (let axis = 0; axis < 3; axis++) T[i + k * 3 + axis] = fan[k][axis];
    for (let k = 3; k < fan.length; k += 3) {
      for (let j = 0; j < 3; j++) T.push(fan[k + j][0], fan[k + j][1], fan[k + j][2]);
      if (surfaces) surfaces.push(surfaces[i / 9]);
    }
  }
  data.carved = (data.carved || 0) + changed;
  return data;
}

// A static, indexed, world-space BufferGeometry (every campus cell is one). Returns how many
// triangles were cut; the geometry is untouched when that is zero.
export function carveGeometry(geometry, cuts = MAP_CUTS) {
  const position = geometry.attributes?.position, index = geometry.index;
  if (!position || !index || !cuts.length) return 0;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const near = cuts.filter(({ min, max }) => box.max.x > min[0] && box.min.x < max[0] &&
    box.max.y > min[1] && box.min.y < max[1] && box.max.z > min[2] && box.min.z < max[2]);
  if (!near.length) return 0;
  const names = Object.keys(geometry.attributes).filter((name) => name !== "position");
  const layout = [position, ...names.map((name) => geometry.attributes[name])];
  const vertex = (i) => {
    const out = [];
    for (const attribute of layout) for (let k = 0; k < attribute.itemSize; k++) out.push(attribute.array[i * attribute.itemSize + k]);
    return out;
  };
  const source = index.array, kept = [], added = [];
  let next = position.count, changed = 0;
  for (let i = 0; i + 2 < source.length; i += 3) {
    const a = vertex(source[i]), b = vertex(source[i + 1]), c = vertex(source[i + 2]);
    const pieces = carveTriangle(a, b, c, near);
    if (!pieces) { kept.push(source[i], source[i + 1], source[i + 2]); continue; }
    changed++;
    for (const piece of pieces) {
      const first = next;
      for (const point of piece) { added.push(point); next++; }
      for (let k = 1; k + 1 < piece.length; k++) kept.push(first, first + k, first + k + 1);
    }
  }
  if (!changed) return 0;
  let offset = 0;
  for (const [slot, attribute] of layout.entries()) {
    const size = attribute.itemSize, array = new attribute.array.constructor(next * size);
    array.set(attribute.array.subarray(0, position.count * size));
    for (const [n, point] of added.entries()) for (let k = 0; k < size; k++) array[(position.count + n) * size + k] = point[offset + k];
    geometry.setAttribute(slot ? names[slot - 1] : "position", new BufferAttribute(array, size, attribute.normalized));
    offset += size;
  }
  geometry.setIndex(new BufferAttribute(next > 65535 ? new Uint32Array(kept) : new Uint16Array(kept), 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return changed;
}
