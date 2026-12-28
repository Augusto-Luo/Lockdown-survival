import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addCampusOriginalSolids, createCampusFloorQuery, createCampusGroundField, createCampusRaidPoints } from "../src/world/campus-level.js";
import { chooseMatchSites, spreadStarts, offSegment } from "../src/match/sites.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { zoneAt, locationLabel } from "../src/world/region-query.js";
import { createRandom } from "../src/core/random.js";
import { bunkerRoomAt } from "../src/world/bunker-rooms.js";
import { behindGates } from "../src/match/gates.js";

const map = JSON.parse(readFileSync(new URL("../public/campus/map.json", import.meta.url), "utf8"));
addCampusOriginalSolids(map);
const query = createCampusFloorQuery(map, map.bounds);
const { playerStarts, gates, shafts, hall } = createCampusRaidPoints(query);
const field = createCampusGroundField(query, map.bounds);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const zoneOf = (pos) => zoneAt(pos.x, pos.z, pos.y)?.code;
const pick = (seed) => chooseMatchSites({
  starts: playerStarts, candidates: field, hall, gates, shafts, zoneOf,
  labelOf: (pos) => locationLabel(pos.x, pos.z, pos.y), rng: createRandom(seed),
});

test("both teams insert far apart on the surface and the same seed gives the same match", () => {
  const openings = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const sites = pick(seed);
    assert.deepEqual(sites.teams.map((team) => team.id), BOUNTY.teams.map((team) => team.id));
    const starts = sites.teams.map((team) => team.start);
    assert.equal(new Set(starts.map((start) => start.id)).size, BOUNTY.teams.length);
    assert.ok(flat(starts[0].pos, starts[1].pos) >= BOUNTY.teamStartDistance, `seed ${seed}`);
    assert.ok(starts.every((start) => zoneOf(start.pos) !== "UG"), "nobody starts behind the gate");
    openings.add(starts[0].id);
    const again = pick(seed);
    assert.deepEqual(again.teams.map((team) => team.start.id), starts.map((start) => start.id));
    assert.equal(again.lair.pos, sites.lair.pos);
    assert.deepEqual(again.elites.map((elite) => [elite.pos, elite.title]), sites.elites.map((elite) => [elite.pos, elite.title]));
  }
  assert.ok(openings.size >= 6, "the player's insertion varies between matches");
});

test("one Mini-Boss per surface zone, each under a title of its own, dealt anew", () => {
  const dealt = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const sites = pick(seed);
    assert.deepEqual(sites.elites.map((elite) => elite.zone), BOUNTY.elites.zones);
    for (const elite of sites.elites) {
      assert.equal(zoneOf(elite.pos), elite.zone);
      assert.ok(elite.label);
      for (const team of sites.teams) assert.ok(flat(team.start.pos, elite.pos) >= BOUNTY.elites.clearOfStart, `seed ${seed} ${elite.zone}`);
    }
    assert.deepEqual(sites.elites.map((elite) => elite.title).sort(), BOUNTY.elites.titles.map((title) => title.id).sort());
    dealt.add(sites.elites.map((elite) => elite.title).join());
  }
  assert.equal(dealt.size, 6, "no stronghold belongs to anybody");
});

test("six echo posts on the surface, apart and off everything else, and an injection post outside each bunker entrance", () => {
  const spots = new Set();
  let loose = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const sites = pick(seed), { count, apart, clearOfElites } = BOUNTY.echo;
    assert.equal(sites.echoes.length, count);
    for (const [index, post] of sites.echoes.entries()) {
      assert.ok(zoneOf(post.pos) !== "UG" && post.pos.y > -2, `seed ${seed}: ${post.id}`);
      for (const other of sites.echoes.slice(index + 1)) if (flat(other.pos, post.pos) < apart) loose++;
      for (const elite of sites.elites) assert.ok(flat(elite.pos, post.pos) >= clearOfElites * 0.5, `seed ${seed}: ${post.id} by ${elite.zone}`);
      spots.add(`${Math.round(post.pos.x / 10)},${Math.round(post.pos.z / 10)}`);
    }
    assert.deepEqual(sites.injectors.map((post) => post.id), ["inject-UG01", "inject-UG04", "inject-WG02", "inject-WG03"]);
    for (const [index, post] of sites.injectors.entries()) {
      const { door } = shafts[index];
      assert.ok(flat(post.pos, door) < 9 && flat(post.pos, door) > 2, `${post.id} ${flat(post.pos, door).toFixed(1)} m from its door`);
      assert.ok(!behindGates(gates, post.pos));
    }
  }
  assert.ok(spots.size >= 40, "nobody learns them by heart");
  assert.ok(loose <= 60, `${loose} pairs closer than asked`);
});

test("the Boss is in a bunker room that can hold it; every team's way out is on the surface, clear of all four bunker doors, the strongholds and each other", () => {
  const lairs = new Set(), rooms = new Set(), exits = new Set();
  assert.deepEqual(shafts.map((shaft) => shaft.id), ["UG01", "UG04", "WG02", "WG03"]);
  // every way up has its gate, and comes out in front of it
  for (const shaft of shafts) {
    assert.equal(shaft.gate, shaft.id);
    assert.ok(shaft.inside && !behindGates(gates, shaft.inside) && !behindGates(gates, shaft.door), shaft.id);
  }
  const { clearOfShafts, nearShafts, clearOfElites, clearRun, apart } = BOUNTY.extraction;
  for (let seed = 1; seed <= 40; seed++) {
    const sites = pick(seed);
    assert.equal(zoneOf(sites.lair.pos), "UG");
    const room = bunkerRoomAt(sites.lair.pos.x, sites.lair.pos.z, sites.lair.pos.y);
    assert.ok(room?.lair, `seed ${seed}: the Boss in ${room?.code}`);
    rooms.add(room.code);
    assert.deepEqual(sites.extractions.map((point) => point.team), BOUNTY.teams.map((team) => team.id));
    const runs = [];
    for (const [index, point] of sites.extractions.entries()) {
      assert.notEqual(zoneOf(point.pos), "UG");
      assert.ok(point.pos.y > -2, `seed ${seed}: ${point.id} on the surface`);
      const door = shafts.reduce((best, shaft) => !best || flat(shaft.door, point.pos) < flat(best.door, point.pos) ? shaft : best, null).door;
      const run = flat(door, point.pos);
      assert.ok(run >= clearOfShafts && run <= nearShafts, `seed ${seed}: ${point.id} ${run.toFixed(0)} m from the nearest door`);
      runs.push(run);
      for (const elite of sites.elites) {
        assert.ok(flat(point.pos, elite.pos) >= clearOfElites, `seed ${seed}: ${point.id} clear of ${elite.zone}`);
        assert.ok(offSegment(elite.pos, door, point.pos) >= clearRun, `seed ${seed}: the run home to ${point.id} passes ${elite.zone}`);
      }
      for (const other of sites.extractions.slice(index + 1)) assert.ok(flat(point.pos, other.pos) >= apart, `seed ${seed}`);
      assert.deepEqual(Object.keys(point).sort(), ["id", "pos", "team"], "it has no name to put on a map");
      exits.add(`${Math.round(point.pos.x / 18)},${Math.round(point.pos.z / 18)}`);
    }
    assert.ok(Math.max(...runs) - Math.min(...runs) <= 40, `seed ${seed}: fair runs ${runs.map(Math.round)}`);
    assert.deepEqual(sites.gates.map((gate) => gate.id), ["UG01", "UG04", "WG02", "WG03"]);
    assert.equal(sites.shafts.length, 4);
    lairs.add(`${Math.round(sites.lair.pos.x / 8)},${Math.round(sites.lair.pos.z / 8)}`);
  }
  assert.ok(lairs.size >= 10, "the Boss moves around the hall");
  assert.deepEqual([...rooms].sort(), ["UG-C", "UG-N", "UG-S"], "and through all three rooms that can hold it");
  assert.ok(exits.size >= 25, `the ways out move around the map (${exits.size})`);
});

test("when the map cannot give the asked spread, the widest starts are used", () => {
  const starts = [0, 5, 50, 100].map((x, index) => ({ id: `s${index}`, pos: { x, y: 0, z: 0 } }));
  const chosen = spreadStarts(starts, 3, 500, createRandom(3));
  assert.deepEqual(chosen.map((start) => start.pos.x).sort((a, b) => a - b), [0, 50, 100]);
  assert.equal(spreadStarts(starts.slice(0, 2), 3, 10, createRandom(1)).length, 0);
});
