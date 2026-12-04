// Item, weapon and armour definitions plus loot tables for the extraction mode.
// Pure data: safe to import from Node unit tests.

export const RARITY = {
  common: { name: "制式", color: "#b8c4c9" },
  uncommon: { name: "军规", color: "#7fe06a" },
  rare: { name: "特种", color: "#57c8ff" },
  epic: { name: "试验", color: "#c98bff" },
};

export const ITEMS = {
  // weapons (ids match the view-model arsenal)
  m77: { kind: "weapon", name: "M77 突击步枪", class: "AR", rarity: "common", value: 3200 },
  longshot: { kind: "weapon", name: "LONGSHOT 狙击枪", class: "DMR", rarity: "rare", value: 5600 },
  bully: { kind: "weapon", name: "BULLY 冲锋枪", class: "SMG", rarity: "uncommon", value: 2600 },
  magnum: { kind: "weapon", name: "MAGNUM 重型手枪", class: "Pistol", rarity: "uncommon", value: 2400 },
  twin_tap: { kind: "weapon", name: "TWIN TAP 点射步枪", class: "AR", rarity: "rare", value: 4200 },
  wstr: { kind: "weapon", name: "WSTR 战斗霰弹枪", class: "Shotgun", rarity: "uncommon", value: 3000 },
  zeus: { kind: "weapon", name: "V00 ZEUS 能量步枪", class: "Energy", rarity: "epic", value: 6800 },
  b33: { kind: "weapon", name: "B33 齐射步枪", class: "AR", rarity: "rare", value: 4600 },
  // armour vests: damage reduction and durability pool
  vest_1: { kind: "armor", name: "轻型防弹衣", rarity: "common", value: 900, reduction: 0.3, durability: 40 },
  vest_2: { kind: "armor", name: "战术防弹衣", rarity: "uncommon", value: 2200, reduction: 0.45, durability: 65 },
  vest_3: { kind: "armor", name: "重型复合装甲", rarity: "rare", value: 4800, reduction: 0.6, durability: 90 },
  // consumables
  bandage: { kind: "medical", name: "绷带", rarity: "common", value: 120, heal: 25, useTime: 1.6, stack: 4 },
  medkit: { kind: "medical", name: "军用医疗包", rarity: "uncommon", value: 420, heal: 60, useTime: 3, stack: 2 },
  armor_kit: { kind: "armor_kit", name: "护甲修补包", rarity: "uncommon", value: 380, repair: 40, useTime: 2.5, stack: 2 },
  ammo_pack: { kind: "ammo", name: "弹药包", rarity: "common", value: 150, rounds: 60, stack: 3 },
  // valuables (auto-sold on extraction)
  parts: { kind: "valuable", name: "机械零件", rarity: "common", value: 120, stack: 8 },
  circuit: { kind: "valuable", name: "电路板", rarity: "uncommon", value: 450, stack: 4 },
  intel: { kind: "valuable", name: "情报数据", rarity: "rare", value: 900, stack: 2 },
  goldbar: { kind: "valuable", name: "储备金条", rarity: "epic", value: 2400, stack: 1 },
};

export function itemDef(id) {
  return ITEMS[id] || null;
}

export function itemValue(id) {
  const def = ITEMS[id];
  return def ? def.value : 0;
}

// Loot tables: weighted [itemId, weight] pairs.
export const LOOT = {
  supply: [
    ["parts", 26],
    ["bandage", 16],
    ["ammo_pack", 14],
    ["circuit", 12],
    ["medkit", 8],
    ["armor_kit", 7],
    ["vest_1", 5],
    ["vest_2", 3],
    ["intel", 4],
    ["bully", 2],
    ["magnum", 1],
    ["wstr", 1],
    ["goldbar", 1],
  ],
  military: [
    ["ammo_pack", 20],
    ["vest_2", 12],
    ["vest_3", 5],
    ["armor_kit", 12],
    ["medkit", 12],
    ["circuit", 10],
    ["m77", 6],
    ["longshot", 3],
    ["bully", 5],
    ["twin_tap", 3],
    ["b33", 3],
    ["wstr", 3],
    ["magnum", 3],
    ["zeus", 2],
    ["intel", 8],
    ["goldbar", 2],
  ],
  salvage: [
    ["parts", 38],
    ["circuit", 24],
    ["ammo_pack", 10],
    ["bandage", 10],
    ["armor_kit", 6],
    ["intel", 6],
    ["bully", 3],
    ["magnum", 2],
    ["goldbar", 1],
  ],
  medical: [
    ["bandage", 34],
    ["medkit", 24],
    ["armor_kit", 16],
    ["parts", 12],
    ["ammo_pack", 8],
    ["vest_1", 6],
  ],
  ammo: [
    ["ammo_pack", 46],
    ["parts", 14],
    ["armor_kit", 12],
    ["m77", 6],
    ["bully", 6],
    ["magnum", 5],
    ["wstr", 5],
    ["twin_tap", 3],
    ["b33", 3],
  ],
  scav: [
    ["parts", 40],
    ["bandage", 25],
    ["ammo_pack", 20],
    ["circuit", 10],
    ["vest_1", 5],
  ],
  raider: [
    ["ammo_pack", 25],
    ["circuit", 20],
    ["m77", 12],
    ["vest_2", 12],
    ["medkit", 12],
    ["intel", 10],
    ["bully", 9],
    ["twin_tap", 4],
    ["b33", 4],
    ["magnum", 4],
    ["wstr", 4],
  ],
  heavy: [
    ["vest_3", 25],
    ["armor_kit", 20],
    ["intel", 20],
    ["longshot", 12],
    ["zeus", 5],
    ["b33", 5],
    ["goldbar", 8],
    ["medkit", 15],
  ],
  guard: [
    ["ammo_pack", 20], ["vest_2", 12], ["armor_kit", 15], ["medkit", 10],
    ["intel", 10], ["circuit", 10], ["m77", 10], ["b33", 5], ["wstr", 5], ["goldbar", 3],
  ],
  boss: [
    ["zeus", 8], ["longshot", 12], ["b33", 12], ["twin_tap", 12], ["vest_3", 15],
    ["armor_kit", 12], ["medkit", 10], ["intel", 12], ["goldbar", 5], ["circuit", 2],
  ],
};

export function rollLoot(table, rng = Math.random) {
  const total = table.reduce((sum, entry) => sum + entry[1], 0);
  let roll = rng() * total;
  for (const [id, weight] of table) {
    roll -= weight;
    if (roll <= 0) return id;
  }
  return table[table.length - 1][0];
}
