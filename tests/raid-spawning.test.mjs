import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "../src/vendor/three-r180.js";
import { chooseSpawnPoint, isSafeGroundPoint, placeSquad } from "../src/raid/spawning.js";
import { createRandom } from "../src/core/random.js";
import { resolveRunSeed } from "../src/core/run-seed.js";

const physics = {
  canStand: (pos) => pos.x >= 0,
  groundHeight: () => 0.4,
  nav: { isWalkable: (x, z, y) => x >= 0 && y === 0.4, nearestPoint: (pos) => pos.clone() },
};
const point = (id, x, z = 0) => ({ id, label: id, short: id, pos: new Vector3(x, 0.4, z) });

test("raid spawn is seeded and never uses an obstructed or unsupported point", () => {
  const points = [point("blocked", -4), point("A", 5), point("B", 15), point("C", 25)];
  assert.equal(isSafeGroundPoint(physics, points[0].pos), false);
  const first = chooseSpawnPoint(points, () => 0.5, physics);
  const second = chooseSpawnPoint(points, () => 0.99, physics);
  assert.equal(first.id, "B");
  assert.equal(second.id, "C");
  assert.notEqual(first.pos, points[1].pos, "spawn state owns its position copy");
});

test("explicit run seeds remain reproducible while omitted seeds use fresh entropy", () => {
  assert.equal(resolveRunSeed({ seed: "4207" }), 4207);
  assert.equal(resolveRunSeed({ seed: "0" }), 0);
  const entropy = { getRandomValues: (values) => { values[0] = 2183456789; return values; } };
  assert.equal(resolveRunSeed({}, entropy), 2183456789);
  assert.equal(resolveRunSeed({ seed: "invalid" }, entropy), 2183456789);
  assert.equal(resolveRunSeed({}, null, () => 123456789), 123456789);
});

test("fresh run seeds select different spawn points across raids", () => {
  const points = [point("A", -80, -20), point("B", -90, -50), point("C", 12, 68), point("D", -22, -60)];
  let nextSeed = 1024;
  const entropy = { getRandomValues: (values) => { values[0] = nextSeed; nextSeed += 7919; return values; } };
  const raidSeeds = Array.from({ length: 24 }, () => resolveRunSeed({}, entropy));
  const selected = raidSeeds.map((seed) => chooseSpawnPoint(points, createRandom(seed), null).id);
  assert.equal(new Set(selected).size, points.length);
});

test("a four-person Boss squad keeps four valid separated positions clear of a point", () => {
  const candidates = [point("near", 2), point("squad", 48), point("backup", 75)];
  const positions = placeSquad(candidates, new Vector3(0, 0.4, 0), () => 0.25, physics, { size: 4, minPlayerDistance: 32 });
  assert.equal(positions.length, 4);
  for (const pos of positions) {
    assert.ok(pos.distanceTo(new Vector3(0, 0.4, 0)) >= 32);
    assert.ok(isSafeGroundPoint(physics, pos));
  }
  for (let i = 0; i < positions.length; i++) for (let j = i + 1; j < positions.length; j++)
    assert.ok(positions[i].distanceTo(positions[j]) >= 1.7);
});

test("a Boss lair on a narrow stair gathers the squad on connected landings", () => {
  const nodes = [0, 2, 4, 6, 8].map(x => ({ x, y: x / 4, z: 0 }));
  const physics = {
    groundHeight: x => x / 4, canStand: p => p.z === 0,
    nav: { nodes, isWalkable: () => true, canReach: (_from, to) => to.x !== 2 },
  };
  const anchor = new Vector3();
  const positions = placeSquad([anchor], anchor, () => 0, physics, { size: 4, minPlayerDistance: 0, gatherAt: anchor });
  assert.deepEqual(positions.map(p => p.x), [0, 4, 6, 8]);
  assert.ok(positions.every(p => isSafeGroundPoint(physics, p)));
});
