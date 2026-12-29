import { Vector3 } from "../vendor/three-r180.js";
import { dazed, hearingLeft } from "../combat/blast.js";
import { canHit, combatantId, currentTarget } from "../combat/combatants.js";

const eye = new Vector3(), otherEye = new Vector3(), projected = new Vector3();

export function eyesClear(physics, actor, target) {
  eye.copy(actor.pos).y += 1.4;
  otherEye.copy(target.eye || target.headPos || target.pos);
  return physics.lineOfSight(eye, otherEye);
}

// Near this page's own player, or on its screen: worth a fully animated body.
export function worthDrawing(context, unit) {
  const { player, physics, camera } = context;
  if (unit.hunt.match.player && player.pos.distanceToSquared(unit.pos) <= 55 ** 2) return true;
  if (!camera?.isPerspectiveCamera) return false;
  projected.copy(unit.pos).y += 1.3;
  projected.project(camera);
  return projected.z >= -1 && projected.z <= 1 && Math.abs(projected.x) <= 1.1 && Math.abs(projected.y) <= 1.1 &&
    physics.lineOfSight(camera.position, unit.eye);
}

export function needsDetail(context, unit) {
  // The host of a networked match fights in detail wherever a human is, not only around itself.
  for (const body of unit.hunt.match.humans || []) {
    if (body.alive && !body.absent && body.pos.distanceToSquared(unit.pos) <= 55 ** 2) return true;
  }
  return worthDrawing(context, unit);
}

function aimedAt(shot, target) {
  projected.subVectors(target.eye || target.pos, shot.origin);
  const along = projected.dot(shot.dir);
  return along > 0 && along * along > projected.lengthSq() * 0.93;
}

const SIGHT_RAYS = 6;
const HALL = -8; // metres: lower than this is down in the bunker, below the gate rooms

// Where a hunter does not see far without a light: the bunker once the power is gone, and the rooms the map itself
// has no light in (level.gloomAt: the research station, src/world/station-rooms.js).
export function inTheDark(match, { x, y, z }) {
  if (y < HALL) return Boolean(match.rules.state.blackout);
  return (match.level?.gloomAt?.(x, y, z) || 0) > 0.5;
}

const HEARD = 70, FELT = 110; // metres: gunfire a squad bot hears, and how far off it can still find whoever hit it

export function chooseTarget(enemy, context, order) {
  if ((context.time?.t ?? enemy.hunt.match.rules.state.time) < (enemy.blindUntil || 0)) return null;
  const { match, id, target } = enemy.hunt;
  const { boss } = match.rules.state;
  if (enemy.squadId === "lair" && enemy.squadRole === "leader" && boss.stage === "dark" && boss.left > 0) return null; // it starts nothing yet
  const leader = enemy.hunter ? enemy.hunt.leader : null; // the human it looks after, if any
  // The far watch a hit switched on (enemies.js `alarm`) lasts while the shooter stays in sight,
  // then the squad goes back to its short one.
  const alarm = enemy.alarm;
  if (alarm) {
    const now = match.rules.state.time;
    if (enemy.los && target === alarm.by) alarm.until = Math.min(alarm.end, Math.max(alarm.until, now + 4));
    if (now > alarm.until || alarm.by.alive === false) {
      enemy.sightRange = enemy.watch;
      enemy.fireRange = enemy.difficulty.fireRange;
      enemy.alarm = null;
    }
  }
  const candidates = [];
  // With its ears ringing (a grenade went off by it) it only notices what is close behind it, or shooting close by.
  const hears = hearingLeft(dazed(enemy, context.time?.t ?? match.rules.state.time), match.config.throwables?.daze);
  const dim = enemy.hunter ? match.config.blackout?.sight : 0; // the garrison is at home in the dark
  for (const other of match.roster.list) {
    const body = other.body;
    if (!body?.alive || body.absent || !canHit(match, id, other.id)) continue;
    // A human's squadmates leave what hangs asleep alone: whether to wake it is the human's call.
    // A squad of bots does not go for sleeping strays: they have nothing it needs, and are there for the humans.
    if (body.hang?.asleep && (leader || body.squadId?.startsWith("stray-"))) continue;
    if (enemy.squadId === "lair" && body.pos.y > enemy.hunt.anchor.y + 1) continue;
    // The scout does not open on the Boss squad; it joins in once a squadmate is in that fight.
    if (enemy.hunter?.archetype === "vulture" && body.squadId === "lair" && body.hunt.target !== enemy &&
        !match.roster.members(enemy.hunter.team).some(member => member.body !== enemy && member.body.hunt?.target === body)) continue;
    const dist = enemy.pos.distanceToSquared(body.pos);
    // A squad bot turns to whoever just hit it, and to gunfire in earshot (src/enemies/hunter-bots.js):
    // neither has to be in front of it, nor inside the distance it watches on its own. Sight still
    // decides whether it has a target, and the gun's range whether it shoots back.
    const clock = match.rules.state.time;
    const felt = enemy.hunter && (enemy.hunt.hurtBy === body && clock - (enemy.hunt.hurtAt ?? -9) < 4 ||
      enemy.hunt.toldBy === body && clock - (enemy.hunt.toldAt ?? -9) < 3);
    const quiet = clock - ((body === match.player ? match.shot?.time : body.hunt?.firedAt) ?? -9); // seconds since it fired
    const loud = enemy.hunter && dist < (HEARD * hears) ** 2 && quiet < 1.5;
    if (dist > (felt ? Math.max(enemy.sightRange, FELT) : loud ? Math.max(enemy.sightRange, HEARD) : enemy.sightRange) ** 2) continue;
    // Whoever is in the dark is noticed less far off by a squad bot, unless they carry a light or have
    // just fired (config.blackout).
    if (dim && !body.torch && !felt && quiet >= match.config.blackout.loud && dist > (enemy.sightRange * dim) ** 2 && inTheDark(match, body.pos)) continue;
    const dx = body.pos.x - enemy.pos.x, dz = body.pos.z - enemy.pos.z;
    const aiming = leader && leader.body === match.player && match.shot && match.rules.state.time - match.shot.time < 3 && aimedAt(match.shot, body);
    const threatening = body.hunt?.target === (leader ? leader.body : enemy) || enemy.alarm?.by === body;
    if (!aiming && !threatening && !felt && !loud && body !== target && body !== order && dist > (enemy.hearRadius * hears) ** 2 &&
        dx * Math.sin(enemy.yaw) + dz * Math.cos(enemy.yaw) < -0.17 * Math.hypot(dx, dz)) continue;
    let score = dist * (body === target ? 0.72 : 1);
    if (aiming || threatening || felt || body === order) score *= 0.25;
    // Against the garrison a squad focuses fire: what a squadmate is already shooting comes first.
    // For the player's bots that counts less than what threatens the player or what they shoot at.
    if (enemy.hunter && !body.hunter && match.roster.members(enemy.hunter.team).some(member =>
      member.body !== enemy && member.body.alive && member.body.hunt?.target === body)) score *= leader ? 0.6 : 0.35;
    if (body.squadRole === "leader" && enemy.hunt.plan === "hunt") score *= 0.08;
    if (!match.rules.isUp(other.id)) score += 100000;
    candidates.push({ body, score });
  }
  candidates.sort((a, b) => a.score - b.score);
  if (!enemy.hunter || candidates.length <= SIGHT_RAYS) return candidates.find(c => eyesClear(context.physics, enemy, c.body))?.body || null;
  // A squad bot looks often (hunter-bots.js BOT_PACE), so one look is a bounded number of rays:
  // the two best always, then the rest in turn, a few each look.
  const hunt = enemy.hunt, rest = candidates.length - 2;
  for (let i = 0; i < SIGHT_RAYS; i++) {
    const c = i < 2 ? candidates[i] : candidates[2 + (((hunt.sightTurn || 0) + i - 2) % rest)];
    if (eyesClear(context.physics, enemy, c.body)) return c.body;
  }
  hunt.sightTurn = ((hunt.sightTurn || 0) + SIGHT_RAYS - 2) % rest;
  return null;
}

export function resolveDistantShot(enemy, target, rng, baseDamage) {
  const { match, id } = enemy.hunt;
  if (!enemy.alive || !target?.alive || !canHit(match, id, combatantId(match, target))) return false;
  const distance = enemy.pos.distanceTo(target.pos);
  if (distance > enemy.fireRange || !eyesClear(match.physics, enemy, target)) return false;
  // A reply past the squad's watch (enemies.js `alarm`) scatters, and is measured against the
  // gun's own range, not the stretched one.
  const far = enemy.reply && distance > enemy.watch;
  const accuracy = Math.max(0.12, 0.86 - 0.48 * distance / (far ? enemy.difficulty.fireRange : enemy.fireRange) -
    0.15 * enemy.spreadMultiplier * (far ? enemy.reply.spread : 1));
  if (rng() < accuracy * (1 - 0.5 * (enemy.shaken || 0))) target.damage(baseDamage * enemy.damageMultiplier,
    target === match.player ? enemy.pos : target.pos, projected.subVectors(target.pos, enemy.pos).normalize(), "body", enemy);
  return true;
}

// (twin_tap, b33 and zeus are only ever in a bot's hands on the 3v3 ladder, src/match/skirmish-config.js)
export const HUNTER_ROUND = { lever: 36, revolver: 27, wstr: 32, magnum: 30, longshot: 42, bully: 9, m77: 14, twin_tap: 20, b33: 15, zeus: 50 };
export const HUNTER_BURST = { bully: 4, m77: 3, twin_tap: 2, b33: 3 };

// Fire discipline against the garrison. Keep short bursts for patrols. A
// shield carrier draws sustained, steadier fire until it goes down. These
// packets still go through the muzzle, cover, frontal shield and armour.
const SKIRMISH = {
  lever: { damage: 58, rounds: 1, pause: 0.65 },
  revolver: { damage: 43, rounds: 1, pause: 0.5 },
  wstr: { damage: 40, rounds: 1, pause: 0.9 },
  magnum: { damage: 38, rounds: 1, pause: 0.9 },
  m77: { damage: 14, rounds: 3, pause: 0.9 },
  bully: { damage: 12, rounds: 5, pause: 0.72 },
};
const SUSTAINED = {
  lever: { damage: 72, rounds: 1, pause: 0.5 },
  revolver: { damage: 51, rounds: 1, pause: 0.43 },
  wstr: { damage: 52, rounds: 1, pause: 0.52 },
  magnum: { damage: 50, rounds: 1, pause: 0.52 },
  m77: { damage: 14, rounds: 7, bossRounds: 11, pause: 0.34 },
  bully: { damage: 12, rounds: 10, bossRounds: 16, pause: 0.28 },
};

// A distant volley represents several shots during a single exposure. As in
// detailed combat, overlapping lanes cannot each get a full burst into the
// same brief exposure. Nearby squadmates provide covering fire as well.
function distantGuardRounds(enemy, target) {
  if (!target.hunter) return 1;
  const { roster } = enemy.hunt.match;
  for (const { body } of roster.list) {
    if (body === target || body === enemy || !body.alive || body.downed || !body.hunt?.target) continue;
    if (body.hunt.target === target ||
        body.hunter?.team === target.hunter.team && body.pos.distanceToSquared(target.pos) < 32 ** 2) return 1;
  }
  return Math.ceil(enemy.burstCount * 0.55);
}

// A squad bot against another hunter or a human: the pause between two bursts (seconds: base, spread).
// It was 1.5–2.9 s for every gun, which read as a bot standing there between shots.
export const DUEL_PAUSE = Object.freeze({
  bully: [0.95, 0.75], m77: [0.95, 0.75], twin_tap: [0.95, 0.75], b33: [0.95, 0.75],
  lever: [0.8, 0.48], revolver: [0.62, 0.45],
  magnum: [1.15, 0.8], wstr: [1.15, 0.8], longshot: [1.3, 0.8], zeus: [1.6, 0.8],
});
const GUARD_PAUSE = [1.5, 1.4];

// Retain both magazines between draws. Like the other hunters, bots can
// replenish a depleted magazine after spending the weapon's reload time.
function drawPair(enemy, id, now) {
  const { hunt, pair } = enemy;
  pair[enemy.weaponId].used = hunt.magRounds || 0;
  enemy.issuedWeapon = pair[id].gun;
  enemy.weaponId = id;
  enemy.setWeapon?.(id);
  hunt.magRounds = pair[id].used;
  hunt.rounds = 0;
  hunt.winding = false;
  hunt.shotAt = now + enemy.issuedWeapon.switchTime;
}

function reloadHunter(enemy, now) {
  const { hunt, issuedWeapon, pair } = enemy;
  if (pair) pair[enemy.weaponId].used = 0;
  hunt.magRounds = hunt.rounds = 0;
  enemy.reloadDuration = issuedWeapon.reloadT;
  enemy.reloadLeft = enemy.reloadDuration;
  hunt.shotAt = Math.max(hunt.shotAt, now + enemy.reloadDuration);
}

export function updateVolley(enemy, context, now) {
  if ((context.time?.t ?? now) < (enemy.blindUntil || 0)) return;
  const hunt = enemy.hunt;
  if ((!hunt.distant && !enemy.hunter) || now < hunt.shotAt) return;
  const target = currentTarget(enemy, context.player);
  if (!target || enemy.pos.distanceToSquared(target.pos) > enemy.fireRange ** 2) return;
  const { rng } = hunt.match;
  if (enemy.pair && enemy.hunter && !hunt.winding) {
    const d2 = enemy.pos.distanceToSquared(target.pos);
    const preferred = d2 < 100 ? "revolver" : d2 > 225 ? "lever" : enemy.weaponId;
    const next = enemy.pair[preferred];
    // Finish the backup magazine before returning to an empty primary.
    if (preferred !== enemy.weaponId && (next.used < next.gun.magSize || !hunt.magRounds)) {
      drawPair(enemy, preferred, now);
      if (next.used >= next.gun.magSize) reloadHunter(enemy, hunt.shotAt);
      return;
    }
  }
  const weapon = enemy.weaponId;
  const machine = enemy.hunter && target.hunt && !target.hunter;
  const pve = machine ? (target.shield ? SUSTAINED : SKIRMISH)[weapon] : null;
  // With the Boss keeping them under fire, automatic gunners commit to
  // longer bursts, capped by the issued weapon's cyclic rate.
  const pinning = pve?.bossRounds && !hunt.distant && target.archetype === "boss" && enemy.issuedWeapon?.auto;
  const spread = target.shield ? 0.24 : target.squadRole ? 0.44 : 0.87;
  // Distant patrol engagements account for partial hits in one packet.
  let damage = context.enemies.TUNE.hound.shotDamage;
  if (enemy.hunter) {
    damage = HUNTER_ROUND[weapon] ?? HUNTER_ROUND.m77;
    if (pve && (!hunt.distant || target.shield)) damage = pve.damage;
  }
  if (!hunt.distant && !hunt.rounds && !hunt.winding) {
    hunt.winding = true;
    hunt.shotAt = now + 0.35 * enemy.telegraphMultiplier;
    context.events.emit("enemy:telegraph", { enemy, type: enemy.type, time: hunt.shotAt - now, pos: enemy.pos });
    return;
  }
  // The last volley in a magazine may be short, including off camera.
  let burst = enemy.hunter ? pve?.rounds ?? HUNTER_BURST[weapon] ?? 1 : distantGuardRounds(enemy, target);
  if (pinning) burst = pve.bossRounds;
  if (enemy.issuedWeapon) burst = Math.min(burst, enemy.issuedWeapon.magSize - (hunt.magRounds || 0));
  let fired = false;
  if (hunt.distant) {
    hunt.rounds = 0;
    if (resolveDistantShot(enemy, target, rng, damage * burst)) {
      fired = true;
      const pos = enemy.pos.clone();
      pos.y += 1.3;
      const dir = otherEye.copy(target.eye || target.pos).sub(pos).normalize();
      context.events.emit("enemy:fire", { enemy, type: enemy.type, weapon, pos, dir });
    }
  } else if (enemy.fireAt(target, damage, pve ? spread : 1)) {
    fired = true;
    enemy.flare = 1;
    hunt.rounds = (hunt.rounds || burst) - 1;
  }
  hunt.winding = false;
  // Offscreen volleys include time under cover between exposures.
  const interval = hunt.distant
    ? (enemy.hunter ? (target.squadId === "lair" ? 4 + rng() * 4.5 : machine ? 6 + rng() * 7 : 7 + rng() * 8) : 17 + rng() * 15)
    : (pve ? pve.pause + rng() * 0.22 : (([base, spread]) => base + rng() * spread)(enemy.hunter ? DUEL_PAUSE[weapon] || DUEL_PAUSE.m77 : GUARD_PAUSE));
  // Carry the remaining fraction of a frame between rounds, not a long stall.
  if (pinning && fired && hunt.rounds) {
    const gap = Math.max(0.068, 60 / enemy.issuedWeapon.rpm);
    hunt.shotAt = Math.max(hunt.shotAt, now - 0.05) + gap;
  } else hunt.shotAt = now + (hunt.rounds ? 0.09 : interval);
  if (fired && enemy.hunter && enemy.issuedWeapon) {
    hunt.offscreenVolley = hunt.distant;
    hunt.magRounds = (hunt.magRounds || 0) + (hunt.distant ? burst : 1);
    if (hunt.magRounds >= enemy.issuedWeapon.magSize) {
      if (enemy.pair) {
        const other = weapon === "lever" ? "revolver" : "lever";
        if (enemy.pair[other].used < enemy.pair[other].gun.magSize) {
          drawPair(enemy, other, now);
          return;
        }
        const near = enemy.pos.distanceToSquared(target.pos) < 100;
        if (other === (near ? "revolver" : "lever")) {
          drawPair(enemy, other, now);
          reloadHunter(enemy, hunt.shotAt);
          return;
        }
      }
      reloadHunter(enemy, now);
    }
  }
}
