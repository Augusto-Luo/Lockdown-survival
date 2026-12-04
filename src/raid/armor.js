// Armour state: a durability pool that soaks part of every hit until broken.
import { itemDef } from "./items.js";

export function createArmorState() {
  return { id: null, durability: 0, reduction: 0, maxDurability: 0 };
}

export function equipVest(armor, id, durability = null) {
  const def = itemDef(id);
  if (!def || def.kind !== "armor") {
    armor.id = null;
    armor.durability = armor.maxDurability = armor.reduction = 0;
    return;
  }
  armor.id = id;
  armor.reduction = def.reduction;
  armor.maxDurability = def.durability;
  armor.durability = Math.max(0, Math.min(def.durability, durability == null ? def.durability : durability));
}

// Returns the health damage after armour absorption.
export function absorbDamage(armor, amount) {
  if (!armor.id || armor.durability <= 0) return amount;
  const absorbed = Math.min(armor.durability, amount * armor.reduction);
  armor.durability = Math.max(0, armor.durability - absorbed);
  return amount - absorbed;
}

export function repairArmor(armor, points) {
  if (!armor.id) return false;
  armor.durability = Math.min(armor.maxDurability, armor.durability + points);
  return true;
}
