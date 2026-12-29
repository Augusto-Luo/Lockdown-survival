// Cut out of the map what a match inside the research station needs, as a set of files of its own
// (public/campus/station/, src/world/map-packs.js). Run after every map export and nav bake, last:
//
//   node scripts/cut-map.mjs        (LOCKDOWN_RUNTIME_DIR selects a map exported elsewhere)
//
//   campus.glb     what an eye inside can see with the three gates shut: the rooms, and of the outside
//                  what shows through the hub's windows, found by drawing the map from the windows
//                  (scripts/lib/seen-from.mjs). Vertices, materials and pictures are the map's own.
//                  Everything else that is large and solid goes along as one bare mesh, `shade`: it is
//                  never drawn, but the light of day is worked out from it, so the windows let in what
//                  they let in on the whole map.
//   map.json       the walls and floors a body or a bullet can meet in there, with `pack` and `start`
//   ballistic.bin  the bullet triangles of the same place
//   nav.bin        the nav nodes of the same place, out of the baked graph: a page that has the whole map
//                  and one that has this must walk the same ways and put the squads down on the same spots
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";
import { createGLB, openGLB, reorder } from "./lib/glb.mjs";
import { markSeenTogether } from "./lib/seen-from.mjs";
import { isGlassName, isLeafName } from "../src/campus-weather/material-kinds.js";
import { decodeCampusNav, encodeCampusNav, hashText } from "../src/world/campus-nav.js";
import { STATION_ARMS, STATION_FLOOR, STATION_GATES, STATION_PORTALS, STATION_ROOMS, fromFrame, toFrame, withinStation } from "../src/world/station-rooms.js";

const repo = fileURLToPath(new URL("..", import.meta.url));
const from = resolve(repo, process.env.LOCKDOWN_RUNTIME_DIR || "public/campus"), to = resolve(from, "station");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const started = performance.now(), clock = () => `${((performance.now() - started) / 1000).toFixed(1)} s`;

// ---- the place ----
const AXIS = STATION_ARMS[0].at;
// Within `slack` metres of a room (sideways; `rise` up and down).
const near = (x, y, z, slack, rise = slack) => Math.hypot(x - AXIS[0], z - AXIS[1]) < 50 + slack && STATION_ROOMS.some((room) => {
  if (y < room.y[0] - rise || y > room.y[1] + rise) return false;
  const [u, v] = toFrame(room, x, z);
  return u > room.x[0] - slack && u < room.x[1] + slack && v > room.z[0] - slack && v < room.z[1] + slack;
});
// Whether an upright box on the map (min, max) comes within `slack` of a room: their shadows on the ground
// overlap along the box's sides and along the room's.
function boxNear(min, max, slack) {
  return STATION_ROOMS.some((room) => {
    if (max[1] < room.y[0] - slack || min[1] > room.y[1] + slack) return false;
    const corners = [[room.x[0] - slack, room.z[0] - slack], [room.x[1] + slack, room.z[0] - slack], [room.x[1] + slack, room.z[1] + slack], [room.x[0] - slack, room.z[1] + slack]].map(([u, v]) => fromFrame(room, u, v));
    for (const [k, c] of [[0, 0], [1, 2]]) if (Math.max(...corners.map((p) => p[k])) < min[c] || Math.min(...corners.map((p) => p[k])) > max[c]) return false;
    const own = [[min[0], min[2]], [max[0], min[2]], [max[0], max[2]], [min[0], max[2]]].map(([x, z]) => toFrame(room, x, z));
    return [[0, room.x], [1, room.z]].every(([k, [lo, hi]]) => Math.max(...own.map((p) => p[k])) > lo - slack && Math.min(...own.map((p) => p[k])) < hi + slack);
  });
}
const MARGIN = 1.5; // metres past the walls of what bodies and bullets can meet
function trianglesNear(flat) {
  const keep = [];
  for (let i = 0; i < flat.length; i += 9) {
    const min = [0, 1, 2].map((k) => Math.min(flat[i + k], flat[i + 3 + k], flat[i + 6 + k])), max = [0, 1, 2].map((k) => Math.max(flat[i + k], flat[i + 3 + k], flat[i + 6 + k]));
    if (boxNear(min, max, MARGIN)) keep.push(i / 9);
  }
  return keep;
}

// ---- walls and floors ----
const revision = JSON.parse(readFileSync(resolve(from, "revision.json"), "utf8"));
const mapText = readFileSync(resolve(from, "map.json"), "utf8"), map = JSON.parse(mapText);
const pick = (flat) => trianglesNear(flat).flatMap((t) => flat.slice(t * 9, t * 9 + 9));
const nav = decodeCampusNav(Uint8Array.from(readFileSync(resolve(from, "nav.bin"))).buffer);
if (nav?.header.mapHash !== hashText(mapText)) throw new Error("nav.bin was baked for another map.json: run node scripts/bake-nav.mjs");
const nodes = [], place = new Map();
for (let i = 0; i < nav.header.nodes; i++) {
  const [x, y, z] = nav.xyz.subarray(i * 3, i * 3 + 3);
  if (!withinStation(x, y + 0.3, z, 0.15)) continue; // the arena's own limit (src/raid/skirmish-arena.js)
  place.set(i, nodes.length);
  nodes.push({ x, y, z, from: i });
}
for (const node of nodes) node.edges = Array.from(nav.neighbours.subarray(nav.offsets[node.from], nav.offsets[node.from + 1])).filter((id) => place.has(id)).map((id) => place.get(id));
const start = nodes.filter((node) => Math.abs(node.y - STATION_FLOOR) < 0.3).reduce((best, node) => (Math.hypot(node.x - AXIS[0], node.z - AXIS[1]) < Math.hypot(best.x - AXIS[0], best.z - AXIS[1]) ? node : best));
const { source, coordinateSystem, groundY, boundary, bounds, spawn, shelters, build, navMinY } = map;
const part = {
  pack: "station", start: [start.x, start.y, start.z],
  source, coordinateSystem, groundY, boundary, bounds, spawn, shelters, build, navMinY,
  colliders: map.colliders.filter((box) => boxNear([box.minX, box.minY, box.minZ], [box.maxX, box.maxY, box.maxZ], MARGIN)),
  floorPatches: [], floorTriangles: pick(map.floorTriangles), ceilingTriangles: pick(map.ceilingTriangles), landmarks: [], ladders: [],
};
const partText = JSON.stringify(part);
const partNav = Buffer.from(encodeCampusNav({ build() {}, nodes, signature: nav.header.signature }, hashText(partText)));

// ---- bullets ----
// The same layout as scripts/export-ballistics.py writes, positions in order of first use; every corner that
// is not new says how many positions back it is.
function cutBallistic(file) {
  const bodyStart = 12 + file.readUInt32LE(8), header = JSON.parse(file.toString("utf8", 12, bodyStart)), body = inflateSync(file.subarray(bodyStart));
  let at = 0;
  const varint = () => { let value = 0, unit = 1, byte; do { byte = body[at++]; value += (byte & 127) * unit; unit *= 128; } while (byte > 127); return value; };
  const xyz = [0, 1, 2].map(() => { let value = 0; return Int32Array.from({ length: header.positions }, () => { const step = varint(); return (value += step % 2 ? -(step + 1) / 2 : step / 2); }); });
  const corners = body.subarray(at, at + header.triangles * 3), index = new Uint32Array(corners.length);
  at += corners.length;
  let next = 0;
  for (let i = 0; i < corners.length; i++) index[i] = corners[i] === 0 ? next++ : corners[i] < 255 ? index[i - corners[i]] : next - varint();
  const kinds = header.runs.flatMap((value, i) => (i % 2 ? [] : [[value, header.runs[i + 1]]]));
  const kindOf = new Uint8Array(header.triangles);
  let t = 0;
  for (const [kind, count] of kinds) { kindOf.fill(kind, t, t + count); t += count; }

  const flat = new Float64Array(index.length * 3);
  for (let i = 0; i < index.length; i++) for (let k = 0; k < 3; k++) flat[i * 3 + k] = xyz[k][index[i]] / header.scale;
  const kept = trianglesNear(flat), fresh = new Map(), last = [], codes = [], older = [], points = [], runs = [];
  const write = (out, value) => { while (value > 127) { out.push((value % 128) | 128); value = Math.floor(value / 128); } out.push(value); };
  for (const triangle of kept) {
    if (runs.length && runs[runs.length - 2] === kindOf[triangle]) runs[runs.length - 1]++;
    else runs.push(kindOf[triangle], 1);
    for (let c = 0; c < 3; c++) {
      const was = index[triangle * 3 + c], corner = codes.length;
      if (!fresh.has(was)) { fresh.set(was, points.length); points.push(was); last.push(corner); codes.push(0); continue; }
      const own = fresh.get(was), back = corner - last[own];
      last[own] = corner;
      if (back <= 254) codes.push(back);
      else { codes.push(255); write(older, points.length - own); }
    }
  }
  const out = [];
  for (let k = 0; k < 3; k++) { let value = 0; for (const p of points) { const step = xyz[k][p] - value; value = xyz[k][p]; write(out, step >= 0 ? step * 2 : -step * 2 - 1); } }
  const packed = Buffer.concat([Buffer.from(out), Buffer.from(codes), Buffer.from(older)]);
  const text = Buffer.from(JSON.stringify({ sourceSHA256: header.sourceSHA256, scale: header.scale, positions: points.length, triangles: kept.length, bodyBytes: packed.length, surfaces: header.surfaces, runs }));
  const head = Buffer.alloc(12);
  head.write("LKBT", 0, "latin1"); head.writeUInt32LE(1, 4); head.writeUInt32LE(text.length, 8);
  return { file: Buffer.concat([head, text, deflateSync(packed, { level: 9 })]), triangles: kept.length };
}
const bullets = cutBallistic(readFileSync(resolve(from, "ballistic.bin")));

// ---- the picture ----
const modelBytes = readFileSync(resolve(from, "campus.glb")), glb = await openGLB(modelBytes), { json } = glb;
const parts = []; // one per primitive (and per tree standing there): what it draws, in the world
let total = 0;
for (const [n, node] of json.nodes.entries()) {
  const instances = node.extensions?.EXT_mesh_gpu_instancing?.attributes, hall = node.name.startsWith("playh");
  if (hall) continue; // the bunker's, sealed under the yard
  for (const [k, primitive] of json.meshes[node.mesh].primitives.entries()) {
    const material = json.materials[primitive.material], name = material.name || "", { array: P } = glb.read(primitive.attributes.POSITION);
    const index = Uint32Array.from(glb.read(primitive.indices).array);
    const loose = material.alphaMode === "MASK" || material.alphaMode === "BLEND" || isGlassName(name) || isLeafName(name);
    const copies = instances ? glb.json.accessors[instances.TRANSLATION].count : 1;
    for (let i = 0; i < copies; i++) {
      let position = P;
      if (instances) {
        const read = (what) => { const { array, stride } = glb.read(instances[what]); return array.subarray(i * stride, (i + 1) * stride); };
        const [tx, ty, tz] = read("TRANSLATION"), [qx, qy, qz, qw] = read("ROTATION"), s = read("SCALE");
        position = new Float32Array(P.length);
        for (let v = 0; v < P.length; v += 3) {
          const x = P[v] * s[0], y = P[v + 1] * s[1], z = P[v + 2] * s[2], ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
          position[v] = ix * qw - iw * qx - iy * qz + iz * qy + tx;
          position[v + 1] = iy * qw - iw * qy - iz * qx + ix * qz + ty;
          position[v + 2] = iz * qw - iw * qz - ix * qy + iy * qx + tz;
        }
      }
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (const v of index) for (let c = 0; c < 3; c++) { const value = position[v * 3 + c]; if (value < min[c]) min[c] = value; if (value > max[c]) max[c] = value; }
      parts.push({ node: n, primitive: k, instance: instances ? i : -1, position, index, first: total, solid: !loose, both: Boolean(material.doubleSided), box: { min, max } });
      total += index.length / 3;
    }
  }
}
// The shutters, which hide what is behind them and are not part of the map's files.
const doors = { solid: true, both: true, first: total, position: new Float32Array(STATION_GATES.flatMap(({ a, b, minY, maxY }) => [a[0], minY - 1, a[1], b[0], minY - 1, b[1], b[0], maxY + 0.3, b[1], a[0], maxY + 0.3, a[1]])),
  index: new Uint32Array(STATION_GATES.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((v) => i * 4 + v))), box: { min: [-1e3, -1e3, -1e3], max: [1e3, 1e3, 1e3] } };
const seen = new Uint8Array(total + doors.index.length / 3);
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], minus = (v) => v.map((c) => -c);
const SIX = [[X, Y], [minus(X), Y], [Z, Y], [minus(Z), Y], [Y, X], [minus(Y), X]];
// Whoever looks out of a window looks through a point of its opening: what those points see is all there is
// to see out there. Two rows of them just inside the pane and one outside it.
const windows = STATION_PORTALS.filter(({ id }) => id.endsWith("window")).flatMap(({ corners: [a, b, , d], out }) => {
  const side = [-out[2], 0, out[0]], places = [];
  for (const [w, h, deep] of [...[0.04, 0.27, 0.5, 0.73, 0.96].flatMap((w) => [0.05, 0.35, 0.65, 0.95].map((h) => [w, h, 0.12])), [0.15, 0.2, -0.35], [0.85, 0.2, -0.35], [0.5, 0.8, -0.35]])
    places.push([0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * w + (d[k] - a[k]) * h + out[k] * deep));
  return places.map((at) => ({ at, faces: [[out, Y], [side, Y], [minus(side), Y], [Y, minus(out)], [minus(Y), out]] }));
});
const rooms = [];
for (const arm of STATION_ARMS) {
  for (let u = 9; u < 46; u += 4) for (const v of [-4.3, 0, 4.3]) if (Math.abs(v) > 2 || u > 20) rooms.push([u, STATION_FLOOR + 1.7, v]);
  for (const [u, y] of [[9, 7.4], [12, 5.4], [15, 3], [17, 1.9]]) rooms.push([u, y, 0]);
  rooms.push([4.5, STATION_FLOOR + 1.7, 0], [6, STATION_FLOOR + 0.5, 3], [6, STATION_FLOOR + 3, -3]);
  for (const place of rooms.splice(0)) { const [x, z] = fromFrame(arm, place[0], place[2]); windows.push({ at: [x, place[1], z], faces: SIX }); }
}
console.log(`${total.toLocaleString()} triangles in ${parts.length} pieces, ${windows.length} places to look from (${clock()})`);
await markSeenTogether([...parts, doors], windows, seen);
console.log(`seen: ${seen.reduce((sum, v) => sum + v, 0).toLocaleString()} (${clock()})`);

// Between one place and the next, and between two pixels, a little more shows: every neighbour of a seen
// triangle (they share a corner) comes along. So does everything in the walls, floors and ceilings of the rooms.
for (const { position, index, first, instance, box } of parts) {
  if (instance >= 0) continue;
  const corner = (v) => `${position[v * 3]},${position[v * 3 + 1]},${position[v * 3 + 2]}`, touched = new Set();
  let any = false;
  for (let t = 0; t < index.length; t += 3) if (seen[first + t / 3]) { any = true; for (let c = 0; c < 3; c++) touched.add(corner(index[t + c])); }
  const beside = box.max[0] > AXIS[0] - 52 && box.min[0] < AXIS[0] + 52 && box.max[2] > AXIS[1] - 52 && box.min[2] < AXIS[1] + 52;
  if (!any && !beside) continue;
  for (let t = 0; t < index.length; t += 3) {
    const own = [index[t], index[t + 1], index[t + 2]];
    if (own.some((v) => touched.has(corner(v)))) seen[first + t / 3] = 1;
    else if (beside && own.every((v) => near(position[v * 3], position[v * 3 + 1], position[v * 3 + 2], 0.7, 0.7))) seen[first + t / 3] = 1;
  }
}

// ---- write it ----
const used = new Map(), textures = new Map(), images = new Map(), materials = [];
const out = await createGLB({ asset: { version: "2.0", generator: "lockdown scripts/cut-map.mjs" }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials, textures: [], images: [], samplers: json.samplers,
  extensionsUsed: json.extensionsUsed, extensionsRequired: json.extensionsRequired });
const doc = { nodes: [], meshes: [], textures: [], images: [] };
function materialOf(index) {
  if (used.has(index)) return used.get(index);
  // the same material, its pictures renumbered
  const copy = JSON.parse(JSON.stringify(json.materials[index]), (key, value) => {
    if (!/Texture$/.test(key) || typeof value?.index !== "number") return value;
    if (!textures.has(value.index)) {
      const texture = json.textures[value.index], was = texture.extensions?.EXT_texture_webp?.source ?? texture.source;
      if (!images.has(was)) { images.set(was, doc.images.length); doc.images.push({ ...json.images[was], bufferView: out.bytes(glb.image(was)) }); }
      textures.set(value.index, doc.textures.length);
      doc.textures.push(texture.extensions?.EXT_texture_webp ? { ...texture, extensions: { EXT_texture_webp: { source: images.get(was) } } } : { ...texture, source: images.get(was) });
    }
    return { ...value, index: textures.get(value.index) };
  });
  used.set(index, materials.length);
  materials.push(copy);
  return used.get(index);
}
function limitsOf(array) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < array.length; i++) { const k = i % 3; if (array[i] < min[k]) min[k] = array[i]; if (array[i] > max[k]) max[k] = array[i]; }
  return { min, max };
}
const smallest = (index, vertices) => (vertices > 65535 ? index : Uint16Array.from(index));
const indexLike = (index) => ({ componentType: index instanceof Uint16Array ? 5123 : 5125, type: "SCALAR" });
for (const [n, node] of json.nodes.entries()) {
  const own = parts.filter((entry) => entry.node === n);
  if (!own.length) continue;
  const instances = node.extensions?.EXT_mesh_gpu_instancing?.attributes, kept = [];
  let mesh = null;
  if (instances) {
    // the trees stay, all of them: those out of sight throw their shadows on ground that is not
    const standing = [...new Set(own.map((entry) => entry.instance))];
    mesh = { extensions: { EXT_mesh_gpu_instancing: { attributes: Object.fromEntries(Object.entries(instances).map(([what, index]) => {
      const { array, stride, accessor } = glb.read(index);
      return [what, out.accessor(array.constructor.from(standing.flatMap((i) => [...array.subarray(i * stride, (i + 1) * stride)])), stride, accessor)];
    })) } } };
  }
  for (const [k, primitive] of json.meshes[node.mesh].primitives.entries()) {
    const entry = own.find((other) => other.primitive === k), list = [];
    for (let t = 0; t < entry.index.length; t += 3) if (instances || seen[entry.first + t / 3]) list.push(entry.index[t], entry.index[t + 1], entry.index[t + 2]);
    if (!list.length) continue;
    const place = new Map(), kind = [];
    const small = Uint32Array.from(list, (v) => { if (!place.has(v)) { place.set(v, kind.length); kind.push(v); } return place.get(v); });
    const { index, order } = reorder(small), attributes = {};
    for (const [name, accessor] of Object.entries(primitive.attributes)) {
      const { array, stride, accessor: like } = glb.read(accessor), values = new array.constructor(kind.length * stride);
      for (let v = 0; v < kind.length; v++) values.set(array.subarray(kind[v] * stride, (kind[v] + 1) * stride), order[v] * stride);
      attributes[name] = out.accessor(values, stride, like, { limits: name === "POSITION" ? limitsOf(values) : null });
    }
    const packed = smallest(index, kind.length);
    kept.push({ attributes, indices: out.accessor(packed, 1, indexLike(packed), { indices: true }), material: materialOf(primitive.material), mode: 4 });
  }
  if (!kept.length) continue;
  doc.meshes.push({ name: node.name, primitives: kept });
  doc.nodes.push({ name: node.name, mesh: doc.meshes.length - 1, ...(node.extras && { extras: node.extras }), ...mesh });
}

// What is left out but large enough to stand in the light: corners to a centimetre or so, one mesh.
const SHADE_AREA = 0.5, LATTICE = 64;
{
  const place = new Map(), position = [], index = [];
  for (const { position: P, index: list, first, solid, instance } of parts) {
    if (!solid || instance >= 0) continue;
    for (let t = 0; t < list.length; t += 3) {
      if (seen[first + t / 3]) continue;
      const [a, b, c] = [0, 1, 2].map((k) => Array.from(P.subarray(list[t + k] * 3, list[t + k] * 3 + 3)));
      const e = b.map((v, k) => v - a[k]), f = c.map((v, k) => v - a[k]);
      if (Math.max(a[1], b[1], c[1]) < -1) continue; // under the yard there is no light to stand in
      if (Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2 < SHADE_AREA) continue;
      const ids = [a, b, c].map((p) => {
        const q = p.map((v) => Math.round(v * LATTICE)), key = q.join();
        if (!place.has(key)) { place.set(key, position.length / 3); position.push(...q.map((v) => v / LATTICE)); }
        return place.get(key);
      });
      if (ids[0] !== ids[1] && ids[1] !== ids[2] && ids[0] !== ids[2]) index.push(...ids);
    }
  }
  const { index: sorted, order } = reorder(Uint32Array.from(index)), values = new Float32Array(position.length);
  for (let v = 0; v < order.length; v++) values.set(position.slice(v * 3, v * 3 + 3), order[v] * 3);
  const packed = smallest(sorted, order.length);
  materials.push({ name: "shade", doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [0.45, 0.45, 0.45, 1], metallicFactor: 0, roughnessFactor: 1 } });
  doc.meshes.push({ name: "shade", primitives: [{ attributes: { POSITION: out.accessor(values, 3, { componentType: 5126, type: "VEC3" }, { limits: limitsOf(values) }) }, indices: out.accessor(packed, 1, indexLike(packed), { indices: true }), material: materials.length - 1, mode: 4 }] });
  doc.nodes.push({ name: "shade", mesh: doc.meshes.length - 1 });
  console.log(`shade: ${(index.length / 3).toLocaleString()} triangles`);
}
const model = out.finish({ ...doc, scenes: [{ nodes: doc.nodes.map((_, i) => i) }] });

const files = { "campus.glb": model, "map.json": Buffer.from(partText), "ballistic.bin": bullets.file, "nav.bin": partNav };
mkdirSync(to, { recursive: true });
for (const [name, bytes] of Object.entries(files)) writeFileSync(resolve(to, name), bytes);
// what they were cut from, and what they are: scripts/verify-map.mjs
const cutFrom = Object.fromEntries(Object.keys(files).map((name) => [name, revision.files[name]]));
writeFileSync(resolve(to, "revision.json"), `${JSON.stringify({ pack: "station", cutFrom, files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha(bytes)])) }, null, 2)}\n`);
const size = (name) => `${(files[name].length / 1e6).toFixed(2)} MB`;
console.log(`station: ${doc.meshes.length} batches, ${materials.length} materials, ${images.size} pictures; campus.glb ${size("campus.glb")}, map.json ${size("map.json")} (${part.colliders.length} boxes), ballistic.bin ${size("ballistic.bin")} (${bullets.triangles.toLocaleString()} triangles), nav.bin ${size("nav.bin")} (${nodes.length} nodes), ${clock()}`);
