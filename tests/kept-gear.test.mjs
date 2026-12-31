// Gear carried from a hunt left early into the next one: what is taken along, what is not, and that it
// comes out of the room as it went in (the room's own part: tests/room.test.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { gearItems, packGear, readGear } from "../src/match/kept-gear.js";
import { createInventory } from "../src/raid/inventory.js";
import { createArmorState, equipVest } from "../src/raid/armor.js";
import { ITEMS, coreItemId } from "../src/raid/items.js";
import { HOUND_SUPPLIES, KITS } from "../src/raid/kits.js";

const wire = (value) => JSON.parse(JSON.stringify(value));

test("a hunter's guns, worn armour and pack come back as they were, time cores aside", () => {
  const armor = createArmorState();
  equipVest(armor, "vest_3", 33.4);
  const items = [{ id: coreItemId("matin"), qty: 1 }, { id: "ammo_light", qty: 74 }, { id: "vest_2", qty: 1, durability: 12.6 }, { id: "longshot", qty: 1 }, { id: "frag", qty: 2 }];
  const gear = readGear(wire(packGear({ slots: ["zeus", "twin_tap"], armor, items })));
  assert.deepEqual(gear, { guns: ["zeus", "twin_tap"], armor: ["vest_3", 33], items: [["ammo_light", 74], ["vest_2", 1, 13], ["longshot", 1], ["frag", 2]] });
  const inventory = createInventory(), loadout = inventory.startMatch(undefined, gear);
  assert.deepEqual([loadout.primary, loadout.secondary, loadout.armor, loadout.durability], ["zeus", "twin_tap", "vest_3", 33]);
  assert.deepEqual(inventory.backpack.items, gearItems(gear));
  inventory.backpack.items[0].qty = 1;
  assert.equal(gear.items[0][1], 74, "the room's copy is not the pack");
});

test("a gun in the second slot only, no vest and an empty pack are gear too", () => {
  const gear = readGear(wire(packGear({ slots: [null, "bully"], armor: createArmorState(), items: [] })));
  assert.deepEqual(gear, { guns: ["bully", null], armor: null, items: [] });
  const loadout = createInventory().startMatch(undefined, gear);
  assert.deepEqual([loadout.primary, loadout.secondary, loadout.armor], ["bully", undefined, null]);
});

test("whatever a kit issues can be kept, and every gun, vest and stack there is", () => {
  for (const kit of [...KITS, ...HOUND_SUPPLIES]) {
    const armor = createArmorState();
    equipVest(armor, kit.armor);
    assert.ok(readGear(wire(packGear({ slots: [kit.primary, kit.secondary ?? null], armor, items: kit.supplies }))), kit.id);
  }
  for (const [id, def] of Object.entries(ITEMS)) assert.equal(Boolean(readGear({ guns: ["m77", null], armor: null, items: [[id, def.stack || 1]] })), def.kind !== "core", id);
});
