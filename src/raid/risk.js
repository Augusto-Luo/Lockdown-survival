import { LOOT, GUARANTEED, DRAWS, rollLoot } from "./items.js";
import { BOUNTY } from "../match/bounty-config.js";
import { zoneAt } from "../world/region-query.js";

export const RISK_NAMES = ["外围", "争夺区", "高危区"];

export function zoneRisk(pos) {
  const region = zoneAt(pos.x, pos.z, pos.y);
  return BOUNTY.zoneTiers[region?.code] ?? 0;
}

const draw = (table, rng) => ({ id: rollLoot(table, rng), qty: 1 });

export function containerLoot(type, risk, rng) {
  const themed = type === "health" ? LOOT.medical : LOOT[type] || LOOT.supply;
  const items = [draw(themed, rng)];
  if (risk >= 1) items.push(draw(LOOT.contested, rng));
  if (risk >= 2) items.push(draw(LOOT.strategic, rng));
  return items;
}

// What a body carries: its role's guaranteed supplies, then its random draws. Duplicate ids
// are merged into one entry so a pack reads as a short list.
export function enemyLoot(role, rng) {
  const key = LOOT[role] ? role : "scav";
  const items = (GUARANTEED[key] || []).map((entry) => ({ ...entry }));
  for (let i = 0; i < (DRAWS[key] ?? 1); i++) items.push(draw(LOOT[key], rng));
  const merged = [];
  for (const entry of items) {
    const same = merged.find((other) => other.id === entry.id);
    if (same) same.qty += entry.qty;
    else merged.push(entry);
  }
  return merged;
}
