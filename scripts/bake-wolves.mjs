// Offline conversion for the three WOLF Meshy exports. Run from the project root:
// node scripts/bake-wolves.mjs <folder containing vanguard.glb, sentinel.glb and vulture.glb>
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { Quaternion, Vector3 } from "../src/vendor/three-r180.js";
import { createOperator } from "../src/enemies/human-shells.js";
import { BONE, REST, sideBones } from "../src/enemies/bodies/rig.js";

// Landmarks measured on the actual low A poses, in metres. The third component
// is distance from the centreline. The hands meet the grip at the palm.
const fits = {
  vanguard: {
    height: 1.84,
    split: 1.27,
    center: 0.01,
    shoulder: [-0.015, 1.455, 0.263],
    elbow: [-0.046, 1.18, 0.378],
    palm: [0.027, 0.875, 0.45],
    knee: 0.548,
    stance: 0.086,
  },
  sentinel: {
    height: 1.82,
    split: 1.31,
    center: -0.008,
    shoulder: [-0.018, 1.485, 0.219],
    elbow: [-0.018, 1.214, 0.313],
    palm: [0, 0.869, 0.38],
    knee: 0.56,
    stance: 0,
  },
  vulture: {
    height: 1.81,
    split: 1.31,
    center: -0.045,
    shoulder: [-0.05, 1.467, 0.19],
    elbow: [-0.064, 1.237, 0.268],
    palm: [-0.067, 0.87, 0.389],
    knee: 0.563,
    stance: 0.035,
  },
};
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const bones = createOperator({ style: "warden", unarmed: true }).bones.list;
bones[0].updateMatrixWorld(true);
const rest = bones.map((bone) => new Vector3().setFromMatrixPosition(bone.matrixWorld));

function armFit(fit, side) {
  const { upper, fore, hand } = sideBones(side);
  const [shoulder, elbow, palm] = [fit.shoulder, fit.elbow, fit.palm].map(([x, y, z]) => new Vector3(x, y, z * side));
  function segment(source, target) {
    const scale = target.length() / source.length();
    const turn = new Quaternion().setFromUnitVectors(source.normalize(), target.normalize());
    return { scale, turn, axis: target };
  }
  const a = segment(elbow.clone().sub(shoulder), rest[fore].clone().sub(rest[upper]));
  const b = segment(palm.clone().sub(elbow), rest[hand].clone().sub(rest[fore]));
  return (point, normal, w, influence) => {
    const bend = smooth(elbow.y + 0.055, elbow.y - 0.055, point.y);
    const grip = smooth(palm.y + 0.066, palm.y + 0.015, point.y);
    const turn = a.turn.clone().slerp(b.turn, bend);
    const axis = a.axis.clone().lerp(b.axis, bend).normalize();
    const local = point.clone().sub(elbow).applyQuaternion(turn);
    const scale = a.scale + (b.scale - a.scale) * bend;
    local.addScaledVector(axis, local.dot(axis) * (scale - 1));
    // Tuck the fingertips back toward the grip, leaving the thumb free.
    local.addScaledVector(axis, -0.052 * smooth(palm.y - 0.015, palm.y - 0.115, point.y));
    point.copy(local.add(rest[fore]));
    normal.lerp(normal.clone().applyQuaternion(turn), influence).normalize();
    w[upper] = influence * (1 - bend);
    w[fore] = influence * (bend - grip);
    w[hand] = influence * grip;
  };
}

// Smooth the shoulder boundary on connected surfaces, across duplicate UV
// vertices. A purely lateral cut would drag the breastplate into the elbow.
function armMask(positions, indices, fit) {
  const weld = new Map(),
    verts = [];
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = positions.subarray(i, i + 3);
    const key = [x, y, z].map((v) => Math.round(v * 1e5)).join();
    if (!weld.has(key)) {
      const r = Math.abs(z);
      const edge =
        fit.shoulder[2] -
        0.042 +
        0.049 * smooth(1.45, 1.22, y) +
        0.045 * smooth(0.076, 0.16, Math.abs(x - fit.shoulder[0]));
      const weight = smooth(edge - 0.032, edge + 0.032, r) * smooth(1.64, 1.58, y) * smooth(0.69, 0.73, y);
      weld.set(key, {
        y,
        r,
        weight,
        links: new Set(),
        fixed: y > 1.62 || r < fit.shoulder[2] - 0.1 || r > edge + 0.058,
      });
    }
    verts.push(weld.get(key));
  }
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.subarray(i, i + 3);
    for (const [l, r] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      verts[l].links.add(verts[r]);
      verts[r].links.add(verts[l]);
    }
  }
  // Below the armpits the hands, arms and body form separate islands.
  // Trace them so the inside of an elbow stays clear of nearby belt boxes.
  for (const v of weld.values()) {
    if (v.y > fit.split || v.visited) continue;
    const stack = [v],
      group = [];
    let reach = 0;
    while (stack.length) {
      const u = stack.pop();
      if (u.visited || u.y > fit.split) continue;
      u.visited = true;
      group.push(u);
      reach = Math.max(reach, u.r);
      stack.push(...u.links);
    }
    if (group.length > 100)
      for (const u of group) {
        u.weight = Number(reach > 0.4);
        u.fixed = true;
      }
  }
  for (let step = 0; step < 36; step++) {
    for (const v of weld.values()) {
      if (v.fixed) continue;
      let sum = 0;
      for (const u of v.links) sum += u.weight;
      v.next = v.links.size ? 0.35 * v.weight + (0.65 * sum) / v.links.size : v.weight;
    }
    for (const v of weld.values()) if (!v.fixed) v.weight = v.next;
  }
  return verts.map((v) => v.weight);
}

function bind(positions, normals, indices, fit) {
  const joints = new Uint8Array((positions.length / 3) * 4);
  const weights = new Uint8Array(joints.length);
  const mask = armMask(positions, indices, fit);
  const arms = { 1: armFit(fit, 1), [-1]: armFit(fit, -1) };
  for (let i = 0; i < positions.length / 3; i++) {
    const p = new Vector3().fromArray(positions, 3 * i),
      n = new Vector3().fromArray(normals, 3 * i);
    const { y, z } = p,
      side = Math.sign(z) || 1,
      leg = sideBones(side);
    const w = new Float32Array(bones.length);
    const arm = mask[i],
      body = 1 - arm;
    const head = smooth(1.575, 1.644, y),
      neck = smooth(1.545, 1.61, y);
    const chest = smooth(1.12, 1.295, y),
      spine = smooth(0.995, 1.15, y);
    const thigh = smooth(1.005, 0.834, y) * smooth(0.005, 0.078, Math.abs(z) + 0.75 * Math.max(0, 0.84 - y));
    const shin = smooth(fit.knee + 0.069, fit.knee - 0.069, y),
      foot = smooth(0.212, 0.113, y);
    w[BONE.head] = body * head;
    w[BONE.neck] = body * (neck - head);
    w[BONE.chest] = body * (chest - neck);
    w[BONE.spine] = body * (spine - chest);
    w[BONE.pelvis] = body * (1 - spine) * (1 - thigh);
    w[leg.thigh] = body * thigh * (1 - shin);
    w[leg.shin] = body * thigh * (shin - foot);
    w[leg.foot] = body * thigh * foot;
    const target = arm ? p.clone() : null;
    p.x -= fit.center;
    p.y += (REST.kneeY - fit.knee) * smooth(0.135, fit.knee, y) * smooth(0.99, fit.knee, y);
    p.z -= side * fit.stance * smooth(0.93, 0.14, y);
    if (arm) {
      arms[side](target, n, w, arm);
      p.lerp(target, arm);
    }
    p.toArray(positions, i * 3);
    n.normalize().toArray(normals, i * 3);
    const order = Array.from(w.keys())
      .sort((a, b) => w[b] - w[a])
      .slice(0, 4);
    const total = order.reduce((s, j) => s + w[j], 0);
    let remaining = 255;
    for (let k = 3; k >= 0; k--) {
      const j = order[k],
        value = k ? Math.round((255 * w[j]) / total) : remaining;
      joints[i * 4 + k] = value ? j : 0;
      weights[i * 4 + k] = value;
      remaining -= value;
    }
  }
  return { joints, weights };
}

// Meshy provides one untransformed, tightly packed, indexed mesh with embedded PBR textures.
async function bake(name, fit) {
  const file = await readFile(join(process.argv[2], name + ".glb"));
  const end = 20 + file.readUInt32LE(12);
  const src = JSON.parse(file.toString("utf8", 20, end));
  const prim = src.meshes[0].primitives[0];
  if (
    src.meshes.length !== 1 ||
    src.meshes[0].primitives.length !== 1 ||
    src.skins ||
    Math.abs(src.accessors[prim.attributes.POSITION].max[1] - fit.height) > 0.001
  )
    throw Error("Unexpected Meshy input: " + name);
  function view(index) {
    const v = src.bufferViews[index],
      start = end + 8 + (v.byteOffset || 0);
    if (v.byteStride) throw Error("Interleaved input");
    return file.subarray(start, start + v.byteLength);
  }
  function array(index) {
    const a = src.accessors[index],
      v = view(a.bufferView);
    const Type = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType];
    return new Type(v.buffer, v.byteOffset + (a.byteOffset || 0), a.count * { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type]);
  }
  const pos = array(prim.attributes.POSITION),
    normals = array(prim.attributes.NORMAL),
    indices = array(prim.indices);
  if (pos.length / 3 > 65535 || indices.some((i) => i >= pos.length / 3)) throw Error("Invalid index range");
  const { joints, weights } = bind(pos, normals, indices, fit);
  const out = {
    asset: { version: "2.0", generator: "Lockdown WOLF" },
    scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes: [{ name, mesh: 0, skin: 0 }],
    accessors: [],
    bufferViews: [],
    textures: [],
    images: [],
    extensionsUsed: ["EXT_texture_webp"],
    extensionsRequired: ["EXT_texture_webp"],
  };
  const parts = [];
  let length = 0;
  function add(data) {
    const i = out.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: data.length }) - 1;
    const pad = -data.length & 3;
    parts.push(data, Buffer.alloc(pad));
    length += data.length + pad;
    return i;
  }
  function attr(a, type, extra = {}) {
    if (!a.every(Number.isFinite)) throw Error("Invalid vertex data");
    const componentType = a instanceof Float32Array ? 5126 : a instanceof Uint16Array ? 5123 : 5121;
    const count = a.length / { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    return (
      out.accessors.push({
        type,
        count,
        componentType,
        bufferView: add(Buffer.from(a.buffer, a.byteOffset, a.byteLength)),
        ...extra,
      }) - 1
    );
  }
  for (const b of bones) {
    const node = { name: b.name, translation: b.position.toArray() };
    if (b.children.length) node.children = b.children.map((c) => bones.indexOf(c) + 1);
    out.nodes.push(node);
  }
  const inverse = new Float32Array(bones.flatMap((b) => b.matrixWorld.clone().invert().toArray()));
  out.skins = [{ skeleton: 1, joints: bones.map((_, i) => i + 1), inverseBindMatrices: attr(inverse, "MAT4") }];
  const min = [Infinity, Infinity, Infinity],
    max = min.map((x) => -x);
  pos.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3], v);
    max[i % 3] = Math.max(max[i % 3], v);
  });
  const attributes = {
    POSITION: attr(pos, "VEC3", { min, max }),
    NORMAL: attr(normals, "VEC3"),
    TEXCOORD_0: attr(array(prim.attributes.TEXCOORD_0), "VEC2"),
    JOINTS_0: attr(joints, "VEC4"),
    WEIGHTS_0: attr(weights, "VEC4", { normalized: true }),
  };
  out.meshes = [{ primitives: [{ attributes, indices: attr(new Uint16Array(indices), "SCALAR"), material: 0 }] }];
  const mat = src.materials[prim.material],
    pbr = mat.pbrMetallicRoughness;
  out.materials = [
    {
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorTexture: { index: 0 },
        metallicRoughnessTexture: { index: 2 },
        metallicFactor: 0.28,
      },
      normalTexture: { index: 1, scale: 0.8 },
    },
  ];
  for (const tex of [pbr.baseColorTexture, mat.normalTexture, pbr.metallicRoughnessTexture]) {
    const i = out.images.length;
    const data = view(src.images[src.textures[tex.index].source].bufferView);
    const encoded = await sharp(data)
      .resize(i ? 1024 : 2048)
      .removeAlpha()
      .webp({ quality: i ? 84 : 91, smartSubsample: true })
      .toBuffer();
    out.images.push({ bufferView: add(encoded), mimeType: "image/webp" });
    out.textures.push({ extensions: { EXT_texture_webp: { source: i } } });
  }
  out.buffers = [{ byteLength: length }];
  const json = Buffer.from(JSON.stringify(out)),
    padding = Buffer.alloc(-json.length & 3, 32);
  const size = json.length + padding.length;
  const header = (...words) => Buffer.from(new Uint32Array(words).buffer);
  const glb = Buffer.concat([
    header(0x46546c67, 2, 28 + size + length, size, 0x4e4f534a),
    json,
    padding,
    header(length, 0x004e4942),
    ...parts,
  ]);
  await writeFile("public/wolves/" + name + ".glb", glb);
  console.log(name, indices.length / 3, "triangles", glb.length, "bytes", min, max);
}
if (!process.argv[2]) throw Error("Supply the Meshy WOLF export directory");
await mkdir("public/wolves", { recursive: true });
for (const [name, fit] of Object.entries(fits)) await bake(name, fit);
