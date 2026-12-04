import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "../src/vendor/three-r180.js";
import { chooseSpawnPoint, isSafeGroundPoint, placeSquad, selectDistributedSpawns, selectReinforcements } from "../src/raid/spawning.js";
import { nearestExtraction, updateExtraction } from "../src/raid/extraction.js";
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

test("patrol selection rotates through spatial sectors instead of dense anchor clusters", () => {
  const candidates = [0, 5, 10, 15, 20, 25, 50, 96, 142, 188, 232].map((x, index) =>
    point(`sector-${index}`, x));
  let state = 17;
  const rng = () => ((state = (state * 16807) % 2147483647) - 1) / 2147483646;
  const selected = selectDistributedSpawns(candidates, rng, 5, { sectorSize: 44, minSpacing: 12 });
  assert.equal(selected.length, 5);
  assert.equal(new Set(selected.map((entry) => Math.floor(entry.pos.x / 44))).size, 5);
  assert.ok(selected.every((entry) => entry.pos.x >= 50 || selected.filter((other) => other.pos.x < 44).length === 1));
});

test("a three-person squad stays together, clear of the player and on valid ground", () => {
  const candidates = [point("near", 2), point("squad", 48), point("backup", 75)];
  const positions = placeSquad(candidates, new Vector3(0, 0.4, 0), () => 0.25, physics, { size: 3, minPlayerDistance: 32 });
  assert.equal(positions.length, 3);
  for (const pos of positions) {
    assert.ok(pos.distanceTo(new Vector3(0, 0.4, 0)) >= 32);
    assert.ok(isSafeGroundPoint(physics, pos));
  }
  for (let i = 0; i < positions.length; i++) for (let j = i + 1; j < positions.length; j++)
    assert.ok(positions[i].distanceTo(positions[j]) >= 1.7);
});

test("reinforcements prefer hidden, reachable, unoccupied nearby ground", () => {
  const playerPos = new Vector3(0, 0.4, 0);
  const reinforcedPhysics = {
    ...physics,
    nav: { ...physics.nav, canReach: () => true },
    lineOfSight: (pos) => pos.x === 60,
  };
  const candidates = [20, 35, 45, 60, 75, 90, -40].map((x) => point(`r${x}`, x));
  const active = [{ alive: true, pos: point("occupied", 45).pos }];
  const hidden = selectReinforcements(candidates, playerPos, reinforcedPhysics, () => 0.5, 2, active);
  assert.deepEqual(hidden.map((entry) => entry.pos.x).sort((a, b) => a - b), [35, 75]);
  const filled = selectReinforcements(candidates, playerPos, reinforcedPhysics, () => 0.5, 3, active);
  assert.equal(filled.length, 3);
  assert.ok(filled.some((entry) => entry.pos.x === 60), "visible points can fill a shortfall");
  assert.ok(filled.every((entry) => ![20, 45, 90, -40].includes(entry.pos.x)));
});

test("four-person Boss guard formations keep four valid separated positions", () => {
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

test("multiple extraction points work independently and leaving the owned point interrupts", () => {
  const points = [point("A", 0), point("B", 40)];
  assert.equal(nearestExtraction(points, new Vector3(39, 0.4, 0)).id, "B");
  let state = updateExtraction({ points, position: new Vector3(39, 0.4, 0), interact: true, dt: 0 });
  assert.equal(state.activePoint.id, "B");
  assert.match(state.prompt, /B/);
  state = updateExtraction({ points, position: new Vector3(39, 0.4, 0), activePoint: state.activePoint, elapsed: state.elapsed, dt: 4 });
  assert.equal(state.progress, 0.5);
  state = updateExtraction({ points, position: new Vector3(0, 0.4, 0), activePoint: state.activePoint, elapsed: state.elapsed, dt: 1 });
  assert.equal(state.cancelled, true);
  assert.equal(state.activePoint, null);
  state = updateExtraction({ points, position: new Vector3(0, 0.4, 0), activePoint: null, elapsed: -1, interact: true, dt: 0 });
  assert.equal(state.activePoint.id, "A");
  state = updateExtraction({ points, position: new Vector3(0, 0.4, 0), activePoint: state.activePoint, elapsed: state.elapsed, dt: 8 });
  assert.equal(state.completed, true);
});

test("extraction stays locked for two minutes and never accumulates hidden progress", () => {
  const points = [point("A", 0)];
  const position = new Vector3(0, 0.4, 0);
  let state = updateExtraction({
    points, position, interact: true, dt: 0,
    enabled: false, unlockIn: 120,
  });
  assert.equal(state.activePoint, null);
  assert.equal(state.elapsed, -1);
  assert.equal(state.progress, null);
  assert.equal(state.completed, false);
  assert.match(state.prompt, /02:00/);
  state = updateExtraction({
    points, position, interact: true, dt: 119,
    enabled: false, unlockIn: 1,
  });
  assert.equal(state.elapsed, -1);
  assert.equal(state.completed, false);
  state = updateExtraction({
    points, position, interact: true, dt: 0,
    enabled: true, unlockIn: 0,
  });
  assert.equal(state.elapsed, 0);
  state = updateExtraction({
    points, position, activePoint: state.activePoint, elapsed: state.elapsed,
    dt: 8, enabled: true,
  });
  assert.equal(state.completed, true);
});
