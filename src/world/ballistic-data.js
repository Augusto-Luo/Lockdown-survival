// Bullet geometry as scripts/export-ballistics.py writes it (ballistic.bin); the layout is described there.

const MAGIC = 0x54424b4c; // "LKBT", little-endian

/**
 * bytes: an ArrayBuffer or Uint8Array holding ballistic.bin.
 * Resolves to { sourceSHA256, triangles, surfaces }: nine numbers and one surface kind per triangle,
 * in the order they were exported. Both are plain arrays, since map-cuts.js appends to them.
 */
export async function decodeBallistic(bytes) {
  const file = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < 12 || view.getUint32(0, true) !== MAGIC || view.getUint32(4, true) !== 1)
    throw new Error("ballistic.bin is not bullet geometry this build can read");
  const bodyStart = 12 + view.getUint32(8, true);
  const header = JSON.parse(new TextDecoder().decode(file.subarray(12, bodyStart)));
  const inflated = new Blob([file.subarray(bodyStart)]).stream().pipeThrough(new DecompressionStream("deflate"));
  const body = new Uint8Array(await new Response(inflated).arrayBuffer());
  if (body.length !== header.bodyBytes) throw new Error("ballistic.bin is cut short");

  let at = 0;
  const varint = () => {
    let value = 0, place = 1, byte;
    do {
      byte = body[at++];
      value += (byte & 127) * place;
      place *= 128;
    } while (byte > 127);
    return value;
  };

  const count = header.positions, xyz = new Float64Array(count * 3);
  for (let axis = 0; axis < 3; axis++) {
    let value = 0;
    for (let i = 0; i < count; i++) {
      const step = varint();
      value += step % 2 ? -(step + 1) / 2 : step / 2;
      // a whole number of 1/scale metres: the division gives the same double the decimal text would
      xyz[i * 3 + axis] = value / header.scale;
    }
  }

  const corners = header.triangles * 3, codes = at, ids = new Uint32Array(corners), triangles = [];
  at += corners; // the positions that code 255 refers to follow the corner codes
  let next = 0;
  for (let i = 0; i < corners; i++) {
    const code = body[codes + i];
    const id = (ids[i] = code === 0 ? next++ : code === 255 ? next - varint() : ids[i - code]);
    triangles.push(xyz[id * 3], xyz[id * 3 + 1], xyz[id * 3 + 2]);
  }
  if (at !== body.length || next !== count) throw new Error("ballistic.bin is damaged");

  const surfaces = [];
  for (let i = 0; i < header.runs.length; i += 2) {
    const kind = header.surfaces[header.runs[i]];
    for (let left = header.runs[i + 1]; left > 0; left--) surfaces.push(kind);
  }
  return { sourceSHA256: header.sourceSHA256, triangles, surfaces };
}
