import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "../src/vendor/three-r180.js";
import { createCampusPhysics } from "../src/world/campus-physics.js";
import { decodeBallistic } from "../src/world/ballistic-data.js";

const asset = (name) => JSON.parse(readFileSync(new URL(`../public/campus/${name}`, import.meta.url), "utf8"));

const map = asset("map.json");
const ballistic = await decodeBallistic(readFileSync(new URL("../public/campus/ballistic.bin", import.meta.url)));

test("original visible geometry covers the whole campus, not just the scrapyard", () => {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ballistic.triangles.length; i++) {
    const axis = i % 3;
    min[axis] = Math.min(min[axis], ballistic.triangles[i]);
    max[axis] = Math.max(max[axis], ballistic.triangles[i]);
  }
  for (const [index, axis] of [[0, "X"], [2, "Z"]]) {
    assert.ok(min[index] <= map.bounds[`min${axis}`], `${axis} minimum is outside the playable map`);
    assert.ok(max[index] >= map.bounds[`max${axis}`], `${axis} maximum is outside the playable map`);
  }
});

test("the real north report hall blocks enemy sight and bullets without a proxy box", () => {
  // B06 (N1-03); B05 / B05b, the earlier fixture, gave way to the research station (tools/map/heroes.py)
  const physics = createCampusPhysics({}, map, ballistic);
  const origin = new Vector3(-11, 1.8, -120);
  const hit = physics.raycast(origin, new Vector3(0, 0, -1), 50);
  assert.ok(hit, "the original wall must be present in the ballistic asset");
  assert.ok(Math.abs(hit.point.z - (-134.107049)) < 0.0001);
  assert.equal(hit.box, null, "this is the authored wall, not a movement proxy");
  assert.equal(physics.lineOfSight(origin, new Vector3(-11, 1.8, -145)), false);
});
