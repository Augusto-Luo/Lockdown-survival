import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Group } from "../src/vendor/three-r180.js";
import { addCampusOriginalSolids, createCampusFloorQuery, createCampusGroundField, createCampusRaidPoints } from "../src/world/campus-level.js";
import { createCampusPhysics } from "../src/world/campus-physics.js";
import { isSafeGroundPoint } from "../src/raid/spawning.js";
import { mountContainer } from "../src/raid/container-models.js";
import { LOOT } from "../src/raid/items.js";

const asset = (name) => JSON.parse(readFileSync(new URL(`../public/campus/${name}`, import.meta.url), "utf8"));
const map = asset("map.json");
addCampusOriginalSolids(map);
const query = createCampusFloorQuery(map, map.bounds);
const { playerStarts, extractions, lootPoints } = createCampusRaidPoints(query);
const field = createCampusGroundField(query, map.bounds);

test("official campus raid has separated spawn, extraction and loot positions", () => {
  assert.equal(map.shelters.length, 52);
  assert.equal(playerStarts.length, 4);
  assert.equal(extractions.length, 4);
  assert.equal(lootPoints.length, 9);
  for (const point of [...playerStarts, ...extractions, ...lootPoints]) {
    assert.ok(query.isClear(point.pos.x, point.pos.y, point.pos.z, 0.4, 1.8), point.label);
  }
  for (let i = 0; i < extractions.length; i++) for (let j = i + 1; j < extractions.length; j++) {
    assert.ok(extractions[i].pos.distanceTo(extractions[j].pos) > 70);
  }
  assert.ok(extractions.some((point) => point.pos.z < -140));
  assert.ok(extractions.some((point) => point.pos.x > 110));
  assert.ok(lootPoints.some((point) => point.pos.y > 9));
  assert.ok(field.length >= 150);
});

test("every original raid point is safe and reachable from every spawn", (t) => {
  const physics = createCampusPhysics({}, map, asset("ballistic.json"));
  physics.nav.build();
  for (const point of [...playerStarts, ...extractions, ...lootPoints]) {
    assert.ok(isSafeGroundPoint(physics, point.pos), point.label);
    for (const start of playerStarts) {
      assert.ok(physics.nav.canReach(point.pos, start.pos), `${point.label} -> ${start.label}`);
    }
  }
  const usableField = field.filter((point) => isSafeGroundPoint(physics, point.pos));
  assert.ok(usableField.length >= 120);
  t.diagnostic(`${usableField.length} original-map ground spawns; ${physics.nav.stats().nodes} navigation nodes`);
});

test("original-map loot fixtures mount real searchable models", () => {
  const root = new Group();
  for (const point of lootPoints) {
    assert.ok(LOOT[point.tier], point.tier);
    const container = mountContainer(point, root);
    assert.equal(container.group.position.distanceTo(point.pos), 0);
    const lid = container.group.userData.lid;
    const axis = container.group.userData.openAxis || "x";
    const closedAngle = lid.rotation[axis];
    container.setOpened(true);
    assert.notEqual(lid.rotation[axis], closedAngle);
    container.dispose();
  }
  assert.equal(root.children.length, 0);
});
