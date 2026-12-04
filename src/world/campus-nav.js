import { Vector3 } from '../vendor/three-r180.js';

// These are stair and landing centre lines from the exported campus geometry.
// Sampling them prevents a .5 m grid missing a narrow, off-grid connection.
const STAIR_ROUTES = [
  [[-35, .41, -34.6], [-35, 4.455, -44], [-33, 4.455, -44], [-33, 8.5, -35.15], [-30.8, 8.5, -35.15], [-30.8, 8.5, -44], [-45, 8.5, -44]],
  [[-53, .41, -32.15], [-53, 5, -44.34], [-55, 5, -44.34]],
  [[-66.3, .41, -42.1], [-66.3, 3.885, -32.2], [-68.3, 3.885, -32.2], [-68.3, 7.36, -41.55], [-64.25, 7.36, -41.55]],
  // R05's new short stair already joins V41 on the grid. Its narrow top
  // landing needs a centre line through the opening into the north ring.
  [[-75.1, 9.6, -42], [-75.1, 9.6, -45.5]],
];

/** Layered graph: a node is (x,y,z), so an upper walkway cannot alias its floor below. */
export function createCampusNav(physics, context = {}, config = {}) {
  const bounds = config.arenaBounds ?? config.bounds ?? context.arenaBounds ?? { minX: -103, maxX: -28, minZ: -54, maxZ: 24 };
  const largeMap = bounds.maxX - bounds.minX > 150 || bounds.maxZ - bounds.minZ > 150;
  const cell = config.navCell ?? (largeMap ? .75 : .5), radius = config.navRadius ?? .28, height = config.navHeight ?? 1.65;
  const minX = Math.ceil(bounds.minX / cell) * cell, minZ = Math.ceil(bounds.minZ / cell) * cell;
  const width = Math.floor((bounds.maxX - minX) / cell) + 1, depth = Math.floor((bounds.maxZ - minZ) / cell) + 1;
  const nodes = [], bins = new Map();
  const layers = [];
  let built = false, building = false, componentCount = 0, edgeCount = 0, buildMilliseconds = 0;
  const rng = typeof context.rng === 'function' ? context.rng : Math.random;
  const key = (x, z) => `${Math.round((x - minX) / cell)},${Math.round((z - minZ) / cell)}`;
  const inside = (x, z) => x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;
  function addNode(x, y, z) {
    const bin = key(x, z), list = bins.get(bin) ?? [];
    for (const id of list) { const n = nodes[id]; if (Math.hypot(n.x - x, n.z - z) < .065 && Math.abs(n.y - y) < .1) return id; }
    const id = nodes.length;
    nodes.push({ x, y, z, id, component: -1, edges: [] }); list.push(id); bins.set(bin, list); return id;
  }
  function canTraverse(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, distance = Math.hypot(dx, dz);
    // Stair steps may rise .42 m; absent support and ledges are never walk edges.
    if (distance < 1e-6) return Math.abs(a.y - b.y) < .08;
    const count = Math.max(1, Math.ceil(distance / .14));
    let lastY = a.y;
    for (let i = 1; i <= count; i++) {
      const t = i / count, x = a.x + dx * t, z = a.z + dz * t;
      const expected = a.y + (b.y - a.y) * t;
      const y = physics.supportHeight(x, z, Math.min(lastY + .425, expected + .425), radius);
      if (!Number.isFinite(y) || y < lastY - .425 || Math.abs(y - expected) > .46 || !physics.canStand({ x, y, z }, radius, height)) return false;
      lastY = y;
    }
    return Math.abs(lastY - b.y) < .15;
  }
  function connect(a, b) {
    if (a === b || nodes[a].edges.includes(b)) return;
    const horizontal = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
    // A grid edge can span several individually valid stair risers. The .14 m
    // support samples enforce the step limit at each riser rather than per edge.
    if (Math.abs(nodes[a].y - nodes[b].y) > horizontal * 2 + .425 || !canTraverse(nodes[a], nodes[b]) || !canTraverse(nodes[b], nodes[a])) return;
    nodes[a].edges.push(b); nodes[b].edges.push(a); edgeCount++;
  }
  function build() {
    if (built || building) return;
    building = true;
    const start = performance.now();
    for (let iz = 0; iz < depth; iz++) for (let ix = 0; ix < width; ix++) {
      const x = minX + ix * cell, z = minZ + iz * cell;
      physics.supportHeights(x, z, config.navMinY ?? -5, config.navMaxY ?? 12, layers);
      for (const layer of layers) {
        const y = physics.supportHeight(x, z, layer + .425, radius);
        if (physics.canStand({ x, y, z }, radius, height)) addNode(x, y, z);
      }
    }
    for (const route of config.navRoutes ?? STAIR_ROUTES) {
      for (let segment = 1; segment < route.length; segment++) {
        const a = route[segment - 1], b = route[segment], count = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / .2));
        let previous = -1;
        for (let i = 0; i <= count; i++) {
          const t = i / count, x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t, expectedY = a[1] + (b[1] - a[1]) * t;
          if (!inside(x, z)) { previous = -1; continue; }
          let y = physics.groundHeight(x, z, expectedY + .42);
          if (Number.isFinite(y)) y = physics.supportHeight(x, z, y + .425, radius);
          if (!Number.isFinite(y) || Math.abs(y - expectedY) > .55 || !physics.canStand({ x, y, z }, radius, height)) { previous = -1; continue; }
          const id = addNode(x, y, z); if (previous >= 0) connect(previous, id); previous = id;
        }
      }
    }
    // Spatial neighbours only; each edge still proves continuous floor and clearance.
    for (const a of nodes) {
      const bx = Math.round((a.x - minX) / cell), bz = Math.round((a.z - minZ) / cell);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        for (const id of bins.get(`${bx + dx},${bz + dz}`) ?? []) {
          const b = nodes[id];
          if (id <= a.id || Math.hypot(a.x - b.x, a.z - b.z) > cell * 1.43) continue;
          connect(a.id, id);
        }
      }
    }
    const stack = [];
    for (const n of nodes) if (n.component < 0) {
      n.component = componentCount++; stack.push(n.id);
      while (stack.length) { const a = nodes[stack.pop()]; for (const id of a.edges) if (nodes[id].component < 0) { nodes[id].component = n.component; stack.push(id); } }
    }
    buildMilliseconds = performance.now() - start; building = false; built = true;
  }
  function nearestNode(pos, maxDistance = 3, strictLayer = true) {
    build(); if (!inside(pos.x, pos.z)) return null;
    let best = null, distance = maxDistance * maxDistance;
    const bx = Math.round((pos.x - minX) / cell), bz = Math.round((pos.z - minZ) / cell), limit = Math.ceil(maxDistance / cell) + 1;
    for (let dz = -limit; dz <= limit; dz++) for (let dx = -limit; dx <= limit; dx++) for (const id of bins.get(`${bx + dx},${bz + dz}`) ?? []) {
      const n = nodes[id];
      if (strictLayer && Number.isFinite(pos.y) && Math.abs(n.y - pos.y) > .65) continue;
      const d = (pos.x - n.x) ** 2 + (pos.z - n.z) ** 2 + (Number.isFinite(pos.y) ? (pos.y - n.y) ** 2 : 0);
      if (d < distance) { distance = d; best = n; }
    }
    return best;
  }
  const heap = [], scores = [];
  let costs = new Float64Array(0), parents = new Int32Array(0), seen = new Uint32Array(0), closed = new Uint32Array(0), searchStamp = 0;
  function push(id, score) { let i = heap.length; heap.push(id); scores.push(score); while (i > 0) { const p = (i - 1) >> 1; if (scores[p] <= score) break; heap[i] = heap[p]; scores[i] = scores[p]; i = p; } heap[i] = id; scores[i] = score; }
  function pop() { const result = heap[0], id = heap.pop(), score = scores.pop(); if (heap.length) { let i = 0; while (i * 2 + 1 < heap.length) { let c = i * 2 + 1; if (c + 1 < heap.length && scores[c + 1] < scores[c]) c++; if (scores[c] >= score) break; heap[i] = heap[c]; scores[i] = scores[c]; i = c; } heap[i] = id; scores[i] = score; } return result; }
  function findPath(from, to) {
    const start = nearestNode(from), goal = nearestNode(to);
    if (!start || !goal || start.component !== goal.component) return null;
    if (costs.length !== nodes.length) {
      costs = new Float64Array(nodes.length); parents = new Int32Array(nodes.length); seen = new Uint32Array(nodes.length); closed = new Uint32Array(nodes.length);
    }
    if (++searchStamp === 0xffffffff) { seen.fill(0); closed.fill(0); searchStamp = 1; }
    const heuristic = a => Math.hypot(a.x - goal.x, a.y - goal.y, a.z - goal.z);
    heap.length = scores.length = 0; costs[start.id] = 0; parents[start.id] = -1; seen[start.id] = searchStamp; push(start.id, heuristic(start));
    let expanded = 0;
    while (heap.length) {
      const id = pop(); if (closed[id] === searchStamp) continue; if (id === goal.id) break;
      closed[id] = searchStamp; if (++expanded > nodes.length) return null;
      const a = nodes[id];
      for (const next of a.edges) {
        const b = nodes[next], score = costs[id] + Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        if (seen[next] !== searchStamp || score < costs[next]) { parents[next] = id; costs[next] = score; seen[next] = searchStamp; push(next, score + heuristic(b)); }
      }
    }
    if (seen[goal.id] !== searchStamp) return null;
    const route = []; for (let id = goal.id; id >= 0; id = parents[id]) route.push(nodes[id]); route.reverse();
    // Bounded pruning keeps stairs and holes honest without costly all-pairs visibility.
    const path = [];
    for (let i = 0; i < route.length - 1;) {
      let next = i + 1;
      for (let j = Math.min(route.length - 1, i + 14); j > i + 1; j--) if (canTraverse(route[i], route[j])) { next = j; break; }
      path.push(new Vector3(route[next].x, route[next].y, route[next].z)); i = next;
    }
    if (!path.length) path.push(new Vector3(goal.x, goal.y, goal.z));
    if (Number.isFinite(to.y) && Math.abs(goal.y - to.y) < .25 && canTraverse(goal, to)) path[path.length - 1].set(to.x, to.y, to.z);
    return path;
  }
  return {
    cell, nodes, build,
    isWalkable(x, z, y) { const n = nearestNode({ x, y, z }, cell * .95); return Boolean(n && (!Number.isFinite(y) || Math.abs(n.y - y) < .65)); },
    nearestPoint(pos, maxDistance = 3) { const n = nearestNode(pos, maxDistance); return n ? new Vector3(n.x, n.y, n.z) : null; },
    canReach(from, to) { const a = nearestNode(from), b = nearestNode(to); return Boolean(a && b && a.component === b.component); },
    clearLine(from, to) { build(); return canTraverse(from, to); },
    findPath,
    randomPoint(from, r) {
      const start = nearestNode(from); if (!start) return new Vector3(from.x, Number.isFinite(from.y) ? from.y : 0, from.z);
      let selected = start, matches = 0;
      for (const n of nodes) if (n.component === start.component && (n.x - from.x) ** 2 + (n.z - from.z) ** 2 <= r * r && rng() < 1 / ++matches) selected = n;
      return new Vector3(selected.x, selected.y, selected.z);
    },
    stats: () => ({ nodes: nodes.length, edges: edgeCount, components: componentCount, buildMilliseconds, bounds, cell }),
  };
}
