import { Vector3 } from "../vendor/three-r180.js";
import { canHit, combatantId, currentTarget } from "../combat/combatants.js";

const eye = new Vector3(), otherEye = new Vector3(), projected = new Vector3();

export function eyesClear(physics, actor, target) {
  eye.copy(actor.pos).y += 1.4;
  otherEye.copy(target.eye || target.headPos || target.pos);
  return physics.lineOfSight(eye, otherEye);
}

export function needsDetail(context, unit) {
  const { player, physics, camera } = context;
  if (unit.hunt.match.player && player.pos.distanceToSquared(unit.pos) <= 55 ** 2) return true;
  // The host of a networked match fights in detail wherever a human is, not only around itself.
  for (const body of unit.hunt.match.humans || []) {
    if (body.alive && !body.absent && body.pos.distanceToSquared(unit.pos) <= 55 ** 2) return true;
  }
  if (!camera?.isPerspectiveCamera) return false;
  projected.copy(unit.pos).y += 1.3;
  projected.project(camera);
  return projected.z >= -1 && projected.z <= 1 && Math.abs(projected.x) <= 1.1 && Math.abs(projected.y) <= 1.1 &&
    physics.lineOfSight(camera.position, unit.eye);
}

function aimedAt(shot, target) {
  projected.subVectors(target.eye || target.pos, shot.origin);
  const along = projected.dot(shot.dir);
  return along > 0 && along * along > projected.lengthSq() * 0.93;
}

export function chooseTarget(enemy, context, order) {
  if ((context.time?.t ?? enemy.hunt.match.rules.state.time) < (enemy.blindUntil || 0)) return null;
  const { match, id, target, companion } = enemy.hunt;
  const candidates = [];
  for (const other of match.roster.list) {
    const body = other.body;
    if (!body?.alive || body.absent || !canHit(match, id, other.id)) continue;
    if (enemy.squadId === "lair" && body.pos.y > enemy.hunt.anchor.y + 1) continue;
    if (enemy.hunter && match.config.teams.find(team => team.id === enemy.hunter.team)?.opening === "loot" &&
        match.rules.state.time < 600 && body.squadId?.startsWith("elite-") &&
        !match.roster.members(enemy.hunter.team).some(member => body.hunt?.target === member.body)) continue;
    // The scout does not open on the Boss squad; it joins in once a squadmate is in that fight.
    if (enemy.hunter?.archetype === "vulture" && body.squadId === "lair" && body.hunt.target !== enemy &&
        !match.roster.members(enemy.hunter.team).some(member => member.body !== enemy && member.body.hunt?.target === body)) continue;
    const dist = enemy.pos.distanceToSquared(body.pos);
    if (dist > enemy.sightRange ** 2) continue;
    const dx = body.pos.x - enemy.pos.x, dz = body.pos.z - enemy.pos.z;
    const aiming = companion && match.shot && match.rules.state.time - match.shot.time < 3 && aimedAt(match.shot, body);
    const threatening = body.hunt?.target === (companion ? match.player : enemy);
    if (!aiming && !threatening && body !== target && body !== order && dist > enemy.hearRadius ** 2 &&
        dx * Math.sin(enemy.yaw) + dz * Math.cos(enemy.yaw) < -0.17 * Math.hypot(dx, dz)) continue;
    let score = dist * (body === target ? 0.72 : 1);
    if (aiming || threatening || body === order) score *= 0.25;
    // Against the garrison a squad focuses fire: what a squadmate is already shooting comes first.
    // For the player's bots that counts less than what threatens the player or what they shoot at.
    if (enemy.hunter && !body.hunter && match.roster.members(enemy.hunter.team).some(member =>
      member.body !== enemy && member.body.alive && member.body.hunt?.target === body)) score *= companion ? 0.6 : 0.35;
    if (body.squadRole === "leader" && enemy.hunt.plan === "hunt") score *= 0.08;
    if (!match.rules.isUp(other.id)) score += 100000;
    candidates.push({ body, score });
  }
  candidates.sort((a, b) => a.score - b.score);
  return candidates.find(c => eyesClear(context.physics, enemy, c.body))?.body || null;
}

export function resolveDistantShot(enemy, target, rng, baseDamage) {
  const { match, id } = enemy.hunt;
  if (!enemy.alive || !target?.alive || !canHit(match, id, combatantId(match, target))) return false;
  const distance = enemy.pos.distanceTo(target.pos);
  if (distance > enemy.fireRange || !eyesClear(match.physics, enemy, target)) return false;
  const accuracy = Math.max(0.12, 0.86 - 0.48 * distance / enemy.fireRange - 0.15 * enemy.spreadMultiplier);
  if (rng() < accuracy) target.damage(baseDamage * enemy.damageMultiplier,
    target === match.player ? enemy.pos : target.pos, null, "body", enemy);
  return true;
}

export const HUNTER_ROUND = { wstr: 32, longshot: 42, bully: 9, m77: 14 };
export const HUNTER_BURST = { bully: 4, m77: 3 };

export function updateVolley(enemy, context, now) {
  if ((context.time?.t ?? now) < (enemy.blindUntil || 0)) return;
  const hunt = enemy.hunt;
  if ((!hunt.distant && !enemy.hunter) || now < hunt.shotAt) return;
  const target = currentTarget(enemy, context.player);
  if (!target || enemy.pos.distanceToSquared(target.pos) > enemy.fireRange ** 2) return;
  const { rng } = hunt.match;
  const weapon = enemy.weaponId;
  // A hunter's damage per round by issued gun. The sentinel's M77 fires 3-round volleys of 14: per
  // volley exactly what its old Longshot round did (42), which keeps the match pace.
  const damage = enemy.hunter ? (HUNTER_ROUND[weapon] ?? HUNTER_ROUND.m77) : context.enemies.TUNE.hound.shotDamage;
  if (!hunt.distant && !hunt.rounds && !hunt.winding) {
    hunt.winding = true;
    hunt.shotAt = now + 0.35 * enemy.telegraphMultiplier;
    context.events.emit("enemy:telegraph", { enemy, type: enemy.type, time: hunt.shotAt - now, pos: enemy.pos });
    return;
  }
  const burst = enemy.hunter ? HUNTER_BURST[weapon] ?? 1 : weapon === "bully" ? 4 : 1;
  let fired = false;
  if (hunt.distant) {
    if (resolveDistantShot(enemy, target, rng, damage * burst)) {
      fired = true;
      const pos = enemy.pos.clone();
      pos.y += 1.3;
      const dir = otherEye.copy(target.eye || target.pos).sub(pos).normalize();
      context.events.emit("enemy:fire", { enemy, type: enemy.type, weapon, pos, dir });
    }
  } else if (enemy.fireAt(target, damage)) {
    fired = true;
    enemy.flare = 1;
    hunt.rounds = (hunt.rounds || burst) - 1;
  }
  hunt.winding = false;
  // Offscreen volleys include time under cover between exposures.
  const interval = !hunt.distant ? 1.5 + rng() * 1.4 :
    enemy.hunter ? 7 + rng() * 8 : 15 + rng() * 14;
  hunt.shotAt = now + (hunt.rounds ? 0.09 : interval);
  if (fired && enemy.hunter && enemy.issuedWeapon) {
    hunt.magRounds = (hunt.magRounds || 0) + burst;
    if (hunt.magRounds >= enemy.issuedWeapon.magSize) {
      hunt.magRounds = 0;
      enemy.reloadDuration = enemy.issuedWeapon.reloadT * (1 + hunt.match.rules.perkValue(hunt.id, "handling"));
      enemy.reloadLeft = enemy.reloadDuration;
      hunt.shotAt = Math.max(hunt.shotAt, now + enemy.reloadDuration);
    }
  }
}
