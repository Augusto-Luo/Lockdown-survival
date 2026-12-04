// Operator shells and their active skills / passive bonuses.
export const CHARACTERS = {
  warden: {
    name: "守望者",
    skill: "治疗针",
    cooldown: 45,
    passiveText: "最大生命 +25",
    maxHealthBonus: 25,
    color: "#7fe06a",
    activate(context) {
      context.player.heal(50);
      context.events.emit("raid:skill", { id: "warden", text: "治疗针 +50" });
    },
  },
  ghost: {
    name: "幽灵",
    skill: "扫描脉冲",
    cooldown: 40,
    passiveText: "移动速度 +8%",
    speedBonus: 0.08,
    color: "#57c8ff",
    activate(context) {
      let count = 0;
      for (const enemy of context.enemies.list) {
        if (!enemy.alive) continue;
        enemy.markedUntil = (context.raid?.time || 0) + 6;
        count++;
      }
      context.events.emit("raid:skill", { id: "ghost", text: `扫描脉冲：标记 ${count} 个目标`, scan: true });
    },
  },
  quartermaster: {
    name: "军需官",
    skill: "快速补给",
    cooldown: 60,
    passiveText: "搜刮速度 +50%",
    lootSpeedBonus: 0.5,
    color: "#ffc977",
    activate(context) {
      context.weapon.addAmmo(90);
      context.events.emit("raid:skill", { id: "quartermaster", text: "快速补给 +90 备弹" });
    },
  },
};

export function characterDef(id) {
  return CHARACTERS[id] || CHARACTERS.warden;
}
