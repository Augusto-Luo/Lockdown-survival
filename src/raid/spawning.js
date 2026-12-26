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

// Raised floors a squad can hold: of every level `minY` metres up or more, one spot per `cell`
// metres that is joined to `anchor` and has `size` separate places to stand on that same level
// within `reach` (a gantry is too narrow for a formation, so the squad strings out along it;
// `level` keeps stairs and ramps out).
// Read off the nav graph, since the ground field only samples the street.
export function upperSquadPoints(physics, anchor, { minY = 2.5, cell = 3, size = 3, reach = 5, level = 0.45, apart = 1.7 } = {}) {
  const nav = physics?.nav;
  if (!nav?.nodes?.length) return [];
  const bins = new Map(), binOf = (x, z) => `${Math.floor(x / reach)},${Math.floor(z / reach)}`;
  const high = [];
  for (const node of nav.nodes) {
    if (node.y < minY) continue;
    high.push(node);
    const key = binOf(node.x, node.z);
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(node);
  }
  const seen = new Set(), points = [], spot = new Vector3();
  for (const node of high) {
    const key = `${Math.floor(node.x / cell)},${Math.floor(node.z / cell)},${Math.round(node.y)}`;
    if (seen.has(key)) continue;
    const pos = new Vector3(node.x, node.y, node.z);
    if ((anchor && nav.canReach && !nav.canReach(anchor, pos)) || !isSafeGroundPoint(physics, pos)) continue;
    const near = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++)
      for (const other of bins.get(binOf(node.x + dx * reach, node.z + dz * reach)) || [])
        if (Math.abs(other.y - node.y) <= level && Math.hypot(other.x - node.x, other.z - node.z) <= reach) near.push(other);
    near.sort((a, b) => Math.hypot(a.x - node.x, a.z - node.z) - Math.hypot(b.x - node.x, b.z - node.z));
    const taken = [pos];
    for (const other of near) {
      if (taken.length === size) break;
      spot.set(other.x, other.y, other.z);
      if (taken.some((held) => held.distanceToSquared(spot) < apart ** 2) || !isSafeGroundPoint(physics, spot) ||
          (nav.canReach && !nav.canReach(pos, spot))) continue;
      taken.push(spot.clone());
    }
    if (taken.length < size) continue;
    seen.add(key);
    points.push({ pos });
  }
  return points;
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
