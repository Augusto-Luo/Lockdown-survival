import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Group } from "../src/vendor/three-r180.js";
import { addCampusOriginalSolids, createCampusFloorQuery, createCampusGroundField, createCampusRaidPoints } from "../src/world/campus-level.js";
import { createCampusPhysics, insidePolygon } from "../src/world/campus-physics.js";
import { isSafeGroundPoint, placeSquad } from "../src/raid/spawning.js";
import { mountContainer } from "../src/raid/container-models.js";
import { REGIONS } from "../src/world/regions.js";
import { zoneAt } from "../src/world/region-query.js";
import { zoneRisk } from "../src/raid/risk.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { chooseMatchSites, clearDisc } from "../src/match/sites.js";
import { createRandom } from "../src/core/random.js";
import { LOOT } from "../src/raid/items.js";

const asset = (name) => JSON.parse(readFileSync(new URL(`../public/campus/${name}`, import.meta.url), "utf8"));
const map = asset("map.json");
addCampusOriginalSolids(map);
const query = createCampusFloorQuery(map, map.bounds);
const { playerStarts, gates, hall, lootPoints } = createCampusRaidPoints(query);
const field = createCampusGroundField(query, map.bounds);

test("official campus arena has clear insertion, bunker door, hall and loot positions", () => {
  assert.equal(map.shelters.length, map.build.shelters);
  assert.ok(playerStarts.length >= 12);
  assert.ok(lootPoints.length >= 30 && lootPoints.length <= 40);
  // four bunker doors on the surface, each with the frame its gate closes
  assert.equal(gates.length, 4);
  for (const gate of gates) {
    assert.ok(gate.pos.y > 0 && gate.door.maxY - gate.door.minY > 2, gate.id);
    const mid = { x: (gate.door.a[0] + gate.door.b[0]) / 2, z: (gate.door.a[1] + gate.door.b[1]) / 2 };
    assert.ok(Math.hypot(gate.pos.x - mid.x, gate.pos.z - mid.z) < BOUNTY.gate.range, `${gate.id}: the terminal is within reach of the door`);
  }
  // the hall floor, where the lair and the ways out are dealt
  assert.ok(hall.length >= 150, `hall points ${hall.length}`);
  assert.ok(hall.every((point) => point.pos.y < -12 && zoneAt(point.pos.x, point.pos.z, point.pos.y)?.code === BOUNTY.lairZone));
  for (const point of [...playerStarts, ...gates, ...hall, ...lootPoints]) {
    assert.ok(query.isClear(point.pos.x, point.pos.y, point.pos.z, 0.4, 1.8), point.label || point.id);
  }
  assert.ok(lootPoints.some((point) => point.pos.y > 9));
  assert.ok(field.length >= 150);
});

test("each region has an insertion and appropriately stocked searchable fixtures", () => {
  const regions = [...REGIONS.zones, REGIONS.underground].map((region) => region.code);
  const regionOf = ({ pos }) => zoneAt(pos.x, pos.z, pos.y)?.code;
  const fixtures = [
    ...lootPoints,
    // The two authored cases mounted directly by createCampusLevel.
    ...[[-89, -14], [-56, 15]].map(([x, z]) => ({ pos: query.findSupport(x, z, 1, 0.38, 3) })),
  ];
  // every surface region has an insertion; nobody starts in the hall
  assert.deepEqual(new Set(playerStarts.map(regionOf)), new Set(REGIONS.zones.map((region) => region.code)));
  assert.deepEqual(new Set(lootPoints.map(regionOf)), new Set(regions));
  assert.deepEqual(new Set(Object.keys(BOUNTY.zoneTiers)), new Set(regions));
  const areaByTier = [0, 0, 0], cratesByTier = [0, 0, 0];
  for (const region of [...REGIONS.zones, REGIONS.underground]) {
    const ring = region.poly || region.corners;
    const twiceArea = ring.reduce((sum, [x, z], i) => {
      const [nextX, nextZ] = ring[(i + 1) % ring.length];
      return sum + x * nextZ - z * nextX;
    }, 0);
    areaByTier[BOUNTY.zoneTiers[region.code]] += Math.abs(twiceArea) / 2;
  }
  for (const crate of lootPoints) cratesByTier[zoneRisk(crate.pos)]++;
  const density = cratesByTier.map((n, tier) => n / areaByTier[tier]);
  assert.ok(density[0] < density[1] && density[1] < density[2]);
  for (const code of regions) {
    const crates = lootPoints.filter((crate) => regionOf(crate) === code);
    const tier = BOUNTY.zoneTiers[code];
    const [min, max] = [[1, 2], [3, 3], [4, 6]][tier];
    assert.ok(crates.length >= min && crates.length <= max, code);
    for (const crate of crates) assert.equal(zoneRisk(crate.pos), tier);
  }
  for (const { pos, label } of [...fixtures, ...playerStarts, ...gates]) {
    assert.ok(insidePolygon(map.boundary, pos.x, pos.z), label);
    for (const [x0, x1, z0, z1] of [[-26, 3, -163, -130], [-78, -52, 33, 64]]) {
      assert.ok(pos.x < x0 - 1 || pos.x > x1 + 1 || pos.z < z0 - 1 || pos.z > z1 + 1, label);
    }
  }
  for (const start of playerStarts) {
    const nearest = Math.min(...fixtures.map((crate) => start.pos.distanceTo(crate.pos)));
    assert.ok(nearest >= 8 && nearest <= 30, start.label + " " + nearest);
  }
  for (const [i, crate] of fixtures.entries()) {
    assert.ok(fixtures.slice(i + 1).every((other) => other.pos.distanceTo(crate.pos) >= 6));
  }
  // The stadium extends a little below S1: a lookup that drops Y mislabels this crate.
  assert.equal(zoneRisk({ x: -35.25, z: 11.75, y: 0 }), BOUNTY.zoneTiers.S1);
  assert.equal(zoneRisk({ x: -35.25, z: 11.75, y: -13 }), BOUNTY.zoneTiers.UG);
  assert.equal(zoneRisk({ x: 500, z: 500, y: 0 }), 0);
});

test("every original raid point is safe and reachable from every spawn", (t) => {
  const physics = createCampusPhysics({}, map, asset("ballistic.json"));
  physics.nav.build();
  for (const point of [...playerStarts, ...gates, ...hall, ...lootPoints]) {
    assert.ok(isSafeGroundPoint(physics, point.pos), point.label || point.id);
    for (const start of playerStarts) {
      assert.ok(physics.nav.canReach(point.pos, start.pos), `${point.label || point.id} -> ${start.label}`);
    }
  }
  const usableField = field.filter((point) => isSafeGroundPoint(physics, point.pos));
  assert.ok(usableField.length >= 120);
  // Any match the picker can deal: every stronghold, bunker door, the lair and each team's way out
  // reachable from every insertion, room for the squads, and enough surface for the patrols.
  const reachable = usableField.filter(({ pos }) => physics.nav.canReach(pos, playerStarts[0].pos));
  const fits = (pos) => clearDisc((point) => isSafeGroundPoint(physics, point), pos);
  for (let seed = 1; seed <= 24; seed++) {
    const sites = chooseMatchSites({
      starts: playerStarts, candidates: reachable, hall, gates, rng: createRandom(seed),
      zoneOf: (pos) => zoneAt(pos.x, pos.z, pos.y)?.code, lairFits: fits,
    });
    assert.deepEqual(sites.elites.map((site) => site.zone), BOUNTY.elites.zones);
    assert.equal(sites.elites.filter((site) => site.key).length, BOUNTY.elites.keys);
    assert.equal(sites.lair.zone, BOUNTY.lairZone);
    const goals = [...sites.elites, ...sites.gates, sites.lair, ...sites.extractions];
    for (const team of sites.teams) {
      assert.ok(team.start.pos.y > -1, `seed ${seed}: ${team.id} starts on the surface`);
      for (const goal of goals) assert.ok(physics.nav.canReach(team.start.pos, goal.pos), `seed ${seed}: ${team.start.label} -> ${goal.id || goal.zone}`);
    }
    for (const exit of sites.extractions) {
      assert.ok(Math.hypot(exit.pos.x - sites.lair.pos.x, exit.pos.z - sites.lair.pos.z) >= BOUNTY.extraction.clearOfLair * 0.5, `seed ${seed}: ${exit.id} clear of the lair`);
      assert.ok(exit.pos.y < -12, `seed ${seed}: ${exit.id} is in the hall`);
    }
    // whatever way the formation is turned
    for (let turn = 0; turn < 6; turn++) {
      const rng = createRandom(seed * 31 + turn), from = sites.teams[0].start.pos;
      const boss = placeSquad([sites.lair], from, rng, physics, { size: BOUNTY.garrison.bossSquad.length, minPlayerDistance: 20 });
      assert.equal(boss.length, BOUNTY.garrison.bossSquad.length, `seed ${seed}: room for the Boss squad in the hall`);
      for (const site of sites.elites) {
        const squad = placeSquad([site], from, rng, physics, { size: BOUNTY.garrison.eliteSquad.length, minPlayerDistance: 15 });
        assert.equal(squad.length, BOUNTY.garrison.eliteSquad.length, `seed ${seed}: room for the elite squad at ${site.zone}`);
      }
    }
    const patrolGround = reachable.filter(({ pos }) => pos.y > -2 &&
      sites.elites.every((site) => pos.distanceTo(site.pos) >= 25) && sites.teams.every((team) => pos.distanceTo(team.start.pos) >= BOUNTY.garrison.patrolClearOfStart));
    assert.ok(patrolGround.length >= BOUNTY.garrison.patrols * 3, `seed ${seed}: patrol ground`);
  }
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
