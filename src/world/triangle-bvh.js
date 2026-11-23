/** Static median BVH. Shared triangle storage stays flat and rays never allocate per triangle. */
export function createTriangleBVH(data = {}, { leafSize = 12 } = {}) {
  const triangles = data.triangles ?? [];
  const count = Math.floor(triangles.length / 9);
  const order = new Int32Array(count);
  const bounds = new Float64Array(count * 6);
  const nodes = [];
  let lastTests = 0, lastNodes = 0;
  for (let i = 0; i < count; i++) {
    order[i] = i;
    const p = i * 9, b = i * 6;
    for (let axis = 0; axis < 3; axis++) {
      bounds[b + axis] = Math.min(triangles[p + axis], triangles[p + 3 + axis], triangles[p + 6 + axis]);
      bounds[b + 3 + axis] = Math.max(triangles[p + axis], triangles[p + 3 + axis], triangles[p + 6 + axis]);
    }
  }
  const centre = (i, axis) => bounds[i * 6 + axis] + bounds[i * 6 + axis + 3];
  function select(lo, hi, k, axis) {
    while (lo < hi) {
      const pivot = centre(order[(lo + hi) >> 1], axis);
      let a = lo, b = hi;
      while (a <= b) {
        while (centre(order[a], axis) < pivot) a++;
        while (centre(order[b], axis) > pivot) b--;
        if (a <= b) { const t = order[a]; order[a++] = order[b]; order[b--] = t; }
      }
      if (k <= b) hi = b;
      else if (k >= a) lo = a;
      else return;
    }
  }
  function build(start, end) {
    const node = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity, start, end, left: -1, right: -1 };
    for (let p = start; p < end; p++) {
      const b = order[p] * 6;
      node.minX = Math.min(node.minX, bounds[b]); node.minY = Math.min(node.minY, bounds[b + 1]); node.minZ = Math.min(node.minZ, bounds[b + 2]);
      node.maxX = Math.max(node.maxX, bounds[b + 3]); node.maxY = Math.max(node.maxY, bounds[b + 4]); node.maxZ = Math.max(node.maxZ, bounds[b + 5]);
    }
    const id = nodes.push(node) - 1;
    if (end - start > leafSize) {
      const dx = node.maxX - node.minX, dy = node.maxY - node.minY, dz = node.maxZ - node.minZ;
      const axis = dx >= dy && dx >= dz ? 0 : dy >= dz ? 1 : 2;
      const mid = (start + end) >> 1;
      select(start, end - 1, mid, axis);
      node.left = build(start, mid); node.right = build(mid, end);
    }
    return id;
  }
  if (count) build(0, count);
  function entry(node, o, d, max) {
    let near = 0, far = max;
    for (let axis = 0; axis < 3; axis++) {
      const key = axis === 0 ? 'X' : axis === 1 ? 'Y' : 'Z', a = axis === 0 ? o.x : axis === 1 ? o.y : o.z, v = axis === 0 ? d.x : axis === 1 ? d.y : d.z;
      const min = node['min' + key], high = node['max' + key];
      if (Math.abs(v) < 1e-12) { if (a < min || a > high) return Infinity; }
      else { let t0 = (min - a) / v, t1 = (high - a) / v; if (t0 > t1) { const t = t0; t0 = t1; t1 = t; } near = Math.max(near, t0); far = Math.min(far, t1); if (near > far) return Infinity; }
    }
    return near;
  }
  const stack = [];
  function raycast(origin, direction, maxDistance = 500) {
    lastTests = lastNodes = 0;
    let distance = maxDistance, hit = -1;
    stack.length = 0;
    if (nodes.length) stack.push(0);
    while (stack.length) {
      const node = nodes[stack.pop()];
      lastNodes++;
      if (entry(node, origin, direction, distance) === Infinity) continue;
      if (node.left >= 0) {
        const a = entry(nodes[node.left], origin, direction, distance), b = entry(nodes[node.right], origin, direction, distance);
        if (a < b) { if (b !== Infinity) stack.push(node.right); if (a !== Infinity) stack.push(node.left); }
        else { if (a !== Infinity) stack.push(node.left); if (b !== Infinity) stack.push(node.right); }
        continue;
      }
      for (let p = node.start; p < node.end; p++) {
        lastTests++;
        const id = order[p], i = id * 9;
        const ax = triangles[i], ay = triangles[i + 1], az = triangles[i + 2];
        const ex = triangles[i + 3] - ax, ey = triangles[i + 4] - ay, ez = triangles[i + 5] - az;
        const fx = triangles[i + 6] - ax, fy = triangles[i + 7] - ay, fz = triangles[i + 8] - az;
        const px = direction.y * fz - direction.z * fy, py = direction.z * fx - direction.x * fz, pz = direction.x * fy - direction.y * fx;
        const det = ex * px + ey * py + ez * pz;
        if (Math.abs(det) < 1e-10) continue;
        const inv = 1 / det, tx = origin.x - ax, ty = origin.y - ay, tz = origin.z - az;
        const u = (tx * px + ty * py + tz * pz) * inv;
        if (u < -1e-8 || u > 1.00000001) continue;
        const qx = ty * ez - tz * ey, qy = tz * ex - tx * ez, qz = tx * ey - ty * ex;
        const v = (direction.x * qx + direction.y * qy + direction.z * qz) * inv;
        if (v < -1e-8 || u + v > 1.00000001) continue;
        const t = (fx * qx + fy * qy + fz * qz) * inv;
        if (t > 1e-5 && t <= distance) { distance = t; hit = id; }
      }
    }
    if (hit < 0) return null;
    const i = hit * 9;
    const ex = triangles[i + 3] - triangles[i], ey = triangles[i + 4] - triangles[i + 1], ez = triangles[i + 5] - triangles[i + 2];
    const fx = triangles[i + 6] - triangles[i], fy = triangles[i + 7] - triangles[i + 1], fz = triangles[i + 8] - triangles[i + 2];
    let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
    const inverse = 1 / Math.hypot(nx, ny, nz) * (nx * direction.x + ny * direction.y + nz * direction.z > 0 ? -1 : 1);
    nx *= inverse; ny *= inverse; nz *= inverse;
    return { dist: distance, triangle: hit, normal: { x: nx, y: ny, z: nz }, surface: data.surfaces?.[hit] ?? 'concrete' };
  }
  return { raycast, stats: () => ({ triangles: count, nodes: nodes.length, lastTriangleTests: lastTests, lastNodeTests: lastNodes }) };
}
