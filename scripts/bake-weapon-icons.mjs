// Bakes the weapon icons from the weapon models themselves.
//
//   node scripts/bake-weapon-icons.mjs
//
// For every gun in the arsenal this reads its GLB (public/weapons/), flattens the mesh side-on,
// rasterises the triangles into a mask, traces the mask's outline (holes included: trigger guards,
// skeleton stocks) and writes the outlines as SVG paths to src/ui/weapon-icon-paths.js. Nothing is
// drawn by hand: when a model changes, run this again.
//
// The models are plain glTF 2.0 (float positions, no compression, no skins), so no loader is needed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ARSENAL } from "../src/weapons/arsenal.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "src/ui/weapon-icon-paths.js");

const BOX = { w: 120, h: 40 }; // the icon's viewBox
const FIT = { w: 114, h: 36 }; // the gun stays inside this, centred
const SHORTEST = 0.56; // the shortest gun is drawn at least this share of the longest one's width
const SS = 10; // mask cells per icon unit
const SPECK = 0.5; // islands smaller than this (square units) are dropped
const PINHOLE = 1.2; // holes smaller than this are filled
const SMOOTH = 0.14; // outline simplification tolerance, in units

// ---------------------------------------------------------------- glTF

function readGlb(file) {
  const data = fs.readFileSync(file);
  if (data.readUInt32LE(0) !== 0x46546c67) throw new Error(`${file}: not a GLB`);
  const jsonLength = data.readUInt32LE(12);
  const json = JSON.parse(data.toString("utf8", 20, 20 + jsonLength));
  const binAt = 20 + jsonLength + 8;
  return { json, bin: data.subarray(binAt, binAt + data.readUInt32LE(20 + jsonLength)) };
}

const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const READ = {
  5120: ["getInt8", 1], 5121: ["getUint8", 1], 5122: ["getInt16", 2],
  5123: ["getUint16", 2], 5125: ["getUint32", 4], 5126: ["getFloat32", 4],
};
function accessor({ json, bin }, index) {
  const acc = json.accessors[index], view = json.bufferViews[acc.bufferView];
  const [method, bytes] = READ[acc.componentType], width = SIZE[acc.type];
  const stride = view.byteStride || bytes * width;
  const at = bin.byteOffset + (view.byteOffset || 0) + (acc.byteOffset || 0);
  const dv = new DataView(bin.buffer, at), out = new Float64Array(acc.count * width);
  for (let i = 0; i < acc.count; i++) for (let k = 0; k < width; k++) out[i * width + k] = dv[method](i * stride + k * bytes, true);
  return out;
}

// column-major 4 x 4
const mul = (a, b) => {
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
};
function local(node) {
  if (node.matrix) return node.matrix;
  const [x, y, z, w] = node.rotation || [0, 0, 0, 1], [sx, sy, sz] = node.scale || [1, 1, 1], [tx, ty, tz] = node.translation || [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

// Every triangle of the model, side-on: [x0, y0, x1, y1, x2, y2] with the muzzle to the left and
// up at the top. The model's long axis is Z with the muzzle at +Z (src/weapons/arsenal.js).
function sideTriangles(glb) {
  const { json } = glb, out = [];
  const walk = (index, parent) => {
    const node = json.nodes[index], world = mul(parent, local(node));
    if (node.mesh !== undefined) {
      for (const prim of json.meshes[node.mesh].primitives) {
        if ((prim.mode ?? 4) !== 4) continue;
        const pos = accessor(glb, prim.attributes.POSITION);
        const flat = new Float64Array((pos.length / 3) * 2);
        for (let i = 0; i < pos.length; i += 3) {
          const x = pos[i], y = pos[i + 1], z = pos[i + 2];
          flat[(i / 3) * 2] = -(world[2] * x + world[6] * y + world[10] * z + world[14]);
          flat[(i / 3) * 2 + 1] = -(world[1] * x + world[5] * y + world[9] * z + world[13]);
        }
        const idx = prim.indices !== undefined ? accessor(glb, prim.indices) : Float64Array.from({ length: pos.length / 3 }, (_, i) => i);
        for (let i = 0; i + 2 < idx.length; i += 3) {
          out.push(flat[idx[i] * 2], flat[idx[i] * 2 + 1], flat[idx[i + 1] * 2], flat[idx[i + 1] * 2 + 1], flat[idx[i + 2] * 2], flat[idx[i + 2] * 2 + 1]);
        }
      }
    }
    for (const child of node.children || []) walk(child, world);
  };
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const index of json.scenes[json.scene ?? 0].nodes) walk(index, identity);
  return out;
}

// ---------------------------------------------------------------- mask

function rasterise(tris, share) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < tris.length; i += 2) {
    x0 = Math.min(x0, tris[i]); x1 = Math.max(x1, tris[i]);
    y0 = Math.min(y0, tris[i + 1]); y1 = Math.max(y1, tris[i + 1]);
  }
  const k = Math.min((FIT.w * share) / (x1 - x0), FIT.h / (y1 - y0)) * SS;
  const W = BOX.w * SS, H = BOX.h * SS;
  const ox = (W - (x1 - x0) * k) / 2 - x0 * k, oy = (H - (y1 - y0) * k) / 2 - y0 * k;
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < tris.length; i += 6) {
    const ax = tris[i] * k + ox, ay = tris[i + 1] * k + oy, bx = tris[i + 2] * k + ox, by = tris[i + 3] * k + oy, cx = tris[i + 4] * k + ox, cy = tris[i + 5] * k + oy;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-9) continue;
    const sign = area > 0 ? 1 : -1, slack = -1e-6;
    const left = Math.max(0, Math.floor(Math.min(ax, bx, cx))), right = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
    const top = Math.max(0, Math.floor(Math.min(ay, by, cy))), bottom = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = top; y <= bottom; y++) {
      const py = y + 0.5;
      for (let x = left; x <= right; x++) {
        const px = x + 0.5;
        if (((bx - ax) * (py - ay) - (by - ay) * (px - ax)) * sign < slack) continue;
        if (((cx - bx) * (py - by) - (cy - by) * (px - bx)) * sign < slack) continue;
        if (((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * sign < slack) continue;
        mask[y * W + x] = 1;
      }
    }
  }
  return { mask, W, H };
}

// Drops islands under `speck` cells and fills holes under `pinhole` cells.
function tidy({ mask, W, H }, speck, pinhole) {
  const seen = new Uint8Array(W * H), stack = [];
  for (let start = 0; start < W * H; start++) {
    if (seen[start]) continue;
    const value = mask[start], cells = [];
    let border = false;
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const cell = stack.pop(), x = cell % W, y = (cell - x) / W;
      cells.push(cell);
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) border = true;
      for (const next of [x > 0 ? cell - 1 : -1, x < W - 1 ? cell + 1 : -1, y > 0 ? cell - W : -1, y < H - 1 ? cell + W : -1]) {
        if (next >= 0 && !seen[next] && mask[next] === value) {
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
    if (value && cells.length < speck) for (const cell of cells) mask[cell] = 0;
    if (!value && !border && cells.length < pinhole) for (const cell of cells) mask[cell] = 1;
  }
}

// ---------------------------------------------------------------- outline

// The mask's boundary as closed loops of lattice points, the filled side on the right of travel
// (so islands and holes wind opposite ways and any fill rule cuts the holes out).
function loops({ mask, W, H }) {
  const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? mask[y * W + x] : 0);
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1]; // right, down, left, up
  const out = new Map(); // vertex -> directions still to walk
  const key = (x, y) => y * (W + 1) + x;
  const add = (x, y, dir) => {
    const k = key(x, y);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(dir);
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!mask[y * W + x]) continue;
    if (!at(x, y - 1)) add(x, y, 0);
    if (!at(x + 1, y)) add(x + 1, y, 1);
    if (!at(x, y + 1)) add(x + 1, y + 1, 2);
    if (!at(x - 1, y)) add(x, y + 1, 3);
  }
  const result = [];
  for (const [start, dirs] of out) {
    while (dirs.length) {
      const loop = [];
      let x = start % (W + 1), y = (start - x) / (W + 1), dir = dirs.pop();
      for (;;) {
        loop.push([x, y]);
        x += DX[dir]; y += DY[dir];
        const k = key(x, y);
        if (k === start) break;
        const options = out.get(k);
        // where two corners touch, turn right first: the two islands stay two loops
        const pick = [(dir + 1) % 4, dir, (dir + 3) % 4].find((d) => options.includes(d));
        options.splice(options.indexOf(pick), 1);
        dir = pick;
      }
      result.push(loop);
    }
  }
  return result;
}

function simplify(loop, tolerance) {
  // the two points furthest apart anchor the closed loop
  let a = 0, b = 0, far = -1;
  for (let i = 0; i < loop.length; i++) {
    const d = (loop[i][0] - loop[0][0]) ** 2 + (loop[i][1] - loop[0][1]) ** 2;
    if (d > far) { far = d; a = i; }
  }
  far = -1;
  for (let i = 0; i < loop.length; i++) {
    const d = (loop[i][0] - loop[a][0]) ** 2 + (loop[i][1] - loop[a][1]) ** 2;
    if (d > far) { far = d; b = i; }
  }
  const ring = [...loop.slice(a), ...loop.slice(0, a)], split = (b - a + loop.length) % loop.length;
  const reduce = (points) => {
    const keep = new Uint8Array(points.length), todo = [[0, points.length - 1]];
    keep[0] = keep[points.length - 1] = 1;
    while (todo.length) {
      const [from, to] = todo.pop(), [x0, y0] = points[from], [x1, y1] = points[to];
      const length = Math.hypot(x1 - x0, y1 - y0) || 1;
      let worst = 0, index = -1;
      for (let i = from + 1; i < to; i++) {
        const d = Math.abs((x1 - x0) * (y0 - points[i][1]) - (x0 - points[i][0]) * (y1 - y0)) / length;
        if (d > worst) { worst = d; index = i; }
      }
      if (worst > tolerance) {
        keep[index] = 1;
        todo.push([from, index], [index, to]);
      }
    }
    return points.filter((_, i) => keep[i]);
  };
  const first = reduce(ring.slice(0, split + 1)), second = reduce([...ring.slice(split), ring[0]]);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

function outline(def) {
  const tris = sideTriangles(readGlb(path.join(ROOT, "public", def.url)));
  if (def.hound) for (let i = 0; i < tris.length; i += 2) tris[i] *= -1;
  const longest = Math.max(...ARSENAL.map((gun) => gun.length));
  const raster = rasterise(tris, Math.max(SHORTEST, def.length / longest));
  tidy(raster, SPECK * SS * SS, PINHOLE * SS * SS);
  const num = (value) => String(Math.round((value / SS) * 10) / 10);
  const parts = [];
  for (const loop of loops(raster)) {
    const points = simplify(loop, SMOOTH * SS).map(([x, y]) => `${num(x)} ${num(y)}`).filter((point, i, all) => point !== all[(i + 1) % all.length]);
    if (points.length >= 3) parts.push(`M${points.join("L")}z`);
  }
  // the biggest outline first, so the file reads body, then details
  return parts.sort((p, q) => q.length - p.length).join("");
}

const lines = ARSENAL.map((def) => {
  const d = outline(def);
  console.log(`${def.id.padEnd(9)} ${String(d.split(/[ML]/).length - 1).padStart(4)} points  ${d.split("M").length - 1} outlines`);
  return `  ${def.id}: "${d}",`;
});
fs.writeFileSync(OUT, `// Generated by scripts/bake-weapon-icons.mjs from the models in public/weapons/. Do not edit by
// hand: run the script again. One side-on outline per gun, muzzle to the left, in a ${BOX.w} x ${BOX.h} box.
export const WEAPON_ICON_BOX = "0 0 ${BOX.w} ${BOX.h}";
export const WEAPON_ICON_PATHS = {
${lines.join("\n")}
};
`);
console.log(`wrote ${path.relative(ROOT, OUT)} (${fs.statSync(OUT).size} bytes)`);
