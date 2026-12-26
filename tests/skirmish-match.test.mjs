// 3v3 对抗 on the real map, six bots: both arenas open, the squads are put down at opposite ends,
// rounds are fought out and mostly end with a squad wiped, nobody leaves the arena, and the world is
// whole again afterwards. (tests/skirmish-rules.test.mjs has the rules on their own.)
import test from "node:test";
import assert from "node:assert/strict";
import { simulateSkirmish, skirmishWorld, closeArena } from "./skirmish-arena.mjs";
import { SKIRMISH, roundCap } from "../src/match/skirmish-config.js";
import { insideRing } from "../src/raid/skirmish-arena.js";
import { behindGates } from "../src/match/gates.js";
import { HALL, hallFrame } from "../src/world/bunker-rooms.js";

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test("both arenas open on the map: two ends far apart, joined on foot, and the world closes around them", async () => {
  for (const id of ["bunker", "tower"]) {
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
    }
    // every node the nav mesh still offers is inside
    const offered = nav.nodes.filter((node) => !node.out);
    assert.ok(offered.length > 2000 && offered.every((node) => arena.contains(node)), `${id}: ${offered.length} nodes, all inside`);
    closeArena(physics);
    assert.equal(nav.nodes.filter((node) => node.out).length, 0, `${id}: closing the arena opens the whole map again`);
    assert.equal(physics.fence, null);
  }
});

test("six bots play whole matches in both arenas: rounds are fought out, nobody leaves, nobody stands idle", { timeout: 600_000 }, async () => {
  for (const id of ["bunker", "tower"]) {
    const reasons = {}, wins = { alpha: 0, hounds: 0 };
    let rounds = 0, outside = 0, strayed = 0, idle = 0;
    for (const seed of [1, 2, 3]) {
      const result = await simulateSkirmish(seed, id);
      assert.ok(result.over && ["rounds", "cap"].includes(result.over.reason), `${id} seed ${seed}: the match ends by the rounds (${JSON.stringify(result.over)})`);
      assert.ok(result.rounds.length >= SKIRMISH.roundsToWin && result.rounds.length <= roundCap(SKIRMISH.roundsToWin), `${id} seed ${seed}: ${result.rounds.length} rounds`);
      assert.deepEqual(result.counts, { hunters: 6, garrison: 0 }, "two squads of three and no garrison");
      for (const round of result.rounds) {
        reasons[round.reason] = (reasons[round.reason] || 0) + 1;
        if (round.winner) wins[round.winner]++;
        rounds++;
      }
      outside += result.watch.outside;
      strayed += result.watch.strayed;
      idle = Math.max(idle, result.watch.longestIdle);
    }
    console.log(`${id}: ${rounds} rounds, ${JSON.stringify(reasons)}, round wins ${JSON.stringify(wins)}, longest idle ${idle.toFixed(1)} s`);
    assert.equal(outside, 0, `${id}: no body was ever outside the arena`);
    assert.equal(strayed, 0, `${id}: the safety net never had to put a body back`);
    assert.ok((reasons.wipe || 0) / rounds >= 0.7, `${id}: most rounds end with a squad wiped (${JSON.stringify(reasons)})`);
    assert.ok(wins.alpha > 0 && wins.hounds > 0, `${id}: both squads take rounds (${JSON.stringify(wins)})`);
    assert.ok(idle < 20, `${id}: no bot stands still with nothing to do for long (${idle.toFixed(1)} s)`);
  }
});
