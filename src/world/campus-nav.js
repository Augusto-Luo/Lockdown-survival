import { Vector3 } from '../vendor/three-r180.js';
import { ROPES } from './ropes.js';

// These are stair and landing centre lines from the exported campus geometry.
// Sampling them prevents a .5 m grid missing a narrow, off-grid connection.
const STAIR_ROUTES = [
  [[-35, .41, -34.6], [-35, 4.455, -44], [-33, 4.455, -44], [-33, 8.5, -35.15], [-30.8, 8.5, -35.15], [-30.8, 8.5, -44], [-45, 8.5, -44]],
  [[-53, .41, -32.15], [-53, 5, -44.34], [-55, 5, -44.34]],
  [[-66.3, .41, -42.1], [-66.3, 3.885, -32.2], [-68.3, 3.885, -32.2], [-68.3, 7.36, -41.55], [-64.25, 7.36, -41.55]],
  // R05's new short stair already joins V41 on the grid. Its narrow top
  // landing needs a centre line through the opening into the north ring.
  [[-75.1, 9.6, -42], [-75.1, 9.6, -45.5]],
  // W1 junctions (tools/map/w1_paths.py): the 4.05 -> 5 m stair and the transfer's roof stair sit
  // between rails 1.25-1.45 m apart, narrower than two .75 m grid columns.
  [[-57.55, 5, -40.3], [-57.55, 5, -39.4], [-57.55, 4.05, -32.6], [-57.55, 4.05, -30.5]],
  [[-56, 5, -44.3], [-56, 5, -45.2], [-55, 4.6, -45.5], [-54.5, 4.36, -45.6]],
  // E2 relay tower (tools/map/e2_paths.py). The scaffold decks and gangways are 1.5 m wide between
  // their rails and stand askew to the grid, so grid columns alone leave them in pieces. Centre lines:
  // west stair tower, ground to its top landing
  [[41.2, .46, 53.6], [40.679, .46, 51.62], [39.6, 2.608, 47.351], [39.45, 2.608, 46.75], [40.71, 2.608, 46.43], [40.86, 2.608, 47.033],
    [41.939, 4.808, 51.301], [42.09, 4.808, 51.9], [40.83, 4.808, 52.22], [40.679, 4.808, 51.62], [39.6, 7.008, 47.351], [39.45, 7.008, 46.75],
    [40.71, 7.008, 46.43], [40.86, 7.008, 47.033], [41.939, 9.208, 51.301], [42.05, 9.208, 51.75], [41.32, 9.208, 52.13]],
  // west deck -> that landing -> south-west gangway -> tower deck
  [[38.9, 9.21, 52.2], [40.2, 9.21, 51.9], [41.32, 9.21, 52.13], [42.73, 9.23, 51.77], [48.3, 9.23, 50.33], [49.6, 9.21, 50]],
  // east stair tower: its foot stands .84 m from a tower footing, entered from either side
  [[71.6, .46, 36.65], [70.44, .46, 36.94], [69.47, .46, 37.18], [69.367, .46, 36.774], [68.244, 2.608, 32.519], [68.09, 2.608, 31.92],
    [66.83, 2.608, 32.25], [66.987, 2.608, 32.85], [68.11, 4.808, 37.106], [68.27, 4.808, 37.7], [69.52, 4.808, 37.37], [69.367, 4.808, 36.774],
    [68.244, 7.008, 32.519], [68.09, 7.008, 31.92], [66.83, 7.008, 32.25], [66.987, 7.008, 32.85], [68.11, 9.208, 37.106], [68.22, 9.208, 37.55],
    [69.05, 9.208, 37.53]],
  [[67.9, .46, 37.58], [69.47, .46, 37.18]],
  // east deck -> that landing -> east gangway -> tower deck
  [[70.94, 9.21, 37.03], [69.05, 9.21, 37.53], [67.65, 9.21, 37.9], [66, 9.23, 38.32], [65, 9.21, 38.58]],
  // B08b corridor's court door -> landing -> ramp -> west deck (south part)
  [[35.2, 8.5, 45], [36.6, 8.52, 43.9], [37.2, 8.52, 43.75], [37.34, 8.52, 44.3], [37.94, 9.208, 46.68], [38.2, 9.21, 47.7]],
  [[37.63, 9.21, 45.49], [40.03, 9.21, 54.98]],
  // that landing -> ramp between B08b's wall and the tower's west leg -> west deck (north part)
  [[36.7, 8.52, 43.5], [36.4, 8.62, 42.6], [36.3, 8.75, 42], [36.2, 8.91, 41.2], [36.1, 9.21, 39.6], [36, 9.21, 38.6]],
  // west deck (north part) and its gangway
  [[34.04, 9.21, 31.25], [35.83, 9.21, 38.37]],
  [[34.9, 9.21, 33.4], [35.3, 9.23, 33.45], [42.3, 9.23, 31.7], [43.6, 9.21, 31.3]],
  // east deck, its new gangway onto the tower deck's north half, south deck, the corner between them
  [[67.75, 9.21, 24.98], [70.94, 9.21, 37.03], [74.12, 9.21, 49.09]],
  [[67.98, 9.21, 24.92], [67, 9.23, 25.18], [63.45, 9.23, 26.12], [62.4, 9.21, 26.4]],
  [[47.47, 9.21, 56.9], [73.91, 9.21, 51.29]],
  [[72.5, 9.21, 51.59], [74.4, 9.21, 51.19], [74.6, 9.21, 50.2], [74.12, 9.21, 49.09]],
  [[56.95, 9.21, 54.9], [56.71, 9.23, 53.08], [56.4, 9.21, 51.2]],
  // tower deck: the alley between the north-west cabin and the hall joins its north strip to the west side
  [[42.9, 9.21, 14.4], [45.2, 9.21, 22.4]],
];

// Baked graphs (scripts/bake-nav.mjs → public/campus/nav.bin) skip the boot-time build. Bump the
// version whenever build() or the physics queries it relies on change what they produce.
export const NAV_DATA_VERSION = 1;
const NAV_MAGIC = 0x56414e43; // "CNAV"

/** Fast 64-bit (two FNV-1a lanes) digest of a string; ties a baked graph to the exact map.json text. */
export function hashText(text) {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

/** nav (built) → ArrayBuffer: header JSON, node xyz (f64), CSR edge offsets and neighbours (u32), in build order. */
export function encodeCampusNav(nav, mapHash) {
  nav.build();
  const nodes = nav.nodes, n = nodes.length;
  let m = 0; for (const node of nodes) m += node.edges.length;
  const header = new TextEncoder().encode(JSON.stringify({ signature: nav.signature, mapHash, nodes: n, neighbours: m }));
  const headerBytes = Math.ceil((8 + header.length) / 8) * 8;
  const buffer = new ArrayBuffer(headerBytes + n * 24 + (n + 1) * 4 + m * 4);
  const view = new DataView(buffer);
  view.setUint32(0, NAV_MAGIC, true); view.setUint32(4, header.length, true);
  new Uint8Array(buffer, 8, header.length).set(header);
  const xyz = new Float64Array(buffer, headerBytes, n * 3), offsets = new Uint32Array(buffer, headerBytes + n * 24, n + 1);
  const neighbours = new Uint32Array(buffer, headerBytes + n * 24 + (n + 1) * 4, m);
  let k = 0;
  nodes.forEach((node, i) => {
    xyz[i * 3] = node.x; xyz[i * 3 + 1] = node.y; xyz[i * 3 + 2] = node.z; offsets[i] = k;
    for (const id of node.edges) neighbours[k++] = id;
  });
  offsets[n] = k;
  return buffer;
}

/** ArrayBuffer → { header, xyz, offsets, neighbours } or null when it is not a baked nav graph. */
export function decodeCampusNav(buffer) {
  if (!buffer || buffer.byteLength < 8) return null;
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== NAV_MAGIC) return null;
  const length = view.getUint32(4, true), headerBytes = Math.ceil((8 + length) / 8) * 8;
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length)));
  const n = header.nodes, m = header.neighbours;
  if (buffer.byteLength !== headerBytes + n * 24 + (n + 1) * 4 + m * 4) return null;
  return {
    header,
    xyz: new Float64Array(buffer, headerBytes, n * 3),
    offsets: new Uint32Array(buffer, headerBytes + n * 24, n + 1),
    neighbours: new Uint32Array(buffer, headerBytes + n * 24 + (n + 1) * 4, m),
  };
}

/** Layered graph: a node is (x,y,z), so an upper walkway cannot alias its floor below. */
export function createCampusNav(physics, context = {}, config = {}) {
  const bounds = config.arenaBounds ?? config.bounds ?? context.arenaBounds ?? { minX: -103, maxX: -28, minZ: -54, maxZ: 24 };
  const largeMap = bounds.maxX - bounds.minX > 150 || bounds.maxZ - bounds.minZ > 150;
  const cell = config.navCell ?? (largeMap ? .75 : .5), radius = config.navRadius ?? .28, height = config.navHeight ?? 1.65;
  const minX = Math.ceil(bounds.minX / cell) * cell, minZ = Math.ceil(bounds.minZ / cell) * cell;
  const width = Math.floor((bounds.maxX - minX) / cell) + 1, depth = Math.floor((bounds.maxZ - minZ) / cell) + 1;
  const nodes = [], bins = new Map();
  const layers = [];
  let built = false, building = false, componentCount = 0, edgeCount = 0, buildMilliseconds = 0, prebuilt = false;
  const routes = config.navRoutes ?? STAIR_ROUTES;
  // Pairs of points joined with no floor between them: the bunker's ropes (ropes.js).
  const links = config.navLinks ?? ROPES.map(rope => [rope.top, rope.foot]);
  const signature = JSON.stringify({
    version: NAV_DATA_VERSION, minX, minZ, width, depth, cell, radius, height,
    minY: config.navMinY ?? -5, maxY: config.navMaxY ?? 12, routes: hashText(JSON.stringify(routes)), links: hashText(JSON.stringify(links)),
  });
  const rng = typeof context.rng === 'function' ? context.rng : Math.random;
  const key = (x, z) => `${Math.round((x - minX) / cell)},${Math.round((z - minZ) / cell)}`;
  const inPlay = physics.inPlay ?? (() => true);
  const inside = (x, z) => x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ && inPlay(x, z);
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
  function load(data) {
    if (!data?.header || data.header.signature !== signature) return false;
    const { xyz, offsets, neighbours } = data, n = xyz.length / 3;
    for (let i = 0; i < n; i++) {
      const x = xyz[i * 3], y = xyz[i * 3 + 1], z = xyz[i * 3 + 2], bin = key(x, z), list = bins.get(bin) ?? [];
      nodes.push({ x, y, z, id: i, component: -1, edges: Array.from(neighbours.subarray(offsets[i], offsets[i + 1])) });
      list.push(i); bins.set(bin, list);
    }
    edgeCount = neighbours.length / 2;
    return true;
  }
  function build() {
    if (built || building) return;
    building = true;
    const start = performance.now();
    prebuilt = load(config.navData);
    if (!prebuilt) grid();
    label();
    buildMilliseconds = performance.now() - start; building = false; built = true;
  }
  // Which nodes join up. A fenced-off node (see setFence) is in no component and joins nothing.
  function label() {
    const stack = [];
    componentCount = 0;
    for (const n of nodes) n.component = -1;
    for (const n of nodes) if (n.component < 0 && !n.out) {
      n.component = componentCount++; stack.push(n.id);
      while (stack.length) { const a = nodes[stack.pop()]; for (const id of a.edges) if (nodes[id].component < 0 && !nodes[id].out) { nodes[id].component = n.component; stack.push(id); } }
    }
  }
  // An arena inside the map (src/raid/skirmish-arena.js): while `contains(node)` is set, every node
  // it turns down is gone from the graph, so nothing is found, reached or routed outside the arena.
  // `passes(from, to)`: where the arena can only be crossed one way; a step it turns down is no step.
  // null gives the whole map back.
  let fenced = false;
  const barred = new Set(); // steps, as from * nodes.length + to
  function setFence(contains, passes = null) {
    build();
    if (!contains && !fenced) return;
    fenced = Boolean(contains);
    for (const n of nodes) n.out = fenced && !contains(n);
    barred.clear();
    if (fenced && passes) for (const n of nodes) if (!n.out) for (const id of n.edges) if (!passes(n, nodes[id])) barred.add(n.id * nodes.length + id);
    label();
  }
  function grid() {
    for (let iz = 0; iz < depth; iz++) for (let ix = 0; ix < width; ix++) {
      const x = minX + ix * cell, z = minZ + iz * cell;
      if (!inPlay(x, z)) continue; // movement is clamped to the boundary ring
      physics.supportHeights(x, z, config.navMinY ?? -5, config.navMaxY ?? 12, layers);
      for (const layer of layers) {
        const y = physics.supportHeight(x, z, layer + .425, radius);
        if (physics.canStand({ x, y, z }, radius, height)) addNode(x, y, z);
      }
    }
    for (const route of routes) {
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
    const ends = links.map(link => link.map(([x, y, z]) => {
      const floor = inside(x, z) ? physics.supportHeight(x, z, y + .425, radius) : NaN;
      return Number.isFinite(floor) && Math.abs(floor - y) < .4 && physics.canStand({ x, y: floor, z }, radius, height) ? addNode(x, floor, z) : -1;
    }));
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
    for (const [a, b] of ends) if (a >= 0 && b >= 0 && a !== b) { nodes[a].edges.push(b); nodes[b].edges.push(a); edgeCount++; }
  }
  function nearestNode(pos, maxDistance = 3, strictLayer = true) {
    build(); if (!inside(pos.x, pos.z)) return null;
    let best = null, distance = maxDistance * maxDistance;
    const bx = Math.round((pos.x - minX) / cell), bz = Math.round((pos.z - minZ) / cell), limit = Math.ceil(maxDistance / cell) + 1;
    for (let dz = -limit; dz <= limit; dz++) for (let dx = -limit; dx <= limit; dx++) for (const id of bins.get(`${bx + dx},${bz + dz}`) ?? []) {
      const n = nodes[id];
      if (n.out || strictLayer && Number.isFinite(pos.y) && Math.abs(n.y - pos.y) > .65) continue;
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
        if (b.out || barred.size && barred.has(id * nodes.length + next)) continue;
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
    cell, nodes, build, signature, setFence,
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
    stats: () => ({ nodes: nodes.length, edges: edgeCount, components: componentCount, buildMilliseconds, bounds, cell, prebuilt }),
  };
}
