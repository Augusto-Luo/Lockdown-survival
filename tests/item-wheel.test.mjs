import test from "node:test";
import assert from "node:assert/strict";
import { WHEEL_ITEMS, WHEEL_TUNE, createItemWheel, wheelSector } from "../src/raid/item-wheel.js";

const counts = { bandage: 2, medkit: 1, armor_kit: 1 };
const px = (pixels) => pixels / WHEEL_TUNE.scale; // look units for a mouse travel in pixels

test("a pointer offset picks the sector it points at, clockwise from straight up", () => {
  assert.equal(wheelSector(0, 0, 4), -1, "the centre picks nothing");
  assert.equal(wheelSector(0, -WHEEL_TUNE.dead + 1, 4), -1, "inside the dead zone");
  assert.equal(wheelSector(0, -80, 4), 0);
  assert.equal(wheelSector(80, 0, 4), 1);
  assert.equal(wheelSector(0, 80, 4), 2);
  assert.equal(wheelSector(-80, 0, 4), 3);
  assert.equal(wheelSector(60, -70, 4), 0, "nearer up than right");
  assert.equal(wheelSector(70, -60, 4), 1);
  assert.deepEqual(WHEEL_ITEMS, ["bandage", "medkit", "armor_kit"]);
});

test("a tap uses the chosen supply on release and never opens the wheel", () => {
  const wheel = createItemWheel();
  assert.deepEqual(wheel.update(0.016, { down: true, counts }), {});
  assert.deepEqual(wheel.update(0.05, { down: true, counts }), {});
  assert.equal(wheel.open, false);
  assert.deepEqual(wheel.update(0.016, { down: false, counts }), { use: "bandage" });
  assert.deepEqual(wheel.update(0.016, { down: false, counts }), {}, "once");
});

test("holding opens the wheel; pointing and letting go chooses without using; the next tap uses the choice", () => {
  const wheel = createItemWheel();
  wheel.update(0.1, { down: true, counts });
  assert.equal(wheel.open, false);
  assert.deepEqual(wheel.update(0.15, { down: true, counts }), { opened: true });
  assert.equal(wheel.hover, null);
  // the mouse swings right: the medkit
  wheel.update(0.016, { down: true, dx: px(60), counts });
  assert.equal(wheel.hover, "medkit");
  // and on down past the reach: the pointer stays on the rim, now over the armour kit
  wheel.update(0.016, { down: true, dx: px(-350), dy: px(500), counts });
  assert.equal(wheel.hover, "armor_kit");
  const { x, y } = wheel.pointer;
  assert.ok(Math.hypot(x, y) <= WHEEL_TUNE.reach + 1e-6);
  assert.deepEqual(wheel.update(0.016, { down: false, counts }), { closed: true, picked: "armor_kit" });
  assert.equal(wheel.open, false);
  assert.equal(wheel.selected, "armor_kit");
  wheel.update(0.016, { down: true, counts });
  assert.deepEqual(wheel.update(0.016, { down: false, counts }), { use: "armor_kit" });
});

test("letting go in the middle keeps the old choice; a supply you do not carry cannot be chosen", () => {
  const wheel = createItemWheel();
  wheel.update(0.3, { down: true, counts });
  assert.deepEqual(wheel.update(0.016, { down: false, counts }), { closed: true });
  assert.equal(wheel.selected, "bandage");
  wheel.update(0.3, { down: true, counts });
  wheel.update(0.016, { down: true, dx: px(-90), counts: { bandage: 1 } });
  assert.equal(wheel.hover, "armor_kit");
  assert.deepEqual(wheel.update(0.016, { down: false, counts: { bandage: 1 } }), { closed: true, missing: "armor_kit" });
  assert.equal(wheel.selected, "bandage");
});

test("until the player chooses, the chosen supply follows what the pack holds; a choice sticks", () => {
  const wheel = createItemWheel();
  wheel.update(0.016, { counts: { medkit: 1 } });
  assert.equal(wheel.selected, "medkit", "no bandage carried: the first supply there is");
  wheel.update(0.016, { counts: {} });
  assert.equal(wheel.selected, "medkit", "nothing carried: unchanged");
  wheel.update(0.3, { down: true, counts });
  wheel.update(0.016, { down: true, dx: px(-80), dy: px(50), counts });
  wheel.update(0.016, { down: false, counts });
  assert.equal(wheel.selected, "armor_kit");
  wheel.update(0.016, { counts: { bandage: 3 } });
  assert.equal(wheel.selected, "armor_kit", "used up, it stays chosen");
});

test("the key means nothing while a panel is open or the player is down, and a held key does not fire on return", () => {
  const wheel = createItemWheel();
  wheel.update(0.3, { down: true, counts });
  assert.equal(wheel.open, true);
  assert.deepEqual(wheel.update(0.016, { down: true, counts, allow: false }), { closed: true });
  assert.equal(wheel.open, false);
  // still held when the panel closes: nothing happens until it is pressed afresh
  assert.deepEqual(wheel.update(0.5, { down: true, counts }), {});
  assert.deepEqual(wheel.update(0.016, { down: false, counts }), {});
  wheel.update(0.016, { down: true, counts });
  assert.deepEqual(wheel.update(0.016, { down: false, counts }), { use: "bandage" });
});
