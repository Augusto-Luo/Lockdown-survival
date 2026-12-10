// Grenade flight and flash maths, without a scene.
import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "../src/vendor/three-r180.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { ITEMS, LOOT } from "../src/raid/items.js";
import { KITS } from "../src/raid/kits.js";
import { flashSeconds, launchVelocity, stepThrowable } from "../src/weapons/throwables.js";

const tune = BOUNTY.throwables;
// a floor at y = 0 and a wall at x = 6
function room(origin, direction, max) {
  let best = null;
  if (direction.y < 0) {
    const dist = -origin.y / direction.y;
    if (dist >= 0 && dist <= max) best = { dist, normal: new Vector3(0, 1, 0) };
  }
  if (direction.x > 0) {
    const dist = (6 - origin.x) / direction.x;
    if (dist >= 0 && dist <= max && (!best || dist < best.dist)) best = { dist, normal: new Vector3(-1, 0, 0) };
  }
  return best;
}
function fly(body, seconds = 4) {
  const events = [];
  for (let t = 0; t < seconds; t += 1 / 60) {
    const event = stepThrowable(body, 1 / 60, room, tune);
    if (event) events.push(event);
  }
  return events;
}
const grenade = (from, velocity) => ({ pos: from.clone(), vel: velocity, bounces: 0, resting: false });

test("a thrown grenade arcs, bounces once and then stays where it stops", () => {
  const from = new Vector3(0, 1.6, 0);
  const body = grenade(from, launchVelocity({ from, dir: new Vector3(0, 0, 1) }, tune));
  assert.ok(body.vel.y > 0, "the throw is lobbed upward");
  const events = fly(body);
  assert.deepEqual(events, ["bounce", "rest"]);
  assert.equal(body.resting, true);
  assert.ok(body.pos.y >= 0 && body.pos.y < 0.2, `rests on the floor, at ${body.pos.y}`);
  assert.ok(body.pos.z > 8, `carries a useful distance: ${body.pos.z.toFixed(1)} m`);
  const settled = body.pos.clone();
  fly(body, 1);
  assert.ok(body.pos.equals(settled), "a resting grenade does not move again");
});

test("a grenade comes back off a wall instead of passing through it", () => {
  const from = new Vector3(0, 1.6, 0);
  const body = grenade(from, launchVelocity({ from, dir: new Vector3(1, 0, 0) }, tune));
  fly(body);
  assert.ok(body.pos.x < 6, `stays on the thrower's side of the wall: x ${body.pos.x.toFixed(2)}`);
});

test("a throw at a target lands near it", () => {
  const from = new Vector3(0, 1.5, 0);
  for (const reach of [8, 12, 18]) {
    const body = grenade(from, launchVelocity({ from, target: new Vector3(0, 0, reach) }, tune));
    for (let t = 0; t < 4 && !body.bounces; t += 1 / 60) stepThrowable(body, 1 / 60, room, tune);
    assert.ok(Math.abs(body.pos.z - reach) < reach * 0.35 + 1, `first lands at ${body.pos.z.toFixed(1)} for a target at ${reach}`);
  }
});

test("a flash blinds by distance, less facing away, and not at all without sight or out of range", () => {
  const { flashbang } = tune;
  assert.equal(flashSeconds({ distance: 0, facing: 1 }), flashbang.blindMax);
  assert.ok(Math.abs(flashSeconds({ distance: flashbang.radius, facing: 1 }) - flashbang.blindMin) < 1e-9);
  const near = flashSeconds({ distance: 3, facing: 1 }), far = flashSeconds({ distance: 11, facing: 1 });
  assert.ok(near > far && far > 0);
  assert.equal(flashSeconds({ distance: 3, facing: -0.8 }), near * flashbang.facingAway);
  assert.equal(flashSeconds({ distance: 3, facing: 1, sight: false }), 0);
  assert.equal(flashSeconds({ distance: flashbang.radius + 0.5, facing: 1 }), 0);
});

test("grenades are items: in the kits the plan names, in the better loot tables, and never in outskirts crates", () => {
  for (const id of ["flashbang", "frag"]) assert.equal(ITEMS[id].kind, "throwable");
  const carried = (kit, id) => KITS.find((entry) => entry.id === kit).supplies.find((entry) => entry.id === id)?.qty || 0;
  assert.equal(carried("breacher", "flashbang"), 2);
  assert.equal(carried("assault", "frag"), 1);
  assert.equal(carried("recon", "flashbang"), 1);
  assert.equal(carried("assault", "flashbang") + carried("recon", "frag") + carried("breacher", "frag"), 0);
  for (const table of ["contested", "strategic", "elite"]) {
    assert.ok(LOOT[table].some(([id]) => id === "flashbang") && LOOT[table].some(([id]) => id === "frag"), table);
    assert.equal(LOOT[table].reduce((sum, [, weight]) => sum + weight, 0), 100, `${table} odds sum to 100`);
  }
  for (const table of ["supply", "scav", "medical"]) assert.ok(!LOOT[table].some(([id]) => ITEMS[id].kind === "throwable"), `${table} stays grenade-free`);
});
