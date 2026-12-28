import { behindGates } from "../match/gates.js";
import { ROPE_SECONDS, ropeStep } from "../world/ropes.js";

// Hunters travel without body collision, and squadmates bound for the same place share a route: the
// one behind falls back a little instead of walking inside the one ahead.
function trafficSpeed(enemy, speed) {
  if (!enemy.hunter || !enemy.path || enemy.moveYaw === undefined) return speed;
  for (const { id, body } of enemy.hunt.match.roster.members(enemy.hunter.team)) {
    if (body === enemy || !body.hunt || !body.alive || body.downed || !body.speed) continue;
    const dx = body.pos.x - enemy.pos.x, dz = body.pos.z - enemy.pos.z;
    if (Math.hypot(dx, dz) > 1.6 || Math.abs(body.pos.y - enemy.pos.y) > 1.5) continue;
    const ahead = dx * Math.sin(enemy.moveYaw) + dz * Math.cos(enemy.moveYaw);
    if (Math.cos(body.moveYaw - enemy.moveYaw) <= 0) continue;
    // Side by side, the roster id decides: with positions a step apart, both would see the other ahead.
    if (Math.abs(ahead) < 0.6 ? id < enemy.hunt.id : ahead > 0) return speed * 0.4;
  }
  return speed;
}

const ring = { x: 0, y: 0, z: 0 };
function rejoin(nav, pos, goal) {
  if (!nav.nearestPoint || !nav.canReach) return null;
  let best = null, clear = false, near = Infinity;
  for (const reach of [1.5, 3, 4.5, 6]) {
    for (let i = 0; i < 8; i++) {
      ring.x = pos.x + Math.cos(i * Math.PI / 4) * reach;
      ring.y = pos.y;
      ring.z = pos.z + Math.sin(i * Math.PI / 4) * reach;
      const point = nav.nearestPoint(ring, 1);
      if (!point || Math.abs(point.y - pos.y) > 1 || !nav.canReach(point, goal)) continue;
      // An open walk to it beats a nearer one through a wall.
      const open = !nav.clearLine || nav.clearLine(pos, point), d = point.distanceToSquared(pos);
      if (open === clear ? d < near : open) { best = point.clone(); clear = open; near = d; }
    }
    if (best && clear) break;
  }
  return best;
}

// Walk a collision-checked polyline in 3D, consuming the whole movement step
// even if several short stair nodes are crossed. Attack and travel requests
// take turns in the same path budget.
export function advanceTravel(enemy, nav, budget, now, dt, speed) {
  const bot = enemy.hunt, goal = bot.destination;
  enemy.speed = 0;
  if (!goal || enemy.pos.distanceToSquared(goal) <= 0.5 ** 2) {
    enemy.path = null;
    bot.motion = null;
    return;
  }
  if (!speed) return;
  // combatBound already checked the whole segment, including the floor and gates.
  // Discard the previous route immediately, even if its A* cooldown is still running.
  if (bot.bound && goal.equals(bot.bound.pos) && !goal.equals(bot.motion || enemy.pos)) {
    enemy.path = [goal];
    enemy.wp = 0;
    bot.motion = goal;
    bot.footing = null;
    enemy.nextPath = now;
  }
  const moved = !bot.motion || goal.distanceToSquared(bot.motion) > 2.25;
  // Keep walking the last valid route while a moving teammate waits for a new path slot.
  if ((!enemy.path || moved) && now >= enemy.nextPath && budget.take(enemy)) {
    let route = nav.findPath(enemy.pos, goal);
    // A bot that stopped against a wall can have its nearest nav node on the far side, in a pocket
    // the graph does not join up, and then no route starts from where it stands. It walked here in
    // a straight line from the last node it passed, so it goes back there and on.
    if (!route && bot.footing && bot.footing.distanceToSquared(enemy.pos) < 12 ** 2) {
      const back = nav.findPath(bot.footing, goal);
      if (back?.length) route = [bot.footing.clone(), ...back];
    }
    // Long smoothed legs leave that node far behind. Then step to the nearest spot around that the
    // graph does join to the goal, a few metres at most.
    if (!route) {
      const door = rejoin(nav, enemy.pos, goal);
      const on = door && nav.findPath(door, goal);
      if (on?.length) route = [door, ...on];
    }
    const match = bot.match;
    // While the gates are shut nobody routes past them (src/match/gates.js), unless a companion
    // is following its player who is already in there.
    const gates = match.sites?.gates;
    // In an arena (3v3 对抗) the limit is the arena's, whatever the gates do.
    if (match.arena) { if (route?.some(p => !match.arena.contains(p))) route = null; }
    else if (route?.some(p => enemy.squadId === "lair" ? p.y > bot.anchor.y + 1 :
      match.rules.view(enemy.hunter?.team || match.roster.teams[0]).gate.state !== "open" && behindGates(gates, p) &&
      !(bot.companion && behindGates(gates, match.player?.pos)))) route = null;
    enemy.path = route?.length ? route : null;
    bot.motion = goal.clone();
    enemy.wp = 0;
    enemy.nextPath = now + 0.9;
  }
  const pace = trafficSpeed(enemy, speed);
  let left = pace * dt;
  while (enemy.path && left > 0) {
    const waypoint = enemy.path[enemy.wp], distance = enemy.pos.distanceTo(waypoint);
    // A rope: held still for as long as it takes, then at its other end.
    if (ropeStep(enemy.pos, waypoint)) {
      bot.rope = (bot.rope || 0) + dt;
      if (bot.rope < ROPE_SECONDS) return;
      bot.rope = 0;
      enemy.pos.copy(waypoint);
      (bot.footing ??= waypoint.clone()).copy(waypoint);
      if (++enemy.wp >= enemy.path.length) enemy.path = null;
      return;
    }
    const step = Math.min(left, distance);
    if (distance > 0.001) {
      enemy.moveYaw = Math.atan2(waypoint.x - enemy.pos.x, waypoint.z - enemy.pos.z);
      enemy.pos.lerp(waypoint, step / distance);
      enemy.speed = pace;
    }
    left -= step;
    if (step < distance) break;
    // Every waypoint but the last is a nav node: the last one to fall back on (see above).
    if (enemy.wp < enemy.path.length - 1) (bot.footing ??= waypoint.clone()).copy(waypoint);
    if (++enemy.wp >= enemy.path.length) enemy.path = null;
  }
}

export function nearestTo(pos, points) {
  let best = null, distance = Infinity;
  for (const point of points) {
    const d = (point.pos || point).distanceToSquared(pos);
    if (d < distance) { distance = d; best = point; }
  }
  return best;
}
