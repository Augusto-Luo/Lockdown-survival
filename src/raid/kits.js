// Equipment kit presets. A kit supplies exactly one primary, armour and the
// listed starting consumables; the second weapon remains a field pickup.
export const KITS = [
  {
    id: "assault",
    name: "突袭",
    code: "ASSAULT",
    primary: "m77",
    armor: "vest_1",
    supplies: [{ id: "bandage", qty: 2 }, { id: "ammo_pack", qty: 1 }],
    description: "均衡步枪、轻甲与基础弹药，适合常规搜打撤。",
  },
  {
    id: "recon",
    name: "侦察",
    code: "RECON",
    primary: "bully",
    armor: "vest_1",
    supplies: [{ id: "bandage", qty: 1 }, { id: "medkit", qty: 1 }, { id: "ammo_pack", qty: 1 }],
    description: "冲锋枪与医疗配置，强调近距离快速接触。",
  },
  {
    id: "breacher",
    name: "突破",
    code: "BREACHER",
    primary: "wstr",
    armor: "vest_2",
    supplies: [{ id: "bandage", qty: 2 }, { id: "armor_kit", qty: 1 }],
    description: "霰弹枪、战术护甲和修甲包，适合建筑突破。",
  },
  {
    id: "marksman",
    name: "神射手",
    code: "MARKSMAN",
    primary: "longshot",
    armor: "vest_1",
    supplies: [{ id: "bandage", qty: 1 }, { id: "ammo_pack", qty: 2 }],
    description: "狙击步枪与双倍弹药，适合外围远距离控制。",
  },
  {
    id: "energy",
    name: "能量",
    code: "ENERGY",
    primary: "zeus",
    armor: "vest_2",
    supplies: [{ id: "medkit", qty: 1 }, { id: "armor_kit", qty: 1 }, { id: "ammo_pack", qty: 1 }],
    description: "能量步枪与综合补给，侧重持续交战能力。",
  },
];

export function kitDef(id) {
  return KITS.find((kit) => kit.id === id) || KITS[0];
}
