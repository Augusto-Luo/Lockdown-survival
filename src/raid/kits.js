// Equipment kits. Everyone walks in with one of these and nothing else: no prices, no stash.
// A kit supplies exactly one primary, armour and the listed consumables; a second weapon is a
// field pickup. Kits only issue tier 1–2 guns and at most the mid-tier tactical vest, and every kit
// carries one armour repair: tier 3–4 guns and heavy plates are found in hot zones and on elite squads.
// The hunter bots use the same kits (BOUNTY.archetypes[*].kit).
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

export function kitEntries({ primary, armor, supplies }) {
  return [{ id: primary, qty: 1 }, { id: armor, qty: 1 }, ...supplies];
}

export function kitDef(id) {
  return KITS.find((kit) => kit.id === id) || KITS[0];
}
