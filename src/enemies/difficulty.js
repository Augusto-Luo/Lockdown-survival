import { fitShield } from "./shield.js";

// `shield`: the charge of a frontal shield (src/enemies/shield.js); only ranking units carry one.
export const ENEMY_DIFFICULTY = Object.freeze({
  scav: {
    label: "掠袭者", weapon: "bully", hp: 96, armor: 0, reduction: 0,
    sightRange: 32, pursuitRange: 46, hearRadius: 20, spread: 0.62, damage: 1.75,
    cooldown: 0.46, reaction: 0.5, telegraph: 0.7, speed: 1.22, pursuitSpeed: 1.35,
    aimSpeed: 0.38, loseSight: 3.2, searchTime: 6, rallyRadius: 13,
    rangeMin: 5, rangeMax: 18, fireRange: 26, burst: 10, burstGap: 0.10, burstChain: 2, scale: 1,
  },
  raider: {
    label: "步枪兵", weapon: "m77", hp: 110, armor: 42, reduction: 0.24,
    sightRange: 41, pursuitRange: 56, hearRadius: 24, spread: 0.44, damage: 2.25,
    cooldown: 0.42, reaction: 0.32, telegraph: 0.56, speed: 1.1, pursuitSpeed: 1.38,
    aimSpeed: 0.46, loseSight: 4.5, searchTime: 8, rallyRadius: 16,
    rangeMin: 9, rangeMax: 28, fireRange: 38, burst: 8, burstGap: 0.09, burstChain: 3, scale: 1,
  },
  heavy: {
    label: "重甲兵", weapon: "wstr", hp: 164, armor: 88, reduction: 0.48,
    sightRange: 30, pursuitRange: 42, hearRadius: 18, spread: 0.65, damage: 2.5,
    cooldown: 0.62, reaction: 0.55, telegraph: 0.73, speed: 0.78, pursuitSpeed: 1.08,
    aimSpeed: 0.3, loseSight: 3.5, searchTime: 6.5, rallyRadius: 13,
    rangeMin: 6, rangeMax: 16, fireRange: 24, burst: 5, burstGap: 0.18, burstChain: 2, scale: 1.08,
  },
  guard: {
    label: "Boss 护卫", weapon: "m77", hp: 160, armor: 96, reduction: 0.36,
    sightRange: 52, pursuitRange: 80, hearRadius: 26, spread: 0.42, damage: 2,
    cooldown: 0.46, reaction: 0.26, telegraph: 0.52, speed: 1.04, pursuitSpeed: 1.3,
    aimSpeed: 0.45, loseSight: 5.5, searchTime: 9, rallyRadius: 18,
    rangeMin: 12, rangeMax: 34, fireRange: 46, burst: 7, burstGap: 0.095, burstChain: 3, scale: 1.04,
  },
  elite: {
    label: "精英", weapon: "m77", hp: 250, armor: 135, reduction: 0.42,
    sightRange: 55, pursuitRange: 82, hearRadius: 27, spread: 0.38, damage: 2.2,
    cooldown: 0.44, reaction: 0.25, telegraph: 0.51, speed: 1.05, pursuitSpeed: 1.32,
    aimSpeed: 0.48, loseSight: 6, searchTime: 9.5, rallyRadius: 19,
    rangeMin: 12, rangeMax: 35, fireRange: 48, burst: 7, burstGap: 0.093, burstChain: 2, scale: 1.04,
    shield: 140,
  },
  boss: {
    label: "Boss 队长", weapon: "m77", hp: 370, armor: 245, reduction: 0.54,
    sightRange: 64, pursuitRange: 96, hearRadius: 30, spread: 0.28, damage: 2.75,
    cooldown: 0.38, reaction: 0.22, telegraph: 0.49, speed: 1.08, pursuitSpeed: 1.38,
    aimSpeed: 0.55, loseSight: 7, searchTime: 11, rallyRadius: 22,
    rangeMin: 14, rangeMax: 40, fireRange: 56, burst: 8, burstGap: 0.085, burstChain: 3, scale: 1.13,
    shield: 320,
  },
});

export function applyEnemyDifficulty(enemy, id) {
  const profile = ENEMY_DIFFICULTY[id] || ENEMY_DIFFICULTY.scav;
  enemy.archetype = id in ENEMY_DIFFICULTY ? id : "scav";
  enemy.difficulty = profile;
  enemy.maxHp = profile.hp;
  enemy.hp = profile.hp;
  enemy.maxArmor = profile.armor;
  enemy.armorDurability = profile.armor;
  enemy.armorReduction = profile.reduction;
  enemy.weakArmorFactor = 0.3;
  fitShield(enemy, profile.shield || 0);
  enemy.sightRange = profile.sightRange;
  enemy.pursuitRange = profile.pursuitRange;
  enemy.hearRadius = profile.hearRadius;
  enemy.spreadMultiplier = profile.spread;
  enemy.damageMultiplier = profile.damage;
  enemy.cooldownMultiplier = profile.cooldown;
  enemy.reactionMultiplier = profile.reaction;
  enemy.telegraphMultiplier = profile.telegraph;
  enemy.speedMultiplier = profile.speed;
  enemy.pursuitMultiplier = profile.pursuitSpeed;
  enemy.aimSpeed = profile.aimSpeed;
  enemy.loseSight = profile.loseSight;
  enemy.searchTime = profile.searchTime;
  enemy.rallyRadius = profile.rallyRadius;
  enemy.rangeMin = profile.rangeMin;
  enemy.rangeMax = profile.rangeMax;
  enemy.fireRange = profile.fireRange;
  enemy.burstCount = profile.burst;
  enemy.burstGap = profile.burstGap;
  enemy.burstChain = profile.burstChain;
  enemy.rig?.group.scale.setScalar(profile.scale);
  return enemy;
}

export function absorbEnemyDamage(enemy, amount, part = "body") {
  // Profiled targets receive a weapon hit packet. Melee, explosions and
  // earlier callers still supply scalar damage.
  const incoming = Math.max(0, amount?.amount ?? amount);
  const penetration = amount?.penetration ?? 0;
  const coverage = part === "weak" ? enemy.weakArmorFactor ?? 0.3 : 1;
  const absorbed = Math.min(
    enemy.armorDurability || 0,
    incoming * (enemy.armorReduction || 0) * coverage * (1 - penetration),
  );
  enemy.armorDurability = Math.max(0, (enemy.armorDurability || 0) - absorbed);
  return { damage: incoming - absorbed, absorbed };
}
