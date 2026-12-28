// Slim the exported campus model for download and for draw calls without changing how it looks.
// Reads the model tools/map/export_runtime.py wrote (campus.full.glb, never shipped) and writes the
// campus.glb the game loads. Method after the team's campus-glb-diet, kept to its lossless steps:
//
//   materials  Materials the renderer can only tell apart by colour, roughness and metalness share
//              one material; those three move into the vertices (COLOR_0, _PBR). Fewer materials
//              means fewer batches per square, so fewer draw calls. Every static batch carries
//              them, merged or not, so the renderer needs one shader variant, not two.
//   shadows    The game lets a batch cast and receive the sun's shadow by where its box lies.
//              Batches that answered differently are not merged, and each batch says which it was.
//   trees      The export repeats a tree's vertices in every square it stands in. One copy is kept.
//   geometry   Meshopt compression. Positions land on a 1/8192 m lattice shared by the whole map,
//              so vertices that met before still meet; normals are 16-bit octahedral.
//   textures   PNG to lossless WebP, checked pixel for pixel.
//
// Nothing is simplified or dropped: the triangle count is checked. Collision, bullets and the nav
// graph come from the full model and map.json and are not touched.
//
//   node scripts/diet-map.mjs        (LOCKDOWN_RUNTIME_DIR selects a map exported elsewhere)
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MeshoptEncoder } from "meshoptimizer/encoder";
import { MeshoptDecoder } from "meshoptimizer/decoder";
import sharp from "sharp";
import {
  isGlassName,
  isLeafName,
  materialKind,
} from "../src/campus-weather/material-kinds.js";
import { reaches, sunReach } from "../src/world/sun-reach.js";

const staged = process.env.LOCKDOWN_RUNTIME_DIR;
const repo = fileURLToPath(new URL("..", import.meta.url));
const folder = pathToFileURL(resolve(repo, staged || "public/campus") + "/");
// beside a scratch export, otherwise beside the blends (tools/map/common.py MODEL_SOURCE)
const sourceURL = new URL(
  "campus.full.glb",
  staged ? folder : new URL("../../lockdown-source/", import.meta.url),
);
const POSITION_BITS = 13; // 1/8192 m, 0.12 mm
const UV_BITS_MOST = 16; // fewer when the map's UVs run past 128 repeats, see uvBits below
const NORMAL_BITS = 16;
// the export's own batching rule (export_runtime.py MERGE_CELL, SMALL_CELL, SMALL_TRIS)
const MERGE_CELL = 64,
  SMALL_CELL = 128,
  SMALL_TRIS = 20000;

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const file = await readFile(sourceURL);
if (file.toString("latin1", 0, 4) !== "glTF")
  throw Error("campus.full.glb is not a GLB");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const revision = JSON.parse(
  await readFile(new URL("revision.json", folder), "utf8"),
);
if (revision.modelSourceSHA256 !== sha(file))
  throw Error(
    "campus.full.glb is not the model this map revision was exported with",
  );
const jsonLength = file.readUInt32LE(12);
const src = JSON.parse(file.toString("utf8", 20, 20 + jsonLength));
const binStart = 20 + jsonLength + 8;
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPE = {
  5121: Uint8Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
function viewBytes(index) {
  const view = src.bufferViews[index];
  if (view.byteStride) throw Error("expected tightly packed input");
  const start = binStart + (view.byteOffset || 0);
  return file.subarray(start, start + view.byteLength);
}
function read(index) {
  const a = src.accessors[index],
    Type = TYPE[a.componentType],
    length = a.count * SIZE[a.type];
  if (src.bufferViews[a.bufferView].byteStride)
    throw Error("expected tightly packed input");
  const start =
    binStart +
    (src.bufferViews[a.bufferView].byteOffset || 0) +
    (a.byteOffset || 0);
  // a copy: the file is not aligned for wide types
  return new Type(
    file.buffer.slice(
      file.byteOffset + start,
      file.byteOffset + start + length * Type.BYTES_PER_ELEMENT,
    ),
  );
}
const u8 = (array) =>
  new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
// 24 bits of mantissa hold any multiple of 1/2^bits below 2^(23 - bits): one UV lattice for the map
let uvReach = 1;
for (const mesh of src.meshes)
  for (const p of mesh.primitives)
    if (p.attributes.TEXCOORD_0 !== undefined)
      for (const v of read(p.attributes.TEXCOORD_0))
        if (Math.abs(v) > uvReach) uvReach = Math.abs(v);
const UV_BITS = Math.min(UV_BITS_MOST, 23 - Math.ceil(Math.log2(uvReach + 1)));

// ---- 1. Material classes --------------------------------------------------------------------
const instancedMaterials = new Set();
for (const node of src.nodes)
  if (node.extensions?.EXT_mesh_gpu_instancing)
    for (const p of src.meshes[node.mesh].primitives)
      instancedMaterials.add(p.material);
const texture = (t) => (t ? JSON.stringify(t) : "");
function classify(m, index) {
  const p = m.pbrMetallicRoughness || {};
  const leaf = isLeafName(m.name),
    glass = !leaf && isGlassName(m.name),
    decal = m.extras?.weatherProfile === "decal";
  // weather.js gives glass a fixed roughness and metalness and leaves a fixed roughness, and leaves
  // decals alone: only the rest read both per vertex
  const vertexPBR = !leaf && !glass && !decal;
  // Blended surfaces draw back to front, one object at a time; baked trees keep only position,
  // normal and uv (campus-level.js). Neither is merged.
  const alone = m.alphaMode === "BLEND" || instancedMaterials.has(index);
  const key = [
    alone ? index : "",
    (m.name.match(/^[A-Z]+_/) || [""])[0],
    materialKind(m.name),
    JSON.stringify(m.extras || {}),
    !!m.doubleSided,
    m.alphaMode || "",
    m.alphaCutoff ?? "",
    p.baseColorFactor?.[3] ?? 1,
    (m.emissiveFactor || [0, 0, 0]).join(),
    JSON.stringify(m.extensions || {}),
    texture(p.baseColorTexture),
    texture(p.metallicRoughnessTexture),
    texture(m.normalTexture),
    texture(m.occlusionTexture),
    texture(m.emissiveTexture),
    vertexPBR || glass ? "" : (p.metallicFactor ?? 1),
    vertexPBR || glass || leaf ? "" : (p.roughnessFactor ?? 1),
  ].join("|");
  return { key, vertexPBR };
}
const materialTriangles = new Array(src.materials.length).fill(0);
for (const mesh of src.meshes)
  for (const p of mesh.primitives)
    materialTriangles[p.material] += src.accessors[p.indices].count / 3;
const classes = [],
  classOf = [],
  classByKey = new Map();
src.materials.forEach((m, i) => {
  const { key, vertexPBR } = classify(m, i);
  if (!classByKey.has(key)) {
    classByKey.set(key, classes.length);
    classes.push({ members: [], vertexPBR });
  }
  classOf[i] = classByKey.get(key);
  classes[classOf[i]].members.push(i);
});
const colourOf = (i) =>
  (src.materials[i].pbrMetallicRoughness?.baseColorFactor || [1, 1, 1]).slice(
    0,
    3,
  );
const pbrOf = (i) => {
  const p = src.materials[i].pbrMetallicRoughness || {};
  return [p.roughnessFactor ?? 1, p.metallicFactor ?? 1];
};
const materials = classes.map((c) => {
  c.members.sort(
    (a, b) => materialTriangles[b] - materialTriangles[a] || a - b,
  );
  const lead = src.materials[c.members[0]],
    p = lead.pbrMetallicRoughness || {};
  // tree parts keep their own factors: the loader bakes them with position, normal and uv only
  const instanced = instancedMaterials.has(c.members[0]);
  c.colour = !instanced;
  c.pbr = c.vertexPBR && !instanced;
  c.uv = !!(
    p.baseColorTexture ||
    p.metallicRoughnessTexture ||
    lead.normalTexture ||
    lead.occlusionTexture ||
    lead.emissiveTexture
  );
  c.name = lead.name;
  if (instanced) return lead;
  const out = structuredClone(lead);
  // a merged class is named after its largest member, which every name test treats as the others
  if (c.members.length > 1)
    c.name = out.name = lead.name.replace(
      /^([A-Z]+_)?/,
      (_, prefix = "") => `${prefix}MIX${c.members.length}_`,
    );
  for (const i of c.members)
    if (materialKind(src.materials[i].name) !== materialKind(out.name))
      throw Error(
        `${out.name} would change how ${src.materials[i].name} is rendered`,
      );
  out.pbrMetallicRoughness ||= {};
  if (c.colour)
    out.pbrMetallicRoughness.baseColorFactor = [
      1,
      1,
      1,
      p.baseColorFactor?.[3] ?? 1,
    ];
  if (c.pbr) {
    out.pbrMetallicRoughness.roughnessFactor = 1;
    out.pbrMetallicRoughness.metallicFactor = 1;
    // weather.js multiplies the _PBR attribute in when it sees this
    out.extras = { ...out.extras, vertexPBR: true };
  }
  return out;
});

// A fingerprint of a set of triangles and what their corners carry (position, UV, colour, roughness
// and metalness). It is the same in whatever order the triangles come and whichever corner each one
// starts at, and changes if one corner moves, swaps winding or picks up another material's values.
const rotl = (x, k) => (x << k) | (x >>> (32 - k));
function fingerprint() {
  let sum = 0,
    xor = 0,
    triangles = 0;
  return {
    addMesh(index, hash) {
      for (let i = 0; i < index.length; i += 3) {
        const a = hash[index[i]],
          b = hash[index[i + 1]],
          c = hash[index[i + 2]];
        const h =
          (Math.imul(a ^ rotl(b, 13), 0x9e3779b1) +
            Math.imul(b ^ rotl(c, 13), 0x9e3779b1) +
            Math.imul(c ^ rotl(a, 13), 0x9e3779b1)) |
          0;
        sum = (sum + h) | 0;
        xor ^= Math.imul(h ^ (h >>> 15), 0x85ebca6b);
        triangles++;
      }
    },
    value: () => `${triangles}:${sum >>> 0}:${xor >>> 0}`,
  };
}
// position and uv are floats (put on the output lattices here), colour is 4 x 16 bit and pbr 4 x 8
// bit per vertex; any of the last three may be missing
function vertexHashes(count, position, uv, colour, pbr) {
  const out = new Int32Array(count),
    mix = (h, v) => Math.imul(h ^ v, 0x01000193);
  for (let i = 0; i < count; i++) {
    let h = 0x811c9dc5 | 0;
    for (let k = 0; k < 3; k++)
      h = mix(h, Math.round(position[i * 3 + k] * 2 ** POSITION_BITS));
    if (uv)
      for (let k = 0; k < 2; k++)
        h = mix(h, Math.round(uv[i * 2 + k] * 2 ** UV_BITS));
    if (colour) for (let k = 0; k < 3; k++) h = mix(h, colour[i * 4 + k]);
    if (pbr) for (let k = 0; k < 2; k++) h = mix(h, pbr[i * 4 + k]);
    out[i] = h;
  }
  return out;
}
const expected = fingerprint();
const quantised = (material) => ({
  rgb: colourOf(material).map((x) =>
    Math.round(Math.min(1, Math.max(0, x)) * 65535),
  ),
  pbr: pbrOf(material).map((x) =>
    Math.round(Math.min(1, Math.max(0, x)) * 255),
  ),
});
// what one source primitive must look like in the result
function expectPrimitive(p, index, withUV) {
  const c = classes[classOf[p.material]],
    count = src.accessors[p.attributes.POSITION].count,
    { rgb, pbr } = quantised(p.material);
  const constant = (values, width, Type) => {
    const o = new Type(count * width);
    for (let i = 0; i < count; i++) o.set(values, i * width);
    return o;
  };
  expected.addMesh(
    index,
    vertexHashes(
      count,
      read(p.attributes.POSITION),
      withUV ? read(p.attributes.TEXCOORD_0) : null,
      c.colour ? constant(rgb, 4, Uint16Array) : null,
      c.pbr ? constant(pbr, 4, Uint8Array) : null,
    ),
  );
}

// ---- 2. Batches -------------------------------------------------------------------------------
// The export names a batch by level, square size, square and material. Classes take the place of
// materials; a class big enough for the small squares has its triangles sorted into them.
//
// The game decides per batch whether it casts into the sun's shadow map and whether it is lit through
// it, by the batch's bounding box (src/world/sun-reach.js). A merged batch has a larger box than its
// parts, so parts that answered differently stay in separate batches and each batch carries the
// answer: the edge of the yard is shadowed exactly as with the model as exported.
const NAME = /^(playh|playu|play|decor)(\d+)_(-?\d+)_(-?\d+)_m\d+t?$/;
const reach = sunReach(
  JSON.parse(await readFile(new URL("map.json", folder), "utf8"))
    .undergroundStadium,
);
function sunOf(p) {
  const position = read(p.attributes.POSITION),
    box = {
      min: [Infinity, Infinity, Infinity],
      max: [-Infinity, -Infinity, -Infinity],
    };
  for (let i = 0; i < position.length; i++) {
    box.min[i % 3] = Math.min(box.min[i % 3], position[i]);
    box.max[i % 3] = Math.max(box.max[i % 3], position[i]);
  }
  return (
    (reaches(box, reach.cast) ? "c" : "") +
    (reaches(box, reach.receive) ? "r" : "")
  );
}
const levelTriangles = new Map(),
  statics = [],
  trees = [];
for (const node of src.nodes) {
  if (
    node.children ||
    node.translation ||
    node.rotation ||
    node.scale ||
    node.matrix
  )
    throw Error(`unexpected transform on ${node.name}`);
  if (node.mesh === undefined) throw Error(`empty node ${node.name}`);
  if (node.extensions?.EXT_mesh_gpu_instancing) {
    trees.push(node);
    continue;
  }
  const match = NAME.exec(node.name);
  if (!match) throw Error(`unexpected node ${node.name}`);
  const [, level, size, cx, cz] = match;
  for (const p of src.meshes[node.mesh].primitives) {
    const cls = classOf[p.material];
    // a textured material on a surface without UVs samples one texel: such surfaces stay apart
    const uv = classes[cls].uv && p.attributes.TEXCOORD_0 !== undefined;
    const key = `${level}|${cls}|${uv}`;
    levelTriangles.set(
      key,
      (levelTriangles.get(key) || 0) + src.accessors[p.indices].count / 3,
    );
    statics.push({
      level,
      size: +size,
      cx: +cx,
      cz: +cz,
      p,
      cls,
      uv,
      sun: sunOf(p),
    });
  }
}
const batches = new Map();
function batch(level, size, cx, cz, cls, uv, sun) {
  const name = `${level}${size}_${cx}_${cz}_c${cls}${uv ? "t" : ""}${sun && "_" + sun}`;
  if (!batches.has(name)) batches.set(name, { name, cls, uv, sun, parts: [] });
  return batches.get(name);
}
const stats = {
  sourceTriangles: 0,
  sourceVertices: 0,
  triangles: 0,
  vertices: 0,
  zeroNormals: 0,
  worstNormalDegrees: 0,
};
for (const { level, size, cx, cz, p, cls, uv, sun } of statics) {
  const index = read(p.indices);
  stats.sourceTriangles += index.length / 3;
  stats.sourceVertices += src.accessors[p.attributes.POSITION].count;
  expectPrimitive(p, index, uv);
  const want =
    level === "decor"
      ? size
      : levelTriangles.get(`${level}|${cls}|${uv}`) > SMALL_TRIS
        ? MERGE_CELL
        : SMALL_CELL;
  if (want === size) {
    batch(level, size, cx, cz, cls, uv, sun).parts.push({ p, index });
    continue;
  }
  if (want > size)
    throw Error("a class cannot be smaller than one of its materials");
  const position = read(p.attributes.POSITION),
    split = new Map();
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3,
      b = index[i + 1] * 3,
      c = index[i + 2] * 3;
    const x = Math.floor((position[a] + position[b] + position[c]) / 3 / want),
      z = Math.floor(
        (position[a + 2] + position[b + 2] + position[c + 2]) / 3 / want,
      );
    const key = `${x}_${z}`;
    if (!split.has(key)) split.set(key, { x, z, list: [] });
    split.get(key).list.push(index[i], index[i + 1], index[i + 2]);
  }
  for (const { x, z, list } of split.values())
    batch(level, want, x, z, cls, uv, sun).parts.push({
      p,
      index: Uint32Array.from(list),
    });
}

// ---- 3. Output buffers ------------------------------------------------------------------------
const used = new Set([
  ...(src.extensionsUsed || []),
  "EXT_meshopt_compression",
  "KHR_mesh_quantization",
]);
const required = new Set([
  ...(src.extensionsRequired || []),
  "EXT_meshopt_compression",
  "KHR_mesh_quantization",
]);
const out = {
  asset: { version: "2.0", generator: "lockdown scripts/diet-map.mjs" },
  scene: 0,
  scenes: [{ nodes: [] }],
  nodes: [],
  meshes: [],
  materials,
  accessors: [],
  bufferViews: [],
  // buffer 1 has no bytes: it is where a reader without Meshopt support would expect the plain data
  buffers: [
    { byteLength: 0 },
    {
      byteLength: 0,
      extensions: { EXT_meshopt_compression: { fallback: true } },
    },
  ],
};
const chunks = [],
  streams = {};
let binLength = 0,
  fallbackLength = 0;
function append(bytes, stream) {
  const offset = binLength;
  chunks.push(bytes);
  binLength += bytes.length;
  const pad = (4 - (binLength % 4)) % 4;
  if (pad) {
    chunks.push(new Uint8Array(pad));
    binLength += pad;
  }
  streams[stream] = (streams[stream] || 0) + bytes.length;
  return offset;
}
const checks = []; // what each compressed accessor must decode to
function compressed(
  stream,
  raw,
  count,
  stride,
  mode,
  filter,
  accessor,
  expect,
) {
  // codec version 0 is the one EXT_meshopt_compression defines
  const packed = MeshoptEncoder.encodeGltfBuffer(raw, count, stride, mode, 0);
  const extension = {
    buffer: 0,
    byteOffset: append(packed, stream),
    byteLength: packed.length,
    byteStride: stride,
    count,
    mode,
  };
  if (filter) extension.filter = filter;
  const view = {
    buffer: 1,
    byteOffset: fallbackLength,
    byteLength: count * stride,
    extensions: { EXT_meshopt_compression: extension },
  };
  if (mode === "ATTRIBUTES") {
    view.byteStride = stride;
    view.target = 34962;
  } else view.target = 34963;
  fallbackLength += count * stride + ((4 - ((count * stride) % 4)) % 4);
  out.bufferViews.push(view);
  out.accessors.push({
    bufferView: out.bufferViews.length - 1,
    count,
    ...accessor,
  });
  checks.push({
    accessor: out.accessors.length - 1,
    expect: expect ?? raw,
    mode,
    filter,
  });
  return out.accessors.length - 1;
}
function bounds(array, size) {
  const min = new Array(size).fill(Infinity),
    max = new Array(size).fill(-Infinity);
  for (let i = 0; i < array.length; i++) {
    const k = i % size;
    if (array[i] < min[k]) min[k] = array[i];
    if (array[i] > max[k]) max[k] = array[i];
  }
  return { min, max };
}
// Floats on a power-of-two lattice go through the exponential filter unchanged: 24 bits of mantissa
// hold any multiple of 1/2^bits below 2^(23 - bits).
function floats(stream, array, size, bits, withBounds) {
  const lattice = 2 ** bits,
    limit = 2 ** (23 - bits),
    exact = new Float32Array(array.length);
  for (let i = 0; i < exact.length; i++) {
    if (!(Math.abs(array[i]) < limit))
      throw Error(`${stream} value ${array[i]} does not fit the lattice`);
    exact[i] = Math.round(array[i] * lattice) / lattice + 0; // + 0: no negative zero
  }
  const count = exact.length / size;
  const filtered = MeshoptEncoder.encodeFilterExp(
    exact,
    count,
    size * 4,
    24,
    "SharedComponent",
  );
  return compressed(
    stream,
    filtered,
    count,
    size * 4,
    "ATTRIBUTES",
    "EXPONENTIAL",
    {
      componentType: 5126,
      type: `VEC${size}`,
      ...(withBounds ? bounds(exact, size) : {}),
    },
    u8(exact),
  );
}
function normals(array) {
  const count = array.length / 3,
    wide = new Float32Array(count * 4);
  for (let i = 0; i < count; i++)
    wide.set(array.subarray(i * 3, i * 3 + 3), i * 4);
  const filtered = MeshoptEncoder.encodeFilterOct(wide, count, 8, NORMAL_BITS);
  return compressed(
    "normal",
    filtered,
    count,
    8,
    "ATTRIBUTES",
    "OCTAHEDRAL",
    { componentType: 5122, normalized: true, type: "VEC3" },
    array,
  );
}
function primitive(cls, parts, withUV) {
  const c = classes[cls];
  let vertices = 0,
    corners = 0;
  const remaps = parts.map(({ p, index }) => {
    const remap = new Int32Array(
      src.accessors[p.attributes.POSITION].count,
    ).fill(-1);
    for (const i of index) if (remap[i] < 0) remap[i] = vertices++;
    corners += index.length;
    return remap;
  });
  const position = new Float32Array(vertices * 3),
    normal = new Float32Array(vertices * 3),
    uv = withUV ? new Float32Array(vertices * 2) : null,
    colour = c.colour ? new Uint16Array(vertices * 4) : null,
    pbr = c.pbr ? new Uint8Array(vertices * 4) : null,
    index = new Uint32Array(corners);
  let corner = 0;
  parts.forEach(({ p, index: list }, n) => {
    const remap = remaps[n],
      P = read(p.attributes.POSITION),
      N = read(p.attributes.NORMAL),
      U = withUV ? read(p.attributes.TEXCOORD_0) : null;
    const {
      rgb,
      pbr: [rough, metal],
    } = quantised(p.material);
    for (let i = 0; i < remap.length; i++) {
      const v = remap[i];
      if (v < 0) continue;
      position.set(P.subarray(i * 3, i * 3 + 3), v * 3);
      normal.set(N.subarray(i * 3, i * 3 + 3), v * 3);
      if (uv) uv.set(U.subarray(i * 2, i * 2 + 2), v * 2);
      if (colour) {
        colour.set(rgb, v * 4);
        colour[v * 4 + 3] = 65535;
      }
      if (pbr) {
        pbr[v * 4] = rough;
        pbr[v * 4 + 1] = metal;
      }
    }
    for (const i of list) index[corner++] = remap[i];
  });
  // order vertices and triangles for the codec and the vertex cache
  const [order, unique] = MeshoptEncoder.reorderMesh(index, true, true);
  if (unique !== vertices) throw Error("unreferenced vertex");
  const sorted = (array, size) => {
    const o = new array.constructor(array.length);
    for (let i = 0; i < vertices; i++)
      o.set(array.subarray(i * size, i * size + size), order[i] * size);
    return o;
  };
  const attributes = {
    POSITION: floats("position", sorted(position, 3), 3, POSITION_BITS, true),
    NORMAL: normals(sorted(normal, 3)),
  };
  if (uv) attributes.TEXCOORD_0 = floats("uv", sorted(uv, 2), 2, UV_BITS);
  if (colour)
    attributes.COLOR_0 = compressed(
      "colour",
      u8(sorted(colour, 4)),
      vertices,
      8,
      "ATTRIBUTES",
      null,
      { componentType: 5123, normalized: true, type: "VEC4" },
    );
  if (pbr)
    attributes._PBR = compressed(
      "pbr",
      u8(sorted(pbr, 4)),
      vertices,
      4,
      "ATTRIBUTES",
      null,
      { componentType: 5121, normalized: true, type: "VEC4" },
    );
  const small = vertices <= 65535,
    list = small ? Uint16Array.from(index) : index;
  const indices = compressed(
    "index",
    u8(list),
    list.length,
    small ? 2 : 4,
    "TRIANGLES",
    null,
    { componentType: small ? 5123 : 5125, type: "SCALAR" },
    list,
  );
  stats.vertices += vertices;
  return { attributes, indices, material: cls, mode: 4 };
}

for (const name of [...batches.keys()].sort()) {
  const b = batches.get(name);
  for (const { index } of b.parts) stats.triangles += index.length / 3;
  out.meshes.push({ name, primitives: [primitive(b.cls, b.parts, b.uv)] });
  out.nodes.push({
    name,
    mesh: out.meshes.length - 1,
    extras: {
      sunReach: { cast: b.sun.includes("c"), receive: b.sun.includes("r") },
    },
  });
  out.scenes[0].nodes.push(out.nodes.length - 1);
}
function plain(index) {
  const a = src.accessors[index],
    bytes = u8(read(index));
  out.bufferViews.push({
    buffer: 0,
    byteOffset: append(bytes, "instances"),
    byteLength: bytes.length,
  });
  out.accessors.push({
    bufferView: out.bufferViews.length - 1,
    componentType: a.componentType,
    count: a.count,
    type: a.type,
  });
  return out.accessors.length - 1;
}
const treeParts = new Map();
let treeCopies = 0;
for (const node of trees) {
  const primitives = src.meshes[node.mesh].primitives.map((p) => {
    const index = read(p.indices);
    stats.sourceTriangles += index.length / 3;
    stats.sourceVertices += src.accessors[p.attributes.POSITION].count;
    stats.triangles += index.length / 3;
    const hash = createHash("sha256").update(String(p.material));
    for (const name of Object.keys(p.attributes).sort())
      hash.update(name).update(u8(read(p.attributes[name])));
    const key = hash.update(u8(index)).digest("hex");
    if (treeParts.has(key)) treeCopies++;
    else {
      const cls = classOf[p.material],
        uv = classes[cls].uv && p.attributes.TEXCOORD_0 !== undefined;
      expectPrimitive(p, index, uv);
      treeParts.set(key, primitive(cls, [{ p, index }], uv));
    }
    return treeParts.get(key);
  });
  out.meshes.push({ name: node.name, primitives });
  out.nodes.push({
    name: node.name,
    mesh: out.meshes.length - 1,
    extensions: {
      EXT_mesh_gpu_instancing: {
        attributes: Object.fromEntries(
          Object.entries(
            node.extensions.EXT_mesh_gpu_instancing.attributes,
          ).map(([name, accessor]) => [name, plain(accessor)]),
        ),
      },
    },
  });
  out.scenes[0].nodes.push(out.nodes.length - 1);
}

// ---- 4. Textures ------------------------------------------------------------------------------
if (src.images?.length) {
  used.add("EXT_texture_webp");
  required.add("EXT_texture_webp");
  out.samplers = src.samplers;
  out.textures = src.textures.map(({ source, ...rest }) => ({
    ...rest,
    extensions: { ...rest.extensions, EXT_texture_webp: { source } },
  }));
  out.images = [];
  for (const image of src.images) {
    const png = viewBytes(image.bufferView);
    // exact: keep the colour under transparent pixels, the mipmaps blend it in at the edges
    const webp = await sharp(png)
      .webp({ lossless: true, exact: true, effort: 6 })
      .toBuffer();
    const [before, after] = await Promise.all(
      [png, webp].map((bytes) =>
        sharp(bytes).raw().toBuffer({ resolveWithObject: true }),
      ),
    );
    if (
      before.info.channels !== after.info.channels ||
      Buffer.compare(before.data, after.data)
    )
      throw Error(`${image.name} changed in conversion`);
    streams.imagesBefore = (streams.imagesBefore || 0) + png.length;
    out.bufferViews.push({
      buffer: 0,
      byteOffset: append(webp, "images"),
      byteLength: webp.length,
    });
    out.images.push({
      name: image.name,
      mimeType: "image/webp",
      bufferView: out.bufferViews.length - 1,
    });
  }
}
out.extensionsUsed = [...used];
out.extensionsRequired = [...required];
out.buffers[0].byteLength = binLength;
out.buffers[1].byteLength = fallbackLength;

let json = Buffer.from(JSON.stringify(out), "utf8");
if (json.length % 4)
  json = Buffer.concat([json, Buffer.alloc(4 - (json.length % 4), 0x20)]);
const head = Buffer.alloc(20),
  binHead = Buffer.alloc(8);
head.write("glTF", 0, "latin1");
head.writeUInt32LE(2, 4);
head.writeUInt32LE(28 + json.length + binLength, 8);
head.writeUInt32LE(json.length, 12);
head.writeUInt32LE(0x4e4f534a, 16);
binHead.writeUInt32LE(binLength, 0);
binHead.writeUInt32LE(0x004e4942, 4);
const glb = Buffer.concat([head, json, binHead, ...chunks]);

// ---- 5. Decode the result again -----------------------------------------------------------------
{
  const length = glb.readUInt32LE(12),
    again = JSON.parse(glb.toString("utf8", 20, 20 + length)),
    bin = glb.subarray(20 + length + 8);
  const decode = (index) => {
    const e =
      again.bufferViews[again.accessors[index].bufferView].extensions
        .EXT_meshopt_compression;
    const target = new Uint8Array(e.count * e.byteStride);
    MeshoptDecoder.decodeGltfBuffer(
      target,
      e.count,
      e.byteStride,
      bin.subarray(e.byteOffset, e.byteOffset + e.byteLength),
      e.mode,
      e.filter,
    );
    return target;
  };
  for (const { accessor, expect, mode, filter } of checks) {
    const a = again.accessors[accessor],
      got = decode(accessor);
    if (mode === "TRIANGLES") {
      // the index codec may start a triangle at another corner; the winding is kept
      const g = new expect.constructor(got.buffer);
      for (let i = 0; i < expect.length; i += 3) {
        const [x, y, z] = [expect[i], expect[i + 1], expect[i + 2]],
          [p, q, r] = [g[i], g[i + 1], g[i + 2]];
        if (!(
          (p === x && q === y && r === z) ||
          (p === y && q === z && r === x) ||
          (p === z && q === x && r === y)
        ))
          throw Error(`triangle ${i / 3} of accessor ${accessor} changed`);
      }
    } else if (filter === "OCTAHEDRAL") {
      const g = new Int16Array(got.buffer);
      for (let i = 0; i < a.count; i++) {
        const [x, y, z] = [g[i * 4], g[i * 4 + 1], g[i * 4 + 2]],
          [ex, ey, ez] = [expect[i * 3], expect[i * 3 + 1], expect[i * 3 + 2]],
          length = Math.hypot(ex, ey, ez);
        // degenerate in the source: the corners of zero-area triangles
        if (length < 0.5) {
          stats.zeroNormals++;
          continue;
        }
        const cos = (x * ex + y * ey + z * ez) / Math.hypot(x, y, z) / length;
        stats.worstNormalDegrees = Math.max(
          stats.worstNormalDegrees,
          (Math.acos(Math.min(1, cos)) * 180) / Math.PI,
        );
      }
    } else if (Buffer.compare(got, expect))
      throw Error(`accessor ${accessor} does not decode to what was encoded`);
  }
  // every triangle of the source is in the result, with the same corners carrying the same values
  const result = fingerprint(),
    seen = new Set();
  for (const mesh of again.meshes)
    for (const p of mesh.primitives) {
      if (seen.has(p.indices)) continue;
      seen.add(p.indices);
      const typed = (name, Type) =>
        p.attributes[name] === undefined
          ? null
          : new Type(decode(p.attributes[name]).buffer);
      const list = decode(p.indices);
      result.addMesh(
        again.accessors[p.indices].componentType === 5123
          ? new Uint16Array(list.buffer)
          : new Uint32Array(list.buffer),
        vertexHashes(
          again.accessors[p.attributes.POSITION].count,
          typed("POSITION", Float32Array),
          typed("TEXCOORD_0", Float32Array),
          typed("COLOR_0", Uint16Array),
          typed("_PBR", Uint8Array),
        ),
      );
    }
  if (result.value() !== expected.value())
    throw Error(
      `geometry changed: ${expected.value()} became ${result.value()}`,
    );
  if (stats.worstNormalDegrees > 0.01)
    throw Error(`a normal moved ${stats.worstNormalDegrees} degrees`);
  for (const mesh of again.meshes)
    for (const p of mesh.primitives)
      if (again.accessors[p.indices].count % 3)
        throw Error("invalid triangle list");
}
if (stats.triangles !== stats.sourceTriangles)
  throw Error(
    `triangles changed: ${stats.sourceTriangles} -> ${stats.triangles}`,
  );

// ---- 6. Write -----------------------------------------------------------------------------------
const count = (list) => list.reduce((n, m) => n + m.primitives.length, 0);
const report = {
  source: {
    sha256: sha(file),
    bytes: file.length,
    triangles: stats.sourceTriangles,
    vertices: stats.sourceVertices,
    primitives: count(src.meshes),
    materials: src.materials.length,
    imageBytes: streams.imagesBefore || 0,
  },
  output: {
    sha256: sha(glb),
    bytes: glb.length,
    triangles: stats.triangles,
    vertices: stats.vertices,
    primitives: count(out.meshes),
    staticBatches: batches.size,
    treeParts: treeParts.size,
    treeCopiesDropped: treeCopies,
    materials: materials.length,
    imageBytes: streams.images || 0,
  },
  sunReach: reach,
  positionStepMillimetres: +(1000 / 2 ** POSITION_BITS).toFixed(4),
  normalBits: NORMAL_BITS,
  worstNormalDegrees: +stats.worstNormalDegrees.toFixed(5),
  zeroNormalsInSource: stats.zeroNormals,
  streamBytes: Object.fromEntries(
    Object.entries(streams).filter(([name]) => name !== "imagesBefore"),
  ),
  mergedMaterials: classes
    .filter((c) => c.members.length > 1)
    .map((c) => ({
      name: c.name,
      members: c.members.map((i) => src.materials[i].name),
    })),
};
const reportText = JSON.stringify(report, null, 2) + "\n";
await writeFile(new URL("campus.glb", folder), glb);
await writeFile(new URL("diet-report.json", folder), reportText);
revision.files["campus.glb"] = report.output.sha256;
revision.files["diet-report.json"] = sha(reportText);
await writeFile(
  new URL("revision.json", folder),
  JSON.stringify(revision, null, 2) + "\n",
);
const megabytes = (n) => `${(n / 1e6).toFixed(1)} MB`;
console.log(
  `campus.glb ${megabytes(file.length)} -> ${megabytes(glb.length)}: ` +
    `${report.source.primitives} -> ${report.output.primitives} primitives, ` +
    `${report.source.materials} -> ${report.output.materials} materials, ` +
    `${stats.triangles.toLocaleString()} triangles kept`,
);
