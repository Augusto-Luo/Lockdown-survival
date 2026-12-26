import test from "node:test";
import assert from "node:assert/strict";
import { createInventory } from "../src/raid/inventory.js";
import { KITS, KIT_RESERVE, kitDef, kitReserve } from "../src/raid/kits.js";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { ITEMS } from "../src/raid/items.js";
import { BOUNTY } from "../src/match/bounty-config.js";


test("three free kits hand out one primary, armour, one armour repair and their supplies", () => {
  assert.equal(KITS.length, 3);
  for (const kit of KITS) {
    const inventory = createInventory();
    assert.equal(inventory.selectKit(kit.id), true);
    const loadout = inventory.startMatch();
    assert.equal(loadout.primary, kit.primary);
    assert.equal(loadout.armor, kit.armor);
    assert.deepEqual(loadout.supplies, kit.supplies);
    assert.deepEqual(inventory.backpack.items, kit.supplies);
    assert.notEqual(loadout.supplies, kitDef(kit.id).supplies, "supplies are cloned per match");
    assert.equal(kit.supplies.find((entry) => entry.id === "armor_kit")?.qty, 1, `${kit.id} carries one armour repair`);
  }
  assert.equal(createInventory().selectKit("nope"), false);
});

test("kits only issue tier 1–2 guns and light or tactical vests; strong gear has to be found", () => {
  for (const kit of KITS) {
    assert.equal(ITEMS[kit.primary].kind, "weapon", kit.id);
    assert.ok(ITEMS[kit.primary].tier <= 2, `${kit.id}: ${kit.primary} is tier ${ITEMS[kit.primary].tier}`);
    assert.ok(["vest_1", "vest_2"].includes(kit.armor), kit.id);
    for (const entry of kit.supplies) assert.ok(!["weapon", "armor"].includes(ITEMS[entry.id].kind), `${kit.id} supplies are consumables`);
  }
  // the shotgun (two shells, a long reload) is a field find, not a gun to walk in with
  assert.deepEqual(KITS.map((kit) => kit.primary).sort(), ["bully", "m77", "magnum"]);
  // the room hands kits in by id; one that no longer exists is ignored
  const inventory = createInventory();
  inventory.setLoadout({ kit: "energy", character: "nobody" });
  assert.deepEqual(inventory.state.loadout, { kit: KITS[0].id, character: "warden" });
  // the hunter bots carry the same kits
  for (const [id, archetype] of Object.entries(BOUNTY.archetypes)) assert.ok(KITS.some((kit) => kit.id === archetype.kit), id);
});

test("breacher kit issues the Magnum, tactical armour, two ammo packs, the repair kit and two flashbangs", () => {
  const inventory = createInventory();
  inventory.selectKit("breacher");
  const loadout = inventory.startMatch();
  assert.equal(loadout.primary, "magnum");
  assert.equal(loadout.armor, "vest_2");
  assert.deepEqual(loadout.supplies, [{ id: "bandage", qty: 1 }, { id: "ammo_pack", qty: 2 }, { id: "armor_kit", qty: 1 }, { id: "flashbang", qty: 2 }]);
});

test("the loadout and the tally live in memory only and a match settles once", () => {
  const inventory = createInventory();
  assert.deepEqual(inventory.setLoadout({ character: "ghost", kit: "recon" }), { kit: "recon", character: "ghost" });
  assert.equal(inventory.selectCharacter("boss"), false);
  inventory.startMatch();
  inventory.loot("medkit", 1);
  assert.deepEqual(inventory.endMatch({ won: true, kills: 3 }), { matches: 1, wins: 1, kills: 3 });
  assert.deepEqual(inventory.backpack.items, []);
  assert.deepEqual(inventory.endMatch({ won: true }), { matches: 1, wins: 1, kills: 3 }, "a match settles once");
  // a new inventory (a reloaded page) starts from nothing
  const again = createInventory();
  assert.deepEqual(again.state.loadout, { kit: "assault", character: "warden" });
  assert.deepEqual(again.state.record, { matches: 0, wins: 0, kills: 0 });
  assert.equal(again.state.credits, undefined);
  assert.equal(again.state.stash, undefined);
});

test("a kit's primary starts with two spare magazines: twice the reserve of a gun found in the field", () => {
  assert.equal(KIT_RESERVE, 2);
  const start = Object.fromEntries(KITS.map((kit) => {
    const def = ARSENAL.find((entry) => entry.id === kit.primary);
    assert.equal(def.reserve, def.magSize, `${kit.primary}: a field gun comes with one spare magazine`);
    return [kit.id, kitReserve(def.reserve)];
  }));
  assert.deepEqual(start, { assault: 60, breacher: 12, recon: 64 });
  assert.equal(kitReserve(undefined), 0);
});
