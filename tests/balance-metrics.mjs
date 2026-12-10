import { DRONE_TUNING } from "../src/enemies/drone.js";
import { createArmorState, equipVest, absorbDamage } from "../src/raid/armor.js";
import { damageAtRange } from "../src/weapons/damage.js";
import { absorbEnemyDamage } from "../src/enemies/difficulty.js";

// Ideal aimed fire, first hit at t=0. Start an empty reload immediately and
// finish the current burst before the next trigger pull. No outside supplies.
export function timeToKill(weapon, target, distance, part = "body") {
  if (distance > weapon.range) return Infinity;
  const enemy = {
    armorDurability: target.armor,
    armorReduction: target.reduction,
  };
  const amount =
    damageAtRange(weapon, distance) *
    (part === "weak" ? (weapon.headshot ?? 2.2) : 1);
  const hit = { amount, penetration: weapon.penetration ?? 0 };
  let hp = target.hp,
    elapsed = 0;
  for (let shot = 1; shot <= weapon.magSize + weapon.reserve; shot++) {
    for (let i = 0; i < (weapon.pellets || 1); i++) {
      hp -= absorbEnemyDamage(enemy, hit, part).damage;
      if (hp <= 1e-9) return elapsed;
    }
    const gap =
      weapon.burst && shot % weapon.burst === 0
        ? weapon.burstCooldown
        : 60 / weapon.rpm;
    elapsed +=
      shot % weapon.magSize === 0 ? Math.max(weapon.reloadEmptyT, gap) : gap;
  }
  return Infinity;
}

export function expectedDraw(table, values) {
  const total = table.reduce((sum, [, weight]) => sum + weight, 0);
  return table.reduce(
    (sum, [id, weight]) => sum + (values[id].value * weight) / total,
    0,
  );
}

// Stationary, mutually visible targets. Both sides land all body hits. Each
// surviving bot has an open firing lane, using the mean cooldown between
// bursts. Reserve 200 ms to acquire each target. Only the initial ADS is charged.
export function exposedExchange(weapon, role, distance, attackers, returnFire = true) {
  const acquisition = 0.2;
  const aimedTTK = timeToKill(weapon, role, distance);
  const firstKill = acquisition + weapon.adsTime + aimedTTK;
  const secondKill = firstKill + Math.max(acquisition, 60 / weapon.rpm) + aimedTTK;
  const armor = createArmorState();
  equipVest(armor, "vest_1");
  let hp = 100;
  let time = 0.35 * role.reaction + Math.max(0.28, DRONE_TUNING.telegraph * role.telegraph);
  for (let round = 1; round <= role.burst * 3; round++) {
    let shooting = attackers;
    if (returnFire && time >= firstKill) shooting--;
    if (returnFire && attackers === 2 && time >= secondKill) shooting--;
    if (!shooting || distance > role.fireRange) break;
    for (let i = 0; i < shooting; i++) hp -= absorbDamage(armor, DRONE_TUNING.shotDamage * role.damage);
    if (hp <= 1e-9) return { firstKill, death: time, hp: 0 };
    if (round % role.burst === 0) {
      const [min, max] = DRONE_TUNING.cooldown;
      time += role.cooldown * (min + max) / 2 + Math.max(0.12, DRONE_TUNING.telegraph * role.telegraph);
    } else time += role.burstGap;
  }
  return { firstKill, death: Infinity, hp };
}

// Trigger pulls with every shot landing on the body, through armour, until the target drops.
export function shotsToKill(weapon, target, distance) {
  const enemy = { armorDurability: target.armor, armorReduction: target.reduction };
  const hit = { amount: damageAtRange(weapon, distance), penetration: weapon.penetration ?? 0 };
  let hp = target.hp;
  for (let shot = 1; shot < 2000; shot++) {
    for (let i = 0; i < (weapon.pellets || 1); i++) hp -= absorbEnemyDamage(enemy, hit, "body").damage;
    if (hp <= 1e-9) return shot;
  }
  return Infinity;
}
