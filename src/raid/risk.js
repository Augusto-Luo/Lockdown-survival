import { LOOT, itemDef, GUARANTEED, DRAWS, rollLoot } from "./items.js";
import { addItem } from "./item-stacks.js";
import { BOUNTY } from "../match/bounty-config.js";
import { zoneAt } from "../world/region-query.js";

export const RISK_NAMES = ["外围", "争夺区", "高危区"];

export function zoneRisk(pos) {
  const region = zoneAt(pos.x, pos.z, pos.y);
  return BOUNTY.zoneTiers[region?.code] ?? 0;
}

function draw(table, rng) {
  const id = rollLoot(table, rng);
  return { id, qty: itemDef(id).pickup ?? 1 };
}

export function containerLoot(type, risk, rng) {
  const themed = type === "health" ? LOOT.medical : LOOT[type] || LOOT.supply;
  const items = [draw(themed, rng)];
  if (risk >= 1) items.push(draw(LOOT.contested, rng));
  if (risk >= 2) items.push(draw(LOOT.strategic, rng));
  return items;
}

// What a body carries: its role's guaranteed supplies, then its random draws. Duplicate ids
// are merged up to each stack limit.
export function enemyLoot(role, rng) {
  const key = LOOT[role] ? role : "scav";
  const items = (GUARANTEED[key] || []).map((entry) => ({ ...entry }));
  for (let i = 0; i < (DRAWS[key] ?? 1); i++) items.push(draw(LOOT[key], rng));
  return items.reduce((bag, entry) => addItem(bag, entry, Infinity).items, []);
}
