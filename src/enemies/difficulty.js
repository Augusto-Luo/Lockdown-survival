export const ENEMY_DIFFICULTY = Object.freeze({
  scav: {
    label: "掠袭者", weapon: "bully", hp: 100, armor: 15, reduction: 0.12,
    sightRange: 40, pursuitRange: 58, hearRadius: 24, spread: 0.72, damage: 1,
    cooldown: 0.58, reaction: 0.35, telegraph: 0.58, speed: 1.22, pursuitSpeed: 1.35,
    aimSpeed: 0.38, loseSight: 3.2, searchTime: 6, rallyRadius: 13,
    rangeMin: 5, rangeMax: 18, fireRange: 30, burst: 6, burstGap: 0.115, burstChain: 2, scale: 1,
  },
  raider: {
    label: "步枪兵", weapon: "m77", hp: 100, armor: 65, reduction: 0.22,
    sightRange: 44, pursuitRange: 70, hearRadius: 28, spread: 0.44, damage: 1.18,
    cooldown: 0.42, reaction: 0.25, telegraph: 0.42, speed: 1.1, pursuitSpeed: 1.38,
    aimSpeed: 0.46, loseSight: 4.5, searchTime: 8, rallyRadius: 16,
    rangeMin: 9, rangeMax: 28, fireRange: 38, burst: 8, burstGap: 0.09, burstChain: 3, scale: 1,
  },
  heavy: {
    label: "重甲兵", weapon: "wstr", hp: 260, armor: 140, reduction: 0.38,
    sightRange: 36, pursuitRange: 54, hearRadius: 22, spread: 0.78, damage: 1.15,
    cooldown: 0.82, reaction: 0.48, telegraph: 0.68, speed: 0.78, pursuitSpeed: 1.08,
    aimSpeed: 0.3, loseSight: 3.5, searchTime: 6.5, rallyRadius: 13,
    rangeMin: 7, rangeMax: 20, fireRange: 28, burst: 5, burstGap: 0.18, burstChain: 2, scale: 1.08,
  },
  guard: {
    label: "Boss 护卫", weapon: "m77", hp: 145, armor: 90, reduction: 0.28,
    sightRange: 52, pursuitRange: 80, hearRadius: 26, spread: 0.42, damage: 1.05,
    cooldown: 0.46, reaction: 0.23, telegraph: 0.42, speed: 1.04, pursuitSpeed: 1.3,
    aimSpeed: 0.45, loseSight: 5.5, searchTime: 9, rallyRadius: 18,
    rangeMin: 12, rangeMax: 34, fireRange: 46, burst: 7, burstGap: 0.095, burstChain: 3, scale: 1.04,
  },
  boss: {
    label: "Boss 队长", weapon: "m77", hp: 360, armor: 220, reduction: 0.45,
    sightRange: 64, pursuitRange: 96, hearRadius: 30, spread: 0.28, damage: 1.2,
    cooldown: 0.38, reaction: 0.18, telegraph: 0.36, speed: 1.08, pursuitSpeed: 1.38,
    aimSpeed: 0.55, loseSight: 7, searchTime: 11, rallyRadius: 22,
    rangeMin: 14, rangeMax: 40, fireRange: 56, burst: 8, burstGap: 0.085, burstChain: 3, scale: 1.13,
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
  const incoming = Math.max(0, amount);
  const coverage = part === "weak" ? enemy.weakArmorFactor ?? 0.3 : 1;
  const absorbed = Math.min(
    enemy.armorDurability || 0,
    incoming * (enemy.armorReduction || 0) * coverage,
  );
  enemy.armorDurability = Math.max(0, (enemy.armorDurability || 0) - absorbed);
  return { damage: incoming - absorbed, absorbed };
}
