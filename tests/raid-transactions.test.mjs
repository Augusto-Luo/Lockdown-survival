import test from "node:test";
import assert from "node:assert/strict";
import { planRaidMove, moveRaidItem } from "../src/raid/equipment.js";
import { addItem } from "../src/raid/item-stacks.js";
import { createArmorState, equipVest } from "../src/raid/armor.js";
import { createInventory } from "../src/raid/inventory.js";

const entries = (...ids) => ids.map((id) => ({ id, qty: 1 }));
const state = (extra = {}) => ({ carry: ["m77", null], bag: entries("bandage"), container: null, armor: null, ...extra });

test("all backpack item categories can be rearranged, not only weapons", () => {
  const original = [{ id: "bandage", qty: 2 }, ...entries("intel", "vest_1")];
  const plan = planRaidMove(state({ bag: original }), { type: "bag", index: 0 }, { type: "bag", index: 2 });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.bag.map((entry) => entry.id), ["vest_1", "intel", "bandage"]);
  assert.deepEqual(original.map((entry) => entry.id), ["bandage", "intel", "vest_1"]);
});

test("armour replacement preserves both the new and displaced durability", () => {
  const worn = { id: "vest_1", qty: 1, durability: 23 };
  const found = { id: "vest_2", qty: 1, durability: 51 };
  const plan = planRaidMove(state({ bag: [found], armor: worn }), { type: "bag", index: 0 }, { type: "armor" });
  assert.equal(plan.ok, true);
  assert.equal(plan.armor.durability, 51);
  assert.deepEqual(plan.bag, [{ ...worn, qty: 1 }]);
});

test("non-armour cannot occupy the armour slot", () => {
  assert.equal(planRaidMove(state(), { type: "bag", index: 0 }, { type: "armor" }).ok, false);
});

test("a worn vest can be discarded with its exact remaining durability", () => {
  const armor = { id: "vest_3", qty: 1, durability: 34 };
  const plan = planRaidMove(state({ armor }), { type: "armor" }, { type: "ground" });
  assert.equal(plan.ok, true);
  assert.equal(plan.armor, null);
  assert.deepEqual(plan.dropped, [armor]);
});

test("the sole primary weapon cannot be dropped, but a second weapon can", () => {
  assert.equal(planRaidMove(state(), { type: "slot", index: 0 }, { type: "ground" }).ok, false);
  const plan = planRaidMove(state({ carry: ["m77", "bully"] }), { type: "slot", index: 1 }, { type: "ground" });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.carry, ["m77", null]);
  assert.deepEqual(plan.dropped, [{ id: "bully", qty: 1 }]);
});

test("backpack stacks transfer into a container and can be taken back", () => {
  const start = state({ bag: [{ id: "bandage", qty: 3 }], container: [] });
  const stored = planRaidMove(start, { type: "bag", index: 0 }, { type: "container" });
  assert.equal(stored.ok, true);
  assert.deepEqual(stored.bag, []);
  assert.deepEqual(stored.container, [{ id: "bandage", qty: 3 }]);
  const taken = planRaidMove(stored, { type: "container", index: 0 }, { type: "bag", index: 0 });
  assert.equal(taken.ok, true);
  assert.deepEqual(taken.bag, [{ id: "bandage", qty: 3 }]);
  assert.deepEqual(taken.container, []);
});

test("direct container equipping returns the displaced weapon to the bag", () => {
  const plan = planRaidMove(state({ bag: [], container: entries("bully") }), { type: "container", index: 0 }, { type: "slot", index: 0 });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.carry, ["bully", null]);
  assert.deepEqual(plan.bag, entries("m77"));
  assert.deepEqual(plan.container, []);
});

test("a full bag blocks direct container equipping without consuming the gun", () => {
  const bag = Array.from({ length: 12 }, () => ({ id: "parts", qty: 1 }));
  const container = entries("bully");
  const plan = planRaidMove(state({ bag, container }), { type: "container", index: 0 }, { type: "slot", index: 0 });
  assert.equal(plan.ok, false);
  assert.deepEqual(container, entries("bully"));
  assert.equal(bag.length, 12);
});

test("stack insertion is atomic when the last slot cannot hold the remainder", () => {
  const items = [{ id: "bandage", qty: 3 }, ...Array.from({ length: 11 }, () => ({ id: "parts", qty: 1 }))];
  const before = JSON.stringify(items);
  const result = addItem(items, { id: "bandage", qty: 2 }, 12);
  assert.equal(result.ok, false);
  assert.equal(JSON.stringify(items), before);
});

test("inventory loot also commits atomically when full", () => {
  const inventory = createInventory();
  inventory.startRaid();
  for (let index = 0; index < 12; index++) inventory.loot("vest_1", 1);
  const before = JSON.stringify(inventory.backpack.items);
  assert.equal(inventory.loot("medkit", 2), false);
  assert.equal(JSON.stringify(inventory.backpack.items), before);
});

test("armour-only transactions retain damage state and do not reload weapons", async () => {
  const armor = createArmorState();
  equipVest(armor, "vest_1", 19);
  const backpack = { items: entries("vest_2") };
  const weapon = { slots: ["m77", null], async setLoadout() { throw Error("armour move must not reload weapons"); } };
  const result = await moveRaidItem({ weapon, backpack, armor }, { type: "bag", index: 0 }, { type: "armor" });
  assert.equal(result.ok, true);
  assert.equal(armor.id, "vest_2");
  assert.equal(armor.durability, 65);
  assert.deepEqual(backpack.items, [{ id: "vest_1", qty: 1, durability: 19 }]);
});

test("unrelated item sorting does not reset armour durability", async () => {
  const armor = createArmorState();
  equipVest(armor, "vest_1", 17);
  const backpack = { items: entries("bandage", "intel") };
  const weapon = { slots: ["m77", null] };
  const result = await moveRaidItem({ weapon, backpack, armor }, { type: "bag", index: 0 }, { type: "bag", index: 1 });
  assert.equal(result.ok, true);
  assert.equal(armor.durability, 17);
});

test("a second copy of the same weapon can fill the empty secondary slot", () => {
  const plan = planRaidMove(state({ carry: ["bully", null], bag: entries("bully") }),
    { type: "bag", index: 0 }, { type: "slot", index: 1 });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.carry, ["bully", "bully"]);
  assert.deepEqual(plan.bag, []);
});
