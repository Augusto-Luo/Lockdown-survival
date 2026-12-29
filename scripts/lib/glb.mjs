// A Meshopt-compressed GLB as plain arrays, and back: what scripts/cut-map.mjs needs of the format.
import { MeshoptEncoder } from "meshoptimizer/encoder";
import { MeshoptDecoder } from "meshoptimizer/decoder";

const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

// { json, read(accessor), image(index) }. `read` gives { array, size, stride }: the accessor's values as they
// are stored, `stride` of them to an element (a normal is three of four).
export async function openGLB(bytes) {
  await MeshoptDecoder.ready;
  if (bytes.toString("latin1", 0, 4) !== "glTF") throw new Error("not a GLB");
  const length = bytes.readUInt32LE(12), json = JSON.parse(bytes.toString("utf8", 20, 20 + length)), bin = bytes.subarray(28 + length);
  const views = new Map();
  function view(index) {
    if (views.has(index)) return views.get(index);
    const entry = json.bufferViews[index], packed = entry.extensions?.EXT_meshopt_compression;
    let plain;
    if (packed) {
      plain = new Uint8Array(packed.count * packed.byteStride);
      MeshoptDecoder.decodeGltfBuffer(plain, packed.count, packed.byteStride, bin.subarray(packed.byteOffset || 0, (packed.byteOffset || 0) + packed.byteLength), packed.mode, packed.filter);
    } else plain = Uint8Array.from(bin.subarray(entry.byteOffset || 0, (entry.byteOffset || 0) + entry.byteLength));
    views.set(index, plain);
    return plain;
  }
  return {
    json,
    read(index) {
      const accessor = json.accessors[index], Type = TYPES[accessor.componentType], size = SIZES[accessor.type];
      const plain = view(accessor.bufferView), bytesEach = json.bufferViews[accessor.bufferView].byteStride || size * Type.BYTES_PER_ELEMENT;
      const stride = bytesEach / Type.BYTES_PER_ELEMENT;
      return { accessor, size, stride, array: new Type(plain.buffer, plain.byteOffset + (accessor.byteOffset || 0), accessor.count * stride) };
    },
    image: (index) => view(json.images[index].bufferView),
  };
}

// Collects compressed accessors and plain bytes and writes the file. `json` is the document without its
// accessors, buffer views and buffers.
export async function createGLB(json) {
  await MeshoptEncoder.ready;
  const chunks = [], accessors = [], bufferViews = [];
  let length = 0, fallback = 0;
  const append = (bytes) => {
    const at = length, pad = (4 - (bytes.length % 4)) % 4;
    chunks.push(bytes, new Uint8Array(pad));
    length += bytes.length + pad;
    return at;
  };
  const bytesOf = (array) => new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  return {
    // array: the values as `read` gave them, `stride` to an element. like: the accessor they came from.
    // Floats go through the exponential filter, which gives back what lies on the map's lattice exactly.
    accessor(array, stride, like, { indices = false, limits = null } = {}) {
      const count = array.length / stride, bytesEach = stride * array.BYTES_PER_ELEMENT, float = array instanceof Float32Array;
      const mode = indices ? "TRIANGLES" : "ATTRIBUTES";
      const raw = float ? MeshoptEncoder.encodeFilterExp(array, count, bytesEach, 24, "SharedComponent") : bytesOf(array);
      const packed = MeshoptEncoder.encodeGltfBuffer(raw, count, bytesEach, mode, 0);
      const extension = { buffer: 0, byteOffset: append(packed), byteLength: packed.length, byteStride: bytesEach, count, mode };
      if (float) extension.filter = "EXPONENTIAL";
      bufferViews.push({ buffer: 1, byteOffset: fallback, byteLength: count * bytesEach, ...(indices ? {} : { byteStride: bytesEach }), target: indices ? 34963 : 34962, extensions: { EXT_meshopt_compression: extension } });
      fallback += count * bytesEach + ((4 - ((count * bytesEach) % 4)) % 4);
      const { componentType, normalized, type } = like;
      accessors.push({ bufferView: bufferViews.length - 1, count, componentType, type, ...(normalized && { normalized }), ...limits });
      return accessors.length - 1;
    },
    bytes(bytes) {
      bufferViews.push({ buffer: 0, byteOffset: append(bytes), byteLength: bytes.length });
      return bufferViews.length - 1;
    },
    finish(rest = {}) {
      const document = { ...json, ...rest, accessors, bufferViews, buffers: [{ byteLength: length }, { byteLength: fallback, extensions: { EXT_meshopt_compression: { fallback: true } } }] };
      const text = Buffer.from(JSON.stringify(document)), spaces = (4 - (text.length % 4)) % 4;
      const head = Buffer.alloc(20), mid = Buffer.alloc(8), total = 28 + text.length + spaces + length;
      head.write("glTF", 0, "latin1"); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8); head.writeUInt32LE(text.length + spaces, 12); head.write("JSON", 16, "latin1");
      mid.writeUInt32LE(length, 0); mid.write("BIN\0", 4, "latin1");
      return Buffer.concat([head, text, Buffer.alloc(spaces, 32), mid, ...chunks]);
    },
  };
}
// Order for the codec and the vertex cache: { index, order }, order[i] the new place of vertex i.
export function reorder(index) {
  const [order] = MeshoptEncoder.reorderMesh(index, true, true);
  return { index, order };
}
