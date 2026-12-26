// 3v3 对抗: one arena as the world knows it. The numbers that can be written down are in
// src/match/skirmish-config.js; everything that depends on what is standing in the map (where a
// squad of three fits, what the nav mesh joins up) is read off the level here, at match start, so
// a rebuilt bunker interior needs no change in this file.
//
//   arena = {
//     id, name, code,
//     ring          [{ x, z }] the limit as the map draws it (the tower's fence, the hall's walls)
//     fence         the same ring when a fence stands on it (tower), else null (the bunker's walls do it)
//     contains(pos) true inside the arena: bots are never sent, routed or left anywhere else
//     centre        a walkable spot in the middle
//     spawns        [{ pos, yaw }, { pos, yaw }] the two ends; the squads swap them every round
//     points        walkable spots the bots sweep when they have lost the other squad
//     box           where a spectator's free camera may be
//   }
import { Vector3 } from "../vendor/three-r180.js";
import { HALL, hallFrame, hallPoint } from "../world/bunker-rooms.js";
import { behindGates } from "../match/gates.js";
import { SKIRMISH, arenaDef } from "../match/skirmish-config.js";
import { isSafeGroundPoint, placeSquad } from "./spawning.js";

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const vec = (node) => new Vector3(node.x, node.y, node.z);

// Even-odd, on { x, z } corners (the same test the play boundary uses).
export function insideRing(ring, x, z) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

// Metres from a point inside a convex ring to its nearest edge.
export function edgeDistance(ring, x, z) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
    best = Math.min(best, Math.abs((x - a.x) * dz - (z - a.z) * dx) / length);
  }
  return best;
}

// Facing `to` from `from`, as the player's own yaw counts it (0 looks down -z).
const facing = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
// Which way a squad put down at `from` looks: along the first metres of the walk to the other
// end, turned towards open floor when that way is a wall (a spot beside a partition or a pillar).
function outlook(physics, from, to) {
  const path = physics.nav.findPath?.(from, to) || [];
  const want = facing(from, path.find((point) => flat(point, from) >= 6) || to);
  const eye = new Vector3(from.x, from.y + 1.5, from.z), dir = new Vector3();
  let best = want, score = -Infinity;
  for (let i = 0; i < 16; i++) {
    const yaw = want + i * Math.PI / 8;
    dir.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    const open = Math.min(physics.raycast(eye, dir, 14)?.dist ?? 14, 14);
    const value = open + 5 * Math.cos(yaw - want);
    if (value > score) { score = value; best = yaw; }
  }
  return best;
}

// A squad can be put down here: the formation fits however it is turned, and three spots of the
// insertion ring (src/enemies/hunt-deployment.js: 2-4 m out, 2.4 m apart) are there to stand on.
function squadFits(physics, pos) {
  for (let turn = 0; turn < 6; turn++) {
    let calls = 0;
    const rng = () => (calls++ === 0 ? 0 : turn / 6);
    if (placeSquad([{ pos }], pos, rng, physics, { size: 3, minPlayerDistance: 0 }).length !== 3) return false;
  }
  let ring = 0;
  const taken = [];
  for (let sector = 0; sector < 16 && ring < 3; sector++) {
    const yaw = sector * Math.PI / 8;
    const raw = new Vector3(pos.x + 3 * Math.cos(yaw), pos.y, pos.z + 3 * Math.sin(yaw));
    const spot = physics.nav.nearestPoint(raw, 1.2);
    if (!spot || Math.abs(spot.y - pos.y) > 0.5 || !isSafeGroundPoint(physics, spot) || !physics.nav.canReach(pos, spot)) continue;
    if (taken.some((other) => other.distanceTo(spot) < 2.4)) continue;
    taken.push(spot);
    ring++;
  }
  return ring >= 3;
}

// Two ends for the two squads out of two lists of candidates, each best first: joined on foot, as
// far apart as the arena allows (the walk is never shorter than the straight line, which is what
// is measured: a path search per pair would hold the deployment up), out of each other's sight
// where that can be had.
function pairSpawns(physics, first, second, apart) {
  const eye = (pos) => new Vector3(pos.x, pos.y + 1.6, pos.z);
  let best = null, score = -Infinity;
  for (const a of first.slice(0, 8)) {
    for (const b of second.slice(0, 8)) {
      if (!physics.nav.canReach(a.pos, b.pos)) continue;
      const gap = flat(a.pos, b.pos);
      const hidden = !physics.lineOfSight(eye(a.pos), eye(b.pos));
      const value = Math.min(gap, apart * 2) + (hidden ? apart : 0) - a.cost - b.cost + (gap >= apart ? 1000 : 0);
      if (value > score) { score = value; best = [a.pos, b.pos]; }
    }
  }
  return best;
}

// One candidate per `cell` metres out of `nodes`, cheapest `cost(node)` first, each a place a squad fits.
function candidates(physics, nodes, cost, { cell = 2, limit = 8, anchor = null } = {}) {
  const seen = new Set(), out = [];
  for (const node of [...nodes].sort((a, b) => cost(a) - cost(b))) {
    const key = `${Math.round(node.x / cell)},${Math.round(node.z / cell)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const pos = vec(node);
    if (anchor && !physics.nav.canReach(anchor, pos)) continue;
    if (!isSafeGroundPoint(physics, pos) || !squadFits(physics, pos)) continue;
    out.push({ pos, cost: cost(node) });
    if (out.length >= limit) break;
  }
  return out;
}

// Spots the bots walk to when nobody is in sight: the middle first, then towards each corner.
function sweepPoints(physics, centre, corners, contains) {
  const points = [centre.clone()];
  for (const corner of corners) {
    for (const share of [0.55, 0.3]) {
      const raw = new Vector3(centre.x + (corner.x - centre.x) * share, centre.y, centre.z + (corner.z - centre.z) * share);
      const spot = physics.nav.nearestPoint(raw, 6) || physics.nav.nearestPoint({ x: raw.x, z: raw.z, y: NaN }, 6);
      if (!spot || !contains(spot) || !physics.nav.canReach(centre, spot) || points.some((other) => other.distanceTo(spot) < 8)) continue;
      points.push(spot);
      break;
    }
  }
  return points;
}

// The largest set of joined-up nodes among `nodes` (after the arena's nav fence is up).
function mainComponent(nodes) {
  const count = new Map();
  for (const node of nodes) count.set(node.component, (count.get(node.component) || 0) + 1);
  let best = -1, most = 0;
  for (const [component, size] of count) if (component >= 0 && size > most) { best = component; most = size; }
  return nodes.filter((node) => node.component === best);
}

function bunkerArena(def, physics, gates) {
  const tune = SKIRMISH.spawn, nav = physics.nav;
  const [s0, s1] = HALL.s, [r0, r1] = HALL.r;
  const contains = (pos) => behindGates(gates, pos);
  nav.setFence(contains);
  const corners = [[s0, r0], [s0, r1], [s1, r1], [s1, r0]].map(([s, r]) => {
    const [x, z] = hallPoint(s, r);
    return { x, z };
  });
  // The hall floor and what stands a step or a deck above it; not the stairs up to the gates.
  const floor = mainComponent(nav.nodes.filter((node) => {
    if (node.out || node.y < HALL.floor - 0.6 || node.y > HALL.floor + 2.2) return false;
    const { s, r } = hallFrame(node.x, node.z);
    node.hallS = s;
    return s > s0 + tune.edge && s < s1 - tune.edge && r > r0 + tune.edge && r < r1 - tune.edge;
  }));
  if (!floor.length) throw new Error("skirmish: the bunker hall has no walkable floor");
  const middle = floor.reduce((best, node) => (Math.abs(node.hallS) + Math.abs(hallFrame(node.x, node.z).r) <
    Math.abs(best.hallS) + Math.abs(hallFrame(best.x, best.z).r) ? node : best));
  const centre = vec(middle);
  // The two ends of the long axis: the north store and the loading dock side.
  const across = (node) => Math.abs(hallFrame(node.x, node.z).r) * 0.35;
  const north = candidates(physics, floor.filter((node) => node.hallS < s0 + tune.edge + tune.band), (node) => node.hallS - s0 + across(node), { anchor: centre });
  const south = candidates(physics, floor.filter((node) => node.hallS > s1 - tune.edge - tune.band), (node) => s1 - node.hallS + across(node), { anchor: centre });
  const pair = pairSpawns(physics, north, south, tune.apart);
  if (!pair) throw new Error("skirmish: no two squad spawns at the ends of the bunker hall");
  const xs = corners.map((corner) => corner.x), zs = corners.map((corner) => corner.z);
  // Where the arena reaches outside the hall's shell: the shafts and corridors up to each gate,
  // one box a gate, with room to spare (the level keeps the surface batches over them drawn).
  const shafts = gates.map((gate) => {
    const box = { minX: gate.pos.x, maxX: gate.pos.x, minZ: gate.pos.z, maxZ: gate.pos.z };
    for (const node of nav.nodes) {
      if (node.out || Math.hypot(node.x - gate.pos.x, node.z - gate.pos.z) > tune.shaftReach) continue;
      const { s, r } = hallFrame(node.x, node.z);
      if (s > s0 && s < s1 && r > r0 && r < r1) continue;
      box.minX = Math.min(box.minX, node.x); box.maxX = Math.max(box.maxX, node.x);
      box.minZ = Math.min(box.minZ, node.z); box.maxZ = Math.max(box.maxZ, node.z);
    }
    return { minX: box.minX - tune.shaftMargin, maxX: box.maxX + tune.shaftMargin, minZ: box.minZ - tune.shaftMargin, maxZ: box.maxZ + tune.shaftMargin };
  });
  return {
    // every gate is shut and the arena is all below them: of the surface only what roofs the shafts is ever on screen
    ...def, ring: corners, fence: null, cull: "surface", shafts, contains, centre,
    spawns: pair.map((pos, index) => ({ pos, yaw: outlook(physics, pos, pair[1 - index]) })),
    points: sweepPoints(physics, centre, corners, contains),
    box: { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), minY: HALL.floor + 0.6, maxY: HALL.top - 0.9 },
  };
}

function towerArena(def, physics, gates) {
  const tune = SKIRMISH.spawn, nav = physics.nav;
  const ring = def.ring.map(([x, z]) => ({ x, z }));
  const contains = (pos) => insideRing(ring, pos.x, pos.z) && !behindGates(gates, pos);
  nav.setFence(contains);
  const middle = { x: ring.reduce((sum, corner) => sum + corner.x, 0) / ring.length, z: ring.reduce((sum, corner) => sum + corner.z, 0) / ring.length };
  // Street level, clear of the fence: the yard's own ground, not a pad's roof or a gantry.
  const ground = mainComponent(nav.nodes.filter((node) => !node.out && node.y > -1.5 && node.y < 1.6 &&
    edgeDistance(ring, node.x, node.z) >= tune.edge));
  if (!ground.length) throw new Error("skirmish: the tower arena has no walkable ground");
  const centre = vec(ground.reduce((best, node) => (flat(node, middle) < flat(best, middle) ? node : best)));
  const ends = def.spawnHints.map(([x, z]) => candidates(physics,
    ground.filter((node) => Math.hypot(node.x - x, node.z - z) < tune.band), (node) => Math.hypot(node.x - x, node.z - z), { anchor: centre }));
  const pair = pairSpawns(physics, ends[0], ends[1], tune.apart);
  if (!pair) throw new Error("skirmish: no two squad spawns in the tower arena");
  const xs = ring.map((corner) => corner.x), zs = ring.map((corner) => corner.z);
  return {
    // every gate is shut and the arena is all above them: the hall is never on screen
    ...def, ring, fence: ring, cull: "hall", contains, centre,
    spawns: pair.map((pos, index) => ({ pos, yaw: outlook(physics, pos, pair[1 - index]) })),
    points: sweepPoints(physics, centre, ring, contains),
    box: { minX: Math.min(...xs) - 6, maxX: Math.max(...xs) + 6, minZ: Math.min(...zs) - 6, maxZ: Math.max(...zs) + 6, minY: -2, maxY: 42 },
  };
}

// Reads the arena off the level and closes the world around it: the nav mesh stops at its limit,
// and a fenced arena also stops every moving body there (src/world/campus-physics.js setFence).
// Deterministic: every page of a networked match builds the same arena.
export function openArena(id, { physics, gates = [] }) {
  const def = arenaDef(id);
  physics.nav.build?.();
  try {
    const arena = def.id === "tower" ? towerArena(def, physics, gates) : bunkerArena(def, physics, gates);
    physics.setFence?.(arena.fence);
    return arena;
  } catch (error) {
    closeArena(physics);
    throw error;
  }
}

// Back to the whole map (a bounty match, the title).
export function closeArena(physics) {
  physics?.nav?.setFence?.(null);
  physics?.setFence?.(null);
}

// What the rules, the bots and the link are built from in a skirmish. The lair is only the name
// of the arena's middle; there are no strongholds and no ways out.
export function skirmishSites(arena, { gates = [], shafts = [] } = {}) {
  return {
    lair: { pos: arena.centre.clone(), label: arena.name },
    elites: [], extractions: [], gates, shafts, arena,
    teams: null,
  };
}
