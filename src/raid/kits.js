// Default WOLF equipment. Hounds share the seat preset IDs, with their own supplies below.
export const KITS = [
  {
    id: "assault",
    name: "突袭",
    code: "ASSAULT",
    primary: "m77",
    armor: "vest_1",
    supplies: [{ id: "medkit", qty: 1 }, { id: "ammo_light", qty: 84 }, { id: "armor_kit", qty: 1 }, { id: "frag", qty: 1 }],
    description: "T2 M77 突击步枪和轻甲，中距离全能，备急救包、84 发轻型弹、一个修甲包和一颗破片手雷。",
  },
  {
    id: "breacher",
    name: "突破",
    code: "BREACHER",
    // The shotgun is a field find (two shells and a long reload are no gun to walk in with); the
    // breacher goes in behind its plates with the heavy pistol, the quickest gun to bring up.
    primary: "magnum",
    armor: "vest_2",
    supplies: [{ id: "bandage", qty: 1 }, { id: "ammo_heavy", qty: 28 }, { id: "armor_kit", qty: 1 }, { id: "flashbang", qty: 2 }],
    description: "T1 MAGNUM 重型手枪、战术护甲、28 发重型弹、修甲包和两颗闪光弹。最耐打，出枪最快，冲据点、守撤离点。",
  },
  {
    id: "recon",
    name: "侦察",
    code: "RECON",
    primary: "bully",
    armor: "vest_1",
    supplies: [{ id: "bandage", qty: 2 }, { id: "ammo_light", qty: 94 }, { id: "armor_kit", qty: 1 }, { id: "flashbang", qty: 1 }],
    description: "T1 BULLY 冲锋枪抵肩快、负重最轻，带 94 发轻型弹、一颗闪光弹和修甲包，适合绕后和截击。",
  },
];

// Only the 3v3 weapon ladder still issues a multiple of the base reserve.
export const KIT_RESERVE = 2;

export function kitReserve(baseReserve) {
  return Math.round((baseReserve || 0) * KIT_RESERVE);
}

export function kitEntries({ primary, secondary, armor, supplies }) {
  return [{ id: primary, qty: 1 }, ...(secondary ? [{ id: secondary, qty: 1 }] : []), { id: armor, qty: 1 }, ...supplies];
}

// Seats transmit the same three stable preset IDs across team/mode changes.
// Only the bounty Hounds interpret the selection as a supply pack.
export const HOUND_SUPPLIES = [
  { id: "assault", name: "追猎", code: "HUNT", description: "多带一组重型弹，适合持续追击。",
    supplies: [["ammo_heavy", 32], ["bandage", 2], ["armor_kit", 1], ["frag", 1]] },
  { id: "breacher", name: "续战", code: "SUSTAIN", description: "携带医疗包和双份修甲包，延长野外作战时间。",
    supplies: [["ammo_heavy", 24], ["medkit", 1], ["bandage", 2], ["armor_kit", 2]] },
  { id: "recon", name: "强攻", code: "BREACH", description: "用两枚闪光弹和破片手雷争夺室内据点。",
    supplies: [["ammo_heavy", 24], ["bandage", 1], ["armor_kit", 1], ["flashbang", 2], ["frag", 1]] },
].map(pack => ({
  ...pack, primary: "lever", secondary: "revolver", armor: "vest_1",
  supplies: pack.supplies.map(([id, qty]) => ({ id, qty })),
}));

export function kitDef(id, team, skirmish = false) {
  const kits = team === "hounds" && !skirmish ? HOUND_SUPPLIES : KITS;
  return kits.find((kit) => kit.id === id) || kits[0];
}
