// Which triangles can be seen from a set of places: a small depth-buffer renderer without a graphics card,
// so that what it answers is the same on every machine. It draws names, not colours.
//
//   scene: [{ position (xyz of every vertex, world), index, first (number of its first triangle), solid, both, box }]
//     solid  it hides what lies behind it (glass, leaves and stencils do not)
//     both   it is drawn from behind as well; otherwise its back faces neither show nor hide, as on screen
//   views: [{ at: [x, y, z], faces: [[forward, up]...] }]
// Marks the numbers of the triangles seen in `seen` (Uint8Array).
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";

// The same on several cores: every one draws its share of the views.
export async function markSeenTogether(scene, views, seen, cores = 3) {
  const shared = (array) => { const copy = new array.constructor(new SharedArrayBuffer(array.byteLength)); copy.set(array); return copy; };
  const copies = new Map(), once = (array) => { if (!copies.has(array)) copies.set(array, shared(array)); return copies.get(array); };
  const data = scene.map(({ index, first, solid, both, box, position }) => ({ index: once(index), position: once(position), first, solid, both, box }));
  await Promise.all(Array.from({ length: cores }, (_, n) => new Promise((done, fail) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { seenFrom: true, scene: data, views: views.filter((_, i) => i % cores === n), total: seen.length } });
    worker.once("error", fail);
    worker.once("message", (part) => { for (let i = 0; i < part.length; i++) if (part[i]) seen[i] = 1; done(); });
  })));
}
if (!isMainThread && workerData?.seenFrom) {
  const seen = new Uint8Array(workerData.total);
  markSeen(workerData.scene, workerData.views, seen);
  parentPort.postMessage(seen);
}

export function markSeen(scene, views, seen, size = 640) {
  const depth = new Float32Array(size * size), names = new Int32Array(size * size), half = size / 2, NEAR = 0.02;
  const clipped = Array.from({ length: 8 }, () => [0, 0, 0]), slivers = []; // slivers: name, pixel, nearness
  for (const { at, faces } of views) for (const [f, u] of faces) {
    const r = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
    depth.fill(0); names.fill(-1); slivers.length = 0;
    const inView = ({ min, max }) => {
      // the box against the four sides of a 90 degree pyramid and its near plane
      for (const plane of [f, [f[0] + r[0], f[1] + r[1], f[2] + r[2]], [f[0] - r[0], f[1] - r[1], f[2] - r[2]], [f[0] + u[0], f[1] + u[1], f[2] + u[2]], [f[0] - u[0], f[1] - u[1], f[2] - u[2]]]) {
        let most = 0;
        for (let k = 0; k < 3; k++) most += plane[k] * ((plane[k] > 0 ? max[k] : min[k]) - at[k]);
        if (most < 0) return false;
      }
      return true;
    };
    for (const pass of [true, false]) for (const mesh of scene) {
      if (mesh.solid !== pass || !inView(mesh.box)) continue;
      const { position: P, index, first, both } = mesh;
      for (let t = 0; t < index.length; t += 3) {
        const ia = index[t] * 3, ib = index[t + 1] * 3, ic = index[t + 2] * 3;
        const ax = P[ia] - at[0], ay = P[ia + 1] - at[1], az = P[ia + 2] - at[2];
        const bx = P[ib] - at[0], by = P[ib + 1] - at[1], bz = P[ib + 2] - at[2];
        const cx = P[ic] - at[0], cy = P[ic + 1] - at[1], cz = P[ic + 2] - at[2];
        const aw = ax * f[0] + ay * f[1] + az * f[2], bw = bx * f[0] + by * f[1] + bz * f[2], cw = cx * f[0] + cy * f[1] + cz * f[2];
        if (aw < NEAR && bw < NEAR && cw < NEAR) continue;
        const au = ax * r[0] + ay * r[1] + az * r[2], bu = bx * r[0] + by * r[1] + bz * r[2], cu = cx * r[0] + cy * r[1] + cz * r[2];
        if ((au > aw && bu > bw && cu > cw) || (-au > aw && -bu > bw && -cu > cw)) continue;
        const av = ax * u[0] + ay * u[1] + az * u[2], bv = bx * u[0] + by * u[1] + bz * u[2], cv = cx * u[0] + cy * u[1] + cz * u[2];
        if ((av > aw && bv > bw && cv > cw) || (-av > aw && -bv > bw && -cv > cw)) continue;
        if (!both) {
          // facing away: the eye is behind the plane of the triangle
          const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az), nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
          if (nx * ax + ny * ay + nz * az >= 0) continue;
        }
        if (aw >= NEAR && bw >= NEAR && cw >= NEAR) fill(au, av, aw, bu, bv, bw, cu, cv, cw, first + t / 3, pass);
        else {
          let count = 0;
          const corners = [[au, av, aw], [bu, bv, bw], [cu, cv, cw]];
          for (let k = 0; k < 3; k++) {
            const p = corners[k], q = corners[(k + 1) % 3];
            if (p[2] >= NEAR) clipped[count++] = p;
            if (p[2] >= NEAR !== q[2] >= NEAR) { const s = (NEAR - p[2]) / (q[2] - p[2]); clipped[count++] = [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s, NEAR]; }
          }
          for (let k = 1; k + 1 < count; k++) fill(...clipped[0], ...clipped[k], ...clipped[k + 1], first + t / 3, pass);
        }
      }
    }
    for (const name of names) if (name >= 0) seen[name] = 1;
    for (let i = 0; i < slivers.length; i += 3) if (slivers[i + 2] >= depth[slivers[i + 1]] * 0.999) seen[slivers[i]] = 1;
  }

  function fill(au, av, aw, bu, bv, bw, cu, cv, cw, name, solid) {
    // one over the distance is linear across the picture
    const ai = 1 / aw, bi = 1 / bw, ci = 1 / cw;
    const x0 = (au * ai + 1) * half, y0 = (av * ai + 1) * half, x1 = (bu * bi + 1) * half, y1 = (bv * bi + 1) * half, x2 = (cu * ci + 1) * half, y2 = (cv * ci + 1) * half;
    let area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    // thinner than a pixel: it may show between two of them. Seen if its middle is not hidden.
    const top = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5)), bottom = Math.min(size - 1, Math.floor(Math.max(y0, y1, y2) - 0.5));
    const left = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 0.5)), right = Math.min(size - 1, Math.floor(Math.max(x0, x1, x2) - 0.5));
    let drawn = false;
    if (Math.abs(area) > 1e-9) for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / area, w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / area, w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      drawn = true;
      const near = w0 * ai + w1 * bi + w2 * ci, at = y * size + x;
      if (solid) { if (near > depth[at]) { depth[at] = near; names[at] = name; } }
      else if (near >= depth[at] * 0.999) seen[name] = 1;
    }
    if (drawn) return;
    const mx = Math.floor((x0 + x1 + x2) / 3), my = Math.floor((y0 + y1 + y2) / 3);
    if (mx >= 0 && my >= 0 && mx < size && my < size) slivers.push(name, my * size + mx, (ai + bi + ci) / 3);
  }
}
