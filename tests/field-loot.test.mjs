// What lies about in a hunt and can be taken: the radios of the dead, the time cores in them, and
// what the player put down. Against stand-in models; the real ones have tests of their own.
import test from "node:test";
import assert from "node:assert/strict";
import { Group } from "../src/vendor/three-r180.js";
import { FIELD, createFieldLoot } from "../src/raid/field-loot.js";
import { LEDGER, createLootLedger } from "../src/raid/loot-ledger.js";
import { coreItemId, itemDef } from "../src/raid/items.js";
import { DISSOLVE } from "../src/effects/dissolve.js";

function field() {
  const live = { models: 0 }, model = (extra) => {
    live.models++;
    return { group: new Group(), grade: undefined, colour: undefined, opened: false, setGrade(grade, colour) { this.grade = grade; this.colour = colour; },
      setOpened(on) { this.opened = on; }, setEmpty(on) { this.empty = on; }, update() {}, dispose() { live.models--; }, ...extra };
  };
  const loot = createFieldLoot({
    parent: new Group(), physics: { groundHeight: () => 0 }, roll: (table) => (table === "poor" ? [] : [{ id: "medkit", qty: 1 }]),
    models: { createDeathRadio: () => model(), createGroundItem: () => model(), gradeOf: (items) => items.length, mountStash: (point) => model({ pos: point.pos, mark: point.mark, tier: point.tier, label: point.label }) },
  });
  const run = (seconds, cores = []) => { let changed = false; for (let t = 0; t < seconds; t += 0.05) changed = loot.update(0.05, { cores }) || changed; return changed; };
  return { loot, run, live };
}
const P = (x, z = 0) => ({ x, y: 0, z });
const core = (x, state = "ground") => ({ id: "core-N1", title: "tide", state, pos: P(x) });

test("the radio is there when the body has come apart, and not before", () => {
  const { loot, run } = field(), enemy = {};
  loot.killed({ enemy, pos: P(3), table: "scav" });
  run(DISSOLVE.delay);
  assert.equal(loot.radios.length, 0);
  loot.fallen(enemy, P(3.4));
  assert.deepEqual([loot.radios.length, loot.radios[0].pos.x, loot.radios[0].loot[0].id], [1, 3.4, "medkit"]);
  // one whose body was taken out of the world leaves its own all the same
  loot.killed({ enemy: {}, pos: P(30), table: "scav" });
  run(DISSOLVE.delay + 3.2);
  assert.equal(loot.radios.length, 2);
});

test("a time core lies in the box of whoever fell with it, and is out of it when the rules say somebody has it", () => {
  const { loot, run } = field(), enemy = {}, id = coreItemId("tide");
  loot.killed({ enemy, pos: P(3), table: "elite" });
  run(1.5, [core(3)]);
  assert.equal(loot.radios.length, 0, "it waits for the body");
  loot.fallen(enemy, P(3));
  run(0.1, [core(3)]);
  assert.deepEqual(loot.radios[0].loot.map((entry) => entry.id), [id, "medkit"]);
  assert.ok(loot.radios[0].model.colour > 0, "its light is the core's");
  loot.opened(loot.radios[0]);
  assert.equal(run(0.1, [core(3, "carried")]), true, "the open box shows something else");
  assert.deepEqual(loot.radios[0].loot.map((entry) => entry.id), ["medkit"]);
});

test("a core that comes down where nobody died gets a radio of its own, shared with a body that follows", () => {
  const { loot, run, live } = field(), enemy = {};
  run(FIELD.coreWait + 0.2, [core(9)]);
  assert.deepEqual(loot.radios.map((radio) => radio.loot.map((entry) => entry.id)), [[coreItemId("tide")]]);
  loot.killed({ enemy, pos: P(9.5), table: "scav" });
  loot.fallen(enemy, P(9.5));
  assert.deepEqual([loot.radios.length, loot.radios[0].loot.length], [1, 2]);
  loot.radios[0].loot.length = 1; // the medkit is taken
  run(FIELD.spent + 0.5, [core(9, "carried")]);
  assert.deepEqual([loot.radios.length, live.models], [0, 0], "an emptied radio does not stay");
});

test("what is put down lies there as itself, apart from the rest, and of too many guns the oldest is gone", () => {
  const { loot, live } = field(), ledger = createLootLedger({ changed: (record) => loot.apply(record) });
  assert.equal(itemDef("m77").kind, "weapon");
  ledger.put(loot.putDown(["m77", "medkit"].map((id) => ({ id, qty: 1 })), P(0)));
  assert.equal(loot.loose.length, 2);
  const [a, b] = loot.loose;
  assert.ok(Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) >= 0.5);
  for (let i = 0; i < LEDGER.guns; i++) ledger.put(loot.putDown([{ id: "m77", qty: 1 }], P(10 + i * 3)));
  assert.equal(loot.loose.filter((thing) => thing.loot[0].id === "m77").length, LEDGER.guns);
  assert.ok(!loot.loose.includes(a) && loot.loose.includes(b), "the first gun went, the medkit did not");
  loot.clear();
  assert.deepEqual([loot.loose.length, live.models], [0, 0]);
});

test("a drawer taken empty offers nothing more; with something left it can be gone back to", () => {
  const { loot } = field();
  loot.place([{ id: "desk", pos: P(1), mark: P(1), out: [0, 1], tier: "office", label: "抽屉" }]);
  const [desk] = loot.stashes;
  assert.deepEqual([desk.seedKey, loot.targets([]).length], ["crate:0", 1]);
  desk.loot = [{ id: "medkit", qty: 1 }];
  loot.opened(desk);
  loot.shut(desk);
  assert.equal(loot.targets([]).length, 1);
  desk.loot.length = 0;
  loot.shut(desk);
  assert.deepEqual([desk.empty, loot.targets([]).length], [true, 0]);
});

test("a box somebody else has open is not on offer, and shows what they left in it", () => {
  const { loot, run } = field(), id = coreItemId("tide"), enemy = {};
  loot.place([{ id: "desk", pos: P(1), mark: P(1), out: [0, 1], tier: "office", label: "抽屉" }]);
  loot.killed({ enemy, pos: P(9), table: "elite", seedKey: "drop:elite-1-0" });
  loot.fallen(enemy, P(9));
  run(0.1, [core(9)]);
  const [desk] = loot.stashes, [radio] = loot.radios;
  assert.equal(radio.key, "radio:elite-1-0", "the same name on every page");
  assert.equal(loot.targets([]).length, 2);
  assert.equal(loot.apply({ key: desk.key, holder: "hounds-1", items: null, place: null }), desk);
  loot.apply({ key: radio.key, holder: "hounds-2", items: null, place: null });
  assert.deepEqual([loot.targets([]).length, desk.opened], [0, true]);
  loot.apply({ key: desk.key, holder: null, items: [], place: null });
  loot.apply({ key: radio.key, holder: null, items: [], place: null });
  assert.deepEqual([desk.empty, desk.spent], [true, true]);
  assert.deepEqual(radio.loot.map((entry) => entry.id), [id], "the core is the rules' to give away");
  assert.deepEqual(loot.targets([]), [radio]);
  // one that was only reached for is shut again, and still full
  const { loot: other } = field();
  other.place([{ id: "desk", pos: P(1), mark: P(1), out: [0, 1], tier: "office", label: "抽屉" }]);
  other.apply({ key: "stash:desk", holder: "hounds-1", items: null, place: null });
  other.apply({ key: "stash:desk", holder: null, items: null, place: null });
  assert.deepEqual([other.stashes[0].opened, other.targets([]).length], [false, 1]);
});
