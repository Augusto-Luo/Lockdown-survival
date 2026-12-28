// node scripts/bake-squad-lod.mjs after replacing the rigged squad GLBs.
// Only reduction indices are shipped. Every level uses the exact source UVs,
// bone indices, skin weights and bind pose. No simplifier runs in the browser.
import { readFile, writeFile } from "node:fs/promises";
import { MeshoptSimplifier as simplify } from "meshoptimizer";
import { SQUAD_ROLES } from "../src/enemies/bodies/operator-palette.js";
import { BONE_NAMES } from "../src/enemies/bodies/rig.js";

await simplify.ready;
for (const squad of ["wolves", "hounds"]) {
  for (const role of SQUAD_ROLES) {
    const path = `public/${squad}/${role}`;
    const file = await readFile(path + ".glb");
    const end = 20 + file.readUInt32LE(12);
    const gltf = JSON.parse(file.subarray(20, end));
    const mesh = gltf.meshes[0].primitives[0];
    function read(id, Type, width, component) {
      const a = gltf.accessors[id], view = gltf.bufferViews[a.bufferView];
      if (view.byteStride || a.componentType !== component || a.sparse || view.byteLength !== a.count * Type.BYTES_PER_ELEMENT * width)
        throw Error("Unsupported accessor in " + path);
      return new Type(file.buffer, file.byteOffset + end + 8 + (view.byteOffset || 0), a.count * width);
    }
    const position = read(mesh.attributes.POSITION, Float32Array, 3, 5126);
    const normals = read(mesh.attributes.NORMAL, Float32Array, 3, 5126);
    const uv = read(mesh.attributes.TEXCOORD_0, Float32Array, 2, 5126);
    const joints = read(mesh.attributes.JOINTS_0, Uint8Array, 4, 5121);
    const weights = read(mesh.attributes.WEIGHTS_0, Uint8Array, 4, 5121);
    const indices = Uint32Array.from(read(mesh.indices, Uint16Array, 1, 5123));
    // Compare weights by bone, not by order within each vertex's four influences.
    const importance = [0.15, 0.15, 0.15, 1, 1, ...BONE_NAMES.map(() => 0.5)];
    const stride = importance.length, count = position.length / 3;
    const attrs = new Float32Array(count * stride);
    for (let i = 0; i < count; i++) {
      attrs.set(normals.subarray(3 * i, 3 * i + 3), i * stride);
      attrs.set(uv.subarray(2 * i, 2 * i + 2), i * stride + 3);
      for (let j = i * 4; j < i * 4 + 4; j++) attrs[i * stride + 5 + joints[j]] += weights[j] / 255;
    }
    const levels = [20000, 12000, 8000].map(target => {
      const [out] = simplify.simplifyWithAttributes(indices, position, 3, attrs, stride,
        importance, null, target * 3, 1, ["Permissive", "RegularizeLight"]);
      if (Math.abs(out.length / 3 - target) > 1000) throw Error(`${path} missed ${target}: ${out.length / 3}`);
      return Uint16Array.from(out);
    });
    const header = new Uint32Array([file.length, count, ...levels.map(level => level.length)]);
    await writeFile(path + ".lod.bin", Buffer.concat([header, ...levels].map(a => Buffer.from(a.buffer))));
    console.log(path, levels.map(level => level.length / 3));
  }
}
