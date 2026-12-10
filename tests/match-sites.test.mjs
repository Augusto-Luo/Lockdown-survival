import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addCampusOriginalSolids, createCampusFloorQuery, createCampusGroundField, createCampusRaidPoints } from "../src/world/campus-level.js";
import { chooseMatchSites, spreadStarts } from "../src/match/sites.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { zoneAt, locationLabel } from "../src/world/region-query.js";
import { createRandom } from "../src/core/random.js";

const map = JSON.parse(readFileSync(new URL("../public/campus/map.json", import.meta.url), "utf8"));
addCampusOriginalSolids(map);
const query = createCampusFloorQuery(map, map.bounds);
const { playerStarts, gates, hall } = createCampusRaidPoints(query);
const field = createCampusGroundField(query, map.bounds);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const zoneOf = (pos) => zoneAt(pos.x, pos.z, pos.y)?.code;
const pick = (seed) => chooseMatchSites({
  starts: playerStarts, candidates: field, hall, gates, zoneOf,
  labelOf: (pos) => locationLabel(pos.x, pos.z, pos.y), rng: createRandom(seed),
});

test("three teams insert far apart on the surface and the same seed gives the same match", () => {
  const openings = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const sites = pick(seed);
    assert.deepEqual(sites.teams.map((team) => team.id), BOUNTY.teams.map((team) => team.id));
    const starts = sites.teams.map((team) => team.start);
    assert.equal(new Set(starts.map((start) => start.id)).size, 3);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++)
      assert.ok(flat(starts[i].pos, starts[j].pos) >= BOUNTY.teamStartDistance, `seed ${seed}`);
    assert.ok(starts.every((start) => zoneOf(start.pos) !== "UG"), "nobody starts behind the gate");
    openings.add(starts[0].id);
    const again = pick(seed);
    assert.deepEqual(again.teams.map((team) => team.start.id), starts.map((start) => start.id));
    assert.equal(again.lair.pos, sites.lair.pos);
    assert.deepEqual(again.elites.map((elite) => [elite.pos, elite.perk, elite.key]), sites.elites.map((elite) => [elite.pos, elite.perk, elite.key]));
  }
  assert.ok(openings.size >= 6, "the player's insertion varies between matches");
});

test("one elite squad per surface zone, two of them keyed, each with its own perk", () => {
  const keyed = new Set(), perks = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const sites = pick(seed);
    assert.deepEqual(sites.elites.map((elite) => elite.zone), BOUNTY.elites.zones);
    for (const elite of sites.elites) {
      assert.equal(zoneOf(elite.pos), elite.zone);
      assert.ok(elite.label && BOUNTY.perks[elite.perk]);
      for (const team of sites.teams) assert.ok(flat(team.start.pos, elite.pos) >= BOUNTY.elites.clearOfStart, `seed ${seed} ${elite.zone}`);
      if (elite.key) keyed.add(elite.zone);
      perks.add(elite.perk);
    }
    assert.equal(sites.elites.filter((elite) => elite.key).length, BOUNTY.elites.keys);
    assert.equal(new Set(sites.elites.map((elite) => elite.perk)).size, 3);
  }
  assert.equal(keyed.size, 3, "the keys move between strongholds");
  assert.equal(perks.size, Object.keys(BOUNTY.perks).length, "every perk turns up");
});

test("the Boss and every team's way out are in the hall, apart from each other; the four doors are passed through", () => {
  const lairs = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const sites = pick(seed);
    assert.equal(zoneOf(sites.lair.pos), "UG");
    assert.deepEqual(sites.extractions.map((point) => point.team), BOUNTY.teams.map((team) => team.id));
    for (const [index, point] of sites.extractions.entries()) {
      assert.equal(zoneOf(point.pos), "UG");
      assert.ok(flat(point.pos, sites.lair.pos) >= BOUNTY.extraction.clearOfLair, `seed ${seed}`);
      for (const other of sites.extractions.slice(index + 1)) assert.ok(flat(point.pos, other.pos) >= BOUNTY.extraction.apart, `seed ${seed}`);
    }
    assert.deepEqual(sites.gates.map((gate) => gate.id), ["UG01", "UG02", "UG03", "UG04"]);
    lairs.add(`${Math.round(sites.lair.pos.x / 8)},${Math.round(sites.lair.pos.z / 8)}`);
  }
  assert.ok(lairs.size >= 10, "the Boss moves around the hall");
});

test("when the map cannot give the asked spread, the widest starts are used", () => {
  const starts = [0, 5, 50, 100].map((x, index) => ({ id: `s${index}`, pos: { x, y: 0, z: 0 } }));
  const chosen = spreadStarts(starts, 3, 500, createRandom(3));
  assert.deepEqual(chosen.map((start) => start.pos.x).sort((a, b) => a - b), [0, 50, 100]);
  assert.equal(spreadStarts(starts.slice(0, 2), 3, 10, createRandom(1)).length, 0);
});
