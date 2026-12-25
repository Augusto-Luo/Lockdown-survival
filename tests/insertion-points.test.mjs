// Squad insertions on the real campus: every candidate is a fair place to put a squad down, and
// matches spread squads over all of them instead of a favourite few.
import test from "node:test";
import assert from "node:assert/strict";
import { campus, campusSetup } from "./bounty-arena.mjs";
import { clearDisc, chooseMatchSites } from "../src/match/sites.js";
import { formationFits, isSafeGroundPoint } from "../src/raid/spawning.js";
import { insertSquad, INSERTION_SPACING } from "../src/enemies/hunt-deployment.js";
import { zoneAt, locationLabel } from "../src/world/region-query.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { createRandom } from "../src/core/random.js";

const ctx = await campus(1);
const { physics, level } = ctx;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const safe = (pos) => isSafeGroundPoint(physics, pos);
const zoneOf = (pos) => zoneAt(pos.x, pos.z, pos.y)?.code;
const anchor = level.playerStarts[0].pos;
const sitesFor = (seed, extra = {}) => chooseMatchSites({
  starts: level.playerStarts.filter((point) => safe(point.pos)),
  candidates: level.enemySpawns.filter((point) => safe(point.pos)),
  hall: level.hall, gates: level.gates, shafts: level.shafts, zoneOf,
  labelOf: (pos) => locationLabel(pos.x, pos.z, pos.y),
  squadFits: (pos) => clearDisc(safe, pos), lairFits: () => true, rng: createRandom(seed), ...extra,
});

test("there are 30+ insertion candidates and each is walkable, joined to the main nav graph and clear of geometry", () => {
  assert.ok(level.playerStarts.length >= 30, `only ${level.playerStarts.length}`);
  assert.equal(new Set(level.playerStarts.map((point) => point.id)).size, level.playerStarts.length);
  for (const point of level.playerStarts) {
    assert.ok(safe(point.pos), `${point.id} is not safe ground`);
    assert.ok(physics.nav.isWalkable(point.pos.x, point.pos.z, point.pos.y), `${point.id} is off the nav`);
    assert.ok(physics.nav.canReach(anchor, point.pos), `${point.id} is cut off from the main nav graph`);
    for (const radius of [1.5, 2.6]) assert.ok(clearDisc(safe, point.pos, radius), `${point.id} has no room for a squad`);
    const zone = zoneOf(point.pos);
    assert.ok(zone && zone !== BOUNTY.lairZone, `${point.id} is off the surface`);
    for (const gate of level.gates) assert.ok(flat(gate.pos, point.pos) >= 30, `${point.id} sits on bunker door ${gate.id}`);
  }
});

test("every candidate gets used, none is a favourite, and squads stay far apart and clear of the elites", () => {
  const counts = new Map(level.playerStarts.map((point) => [point.id, 0]));
  const runs = 400;
  for (let seed = 1; seed <= runs; seed++) {
    const sites = sitesFor(seed);
    const starts = sites.teams.map((team) => team.start);
    for (let i = 0; i < starts.length; i++) {
      counts.set(starts[i].id, counts.get(starts[i].id) + 1);
      for (let j = i + 1; j < starts.length; j++) assert.ok(flat(starts[i].pos, starts[j].pos) >= BOUNTY.teamStartDistance, `seed ${seed}`);
      for (const elite of sites.elites) assert.ok(flat(starts[i].pos, elite.pos) >= BOUNTY.elites.clearOfStart, `seed ${seed} ${elite.zone}`);
    }
  }
  const shares = [...counts.values()];
  const fair = (runs * BOUNTY.teams.length) / counts.size;
  assert.ok(Math.min(...shares) >= fair * 0.35, `rarest insertion ${Math.min(...shares)} vs fair ${fair.toFixed(0)}`);
  assert.ok(Math.max(...shares) <= fair * 2.2, `favourite insertion ${Math.max(...shares)} vs fair ${fair.toFixed(0)}`);
});

test("a squad is not put down where it went in over its last matches", () => {
  for (const own of BOUNTY.teams.map((team) => team.id)) {
    const recent = [];
    for (let seed = 1; seed <= 60; seed++) {
      const start = sitesFor(seed, { own, recent }).teams.find((team) => team.id === own).start;
      for (const pos of recent) assert.ok(flat(pos, start.pos) >= 40, `${own} seed ${seed} back at ${start.id}`);
      recent.unshift(start.pos.clone());
      recent.length = Math.min(recent.length, 3);
    }
  }
});

test("three bots and a full squad fit at every candidate, however the draw turns them", () => {
  for (const point of level.playerStarts) {
    assert.ok(formationFits(physics, point.pos, 3, 8), `${point.id} has no room for three`);
    for (let seed = 1; seed <= 6; seed++) {
      const placed = insertSquad(physics, point.pos, 3, createRandom(seed));
      for (let i = 0; i < placed.length; i++) for (let j = 0; j < i; j++)
        assert.ok(placed[i].distanceTo(placed[j]) >= INSERTION_SPACING, `${point.id} seed ${seed}`);
    }
  }
});

test("the arena harness still builds a full match on the new insertions", () => {
  const { teams, sites } = campusSetup(ctx);
  assert.deepEqual(teams.map((team) => team.members.length), [3, 3]);
  assert.equal(sites.elites.length, BOUNTY.elites.zones.length);
});
