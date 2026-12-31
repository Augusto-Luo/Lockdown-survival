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
import { ECHO_SPOTS, INDOOR_ROOMS, STATION } from "../src/world/indoor-spots.js";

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

test("two Mini-Bosses, far apart, at most one of them out in a street; the third has its places far from both, and no title belongs to a place", () => {
  const dealt = new Set(), rooms = new Set(), { opening, apart, clearOfStart, titles } = BOUNTY.elites;
  let streets = 0, station = 0;
  const indoors = (pos) => INDOOR_ROOMS.some((room) => room.pos.equals(pos));
  for (let seed = 1; seed <= 60; seed++) {
    const sites = pick(seed);
    assert.equal(sites.elites.length, opening);
    const outside = sites.elites.filter((elite) => !indoors(elite.pos));
    assert.ok(outside.length <= 1 && outside.every((elite) => BOUNTY.elites.zones.includes(elite.zone)), `seed ${seed}`);
    streets += outside.length;
    if (sites.elites.some((elite) => INDOOR_ROOMS.some((room) => room.building === STATION && room.pos.equals(elite.pos)))) station++;
    for (const elite of sites.elites) {
      assert.equal(zoneOf(elite.pos), elite.zone);
      assert.ok(elite.label);
      for (const team of sites.teams) assert.ok(flat(team.start.pos, elite.pos) >= clearOfStart * 0.8, `seed ${seed} ${elite.zone}`);
      if (indoors(elite.pos)) rooms.add(elite.pos);
    }
    assert.ok(flat(sites.elites[0].pos, sites.elites[1].pos) >= apart * 0.8, `seed ${seed}`);
    // which of its places the third comes to is settled when it comes (tests/bounty-rules.test.mjs)
    assert.ok(sites.late.spots.length >= 4, `seed ${seed}: ${sites.late.spots.length} places`);
    for (const spot of sites.late.spots) {
      assert.ok(indoors(spot.pos) && sites.elites.every((elite) => flat(elite.pos, spot.pos) > 20), `seed ${seed}`);
      assert.ok(sites.echoes.every((post) => flat(post.pos, spot.pos) >= 15), `seed ${seed}: not next to a post either`);
    }
    const names = [...sites.elites.map((elite) => elite.title), sites.late.title];
    assert.deepEqual([...names].sort(), titles.map((title) => title.id).sort());
    dealt.add(names.join());
  }
  assert.equal(dealt.size, 6, "no stronghold belongs to anybody");
  assert.ok(station > 24 && station < 55, `${station} matches of 60 open with a Mini-Boss in the research station`);
  assert.ok(streets > 5 && streets < 35, `${streets} matches of 60 with a squad in the open`);
  assert.ok(rooms.size >= INDOOR_ROOMS.length * 0.6, `${rooms.size} of ${INDOOR_ROOMS.length} rooms used`);
});

test("one echo post in every building, now and then a second in the research station, on walls, desks and panels, no two of them side by side", () => {
  const used = new Set(), bodies = new Set(), buildings = [...new Set(ECHO_SPOTS.map((spot) => spot.building))].sort();
  let near = 0, posts = 0, second = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const sites = pick(seed), { apart, clearOfElites } = BOUNTY.echo;
    const spots = sites.echoes.map((post) => ECHO_SPOTS.find((entry) => entry.pos.equals(post.pos)));
    const twice = spots.length > buildings.length;
    assert.deepEqual(spots.map((spot) => spot.building).sort(), [...buildings, ...(twice ? [STATION] : [])].sort(), `seed ${seed}`);
    if (twice) second++;
    for (const [index, post] of sites.echoes.entries()) {
      bodies.add(spots[index].body);
      for (const other of sites.echoes.slice(index + 1)) assert.ok(flat(other.pos, post.pos) >= apart * 0.6, `seed ${seed}: ${post.id} and ${other.id}, ${flat(other.pos, post.pos)}`);
      posts++;
      if (sites.elites.some((elite) => flat(elite.pos, post.pos) < clearOfElites * 0.6)) near++;
      used.add(post.pos);
    }
  }
  assert.ok(second > 25 && second < 60, `${second} matches of 60 with a second one in the station`);
  assert.ok(near < posts * 0.05, `${near} of ${posts} posts next to a Mini-Boss`);
  assert.deepEqual([...bodies].sort(), ["desk", "panel", "wall"]);
  assert.equal(used.size, ECHO_SPOTS.length, "every spot gets its turn");
});

test("five squads of strays in rooms without a Mini-Boss, off both insertions and each other, the same for the same seed", () => {
  const { opening, apart, clearOfStart, clearOfElites, squads } = BOUNTY.strays, used = new Set();
  let full = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { strays, teams, elites } = pick(seed);
    assert.deepEqual(pick(seed).strays.opening, strays.opening);
    assert.ok(strays.opening.length >= 1 && strays.opening.length <= opening, `seed ${seed}: ${strays.opening.length}`);
    if (strays.opening.length === opening) full++;
    for (const { pos } of strays.spots) {
      assert.ok(INDOOR_ROOMS.some((room) => room.pos.equals(pos)) && elites.every((elite) => flat(elite.pos, pos) >= clearOfElites));
    }
    for (const [n, { index, squad }] of strays.opening.entries()) {
      const { pos } = strays.spots[index];
      assert.ok(squads[squad] && teams.every((team) => flat(team.start.pos, pos) >= clearOfStart), `seed ${seed}`);
      for (const other of strays.opening.slice(n + 1)) assert.ok(flat(strays.spots[other.index].pos, pos) >= apart, `seed ${seed}`);
      used.add(pos);
    }
  }
  assert.ok(full >= 40, `all five there from the start in ${full} matches of 60`);
  assert.ok(used.size >= INDOOR_ROOMS.length * 0.8, `${used.size} of ${INDOOR_ROOMS.length} rooms`);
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
