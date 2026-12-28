// Bakes the guns that lie on the ground: public/weapons/ground/<id>.glb.
//
//   node scripts/bake-ground-guns.mjs [id ...]      after replacing a gun's GLB
//
// The guns in the hand are up to 63k triangles, 44 meshes and 14 MB. One of those per dropped gun is
// neither drawable nor loadable in the middle of a fight, so each is baked from the same model into
// one mesh with one small set of textures:
//   1. what no eye can see from outside (bolts, springs, the inside of the receiver) is dropped,
//   2. the rest is reduced to TRIANGLES by meshoptimizer, which keeps the source's own UVs,
//   3. every UV island is cut out of its texture and packed into one atlas at an even density,
//   4. the gun is laid on its right side and let settle on whatever it would rest on.
// The result is in metres: origin on the ground under the middle of the gun, muzzle to -Z, left side up.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { MeshoptSimplifier as simplifier } from "meshoptimizer";
import sharp from "sharp";
import { ARSENAL } from "../src/weapons/arsenal.js";

const TRIANGLES = 7400;
const LETTER_ERROR = 0.0004, LETTER_LIFT = 0.0004; // metres
const ATLAS = 1024, PAD = 4;
const VIEWS = 180, VIEW_SIZE = 900; // directions a gun is looked at from, and pixels along it
const OUT = "public/weapons/ground";
// Live screens and holograms: quads that only mean something in the hand.
const OVERLAY = /^(ppMask|holoUI|fpHoloUI|heatMeter|chargeMarkers|center|fpCenter|tab\d|screen|eink|cornerDetail)/i;
// Surfaces the source leaves untextured: [r, g, b (sRGB bytes), roughness, metalness].
const GLASS = [9, 14, 18, 0.1, 0.2], BRASS = [176, 132, 62, 0.36, 0.9];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// ---------------------------------------------------------------- the source model

const TYPES = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

async function readGlb(path) {
  const file = await readFile(path), end = 20 + file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, end)), bin = end + 8;
  const bytes = (id) => {
    const view = json.bufferViews[id], from = bin + (view.byteOffset || 0);
    return file.subarray(from, from + view.byteLength);
  };
  const read = (id) => {
    const a = json.accessors[id], view = json.bufferViews[a.bufferView], Type = TYPES[a.componentType];
    if (view.byteStride && view.byteStride !== WIDTH[a.type] * Type.BYTES_PER_ELEMENT || a.sparse) throw Error("Unsupported accessor in " + path);
    const from = (a.byteOffset || 0), length = a.count * WIDTH[a.type] * Type.BYTES_PER_ELEMENT;
    return new Type(Uint8Array.from(bytes(a.bufferView).subarray(from, from + length)).buffer);
  };
  return { json, bytes, read };
}

function mul(a, b) {
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
}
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

// The whole gun as one triangle soup in the view model's frame (muzzle -Z, up +Y, metres), welded.
// `skin` per vertex says which texture set (or plain colour) it is painted with.
async function readGun(def) {
  const glb = await readGlb("public" + def.url), { json } = glb;
  const skins = [], skinOf = new Map();
  const imageOf = (ref) => {
    if (!ref) return null;
    const texture = json.textures[ref.index];
    return texture.source ?? texture.extensions.EXT_texture_webp.source;
  };
  // Parts share textures but each part's copy is embedded again: the bytes tell which are the same.
  const same = new Map();
  const canonical = (id) => {
    if (id === null) return null;
    const key = glb.bytes(json.images[id].bufferView).toString("latin1");
    if (!same.has(key)) same.set(key, id);
    return same.get(key);
  };
  function skinFor(name, material) {
    const pbr = material.pbrMetallicRoughness || {}, tint = pbr.baseColorFactor || [1, 1, 1, 1];
    const maps = [pbr.baseColorTexture, pbr.metallicRoughnessTexture, material.normalTexture].map((ref) => canonical(imageOf(ref)));
    let plain = null;
    if (maps[0] === null) {
      const srgb = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
      plain = /glass|vignette/i.test(name) ? GLASS : /ammo/i.test(name) ? BRASS
        : [srgb(tint[0]), srgb(tint[1]), srgb(tint[2]), pbr.roughnessFactor ?? 1, pbr.metallicFactor ?? 1];
    }
    const key = plain ? plain.join() : maps.join() + tint;
    if (!skinOf.has(key)) {
      skinOf.set(key, skins.length);
      skins.push({ plain, maps, tint, rough: pbr.roughnessFactor ?? 1, metal: pbr.metallicFactor ?? 1 });
    }
    return skinOf.get(key);
  }
  const position = [], normal = [], uv = [], skin = [], index = [], welded = new Map();
  const walk = (id, parent) => {
    const node = json.nodes[id], m = mul(parent, local(node));
    for (const part of node.mesh === undefined || OVERLAY.test(node.name) ? [] : json.meshes[node.mesh].primitives) {
      const P = glb.read(part.attributes.POSITION), N = glb.read(part.attributes.NORMAL), T = glb.read(part.attributes.TEXCOORD_0);
      const s = skinFor(node.name, json.materials[part.material]), at = [];
      // the inverse transpose, up to scale, for the normals of an evenly scaled node
      const place = (v, w) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + w * m[12 + r]);
      for (let i = 0; i < P.length / 3; i++) {
        const p = place(P.subarray(3 * i, 3 * i + 3), 1), n = unit(place(N.subarray(3 * i, 3 * i + 3), 0)), t = [T[2 * i], T[2 * i + 1]];
        const key = [s, ...p.map((v) => v.toFixed(5)), ...n.map((v) => v.toFixed(2)), ...t.map((v) => v.toFixed(5))].join();
        if (!welded.has(key)) {
          welded.set(key, skin.length);
          position.push(...p); normal.push(...n); uv.push(...t); skin.push(s);
        }
        at.push(welded.get(key));
      }
      for (const i of glb.read(part.indices)) index.push(at[i]);
    }
    for (const child of node.children || []) walk(child, m);
  };
  for (const id of json.scenes[json.scene ?? 0].nodes) walk(id, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  let near = Infinity, far = -Infinity;
  for (let i = 2; i < position.length; i += 3) { near = Math.min(near, position[i]); far = Math.max(far, position[i]); }
  // (the same turn and scale as arsenal.js loadGLB and hound-guns.js)
  const k = def.hound ? (def.id === "lever" ? 0.92 : 1) : def.length / (far - near), turn = def.hound ? 1 : -1;
  for (let i = 0; i < position.length; i += 3) {
    position[i] *= turn * k; position[i + 1] *= k; position[i + 2] *= turn * k;
    normal[i] *= turn; normal[i + 2] *= turn;
  }
  return { glb, skins, position: Float32Array.from(position), normal: Float32Array.from(normal), uv: Float32Array.from(uv), skin, index: Uint32Array.from(index) };
}

// ---------------------------------------------------------------- 1. what can be seen

// Draws the gun flat from all round and keeps the triangles that won a pixel.
function visibleOnly(gun) {
  const { position, index } = gun, seen = new Uint8Array(index.length / 3);
  let reach = 0;
  for (let i = 0; i < position.length; i++) reach = Math.max(reach, Math.abs(position[i]));
  const k = VIEW_SIZE / (reach * 2.2), S = VIEW_SIZE;
  const depth = new Float32Array(S * S), owner = new Int32Array(S * S), sx = new Float32Array(position.length / 3), sy = sx.slice(), sz = sx.slice();
  for (let v = 0; v < VIEWS; v++) {
    const y = 1 - (2 * v + 1) / VIEWS, r = Math.sqrt(1 - y * y), a = v * 2.399963;
    const ahead = [r * Math.cos(a), y, r * Math.sin(a)], right = unit(cross(Math.abs(y) > 0.95 ? [1, 0, 0] : [0, 1, 0], ahead)), up = cross(ahead, right);
    depth.fill(Infinity); owner.fill(-1);
    for (let i = 0; i < sx.length; i++) {
      const p = [position[3 * i], position[3 * i + 1], position[3 * i + 2]];
      sx[i] = dot(p, right) * k + S / 2; sy[i] = dot(p, up) * k + S / 2; sz[i] = dot(p, ahead);
    }
    for (let t = 0; t < seen.length; t++) {
      const a = index[3 * t], b = index[3 * t + 1], c = index[3 * t + 2];
      const area = (sx[b] - sx[a]) * (sy[c] - sy[a]) - (sy[b] - sy[a]) * (sx[c] - sx[a]);
      if (Math.abs(area) < 1e-7) continue;
      const x0 = Math.max(0, Math.floor(Math.min(sx[a], sx[b], sx[c]))), x1 = Math.min(S - 1, Math.ceil(Math.max(sx[a], sx[b], sx[c])));
      const y0 = Math.max(0, Math.floor(Math.min(sy[a], sy[b], sy[c]))), y1 = Math.min(S - 1, Math.ceil(Math.max(sy[a], sy[b], sy[c])));
      for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
        const u = ((sx[b] - px) * (sy[c] - py) - (sy[b] - py) * (sx[c] - px)) / area;
        const w = ((sx[c] - px) * (sy[a] - py) - (sy[c] - py) * (sx[a] - px)) / area;
        if (u < 0 || w < 0 || u + w > 1) continue;
        const z = u * sz[a] + w * sz[b] + (1 - u - w) * sz[c], cell = py * S + px;
        if (z < depth[cell]) { depth[cell] = z; owner[cell] = t; }
      }
    }
    for (const t of owner) if (t >= 0) seen[t] = 1;
  }
  gun.index = index.filter((_, i) => seen[Math.floor(i / 3)]);
}

// ---------------------------------------------------------------- 2. fewer triangles

// Lettering on some guns is cut out of thin sheets that hover over the panels. A simplifier sees
// specks and eats the letters, so the flat loose pieces are only thinned where that changes nothing.
function lettering({ position, normal, index }) {
  const parent = new Map(), pieces = new Map(), key = (i) => [0, 1, 2].map((k) => position[3 * i + k].toFixed(5)).join();
  const find = (k) => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  for (const i of index) parent.set(key(i), key(i));
  for (let t = 0; t < index.length; t += 3) for (let e = 1; e < 3; e++) parent.set(find(key(index[t + e])), find(key(index[t])));
  for (let t = 0; t < index.length; t += 3) {
    const root = find(key(index[t])), n = (i) => normal.subarray(3 * i, 3 * i + 3);
    if (!pieces.has(root)) pieces.set(root, { flat: true, facing: n(index[t]) });
    const piece = pieces.get(root);
    for (let e = 0; e < 3; e++) if (dot(piece.facing, n(index[t + e])) < 0.97) piece.flat = false;
  }
  return Uint8Array.from({ length: index.length / 3 }, (_, t) => (pieces.get(find(key(index[3 * t]))).flat ? 1 : 0));
}

function reduce(gun, target) {
  if (gun.index.length / 3 <= target) return;
  const flat = lettering(gun), split = (want) => gun.index.filter((_, i) => flat[Math.floor(i / 3)] === want);
  const count = gun.skin.length, stride = 5, attributes = new Float32Array(count * stride);
  for (let i = 0; i < count; i++) attributes.set([...gun.normal.subarray(3 * i, 3 * i + 3), gun.uv[2 * i], gun.uv[2 * i + 1]], i * stride);
  const simplify = (index, triangles, error, flags) => index.length ? simplifier.simplifyWithAttributes(index, gun.position, 3, attributes, stride,
    [0.25, 0.25, 0.25, 2, 2], null, triangles * 3, error, flags)[0] : index;
  const letters = simplify(split(1), 0, LETTER_ERROR, ["ErrorAbsolute"]), body = split(0);
  const rest = simplify(body, target - letters.length / 3, 1, ["Prune", "RegularizeLight"]);
  gun.index = Uint32Array.from([...rest, ...letters]);
  for (const i of new Set(letters)) for (let k = 0; k < 3; k++) gun.position[3 * i + k] += LETTER_LIFT * gun.normal[3 * i + k];
}

// ---------------------------------------------------------------- 3. one atlas

function islands(gun) {
  const { index, uv, position, skin } = gun, parent = new Map();
  const find = (k) => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  const key = (i) => skin[i] + ":" + uv[2 * i].toFixed(5) + "," + uv[2 * i + 1].toFixed(5);
  for (const i of index) if (!parent.has(key(i))) parent.set(key(i), key(i));
  for (let t = 0; t < index.length; t += 3) for (let e = 1; e < 3; e++) parent.set(find(key(index[t + e])), find(key(index[t])));
  const byRoot = new Map();
  for (let t = 0; t < index.length; t += 3) {
    const root = find(key(index[t]));
    let island = byRoot.get(root);
    if (!island) byRoot.set(root, (island = { skin: skin[index[t]], triangles: [], box: [Infinity, Infinity, -Infinity, -Infinity], world: 0, flat: 0 }));
    const [a, b, c] = index.subarray(t, t + 3), at = (i) => [position[3 * i], position[3 * i + 1], position[3 * i + 2]];
    island.triangles.push(t);
    island.world += Math.hypot(...cross(sub(at(b), at(a)), sub(at(c), at(a)))) / 2;
    island.flat += Math.abs((uv[2 * b] - uv[2 * a]) * (uv[2 * c + 1] - uv[2 * a + 1]) - (uv[2 * b + 1] - uv[2 * a + 1]) * (uv[2 * c] - uv[2 * a])) / 2;
    for (const i of [a, b, c]) for (let axis = 0; axis < 2; axis++) {
      island.box[axis] = Math.min(island.box[axis], uv[2 * i + axis]);
      island.box[axis + 2] = Math.max(island.box[axis + 2], uv[2 * i + axis]);
    }
  }
  const list = [...byRoot.values()];
  for (const island of list) {
    // Mirrored halves are laid out one tile over: back onto the same patch of texture.
    island.shift = [0, 1].map((axis) => Math.floor((island.box[axis] + island.box[axis + 2]) / 2));
    island.box = island.box.map((v, i) => v - island.shift[i % 2]);
  }
  return list;
}

// Islands that overlap on the texture share one patch wherever that is smaller than two.
function patches(gun, density) {
  const list = [];
  for (const island of islands(gun)) {
    const { plain, size } = gun.skins[island.skin];
    if (plain) {
      const found = list.find((patch) => patch.skin === island.skin);
      if (found) found.islands.push(island); else list.push({ skin: island.skin, plain: true, w: PAD * 2, h: PAD * 2, islands: [island] });
      continue;
    }
    const source = Math.sqrt((island.flat * size[0] * size[1]) / Math.max(1e-9, island.world));
    list.push({ skin: island.skin, box: island.box, scale: Math.min(1, density / Math.max(1e-6, source)), islands: [island] });
  }
  const area = (box, scale, size) => ((box[2] - box[0]) * size[0] * scale + 2 * PAD) * ((box[3] - box[1]) * size[1] * scale + 2 * PAD);
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < list.length; i++) for (let j = list.length - 1; j > i; j--) {
      const a = list[i], b = list[j];
      if (a.skin !== b.skin || a.plain) continue;
      const { size } = gun.skins[a.skin], scale = Math.max(a.scale, b.scale);
      const box = [Math.min(a.box[0], b.box[0]), Math.min(a.box[1], b.box[1]), Math.max(a.box[2], b.box[2]), Math.max(a.box[3], b.box[3])];
      if (area(box, scale, size) > area(a.box, a.scale, size) + area(b.box, b.scale, size)) continue;
      Object.assign(a, { box, scale, islands: a.islands.concat(b.islands) });
      list.splice(j, 1);
      merged = true;
    }
  }
  for (const patch of list) if (!patch.plain) {
    const { size } = gun.skins[patch.skin];
    patch.w = Math.ceil((patch.box[2] - patch.box[0]) * size[0] * patch.scale) + 2 * PAD;
    patch.h = Math.ceil((patch.box[3] - patch.box[1]) * size[1] * patch.scale) + 2 * PAD;
  }
  return list;
}

// Skyline packing, tallest first. False when they do not all fit.
function pack(list) {
  const sky = new Int32Array(ATLAS);
  for (const patch of [...list].sort((a, b) => b.h - a.h || b.w - a.w)) {
    let best = null;
    for (let x = 0; x + patch.w <= ATLAS; x++) {
      let y = 0;
      for (let i = x; i < x + patch.w; i++) y = Math.max(y, sky[i]);
      if (y + patch.h <= ATLAS && (!best || y < best.y)) best = { x, y };
    }
    if (!best) return false;
    Object.assign(patch, best);
    sky.fill(best.y + patch.h, best.x, best.x + patch.w);
  }
  return true;
}

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const toSrgb = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

async function atlas(gun) {
  const images = new Map();
  for (const skin of gun.skins) {
    for (const id of skin.maps) if (id !== null && !images.has(id)) {
      const { data, info } = await sharp(gun.glb.bytes(gun.glb.json.images[id].bufferView)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      images.set(id, { data, w: info.width, h: info.height });
    }
    const first = images.get(skin.maps.find((id) => id !== null));
    skin.size = first && [first.w, first.h];
  }
  let low = 100, high = 6000, list = null;
  for (let i = 0; i < 9; i++) {
    const density = Math.sqrt(low * high), tried = patches(gun, density);
    if (pack(tried)) { low = density; list = tried; } else high = density;
  }
  if (!list) throw Error(gun.id + ": the atlas is too small");

  const base = Buffer.alloc(ATLAS * ATLAS * 3, 40), rough = Buffer.alloc(ATLAS * ATLAS * 3, 128), bump = Buffer.alloc(ATLAS * ATLAS * 3, 128);
  for (let i = 2; i < bump.length; i += 3) bump[i] = 255;
  const sample = [0, 0, 0];
  function read(image, u, v) {
    const x = (u - Math.floor(u)) * image.w - 0.5, y = (v - Math.floor(v)) * image.h - 0.5;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const at = (cx, cy) => (((cy + image.h) % image.h) * image.w + ((cx + image.w) % image.w)) * 3;
    const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
    for (let k = 0; k < 3; k++) sample[k] = (image.data[a + k] * (1 - fx) + image.data[b + k] * fx) * (1 - fy) + (image.data[c + k] * (1 - fx) + image.data[d + k] * fx) * fy;
    return sample;
  }
  for (const patch of list) {
    const skin = gun.skins[patch.skin], [color, surface, normal] = skin.maps.map((id) => images.get(id));
    const n = patch.plain ? 1 : Math.min(6, Math.ceil(1 / patch.scale));
    for (let y = 0; y < patch.h; y++) for (let x = 0; x < patch.w; x++) {
      const out = ((patch.y + y) * ATLAS + patch.x + x) * 3;
      if (patch.plain) {
        for (let k = 0; k < 3; k++) base[out + k] = skin.plain[k];
        rough[out + 1] = skin.plain[3] * 255; rough[out + 2] = skin.plain[4] * 255;
        continue;
      }
      const c = [0, 0, 0], s = [0, 0, 0], m = [0, 0, 0];
      for (let i = 0; i < n * n; i++) {
        const u = patch.box[0] + (x - PAD + ((i % n) + 0.5) / n) / (skin.size[0] * patch.scale);
        const v = patch.box[1] + (y - PAD + (Math.floor(i / n) + 0.5) / n) / (skin.size[1] * patch.scale);
        if (color) { read(color, u, v); for (let k = 0; k < 3; k++) c[k] += LINEAR[Math.round(sample[k])] * skin.tint[k]; }
        if (surface) { read(surface, u, v); for (let k = 0; k < 3; k++) s[k] += sample[k]; }
        if (normal) { read(normal, u, v); for (let k = 0; k < 3; k++) m[k] += sample[k] - 127.5; }
      }
      for (let k = 0; k < 3; k++) base[out + k] = Math.min(255, Math.round(toSrgb(c[k] / (n * n))));
      rough[out + 1] = Math.min(255, (surface ? s[1] / (n * n) : 255) * skin.rough);
      rough[out + 2] = Math.min(255, (surface ? s[2] / (n * n) : 255) * skin.metal);
      if (normal) unit(m).forEach((v, k) => { bump[out + k] = Math.round(127.5 + 127.5 * v); });
    }
  }
  // One vertex can sit in two patches (a plain colour), so the vertices are laid out anew.
  const made = new Map(), index = [], from = [], uv = [];
  for (const patch of list) for (const island of patch.islands) for (const t of island.triangles) for (let e = 0; e < 3; e++) {
    const i = gun.index[t + e], key = i + ":" + patch.x + "," + patch.y;
    if (!made.has(key)) {
      const { size } = gun.skins[patch.skin];
      made.set(key, from.length);
      from.push(i);
      uv.push(...(patch.plain ? [patch.x + PAD, patch.y + PAD] : [0, 1].map((axis) =>
        (axis ? patch.y : patch.x) + PAD + (gun.uv[2 * i + axis] - island.shift[axis] - patch.box[axis]) * size[axis] * patch.scale)).map((v) => v / ATLAS));
    }
    index.push(made.get(key));
  }
  const pick = (array) => Float32Array.from(from.flatMap((i) => [...array.subarray(3 * i, 3 * i + 3)]));
  const raw = { raw: { width: ATLAS, height: ATLAS, channels: 3 } }, half = ATLAS / 2;
  return {
    density: Math.round(low), patches: list.length,
    position: pick(gun.position), normal: pick(gun.normal), uv: Float32Array.from(uv), index: Uint16Array.from(index),
    images: await Promise.all([
      sharp(base, raw).webp({ quality: 84, smartSubsample: true }).toBuffer(),
      sharp(rough, raw).resize(half, half).webp({ quality: 80 }).toBuffer(),
      sharp(bump, raw).resize(half, half).webp({ quality: 90, smartSubsample: true }).toBuffer(),
    ]),
  };
}

// ---------------------------------------------------------------- 4. lying down

// Turns the gun onto its right side, then onto the three points that would carry it: the facet of
// its underside that its middle stands over.
function layDown({ position, normal, index }) {
  const each = (turn) => {
    for (const array of [position, normal]) for (let i = 0; i < array.length; i += 3) {
      const out = turn(array[i], array[i + 1], array[i + 2]);
      array[i] = out[0]; array[i + 1] = out[1]; array[i + 2] = out[2];
    }
  };
  each((x, y, z) => [y, -x, z]);
  for (let pass = 0; pass < 3; pass++) {
    const middle = [0, 0, 0], lowest = new Map();
    let weight = 0;
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((e) => [...position.subarray(3 * index[t + e], 3 * index[t + e] + 3)]);
      const area = Math.hypot(...cross(sub(b, a), sub(c, a)));
      weight += area;
      for (let k = 0; k < 3; k++) middle[k] += (area * (a[k] + b[k] + c[k])) / 3;
    }
    for (let k = 0; k < 3; k++) middle[k] /= weight;
    for (let i = 0; i < position.length; i += 3) {
      const cell = Math.round(position[i] * 50) + ":" + Math.round(position[i + 2] * 50), p = [...position.subarray(i, i + 3)];
      if (!lowest.has(cell) || lowest.get(cell)[1] > p[1]) lowest.set(cell, p);
    }
    const under = [...lowest.values()].sort((a, b) => a[1] - b[1]).slice(0, 220);
    let up = null, best = Infinity;
    for (let i = 0; i < under.length; i++) for (let j = i + 1; j < under.length; j++) for (let k = j + 1; k < under.length; k++) {
      const a = under[i], b = under[j], c = under[k];
      const side = (p, q) => (q[0] - p[0]) * (middle[2] - p[2]) - (q[2] - p[2]) * (middle[0] - p[0]);
      const s = [side(a, b), side(b, c), side(c, a)];
      if (!(s.every((v) => v > 0) || s.every((v) => v < 0))) continue;
      let n = unit(cross(sub(b, a), sub(c, a)));
      if (n[1] < 0) n = n.map((v) => -v);
      if (n[1] < 0.6) continue;
      let sunk = 0;
      for (const p of under) { sunk = Math.min(sunk, dot(sub(p, a), n)); if (-sunk > best) break; }
      if (-sunk < best) { best = -sunk; up = n; }
    }
    if (!up) break;
    // the shortest turn that brings `up` to +Y
    const axis = cross(up, [0, 1, 0]), s = Math.hypot(...axis), c = up[1];
    if (s < 1e-5) break;
    const [ax, ay, az] = axis.map((v) => v / s);
    each((x, y, z) => {
      const along = (ax * x + ay * y + az * z) * (1 - c), turned = cross([ax, ay, az], [x, y, z]);
      return [x * c + turned[0] * s + ax * along, y * c + turned[1] * s + ay * along, z * c + turned[2] * s + az * along];
    });
  }
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i++) { box[i % 3] = Math.min(box[i % 3], position[i]); box[3 + i % 3] = Math.max(box[3 + i % 3], position[i]); }
  const shift = [(box[0] + box[3]) / 2, box[1], (box[2] + box[5]) / 2];
  for (let i = 0; i < position.length; i++) position[i] -= shift[i % 3];
  return [box[3] - box[0], box[4] - box[1], box[5] - box[2]];
}

// ---------------------------------------------------------------- the file

function writeGlb(id, gun, size) {
  const count = gun.position.length / 3, chunks = [], views = [];
  const add = (data, more = {}) => {
    const buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength), offset = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    views.push({ buffer: 0, byteOffset: offset, byteLength: buffer.length, ...more });
    chunks.push(buffer, Buffer.alloc((4 - (buffer.length % 4)) % 4));
    return views.length - 1;
  };
  const normal = new Int8Array(count * 4), uv = new Uint16Array(count * 2);
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) normal[4 * i + k] = Math.round(127 * gun.normal[3 * i + k]);
  for (let i = 0; i < uv.length; i++) uv[i] = Math.round(65535 * gun.uv[i]);
  const json = {
    asset: { version: "2.0", generator: "scripts/bake-ground-guns.mjs" },
    extensionsUsed: ["EXT_texture_webp", "KHR_mesh_quantization"], extensionsRequired: ["EXT_texture_webp", "KHR_mesh_quantization"],
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: id, mesh: 0 }],
    meshes: [{ name: id, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ name: "ground-" + id, doubleSided: true, normalTexture: { index: 2 }, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 1 } } }],
    textures: [0, 1, 2].map((source) => ({ sampler: 0, extensions: { EXT_texture_webp: { source } } })),
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    accessors: [
      { bufferView: add(gun.position), componentType: 5126, count, type: "VEC3", min: [-size[0] / 2, 0, -size[2] / 2], max: [size[0] / 2, size[1], size[2] / 2] },
      { bufferView: add(normal, { byteStride: 4 }), componentType: 5120, normalized: true, count, type: "VEC3" },
      { bufferView: add(uv), componentType: 5123, normalized: true, count, type: "VEC2" },
      { bufferView: add(gun.index), componentType: 5123, count: gun.index.length, type: "SCALAR" },
    ],
    images: gun.images.map((image) => ({ bufferView: add(image), mimeType: "image/webp" })),
    bufferViews: views,
  };
  const bin = Buffer.concat(chunks);
  json.buffers = [{ byteLength: bin.length }];
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(20), mid = Buffer.alloc(8);
  head.write("glTF"); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + bin.length, 8); head.writeUInt32LE(text.length, 12); head.write("JSON", 16);
  mid.writeUInt32LE(bin.length); mid.write("BIN\0", 4);
  return Buffer.concat([head, text, mid, bin]);
}

await simplifier.ready;
await mkdir(OUT, { recursive: true });
const wanted = process.argv.slice(2);
for (const def of ARSENAL) {
  if (wanted.length && !wanted.includes(def.id)) continue;
  const gun = await readGun(def), all = gun.index.length / 3;
  gun.id = def.id;
  visibleOnly(gun);
  const seen = gun.index.length / 3;
  reduce(gun, TRIANGLES);
  const baked = await atlas(gun), size = layDown(baked);
  const file = writeGlb(def.id, baked, size);
  await writeFile(`${OUT}/${def.id}.glb`, file);
  console.log(`${def.id}: ${all} -> ${seen} seen -> ${baked.index.length / 3} triangles, ${baked.position.length / 3} vertices, ${baked.patches} patches at ${baked.density} px/m, ` +
    `${size.map((v) => v.toFixed(3)).join(" x ")} m, ${Math.round(file.length / 1024)} KB`);
}
