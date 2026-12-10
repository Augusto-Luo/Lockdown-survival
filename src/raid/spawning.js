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
  if (options.gatherAt) {
    const anchor = options.gatherAt;
    const local = (physics?.nav?.nodes || []).filter(p => anchor.distanceToSquared(p) <= 24 ** 2)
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
