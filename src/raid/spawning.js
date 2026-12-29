// Seeded insertion and squad placement with physical clearance.
import { Vector3 } from "../vendor/three-r180.js";

export function isSafeGroundPoint(physics, pos) {
  if (!pos || ![pos.x, pos.y, pos.z].every(Number.isFinite)) return false;
  if (physics?.canStand && !physics.canStand(pos)) return false;
  if (physics?.groundHeight) {
    const floor = physics.groundHeight(pos.x, pos.z, pos.y + 0.6);
    if (!Number.isFinite(floor) || Math.abs(floor - pos.y) > 0.55) return false;
  }
  return !physics?.nav?.isWalkable || physics.nav.isWalkable(pos.x, pos.z, pos.y);
}

// A squad that keeps its distance: the first on `center`, the others `apart` metres (least, most) from
// it and at least the least from each other, on the same floor, in plain sight of the middle and
// joined to it on foot. Drawn by `rng`; each one after the first goes where the squad is thinnest.
// Where the place is too tight they move closer, half the distance at the least; [] if that fails too.
// others: who is there already; nobody is put within `ELBOW` metres of them (`besides` finds a
// center that is not).
const ELBOW = 2.2;
const roomy = (others, node) => others.every((pos) => Math.hypot(pos.x - node.x, pos.z - node.z) >= ELBOW || Math.abs(pos.y - node.y) > 2);
export function besides(center, others, physics) {
  if (roomy(others, center)) return center;
  const nav = physics?.nav, far = (node) => Math.hypot(node.x - center.x, node.z - center.z);
  for (const node of (nav?.nodes || []).filter((node) => Math.abs(node.y - center.y) <= 1.2 && far(node) < 9 && roomy(others, node)).sort((a, b) => far(a) - far(b))) {
    const pos = new Vector3(node.x, node.y, node.z);
    if (isSafeGroundPoint(physics, pos) && (!nav.canReach || nav.canReach(center, pos))) return pos;
  }
  return center;
}
export function spreadSquad(center, count, rng, physics, { apart: [least, most], level = 1.2, others = [] }) {
  const nav = physics?.nav, eye = new Vector3(center.x, center.y + 1.6, center.z), spot = new Vector3();
  const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const around = (nav?.nodes || []).filter((node) => Math.abs(node.y - center.y) <= level && flat(node, center) <= most && flat(node, center) >= least * 0.5 && roomy(others, node));
  const fit = new Map();
  const stands = (node) => {
    if (!fit.has(node)) {
      const pos = new Vector3(node.x, node.y, node.z);
      fit.set(node, isSafeGroundPoint(physics, pos) && (!nav.canReach || nav.canReach(center, pos)) &&
        physics.lineOfSight(eye, spot.set(pos.x, pos.y + 1.6, pos.z)));
    }
    return fit.get(node);
  };
  for (const gap of [least, least * 0.75, least * 0.5]) {
    const squad = [center.clone()], open = around.filter((node) => flat(node, center) >= gap);
    while (squad.length < count) {
      let best = null, score = 0;
      for (let tries = 0; tries < 48 && open.length; tries++) {
        const node = open[Math.min(open.length - 1, Math.floor(rng() * open.length))];
        const room = Math.min(...squad.map((other) => flat(other, node)));
        if (room < gap || room <= score || !stands(node)) continue;
        best = node;
        score = room;
        if (squad.length === 1) break; // the second anywhere, whoever comes after opposite
      }
      if (!best) break;
      squad.push(new Vector3(best.x, best.y, best.z));
    }
    if (squad.length === count) return squad;
  }
  return [];
}

// Whether any of `bodies` has a clear line to somebody turning up at `pos`, standing there or hanging
// over it, or to a few metres around: which way they happen to look does not matter.
const TURN_UP = [[0, 1.2, 0], [0, 3.4, 0], [3, 1.6, 0], [-3, 1.6, 0], [0, 1.6, 3], [0, 1.6, -3]];
export function inSight(physics, bodies, pos) {
  const from = new Vector3(), to = new Vector3();
  return bodies.some((body) => {
    const eye = body.eye || body.headPos;
    if (eye) from.copy(eye);
    else from.copy(body.pos).y += 1.6;
    return TURN_UP.some(([x, y, z]) => physics.lineOfSight(from, to.set(pos.x + x, pos.y + y, pos.z + z)));
  });
}

export function chooseSpawnPoint(points, rng, physics) {
  const valid = (points || []).filter((point) => isSafeGroundPoint(physics, point.pos));
  if (!valid.length) return null;
  const chosen = valid[Math.min(valid.length - 1, Math.floor(rng() * valid.length))];
  return { ...chosen, pos: chosen.pos.clone() };
}

// True when a squad of `size` takes up placeSquad's formation around `pos` however it is turned
// (`turns` evenly spaced turns): the bunker rooms are full of cover, and a clear disc alone let
// spots through where some turns of the formation hit a crate.
export function formationFits(physics, pos, size, turns = 24) {
  for (let turn = 0; turn < turns; turn++) {
    let calls = 0;
    const rng = () => (calls++ === 0 ? 0 : turn / turns); // the one centre, then this turn
    if (placeSquad([{ pos }], pos, rng, physics, { size, minPlayerDistance: 0 }).length !== size) return false;
  }
  return true;
}

// A formation of `size` valid, separated positions around one candidate, clear of `playerPos`.
export function placeSquad(candidates, playerPos, rng, physics, options = {}) {
  const size = options.size ?? 3;
  const minimum = options.minPlayerDistance ?? 32;
  const centers = (candidates || []).filter((entry) => {
    const pos = entry.pos || entry;
    return pos.distanceTo(playerPos) >= minimum && isSafeGroundPoint(physics, pos);
  });
  if (!centers.length && !options.gatherAt) return [];
  const first = Math.floor(rng() * centers.length);
  const rotation = rng() * Math.PI * 2;
  const formation = [[0, 0], [2.1, 0.8], [-1.6, 1.5], [0.8, -1.9]];
  for (let attempt = 0; attempt < Math.min(10, centers.length); attempt++) {
    const entry = centers[(first + attempt) % centers.length];
    const center = (entry.pos || entry).clone();
    const points = [];
    for (const [localX, localZ] of formation.slice(0, size)) {
      const x = center.x + localX * Math.cos(rotation) - localZ * Math.sin(rotation);
      const z = center.z + localX * Math.sin(rotation) + localZ * Math.cos(rotation);
      let pos = new Vector3(x, center.y, z);
      if (!isSafeGroundPoint(physics, pos)) {
        const nearest = physics?.nav?.nearestPoint?.(pos, 2.5);
        if (nearest && nearest.distanceTo(playerPos) >= minimum && isSafeGroundPoint(physics, nearest)) pos = nearest;
        else continue;
      }
      if (physics?.nav?.canReach && !physics.nav.canReach(center, pos)) continue;
      if (pos.distanceTo(playerPos) < minimum || points.some((other) => other.distanceToSquared(pos) < 1.7 ** 2)) continue;
      points.push(pos);
    }
    if (points.length === size && points.every((pos) => pos.distanceTo(playerPos) >= minimum)) return points;
  }
  // A lair on a stair can have no flat four-person footprint. Gather on the closest
  // distinct supports along that same navigable stair, including its landings.
  // `gatherLevel`: only supports within that many metres of the anchor's height (a squad on a
  // raised floor stays on it).
  if (options.gatherAt) {
    const anchor = options.gatherAt, level = options.gatherLevel ?? Infinity;
    const local = (physics?.nav?.nodes || []).filter(p => anchor.distanceToSquared(p) <= 24 ** 2 && Math.abs(p.y - anchor.y) <= level)
      .sort((a, b) => anchor.distanceToSquared(a) - anchor.distanceToSquared(b));
    const positions = [];
    for (const node of local) {
      const point = new Vector3(node.x, node.y, node.z);
      if (point.distanceTo(playerPos) < minimum || positions.some(p => p.distanceToSquared(point) < 1.7 ** 2) ||
          !isSafeGroundPoint(physics, point) || !physics.nav.canReach(anchor, point)) continue;
      positions.push(point);
      if (positions.length === size) return positions;
    }
  }
  return [];
}
