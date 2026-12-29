import test from "node:test";
import assert from "node:assert/strict";
import { planEquipmentMove, planRaidMove, moveEquipment } from "../src/raid/equipment.js";

const bag = (...ids) => ids.map((id) => ({ id, qty: 1 }));

test("two equipped weapons exchange primary and secondary slots without entering the backpack", () => {
  const items = bag("bandage");
  const plan = planEquipmentMove(["m77", "bully"], items, { type: "slot", index: 0 }, { type: "slot", index: 1 });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.carry, ["bully", "m77"]);
  assert.deepEqual(plan.items, items);
  assert.notEqual(plan.items, items, "the plan does not mutate the source backpack");
});

test("a backpack weapon fills an empty slot and leaves exactly one instance", () => {
  const plan = planEquipmentMove(["m77", null], bag("bully", "bandage"), { type: "bag", index: 0 }, { type: "slot", index: 1 });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.carry, ["m77", "bully"]);
  assert.deepEqual(plan.items, bag("bandage"));
});

test("replacing a weapon atomically returns the displaced gun to the backpack", () => {
  const plan = planEquipmentMove(["m77", "bully"], bag("longshot", "ammo_light"), { type: "bag", index: 0 }, { type: "slot", index: 0 });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.carry, ["longshot", "bully"]);
  assert.deepEqual(plan.items, bag("ammo_light", "m77"));
  assert.equal(plan.items.reduce((count, entry) => count + (entry.id === "m77"), 0), 1);
});

test("only the secondary weapon can be removed into an empty backpack cell", () => {
  const plan = planEquipmentMove(["m77", "bully"], bag("bandage"), { type: "slot", index: 1 }, { type: "bag", index: 1 });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.carry, ["m77", null]);
  assert.deepEqual(plan.items, bag("bandage", "bully"));
  const refused = planEquipmentMove(["m77", null], [], { type: "slot", index: 0 }, { type: "bag", index: 0 });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, "至少保留一把战备武器");
});

test("full backpacks reject equipment while duplicate weapon models are allowed", () => {
  const items = Array.from({ length: 12 }, () => ({ id: "ammo_light", qty: 1 }));
  const original = JSON.stringify(items);
  assert.equal(planEquipmentMove(["m77", "bully"], items, { type: "slot", index: 1 }, { type: "bag", index: 0 }).ok, false);
  const duplicate = planEquipmentMove(["m77", "bully"], bag("m77"), { type: "bag", index: 0 }, { type: "slot", index: 1 });
  assert.equal(duplicate.ok, true);
  assert.deepEqual(duplicate.items, bag("bully"));
  assert.equal(planEquipmentMove(["m77", null], bag("ammo_light"), { type: "bag", index: 0 }, { type: "slot", index: 1 }).ok, false);
  assert.equal(JSON.stringify(items), original);
});

test("a rejected model loadout leaves both the bag and carried weapons untouched", async () => {
  const backpack = { items: bag("bully") };
  const weapon = { slots: ["m77", null], setLoadout: async () => false };
  const result = await moveEquipment(weapon, backpack, { type: "bag", index: 0 }, { type: "slot", index: 1 });
  assert.equal(result.ok, false);
  assert.deepEqual(weapon.slots, ["m77", null]);
  assert.deepEqual(backpack.items, bag("bully"));
});

test("the complete new loadout is applied before the backpack commits", async () => {
  const backpack = { items: bag("bully") };
  const calls = [];
  const weapon = { slots: ["m77", null], async setLoadout(carry, active) { calls.push({ carry, active }); return true; } };
  const result = await moveEquipment(weapon, backpack, { type: "bag", index: 0 }, { type: "slot", index: 1 });
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [{ carry: ["m77", "bully"], active: 1 }]);
  assert.deepEqual(backpack.items, []);
});

test("a time core fills a cell of the pack, a full pack cannot take one, and who has it is the rules' affair", () => {
  const full = Array.from({ length: 12 }, () => ({ id: "medkit", qty: 1 }));
  const box = bag("core_tide", "bandage"), carry = ["m77", null];
  const taken = planRaidMove({ carry, bag: full.slice(1), container: box }, { type: "container", index: 0 }, { type: "bag" });
  assert.deepEqual([taken.ok, taken.core, taken.leave], [true, "core_tide", false]);
  assert.deepEqual([taken.bag.length, taken.container.length], [11, 2], "nothing has moved yet");
  const refused = planRaidMove({ carry, bag: full, container: box }, { type: "container", index: 0 }, { type: "bag" });
  assert.deepEqual([refused.ok, refused.reason], [false, "背包已满"]);
  for (const target of ["ground", "container"]) {
    const left = planRaidMove({ carry, bag: box, container: [] }, { type: "bag", index: 0 }, { type: target });
    assert.deepEqual([left.ok, left.core, left.leave], [true, "core_tide", true], target);
  }
  const beside = planRaidMove({ carry, bag: box, container: bag("medkit") }, { type: "container", index: 0 }, { type: "bag", index: 0 });
  assert.deepEqual(beside.bag.map((entry) => entry.id), ["core_tide", "bandage", "medkit"], "dropped on its cell, a thing goes beside it");
});
