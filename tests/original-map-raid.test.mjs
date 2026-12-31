import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Group } from "../src/vendor/three-r180.js";
import { addCampusOriginalSolids, createCampusFloorQuery, createCampusGroundField, createCampusRaidPoints } from "../src/world/campus-level.js";
import { createCampusPhysics, insidePolygon } from "../src/world/campus-physics.js";
import { decodeBallistic } from "../src/world/ballistic-data.js";
import { formationFits, isSafeGroundPoint, placeSquad, spreadSquad } from "../src/raid/spawning.js";
import { mountStash } from "../src/raid/stash-models.js";
import { REGIONS } from "../src/world/regions.js";
import { zoneAt } from "../src/world/region-query.js";
import { zoneRisk } from "../src/raid/risk.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { chooseMatchSites, clearDisc } from "../src/match/sites.js";
import { createRandom } from "../src/core/random.js";
import { LOOT } from "../src/raid/items.js";
import { behindGates } from "../src/match/gates.js";
import { BUNKER_ROOMS, bunkerRoomAt } from "../src/world/bunker-rooms.js";
import { ECHO_SPOTS } from "../src/world/indoor-spots.js";

const asset = (name) => JSON.parse(readFileSync(new URL(`../public/campus/${name}`, import.meta.url), "utf8"));
const map = asset("map.json");
addCampusOriginalSolids(map);
const query = createCampusFloorQuery(map, map.bounds);
const { playerStarts, gates, shafts, hall, lootPoints } = createCampusRaidPoints(query);
const field = createCampusGroundField(query, map.bounds);

test("official campus arena has clear insertion, bunker door, hall and loot positions", () => {
  assert.equal(map.shelters.length, map.build.shelters);
  assert.ok(playerStarts.length >= 12);
  assert.equal(lootPoints.length, 40);
  // four bunker gates: the east two on the -1 landing of their shafts (street door and first
  // flight open), the west two in the cliff doors at terrace level; each with the frame its leaf
  // closes and a terminal in front of it
  assert.deepEqual(gates.map((gate) => gate.id), ["UG01", "UG04", "WG02", "WG03"]);
  for (const gate of gates) {
    if (gate.side === "east") assert.ok(gate.pos.y < -3.2 && gate.pos.y > BOUNTY.gate.belowY && !gate.behind, gate.id);
    else assert.ok(gate.pos.y > -3.2 && gate.pos.y < -2 && gate.behind, `${gate.id} on the terrace, with its passage behind`);
    assert.ok(gate.door.maxY - gate.door.minY > 2, gate.id);
    assert.equal(behindGates(gates, gate.pos), false, `${gate.id}: the terminal is in front of the gates`);
    const mid = { x: (gate.door.a[0] + gate.door.b[0]) / 2, z: (gate.door.a[1] + gate.door.b[1]) / 2 };
    assert.ok(Math.hypot(gate.pos.x - mid.x, gate.pos.z - mid.z) < BOUNTY.gate.range, `${gate.id}: the terminal is within reach of the door`);
  }
  // the floor of the rooms that can hold the Boss squad, where the lair is dealt
  const lairRooms = BUNKER_ROOMS.filter((room) => room.lair).map((room) => room.code);
  for (const code of lairRooms) assert.ok(hall.filter((point) => point.room === code).length >= 40, `lair floor in ${code}`);
  assert.ok(hall.every((point) => point.pos.y < -12 && zoneAt(point.pos.x, point.pos.z, point.pos.y)?.code === BOUNTY.lairZone &&
    bunkerRoomAt(point.pos.x, point.pos.z, point.pos.y)?.code === point.room && lairRooms.includes(point.room)));
  // something to search in each of eight of the bunker's rooms
  const bunkerCrates = lootPoints.filter((point) => zoneAt(point.pos.x, point.pos.z, point.pos.y)?.code === "UG");
  assert.equal(new Set(bunkerCrates.map((point) => bunkerRoomAt(point.pos.x, point.pos.z, point.pos.y)?.code)).size, 8);
  for (const point of [...playerStarts, ...gates, ...hall, ...lootPoints]) {
    assert.ok(query.isClear(point.pos.x, point.pos.y, point.pos.z, 0.4, 1.8), point.label || point.id);
  }
  assert.ok(lootPoints.some((point) => point.pos.y > 9));
  assert.ok(field.length >= 150);
});

test("each region has an insertion and something to search", (t) => {
  const regions = [...REGIONS.zones, REGIONS.underground].map((region) => region.code);
  const regionOf = ({ pos }) => zoneAt(pos.x, pos.z, pos.y)?.code;
  // every surface region has an insertion but W2, the sunken terrace in front of the four west
  // doors (no spot on it is 30 m clear of them); nobody starts in the hall
  assert.deepEqual(new Set(playerStarts.map(regionOf)), new Set(REGIONS.zones.map((region) => region.code).filter((code) => code !== "W2")));
  // W2 has no room to go into and nothing on it that opens
  assert.deepEqual(new Set(lootPoints.map(regionOf)), new Set(regions.filter((code) => code !== "W2")));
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
  // The quiet ground stays the poorest. The other two are not ranked: what can be searched is where
  // the rooms are, and the west hall (tier 1) has the most of them.
  const density = cratesByTier.map((n, tier) => n / areaByTier[tier]);
  assert.ok(density[0] < density[1] && density[0] < density[2], density.map((n) => n.toExponential(2)).join(" "));
  const counts = Object.fromEntries(regions.map((code) => [code, lootPoints.filter((crate) => regionOf(crate) === code).length]));
  assert.ok(counts.UG >= 6 && Math.max(...Object.values(counts)) <= 15, JSON.stringify(counts));
  for (const crate of lootPoints) assert.equal(zoneRisk(crate.pos), BOUNTY.zoneTiers[regionOf(crate)], crate.id);
  t.diagnostic(`per region ${JSON.stringify(counts)}`);
  for (const { pos, label } of lootPoints) assert.ok(insidePolygon(map.boundary, pos.x, pos.z), label);
  for (const { pos, label } of [...playerStarts, ...gates]) {
    assert.ok(insidePolygon(map.boundary, pos.x, pos.z), label);
    // nobody is put down in the two lecture halls; the west one can be walked into and searched
    for (const [x0, x1, z0, z1] of [[-26, 3, -163, -130], [-78, -52, 33, 64]]) {
      assert.ok(pos.x < x0 - 1 || pos.x > x1 + 1 || pos.z < z0 - 1 || pos.z > z1 + 1, label);
    }
  }
  for (const start of playerStarts) {
    const nearest = Math.min(...lootPoints.map((crate) => start.pos.distanceTo(crate.pos)));
    assert.ok(nearest >= 6 && nearest <= 45, start.label + " " + nearest);
  }
  for (const [i, crate] of lootPoints.entries()) {
    assert.ok(lootPoints.slice(i + 1).every((other) => other.pos.distanceTo(crate.pos) >= 6));
  }
  // The stadium extends a little below S1: a lookup that drops Y mislabels this crate.
  assert.equal(zoneRisk({ x: -35.25, z: 11.75, y: 0 }), BOUNTY.zoneTiers.S1);
  assert.equal(zoneRisk({ x: -35.25, z: 11.75, y: -13 }), BOUNTY.zoneTiers.UG);
  assert.equal(zoneRisk({ x: 500, z: 500, y: 0 }), 0);
});

test("every original raid point is safe and reachable from every spawn", async (t) => {
  const ballistic = await decodeBallistic(readFileSync(new URL("../public/campus/ballistic.bin", import.meta.url)));
  const physics = createCampusPhysics({}, map, ballistic);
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
      starts: playerStarts, candidates: reachable, hall, gates, shafts, rng: createRandom(seed),
      zoneOf: (pos) => zoneAt(pos.x, pos.z, pos.y)?.code, squadFits: fits,
      lairFits: (pos) => clearDisc((point) => isSafeGroundPoint(physics, point), pos, BOUNTY.lairClear) &&
        formationFits(physics, pos, BOUNTY.garrison.bossSquad.length),
    });
    assert.equal(sites.elites.length, BOUNTY.elites.opening);
    assert.equal(new Set([...sites.elites, sites.late].map((site) => site.title)).size, BOUNTY.elites.titles.length);
    const buildings = new Set(ECHO_SPOTS.map((spot) => spot.building)).size; // and a second in the research station
    assert.ok([buildings, buildings + 1].includes(sites.echoes.length));
    assert.equal(sites.lair.zone, BOUNTY.lairZone);
    const goals = [...sites.elites, ...sites.late.spots, ...sites.strays.spots, ...sites.gates, sites.lair, ...sites.extractions, ...sites.echoes];
    for (const team of sites.teams) {
      assert.ok(team.start.pos.y > -1, `seed ${seed}: ${team.id} starts on the surface`);
      for (const goal of goals) assert.ok(physics.nav.canReach(team.start.pos, goal.pos), `seed ${seed}: ${team.start.label} -> ${goal.id || goal.zone}`);
    }
    for (const exit of sites.extractions) {
      assert.ok(exit.pos.y > -2 && zoneAt(exit.pos.x, exit.pos.z, exit.pos.y)?.code !== "UG", `seed ${seed}: ${exit.id} is on the surface`);
      assert.ok(fits(exit.pos), `seed ${seed}: room for a squad at ${exit.id}`);
      for (const shaft of shafts) assert.ok(Math.hypot(exit.pos.x - shaft.door.x, exit.pos.z - shaft.door.z) >= BOUNTY.extraction.clearOfShafts, `seed ${seed}: ${exit.id} clear of ${shaft.id}`);
    }
    // whatever way the formation is turned
    for (let turn = 0; turn < 6; turn++) {
      const rng = createRandom(seed * 31 + turn), from = sites.teams[0].start.pos;
      // The Boss squad is deployed with no distance to anyone (deploySquad): an insertion can sit
      // on the slab right above the lair.
      const boss = placeSquad([sites.lair], from, rng, physics, { size: BOUNTY.garrison.bossSquad.length, minPlayerDistance: 0 });
      assert.equal(boss.length, BOUNTY.garrison.bossSquad.length, `seed ${seed}: room for the Boss squad in the hall`);
      for (const site of sites.elites) {
        const squad = spreadSquad(site.pos, BOUNTY.garrison.eliteSquad.length, rng, physics, { apart: BOUNTY.garrison.eliteApart });
        assert.equal(squad.length, BOUNTY.garrison.eliteSquad.length, `seed ${seed}: room for the elite squad at ${site.zone}`);
      }
    }
    const patrolGround = reachable.filter(({ pos }) => pos.y > -2 &&
      sites.elites.every((site) => pos.distanceTo(site.pos) >= 25) && sites.teams.every((team) => pos.distanceTo(team.start.pos) >= BOUNTY.garrison.patrolClearOfStart));
    assert.ok(patrolGround.length >= BOUNTY.garrison.patrols * 3, `seed ${seed}: patrol ground`);
  }
  t.diagnostic(`${usableField.length} original-map ground spawns; ${physics.nav.stats().nodes} navigation nodes`);
});

test("original-map loot spots mount real searchable models", () => {
  const root = new Group();
  for (const point of lootPoints) {
    assert.ok(LOOT[point.tier], point.tier);
    const stash = mountStash(point, root);
    assert.equal(stash.pos.distanceTo(point.pos), 0);
    assert.equal(stash.opened, false);
    stash.setOpened(true);
    assert.ok(stash.opened && stash.group.visible, point.id);
    stash.dispose();
  }
  assert.equal(root.children.length, 0);
});
