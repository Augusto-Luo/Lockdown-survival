// Which thing F is for: close enough, on the right side of it, in plain sight and looked at.
import test from "node:test";
import assert from "node:assert/strict";
import { REACH, createSight, pickTarget, reachOf } from "../src/raid/reach.js";
import { RING_SIZE, ringLevel, ringPixels } from "../src/ui/interact-rings.js";

const at = (key, x, y, z, extra = {}) => ({ key, mark: { x, y, z }, out: null, ...extra });
const me = { pos: { x: 0, y: 0, z: 0 }, eye: { x: 0, y: 1.65, z: 0 } };
const look = (x, y, z) => { const n = Math.hypot(x, y, z); return { x: x / n, y: y / n, z: z / n }; };

test("of two things in reach F is for the one being looked at, not the one that is nearer", () => {
  const left = at("left", -1, 1, -1), right = at("right", 1.3, 1, -1.3);
  assert.equal(pickTarget([left, right], { ...me, dir: look(1, -0.4, -1) }).key, "right");
  assert.equal(pickTarget([left, right], { ...me, dir: look(-1, -0.4, -1) }).key, "left");
  assert.equal(pickTarget([left, right], { ...me, dir: look(1, -0.4, -1), visible: (target) => target === left }).key, "left", "a wall in between");
});

test("a drawer is worked from its front, on this floor, at arm's length", () => {
  const drawer = at("drawer", 0, 0.9, -1.5, { out: [0, 1] });
  assert.ok(reachOf(drawer, me.pos) <= REACH.range);
  assert.equal(reachOf({ ...drawer, out: [0, -1] }, me.pos), Infinity, "from behind");
  assert.equal(reachOf(drawer, { x: 0, y: 3.4, z: 0 }), Infinity, "from the floor above");
  assert.equal(reachOf(drawer, { x: 0, y: -3.4, z: 0 }), Infinity, "from the floor below");
  assert.equal(pickTarget([drawer], { pos: { x: 0, y: 0, z: 2 }, eye: me.eye, dir: look(0, 0, -1) }), null);
  assert.equal(pickTarget([{ ...drawer, reach: 4 }], { pos: { x: 0, y: 0, z: 2 }, eye: me.eye, dir: look(0, 0, -1) }).key, "drawer");
});

test("sight is looked up now and then, not every frame", () => {
  let rays = 0, now = 0;
  const sight = createSight(() => (rays++, true), () => now), target = at("a", 0, 1, -2);
  for (let i = 0; i < 9; i++, now += 1 / 60) assert.equal(sight.visible(target, me.eye), true);
  assert.equal(rays, 1);
  now += REACH.recheck;
  sight.visible(target, me.eye);
  assert.equal(rays, 2);
});

test("a ring comes up on the way in, is whole on the one F means and never too small to see", () => {
  assert.equal(ringLevel(REACH.shown + 1), 0);
  assert.ok(ringLevel(REACH.shown - 1) > 0 && ringLevel(REACH.shown - 1) < ringLevel(REACH.full));
  assert.equal(ringLevel(2, true), 1);
  // as big as a tennis ball lying there: half as wide twice as far off, wider through a scope
  const lens = 1 / Math.tan((35 * Math.PI) / 180);
  assert.equal(RING_SIZE, 0.067);
  assert.ok(Math.abs(ringPixels(2, 1080, lens) - (0.067 * 540 * lens) / 2) < 1e-9);
  assert.ok(Math.abs(ringPixels(2, 1080, lens) - 2 * ringPixels(4, 1080, lens)) < 1e-9);
  assert.ok(ringPixels(4, 1080, lens * 3) > ringPixels(4, 1080, lens));
  assert.ok(ringPixels(0.2, 1080, lens) <= 48 && ringPixels(50, 1080, lens) >= 8, "never a wall of light, never a speck");
});
