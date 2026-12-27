// Operator shells and their active skills / passive bonuses.
export const CHARACTERS = {
  warden: {
    name: "守望者",
    skill: "治疗针",
    cooldown: 55,
    passiveText: "最大生命 +18",
    maxHealthBonus: 18,
    color: "#7fe06a",
    activate(context) {
      context.player.heal(34);
      context.events.emit("raid:skill", { id: "warden", text: "治疗针 +34" });
    },
  },
  ghost: {
    name: "幽灵",
    skill: "扫描脉冲",
    cooldown: 38,
    passiveText: "移动速度 +6%",
    speedBonus: 0.06,
    color: "#57c8ff",
    activate(context) {
      let count = 0;
      for (const enemy of context.enemies.list) {
        if (!enemy.alive || enemy.pos.distanceToSquared(context.player.pos) > 48 ** 2) continue;
        enemy.markedUntil = (context.raid?.time || 0) + 4;
        count++;
      }
      context.events.emit("raid:skill", { id: "ghost", text: `扫描脉冲：标记 ${count} 个目标`, scan: true });
    },
  },
  quartermaster: {
    name: "军需官",
    skill: "快速补给",
    cooldown: 80,
    passiveText: "搜刮速度 +35%",
    lootSpeedBonus: 0.35,
    color: "#ffc977",
    activate(context) {
      const rounds = context.weapon.addAmmo(context.weapon.skillRounds);
      context.events.emit("raid:skill", { id: "quartermaster", text: rounds ? `快速补给 +${rounds} 备弹` : "背包已满，无法补给" });
      return rounds > 0;
    },
  },
};

export function characterDef(id) {
  return CHARACTERS[id] || CHARACTERS.warden;
}
