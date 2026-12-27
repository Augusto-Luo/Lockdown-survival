import test from "node:test";
import assert from "node:assert/strict";
import { BOUNTY } from "../src/match/bounty-config.js";
import { campus, campusSetup, simulate, startMatch } from "./bounty-arena.mjs";

// Pacing over sixteen seeded bot raids, as rates: any single seed may run long or end in a draw (a
// change to where squads insert reshuffles every seed), so the test holds the spread the game had
// when 3v3 was measured: over 96 seeds 88% of first keys within 2:00-6:30, 91% of gates within
// 2:30-10:00, 16% draws, 81% extractions within 7:30-16:00 (tests/bounty-pace.mjs prints a raid).
test("sixteen seeded campus raids keep the pace: keys, gates, extraction wins for both squads, few draws", async t => {
  const results = [];
  for (let seed = 1; seed <= 16; seed++) {
    const result = await simulate(seed);
    if (seed === 1) assert.deepEqual(await simulate(seed), result, "a replay must reproduce the entire event timeline");
    const { log, over, time } = result;
    const first = log.find(e => e.type === "item:picked" && e.kind === "key");
    const gate = log.find(e => e.type === "gate:open");
    results.push({ seed, ...over, seconds: time, first: first?.time ?? 0, gate: gate?.time ?? 0 });
  }
  t.diagnostic(JSON.stringify(results.map(r => ({ ...r, seconds: Math.round(r.seconds), first: Math.round(r.first), gate: Math.round(r.gate) }))));
  // The shortest raid: 6:00 was the floor until the play area's trees and lamp posts were taken out
  // (2026-12-27; 187 trunk colliders of cover gone). Over 48 seeds draws went from 11 to 17, the
  // median raid from about 11:00 to 10:30, and one raid in the sixteen (seed 7) now ends on a
  // double wipe at 5:26. A raid under 5:00 would still be both squads falling at their first stronghold.
  for (const r of results) assert.ok(r.seconds >= 300, "premature ending at seed " + r.seed);
  // A team that takes its key early may open at once: 2:30 is the floor, not 4:00.
  // First keys: the floor was 2:00 until the play-area ground was levelled and squad bots were made
  // quicker to notice and to shoot (2026-12-27). Over 112 seeds that brought the first key about
  // 8 s earlier (median 162 -> 155 s) and put 25 of them under 2:00 where 16 were; gates, draws,
  // extractions and raid length did not move. 1:15 is the floor that still catches a stronghold
  // falling at once.
  assert.ok(results.filter(r => r.first >= 75 && r.first <= 390).length >= 12, "first keys on time");
  assert.ok(results.filter(r => r.gate >= 150 && r.gate <= 600).length >= 12, "gates on time");
  assert.ok(results.filter(r => !r.winner).length <= 5, "draws");
  assert.ok(results.filter(r => r.reason === "extract" && r.seconds >= 450 && r.seconds <= 960).length >= 8, "extractions on time");
  for (const { id: team } of BOUNTY.teams) assert.ok(results.some(r => r.winner === team), team + " never wins");
});

test("player camera and five hunters plus nineteen garrison meet the 4.5 ms P95 budget", async t => {
  const ctx = await campus(3), setup = campusSetup(ctx);
  const alpha = setup.teams[0];
  alpha.members[0] = { id: "player", slot: "player", name: "你" };
  ctx.player.pos.copy(alpha.start.pos);
  ctx.player.eye.copy(ctx.player.pos).y += 1.68;
  ctx.camera.position.copy(ctx.player.eye);
  ctx.camera.lookAt(setup.sites.lair.pos);
  ctx.camera.updateMatrixWorld();
  const match = startMatch(ctx, setup);
  assert.deepEqual(match.counts, { hunters: 5, garrison: 19 });
  for (const [label, pos] of [["insertion", ctx.player.pos], ["lair", setup.sites.lair.pos]]) {
    ctx.player.pos.copy(pos);
    ctx.player.eye.copy(ctx.player.pos).y += 1.68;
    ctx.camera.position.copy(ctx.player.eye);
    ctx.camera.lookAt(setup.sites.lair.pos);
    ctx.camera.updateMatrixWorld();
    for (let i = 0; i < 180; i++) match.step(1 / 60);
    const samples = [];
    for (let i = 0; i < 900; i++) {
      const before = performance.now();
      const intents = match.bots.update(1 / 60);
      const directorMs = performance.now() - before;
      match.rules.update(1 / 60, intents);
      const poolStart = performance.now();
      ctx.enemies.update(1 / 60);
      samples.push(directorMs + performance.now() - poolStart);
    }
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.ceil(samples.length * 0.95) - 1];
    t.diagnostic(label + " director + enemy pool P95 = " + p95.toFixed(3) + " ms");
    assert.ok(p95 <= 4.5);
  }
});

