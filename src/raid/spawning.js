// Seeded raid placement with physical clearance and bounded search work.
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

export function selectDistributedSpawns(candidates, rng, count, options = {}) {
  const sectorSize = options.sectorSize ?? 44;
  const spacing = options.minSpacing ?? 12;
  const sectors = new Map();
  for (const entry of candidates || []) {
    const pos = entry.pos || entry;
    if (!pos) continue;
    const key = `${Math.floor(pos.x / sectorSize)},${Math.floor(pos.z / sectorSize)},${Math.floor(pos.y / 4)}`;
    if (!sectors.has(key)) sectors.set(key, []);
    sectors.get(key).push(entry);
  }
  const shuffle = (items) => {
    for (let index = items.length - 1; index > 0; index--) {
      const other = Math.floor(rng() * (index + 1));
      [items[index], items[other]] = [items[other], items[index]];
    }
    return items;
  };
  const groups = shuffle([...sectors.values()].map((group) => shuffle(group)));
  const chosen = [];
  while (groups.length && chosen.length < count) {
    let advanced = false;
    for (const group of groups) {
      while (group.length) {
        const entry = group.pop();
        const pos = entry.pos || entry;
        if (!chosen.every((other) => (other.pos || other).distanceTo(pos) >= spacing)) continue;
        chosen.push(entry);
        advanced = true;
        break;
      }
      if (chosen.length >= count) break;
    }
    if (!advanced) break;
  }
  return chosen;
}

export function selectReinforcements(candidates, playerPos, physics, rng, count, active = []) {
  const valid = (candidates || []).filter((entry) => {
    const pos = entry.pos || entry;
    const distance = pos.distanceTo(playerPos);
    if (distance < 28 || distance > 85 || !isSafeGroundPoint(physics, pos)) return false;
    if (physics?.nav?.canReach && !physics.nav.canReach(pos, playerPos)) return false;
    return active.every((enemy) => !enemy.alive || enemy.pos.distanceToSquared(pos) > 9);
  });
  const hidden = valid.filter((entry) => {
    if (!physics?.lineOfSight) return true;
    const pos = (entry.pos || entry).clone();
    pos.y += 1.4;
    return !physics.lineOfSight(pos, playerPos);
  });
  const chosen = selectDistributedSpawns(hidden, rng, count, { sectorSize: 28, minSpacing: 10 });
  if (chosen.length < count) {
    const remaining = valid.filter((entry) => chosen.every((other) => {
      const pos = other.pos || other;
      return pos.distanceTo((entry.pos || entry)) >= 10;
    }));
    chosen.push(...selectDistributedSpawns(remaining, rng, count - chosen.length, { sectorSize: 28, minSpacing: 10 }));
  }
  return chosen;
}

export function placeSquad(candidates, playerPos, rng, physics, options = {}) {
  const size = options.size ?? 3;
  const minimum = options.minPlayerDistance ?? 32;
  const centers = (candidates || []).filter((entry) => {
    const pos = entry.pos || entry;
    return pos.distanceTo(playerPos) >= minimum && isSafeGroundPoint(physics, pos);
  });
  if (!centers.length) return [];
  const first = Math.floor(rng() * centers.length);
  const rotation = rng() * Math.PI * 2;
  const formation = [[0, 0], [2.1, 0.8], [-1.6, 1.5], [0.8, -1.9]];
  const result = [];
  for (let attempt = 0; attempt < Math.min(10, centers.length) && result.length < size; attempt++) {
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
      if (pos.distanceTo(playerPos) < minimum || points.some((other) => other.distanceToSquared(pos) < 1.7 ** 2)) continue;
      points.push(pos);
    }
    if (points.length === size && points.every((pos) => pos.distanceTo(playerPos) >= minimum)) return points;
  }
  return result;
}
