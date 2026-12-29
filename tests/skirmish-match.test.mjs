// 3v3 对抗 on the real map, six bots: every arena opens, the squads are put down at opposite ends,
// a squad kills its way up the weapon ladder to the last gun, the dead are put back, nobody leaves
// the arena, and the world is whole again afterwards. (tests/skirmish-rules.test.mjs has the rules on their own.)
import test from "node:test";
import assert from "node:assert/strict";
import { simulateSkirmish, skirmishWorld, closeArena } from "./skirmish-arena.mjs";
import { SKIRMISH } from "../src/match/skirmish-config.js";
import { insideRing, openArena } from "../src/raid/skirmish-arena.js";
import { createRandom } from "../src/core/random.js";
import { behindGates } from "../src/match/gates.js";
import { HALL, hallFrame } from "../src/world/bunker-rooms.js";
import { STATION_FLOOR } from "../src/world/station-rooms.js";
import { Vector3 } from "../src/vendor/three-r180.js";

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test("the arenas open on the map: two ends far apart, joined on foot, and the world closes around them", async () => {
  for (const id of ["bunker", "tower", "station"]) {
    const { context, arena } = await skirmishWorld(3, id);
    const { physics, level } = context, nav = physics.nav;
    const [a, b] = arena.spawns;
    assert.ok(flat(a.pos, b.pos) >= SKIRMISH.spawn.apart, `${id}: the ends are ${flat(a.pos, b.pos).toFixed(1)} m apart`);
    assert.ok(nav.canReach(a.pos, b.pos), `${id}: the ends are joined on foot`);
    assert.ok(nav.findPath(a.pos, b.pos).every((point) => arena.contains(point)), `${id}: the way between them stays inside`);
    assert.ok(arena.contains(a.pos) && arena.contains(b.pos) && arena.contains(arena.centre), `${id}: spawns and centre are inside`);
    assert.ok(arena.points.length >= 3 && arena.points.every((point) => arena.contains(point) && nav.canReach(a.pos, point)), `${id}: the sweep points can be walked to`);
    if (id === "bunker") {
      // derived from the hall's frame, not from a room: one squad at each end of its long axis
      const ends = arena.spawns.map((spawn) => hallFrame(spawn.pos.x, spawn.pos.z).s);
      assert.ok(Math.min(...ends) < HALL.s[0] + 24 && Math.max(...ends) > HALL.s[1] - 24, `bunker: the squads start at the hall's two ends (${ends.map((s) => s.toFixed(0))})`);
      assert.ok(arena.spawns.every((spawn) => Math.abs(spawn.pos.y - HALL.floor) < 0.3 && behindGates(level.gates, spawn.pos)), "bunker: on the hall floor, behind the gates");
      assert.ok(arena.fence === null && arena.cull === "surface" && arena.shafts.length === level.gates.length);
    } else if (id === "station") {
      assert.ok(arena.dark && arena.fence === null && arena.cull === "station");
      assert.ok(arena.spawns.length === 3 && arena.spawns.every((spawn) => Math.abs(spawn.pos.y - STATION_FLOOR) < 0.3), "station: an end of each arm");
      // the three gates are shut for the match, and stand open again after it
      for (const { a, b, inside } of arena.shut) {
        const mid = { x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2 }, way = new Vector3(mid.x - inside[0], 0, mid.z - inside[1]).normalize();
        const from = new Vector3(mid.x, 1.6, mid.z).addScaledVector(way, -0.8);
        assert.ok(physics.raycast(from, way, 6)?.dist < 1, "station: the shutter stops a shot");
        closeArena(physics);
        assert.ok(!(physics.raycast(from, way, 1.6)?.dist < 1.6), "station: the gate stands open without it");
        openArena("station", { physics, gates: level.gates, rng: createRandom(3) });
      }
    } else {
      assert.ok(arena.fence.length >= 4 && arena.cull === "hall");
      const xs = arena.ring.map((corner) => corner.x), zs = arena.ring.map((corner) => corner.z);
      const across = [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
      assert.ok(across.every((span) => span >= 85 && span <= 125), `tower: ${across.map((span) => span.toFixed(0))} m across`);
      // the fence holds a body that walks at it, and lets one that starts outside come in
      assert.ok(physics.fence, "tower: the physics fence is up");
      const [c0, c1] = arena.ring, mid = { x: (c0.x + c1.x) / 2, z: (c0.z + c1.z) / 2 };
      const inward = { x: arena.centre.x - mid.x, z: arena.centre.z - mid.z }, length = Math.hypot(inward.x, inward.z);
      assert.ok(insideRing(arena.ring, mid.x + inward.x / length, mid.z + inward.z / length) && !insideRing(arena.ring, mid.x - inward.x / length, mid.z - inward.z / length));
      // the relay tower stands in it, and it has places to come back at on the street and on the decks
      assert.ok(arena.contains({ x: 51, y: 0.5, z: 30 }), "tower: the relay tower is inside");
      const floors = (id) => arena.spawns.filter((spawn) => spawn.floor === id);
      assert.ok(floors("ground").length >= 4 && floors("deck").length >= 2, `tower: ${floors("ground").length} places on the street, ${floors("deck").length} on the decks`);
      assert.ok(floors("ground").every((spawn) => spawn.pos.y < 1.6) && floors("deck").every((spawn) => spawn.pos.y > 7.5));
      assert.ok(arena.spawns.every((spawn) => arena.contains(spawn.pos) && nav.canReach(arena.centre, spawn.pos)), "tower: every place is inside and joined to the middle on foot");
      // each squad's floor is drawn from the match's stream: over a few matches both floors come up
      const drawn = new Set();
      for (let seed = 1; seed <= 12; seed++) {
        closeArena(physics);
        const again = openArena("tower", { physics, gates: level.gates, rng: createRandom(seed) });
        const [p, q] = again.spawns;
        drawn.add(p.floor).add(q.floor);
        assert.ok(flat(p.pos, q.pos) >= SKIRMISH.spawn.apart && nav.canReach(p.pos, q.pos), `tower seed ${seed}: the starts are ${flat(p.pos, q.pos).toFixed(0)} m apart and joined`);
      }
      assert.deepEqual([...drawn].sort(), ["deck", "ground"]);
    }
    // every node the nav mesh still offers is inside
    const offered = nav.nodes.filter((node) => !node.out);
    assert.ok(offered.length > 2000 && offered.every((node) => arena.contains(node)), `${id}: ${offered.length} nodes, all inside`);
    closeArena(physics);
    assert.equal(nav.nodes.filter((node) => node.out).length, 0, `${id}: closing the arena opens the whole map again`);
    assert.equal(physics.fence, null);
  }
});

test("six bots play whole matches in every arena: a squad climbs the ladder to the last gun, the dead come back, nobody leaves, nobody stands idle", { timeout: 600_000 }, async () => {
  const last = SKIRMISH.ladder.length - 1;
  for (const id of ["bunker", "tower", "station"]) {
    const wins = { alpha: 0, hounds: 0 }, times = [];
    let outside = 0, strayed = 0, idle = 0, away = 0, back = 0;
    for (const seed of [1, 2, 3]) {
      const result = await simulateSkirmish(seed, id);
      const tag = `${id} seed ${seed}`;
      assert.ok(result.over && result.over.reason === "ladder", `${tag}: the match ends on the ladder (${JSON.stringify(result.over)})`);
      assert.deepEqual(result.counts, { hunters: 6, garrison: 0 }, "two squads of three and no garrison");
      const winner = result.over.winner, loser = winner === "alpha" ? "hounds" : "alpha";
      assert.equal(result.levels[winner], last, `${tag}: the winner was on the last gun`);
      assert.equal(result.score[winner], SKIRMISH.ladder.length, `${tag}: one kill a gun`);
      assert.equal(result.score[loser], result.levels[loser], `${tag}: the loser's rung is its kills`);
      // every step is the next gun of that squad's ladder, with a grenade
      const seen = { alpha: 0, hounds: 0 };
      for (const step of result.steps) {
        assert.equal(step.level, ++seen[step.team], `${tag}: ${step.team} goes up one rung at a time`);
        assert.equal(step.weapon, SKIRMISH.ladder[step.level]);
        assert.ok(SKIRMISH.gifts.includes(step.gift));
      }
      // everybody who died before the end was put back, holding their squad's gun
      assert.ok(result.tally.back >= result.tally.deaths - 3 && result.tally.back <= result.tally.deaths, `${tag}: ${result.tally.back} put back of ${result.tally.deaths} dead`);
      for (const entry of result.tally.guns) {
        const [, held, due] = entry.split(":");
        assert.equal(held, due, `${tag}: put back with the squad's gun (${entry})`);
      }
      for (const [held, due] of result.held) assert.equal(held, due, `${tag}: the squads hold their guns at the end`);
      wins[winner]++;
      times.push(result.time);
      outside += result.watch.outside;
      strayed += result.watch.strayed;
      idle = Math.max(idle, result.watch.longestIdle);
      back += result.tally.back;
      away += Math.min(...result.tally.sides);
    }
    console.log(`${id}: wins ${JSON.stringify(wins)}, match ${times.map((t) => `${Math.round(t)} s`).join(" / ")}, ${back} put back (${away} at the least used end), longest idle ${idle.toFixed(1)} s`);
    assert.equal(outside, 0, `${id}: no body was ever outside the arena`);
    assert.equal(strayed, 0, `${id}: the safety net never had to put a body back`);
    assert.ok(Math.max(...times) < SKIRMISH.matchSeconds + SKIRMISH.freezeSeconds, `${id}: decided before the clock runs out`);
    assert.ok(idle < 20, `${id}: no bot stands still with nothing to do for long (${idle.toFixed(1)} s)`);
  }
});
