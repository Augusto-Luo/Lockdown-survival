import { Vector3 } from "../vendor/three-r180.js";
import { atLadder, groundPoint } from "./tactical-navigation.js";
import { behindGates } from "../match/gates.js";

// Local bounds: never ask A* for a detour around an obstacle during a short dodge.
// Keep the same footwork through successive perception updates, then plant briefly.
const probe = new Vector3(), head = new Vector3();
const STRIDE = { vanguard: 3.9, sentinel: 3.5, vulture: 4.4 };

export function combatBound(enemy, target, band) {
  const hunt = enemy.hunt, { match } = hunt;
  const now = match.rules.state.time;
  const prior = hunt.bound;
  if (prior?.target === target && now < prior.until) return prior;
  const reacting = now < hunt.threatUntil;
  if (!reacting && prior?.target === target && now < prior.restUntil) return null;
  const dx = target.pos.x - enemy.pos.x, dz = target.pos.z - enemy.pos.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 0.1 || distance > enemy.fireRange + 4) return null;
  const { physics, rng } = match;
  const speed = STRIDE[enemy.hunter.archetype];
  const reach = speed * (0.8 + rng() * 0.48);
  const preferred = (band[0] + band[1]) / 2;
  const advance = Math.max(-0.78, Math.min(0.78, (distance - preferred) / 6));
  const side = Math.sqrt(1 - advance * advance);
  const first = prior && rng() < 0.72 ? -prior.sign : rng() < 0.5 ? 1 : -1;
  const shelter = enemy.reloadLeft > 0 || enemy.hp < enemy.maxHp * 0.65;
  const mates = match.roster.mates(hunt.id);
  let best = null, score = -Infinity;
  for (const sign of [first, -first]) {
    for (const length of [reach, reach * 0.55]) {
      probe.copy(enemy.pos);
      probe.x += length * (dx * advance + dz * sign * side) / distance;
      probe.z += length * (dz * advance - dx * sign * side) / distance;
      const pos = groundPoint(physics, enemy.pos, probe, 1.1);
      if (!pos || pos.distanceToSquared(enemy.pos) < 1 || atLadder(pos, match.level?.ladders) ||
          physics.nav.clearLine && !physics.nav.clearLine(enemy.pos, pos) ||
          (match.arena ? !(match.arena.allows ? match.arena.allows(enemy.pos, pos) : match.arena.contains(pos)) :
          behindGates(match.sites.gates, pos) && match.rules.state.gate.state !== "open" &&
          !(hunt.leader && behindGates(match.sites.gates, hunt.leader.body.pos)))) continue;
      if (mates.some(({ body }) => body.alive && (body.pos.distanceToSquared(pos) < 2.25 ||
        body.hunt?.destination?.distanceToSquared(pos) < 2.25))) continue;
      head.copy(pos).y += 1.4;
      const covered = !physics.lineOfSight(head, target.eye || target.pos);
      const value = length + (covered ? shelter ? 8 : -6 : 0);
      if (value > score) {
        score = value;
        const until = now + pos.distanceTo(enemy.pos) / speed;
        best = { target, pos, sign, speed, until, restUntil: until + 0.18 + rng() * 0.35 };
      }
      break;
    }
  }
  hunt.bound = best;
  hunt.threatUntil = 0;
  return best;
}
