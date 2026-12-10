import test from "node:test";
import assert from "node:assert/strict";
import { BOUNTY } from "../src/match/bounty-config.js";
import { campus, campusSetup, simulate, startMatch } from "./bounty-arena.mjs";

test("eight seeded campus raids produce contested prizes and extraction wins for both openings", async t => {
  const results = [];
  for (let seed = 1; seed <= 8; seed++) {
    const result = await simulate(seed);
    if (seed === 1) assert.deepEqual(await simulate(seed), result, "a replay must reproduce the entire event timeline");
    const { log, over, time } = result;
    const first = log.find(e => e.type === "item:picked" && e.kind === "key");
    const gate = log.find(e => e.type === "gate:open");
    results.push({ seed, ...over, seconds: time, first: first?.time ?? 0, gate: gate?.time ?? 0 });
  }
  t.diagnostic(JSON.stringify(results.map(r => ({ ...r, seconds: Math.round(r.seconds) }))));
  for (const r of results) {
    assert.ok(r.seconds >= 360, "premature ending at seed " + r.seed);
    assert.ok(r.first >= 120 && r.first <= 390, "first key at seed " + r.seed);
    // A team that takes its key early may open at once: 2:30 is the floor, not 4:00.
    assert.ok(r.gate >= 150 && r.gate <= 600, "gate at seed " + r.seed);
  }
  assert.ok(results.filter(r => !r.winner).length <= 1);
  const onTime = results.filter(r => r.reason === "extract" && r.seconds >= 540 && r.seconds <= 960);
  assert.ok(onTime.length >= 6);
  for (const team of ["hounds", "vultures"]) assert.ok(results.some(r => r.winner === team));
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

