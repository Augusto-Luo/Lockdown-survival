import test from "node:test";
import assert from "node:assert/strict";
import { createInventory } from "../src/raid/inventory.js";
import { KITS, kitDef } from "../src/raid/kits.js";

const storage = () => ({ getItem: () => null, setItem: () => {} });

test("all five kit presets bind one primary, armour and starting supplies", () => {
  assert.equal(KITS.length, 5);
  for (const kit of KITS) {
    const inventory = createInventory(storage());
    assert.equal(inventory.applyKit(kit.id), true);
    const loadout = inventory.startRaid();
    assert.equal(loadout.primary, kit.primary);
    assert.equal(loadout.armor, kit.armor);
    assert.deepEqual(loadout.supplies, kit.supplies);
    assert.notEqual(loadout.supplies, kitDef(kit.id).supplies, "supplies are cloned per raid");
  }
});

test("breacher kit issues WSTR, tactical armour and the repair kit", () => {
  const inventory = createInventory(storage());
  inventory.applyKit("breacher");
  const loadout = inventory.startRaid();
  assert.equal(loadout.primary, "wstr");
  assert.equal(loadout.armor, "vest_2");
  assert.deepEqual(loadout.supplies, [{ id: "bandage", qty: 2 }, { id: "armor_kit", qty: 1 }]);
});
