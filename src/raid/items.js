// Item, weapon and armour definitions plus loot tables. Nothing here has a price: gear only
// matters inside the match it is found in.
// Pure data: safe to import from Node unit tests.
import { BOUNTY } from "../match/bounty-config.js";

export const RARITY = {
  common: { name: "制式", color: "#b8c4c9" },
  uncommon: { name: "军规", color: "#7fe06a" },
  rare: { name: "特种", color: "#57c8ff" },
  epic: { name: "试验", color: "#c98bff" },
};

// Weapon tiers decide where a gun can turn up: tiers 1–2 are issued in kits and lie around the
// outskirts and contested ground, tiers 3–4 only come out of hot-zone crates and off elite squads
// (tier 4 mostly off the Boss). Rarity colours follow the tier.
// `weight` is in kilograms and feeds src/raid/weight.js: guns and vests are heavy, supplies are not.
export const TIER_NAMES = { 1: "T1 入门", 2: "T2 制式", 3: "T3 精锐", 4: "T4 顶级" };

export const ITEMS = {
  // weapons (ids match the view-model arsenal)
  lever: { kind: "weapon", ammo: "ammo_heavy", name: "LEVER 杠杆步枪", class: "Rifle", rarity: "uncommon", tier: 2, weight: 3.2 },
  revolver: { kind: "weapon", ammo: "ammo_heavy", name: "REVOLVER 左轮", class: "Pistol", rarity: "uncommon", tier: 2, weight: 1.3 },
  bully: { kind: "weapon", ammo: "ammo_light", name: "BULLY 冲锋枪", class: "SMG", rarity: "common", tier: 1, weight: 2.6 },
  magnum: { kind: "weapon", ammo: "ammo_heavy", name: "MAGNUM 重型手枪", class: "Pistol", rarity: "common", tier: 1, weight: 1.3 },
  m77: { kind: "weapon", ammo: "ammo_light", name: "M77 突击步枪", class: "AR", rarity: "uncommon", tier: 2, weight: 3.5 },
  wstr: { kind: "weapon", ammo: "ammo_heavy", name: "WSTR 战斗霰弹枪", class: "Shotgun", rarity: "uncommon", tier: 2, weight: 3.8 },
  twin_tap: { kind: "weapon", ammo: "ammo_light", name: "TWIN TAP 点射步枪", class: "AR", rarity: "rare", tier: 3, weight: 4 },
  b33: { kind: "weapon", ammo: "ammo_light", name: "B33 齐射步枪", class: "AR", rarity: "rare", tier: 3, weight: 4.2 },
  longshot: { kind: "weapon", ammo: "ammo_heavy", name: "LONGSHOT 狙击枪", class: "DMR", rarity: "epic", tier: 4, weight: 5.4 },
  zeus: { kind: "weapon", ammo: "ammo_heavy", name: "V00 ZEUS 能量步枪", class: "Energy", rarity: "epic", tier: 4, weight: 6 },
  // armour vests: damage reduction and durability pool
  vest_1: { kind: "armor", name: "轻型防弹衣", rarity: "common", reduction: 0.3, durability: 40, weight: 2.5, grade: 1 },
  vest_2: { kind: "armor", name: "战术防弹衣", rarity: "uncommon", reduction: 0.45, durability: 65, weight: 5.5, grade: 2 },
  vest_3: { kind: "armor", name: "重型复合装甲", rarity: "rare", reduction: 0.6, durability: 90, weight: 9, grade: 3 },
  // consumables
  bandage: { kind: "medical", name: "绷带", rarity: "common", heal: 22, useTime: 1.6, stack: 4, weight: 0.05 },
  medkit: { kind: "medical", name: "军用医疗包", rarity: "uncommon", heal: 52, useTime: 3, stack: 2, weight: 0.25 },
  armor_kit: { kind: "armor_kit", name: "护甲修补包", rarity: "uncommon", repair: 32, useTime: 2.5, stack: 2, weight: 0.3 },
  // Rounds count directly towards reserve. A standard pickup of either kind weighs 150 g.
  ammo_light: { kind: "ammo", name: "轻型弹", rarity: "common", pickup: 30, stack: 120, weight: 0.005 },
  ammo_heavy: { kind: "ammo", name: "重型弹", rarity: "uncommon", pickup: 8, stack: 32, weight: 0.01875 },
  // thrown with G (src/weapons/throwables.js; numbers in BOUNTY.throwables)
  flashbang: { kind: "throwable", name: "闪光弹", rarity: "uncommon", stack: 2, weight: 0.25 },
  frag: { kind: "throwable", name: "破片手雷", rarity: "rare", stack: 2, weight: 0.35 },
};

// Time cores, one per Mini-Boss title. They come off that body and out of nothing else, so they are
// in no table below. `colour` and `beats` (BOUNTY.elites.titles) say whose it was, here as
// everywhere else.
const CORE = "core_";
export const coreItemId = (title) => CORE + title;
for (const { id, name, colour, beats } of BOUNTY.elites.titles) {
  ITEMS[coreItemId(id)] = { kind: "core", name: `${name}之核`, rarity: "epic", title: id, colour, beats, stack: 1, weight: 0 };
}

export function itemDef(id) {
  return ITEMS[id] || null;
}

/** The title of the Mini-Boss a time core came off, or null for anything that is not one. */
export const coreTitle = (id) => itemDef(id)?.title ?? null;

export const ammoFor = (weaponId) => itemDef(weaponId)?.ammo ?? null;

// Each crate has a themed draw. Tier 1 (contested) adds an upgrade draw and tier 2 (hot zones)
// also adds a strategic draw. Each row sums to 100 for direct odds in percent.
// Ammo and armour repair are the common finds everywhere; heavy plates and tier 3–4 guns only
// come from hot zones (strategic) and the elite and Boss squads.
export const LOOT = {
  supply: [["ammo_light", 25], ["ammo_heavy", 17], ["bandage", 24], ["armor_kit", 16], ["vest_1", 6], ["medkit", 5], ["magnum", 4], ["bully", 3]],
  salvage: [["armor_kit", 38], ["ammo_light", 19], ["ammo_heavy", 13], ["bandage", 12], ["vest_1", 8], ["wstr", 5], ["magnum", 5]],
  military: [["ammo_light", 23], ["ammo_heavy", 15], ["armor_kit", 14], ["m77", 14], ["medkit", 10], ["vest_1", 10], ["bully", 8], ["wstr", 6]],
  medical: [["bandage", 44], ["medkit", 32], ["armor_kit", 24]],
  ammo: [["ammo_light", 47], ["ammo_heavy", 31], ["armor_kit", 8], ["m77", 6], ["magnum", 5], ["wstr", 3]],
  contested: [["ammo_light", 13], ["ammo_heavy", 9], ["armor_kit", 16], ["medkit", 15], ["vest_2", 12], ["m77", 9], ["wstr", 7], ["vest_1", 6], ["bully", 5], ["flashbang", 5], ["frag", 3]],
  strategic: [["ammo_light", 11], ["ammo_heavy", 7], ["armor_kit", 14], ["twin_tap", 14], ["b33", 14], ["medkit", 10], ["vest_2", 10], ["vest_3", 8], ["longshot", 4], ["flashbang", 4], ["frag", 4]],
  scav: [["ammo_light", 30], ["ammo_heavy", 20], ["bandage", 30], ["armor_kit", 12], ["vest_1", 4], ["bully", 4]],
  raider: [["ammo_light", 19], ["ammo_heavy", 13], ["m77", 18], ["armor_kit", 16], ["medkit", 12], ["vest_1", 8], ["vest_2", 8], ["bandage", 6]],
  heavy: [["ammo_light", 10], ["ammo_heavy", 16], ["armor_kit", 24], ["wstr", 24], ["vest_2", 12], ["medkit", 10], ["flashbang", 4]],
  guard: [["ammo_light", 13], ["ammo_heavy", 9], ["armor_kit", 18], ["twin_tap", 14], ["medkit", 14], ["b33", 12], ["vest_2", 12], ["vest_3", 4], ["frag", 4]],
  elite: [["armor_kit", 16], ["twin_tap", 14], ["b33", 14], ["medkit", 12], ["ammo_light", 6], ["ammo_heavy", 4], ["vest_3", 10], ["vest_2", 8], ["longshot", 6], ["frag", 6], ["flashbang", 4]],
  boss: [["zeus", 30], ["longshot", 20], ["b33", 12], ["twin_tap", 10], ["vest_3", 10], ["medkit", 10], ["armor_kit", 8]],
};

// Always in the pack on top of the random draws: an elite squad pays back what it costs to kill
// (see tests/raid-balance.test.mjs), so a stronghold is never a net loss.
export const GUARANTEED = {
  elite: [{ id: "ammo_light", qty: 60 }, { id: "ammo_heavy", qty: 16 }, { id: "armor_kit", qty: 1 }, { id: "medkit", qty: 1 }],
  guard: [{ id: "ammo_light", qty: 30 }, { id: "ammo_heavy", qty: 8 }, { id: "armor_kit", qty: 1 }],
  boss: [{ id: "ammo_light", qty: 60 }, { id: "ammo_heavy", qty: 16 }, { id: "medkit", qty: 1 }],
};

// How many random draws a body from each table carries, on top of GUARANTEED.
export const DRAWS = { scav: 1, raider: 2, heavy: 2, guard: 1, elite: 3, boss: 2 };

export function rollLoot(table, rng = Math.random) {
  const total = table.reduce((sum, entry) => sum + entry[1], 0);
  let roll = rng() * total;
  for (const [id, weight] of table) {
    roll -= weight;
    if (roll <= 0) return id;
  }
  return table[table.length - 1][0];
}
