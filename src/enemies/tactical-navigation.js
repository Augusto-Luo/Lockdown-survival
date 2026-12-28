import { Vector3 } from "../vendor/three-r180.js";
import { ropeAt } from "../world/ropes.js";

const candidate = new Vector3();
const eye = new Vector3();
const offset = new Vector3();
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function groundPoint(physics, from, desired, radius = 1) {
  const nav = physics.nav;
  const floor = physics.groundHeight(desired.x, desired.z, desired.y + 0.55);
  if (!Number.isFinite(floor) || Math.abs(floor - desired.y) > 1.2) return null;
  const raw = offset.set(desired.x, floor, desired.z);
  const point = nav.nearestPoint ? nav.nearestPoint(raw, radius) : raw;
  if (!point || nav.isWalkable && !nav.isWalkable(point.x, point.z, point.y) ||
      physics.canStand && !physics.canStand(point, 0.32, 1.75) ||
      nav.canReach && !nav.canReach(from, point)) return null;
  return point.clone();
}

export function atLadder(point, ladders = []) {
  return Boolean(ropeAt(point, 1.6)) || ladders.some(ladder =>
    Math.abs(point.y - ladder.bottom) < 1 && Math.hypot(point.x - ladder.x, point.z - ladder.z) < 1.6 ||
    Math.abs(point.y - ladder.top) < 1 && Math.hypot(point.x - ladder.exitX, point.z - ladder.exitZ) < 1.6);
}

function occupied(point, enemy, others) {
  return others.some(other => other !== enemy && other.alive &&
    (other.pos.distanceToSquared(point) < 2.25 || other.coverPlan?.hide.distanceToSquared(point) < 4));
}

export function safeGoal(enemy, point) {
  const hunt = enemy.hunt;
  return point && (!hunt?.leash || hunt.anchor.distanceToSquared(point) <= hunt.leash ** 2);
}

export function evaluateCover(physics, enemy, raw, threatEye, others, ladders, allowShelter = false) {
  if (raw.distanceToSquared(enemy.pos) > 12 ** 2) return null;
  const hide = groundPoint(physics, enemy.pos, raw);
  if (!safeGoal(enemy, hide) || occupied(hide, enemy, others) || atLadder(hide, ladders)) return null;
  eye.copy(hide).y += 1.08;
  if (physics.lineOfSight(eye, threatEye)) return null;
  const dx = threatEye.x - hide.x, dz = threatEye.z - hide.z;
  const distance = Math.hypot(dx, dz) || 1;
  for (const sign of [enemy.peekSide || 1, -(enemy.peekSide || 1)]) {
    candidate.set(hide.x + sign * 1.9 * dz / distance, hide.y, hide.z - sign * 1.9 * dx / distance);
    const peek = groundPoint(physics, hide, candidate, 0.8);
    if (!safeGoal(enemy, peek) || hide.distanceToSquared(peek) < 0.6 || occupied(peek, enemy, others) ||
        atLadder(peek, ladders) || physics.nav.clearLine && !physics.nav.clearLine(hide, peek)) continue;
    eye.copy(peek).y += 1.3;
    if (physics.lineOfSight(eye, threatEye)) {
      return { hide, peek, sign, score: hide.distanceTo(enemy.pos), threat: threatEye.clone(), cycles: 0 };
    }
  }
  return allowShelter ? { hide, peek: null, sign: 0, score: 5 + hide.distanceTo(enemy.pos),
    threat: threatEye.clone(), cycles: 0 } : null;
}

// One scheduled slice tests the two nearest authored samples and two local
// sectors. Rotate the local sectors on later scans, including on the unmarked
// eastern campus. Never enumerate the navigation graph to sample a point.
export function findNearbyCover(physics, level, enemy, others, preferred, allowShelter = false) {
  const near = (level?.coverPoints || []).filter(p => p.distanceToSquared(enemy.pos) < 144)
    .sort((a, b) => a.distanceToSquared(enemy.pos) - b.distanceToSquared(enemy.pos));
  let best = null;
  function consider(raw) {
    const plan = evaluateCover(physics, enemy, raw, enemy.lastEye, others, level?.ladders, allowShelter);
    if (!plan || enemy.avoidCover && plan.hide.distanceToSquared(enemy.avoidCover) < 4) return;
    if (preferred) plan.score += 1.3 * plan.hide.distanceTo(preferred);
    if (!best || plan.score < best.score) best = plan;
  }
  for (const point of near.slice(0, 2)) consider(point);
  if (enemy.coverScan % 4 === 0) consider(enemy.pos);
  for (let i = 0; i < 2; i++) {
    const sector = enemy.coverScan * 2 + i;
    const angle = (sector + enemy.id) * GOLDEN_ANGLE;
    const radius = 3 + sector % 4 * 1.7;
    consider(new Vector3(enemy.pos.x + Math.cos(angle) * radius, enemy.pos.y,
      enemy.pos.z + Math.sin(angle) * radius));
  }
  enemy.coverScan++;
  return best;
}

// Different units approach an observation from different sectors. Subsequent
// legs inspect alternating near and far corners of the same last-known area.
export function searchPoint(physics, enemy, leg, ladders) {
  const anchor = enemy.lastKnown;
  const angle = (enemy.id + leg * 2) * GOLDEN_ANGLE;
  const radius = leg % 2 ? 5.5 : 3.2;
  for (const turn of [0, 1.15, -1.15]) {
    candidate.set(anchor.x + Math.cos(angle + turn) * radius, anchor.y, anchor.z + Math.sin(angle + turn) * radius);
    const point = groundPoint(physics, enemy.pos, candidate);
    if (safeGoal(enemy, point) && !atLadder(point, ladders)) return point;
  }
  const center = groundPoint(physics, enemy.pos, anchor);
  if (safeGoal(enemy, center) && !atLadder(center, ladders)) return center;
  // A sighting across a disconnected deck still has a reachable near side.
  candidate.set(enemy.pos.x + Math.cos(angle) * radius, enemy.pos.y, enemy.pos.z + Math.sin(angle) * radius);
  const local = groundPoint(physics, enemy.pos, candidate);
  return safeGoal(enemy, local) && !atLadder(local, ladders) ? local : null;
}

// Count actual displacement after collision resolution, including zero paths
// and capsule slides that simply oscillate against the same obstacle.
export function movementStalled(enemy, dt, trying) {
  const waypoint = enemy.path?.[enemy.wp];
  const advanced = enemy.progressOrigin.distanceToSquared(enemy.pos) >= 0.35 ** 2 &&
    (!waypoint || enemy.progressOrigin.distanceTo(waypoint) - enemy.pos.distanceTo(waypoint) >= 0.18);
  if (!trying || advanced) {
    enemy.progressOrigin.copy(enemy.pos);
    enemy.stuckT = 0;
    enemy.stalls = 0;
    return false;
  }
  enemy.stuckT += dt;
  // A squad bot gives a blocked step 0.6 s before it asks for another path, and the same again
  // before it steps aside (drone.js): 1.2 s where the garrison's 1.9 s left it leaning on a crate.
  if (enemy.stuckT < (enemy.hunter ? 0.6 : 0.95)) return false;
  enemy.stuckT = 0;
  enemy.stalls++;
  return true;
}

export function sidestepPoint(physics, enemy) {
  const yaw = enemy.moveYaw + (enemy.id % 2 ? 1 : -1) * Math.PI / 2;
  for (const sign of [1, -1]) {
    candidate.set(enemy.pos.x + Math.sin(yaw) * 2.2 * sign, enemy.pos.y,
      enemy.pos.z + Math.cos(yaw) * 2.2 * sign);
    const point = groundPoint(physics, enemy.pos, candidate);
    if (safeGoal(enemy, point) && point.distanceToSquared(enemy.pos) > 0.5 &&
        (!physics.nav.clearLine || physics.nav.clearLine(enemy.pos, point))) return point;
  }
  return null;
}

// Two nearby solid sides at shoulder height identify an approach a heavy can
// hold. Reject stairs and ladder landings so the rest of the team can pass.
export function doorwayPost(physics, enemy, point, ladders) {
  if (atLadder(point, ladders) || Math.abs(point.y - enemy.pos.y) > 0.45) return false;
  const dx = enemy.lastKnown.x - point.x, dz = enemy.lastKnown.z - point.z;
  const length = Math.hypot(dx, dz);
  if (length < 2) return false;
  eye.copy(point).y += 1.2;
  candidate.set(dz / length, 0, -dx / length);
  return !!physics.raycast(eye, candidate, 2.2) &&
    !!physics.raycast(eye, candidate.negate(), 2.2) && physics.lineOfSight(eye, enemy.lastEye);
}

// One query per update. Keep the order of deferred requests even when a low
// frame rate lets the same early-updated agents become eligible again.
export function createQueryBudget() {
  const waiting = new Map();
  let frame = 0, next = null, spent = false;
  return {
    beginFrame() {
      frame++;
      spent = false;
      next = null;
      for (const [enemy, requested] of waiting) {
        if (enemy.alive && requested === frame - 1) {
          next = enemy;
          break;
        }
        waiting.delete(enemy);
      }
    },
    take(enemy) {
      if (spent || next && next !== enemy) {
        waiting.set(enemy, frame);
        return false;
      }
      waiting.delete(enemy);
      spent = true;
      return true;
    },
    clear() { waiting.clear(); next = null; },
  };
}
