import test from "node:test";
import assert from "node:assert/strict";
import { BOUNTY } from "../src/match/bounty-config.js";
import { campus, campusSetup, simulate, startMatch } from "./bounty-arena.mjs";

// The hunt from insertion to the end, played by bots over eight seeded raids: Mini-Bosses fall and put
// time on the clock, their cores go to the bunker, it opens, the Boss dies twice, somebody gets out, and
// nothing outlasts the clock.
// Rates, since any one raid may end in a double wipe (over 48 seeds: 20 bunkers opened, 12 extractions,
// 25 double wipes, 1 out of time, 10 in which somebody left without the Boss's core; tests/bounty-pace.mjs
// prints a raid).
test("eight seeded hunts run the whole chain and end inside the shared clock", async t => {
  const results = [];
  for (let seed = 1; seed <= 8; seed++) {
    const result = await simulate(seed);
    if (seed === 1) assert.deepEqual(await simulate(seed), result, "a replay must reproduce the entire event timeline");
    const { log, over, time } = result, at = type => Math.round(log.find(e => e.type === type)?.time ?? 0);
    results.push({ seed, ...over, seconds: Math.round(time), added: at("clock:added"), more: log.filter(e => e.type === "clock:added").reduce((sum, e) => sum + e.seconds, 0), given: log.filter(e => e.type === "core:given").length, gate: at("gate:open"), dark: at("boss:shifted"), boss: at("boss:killed"), woken: log.filter(e => e.type === "echo:woken").length, beacons: log.filter(e => e.type === "beacon:started").length, out: log.filter(e => e.type === "beacon:closed").map(e => e.team + ":" + e.who.length).join(), });
  }
  t.diagnostic(JSON.stringify(results));
  for (const r of results) {
    assert.ok(r.seconds >= 180 && r.seconds <= BOUNTY.clock.startSeconds + r.more + BOUNTY.extraction.seconds + 1, "length of seed " + r.seed);
    if (r.seconds > BOUNTY.clock.startSeconds + BOUNTY.extraction.seconds + 1) assert.ok(r.added && r.added <= BOUNTY.clock.startSeconds, "more time before the clock runs out at seed " + r.seed);
    if (r.reason === "extract") assert.ok(r.gate && r.dark > r.gate && r.boss > r.dark && r.beacons && r.seconds > r.boss, "the chain at seed " + r.seed);
    else assert.equal(r.winner, null);
  }
  assert.ok(results.filter(r => r.given).length >= 6, "the bunker gets its first core, but for the odd match in which the squads wear each other out");
  assert.ok(results.filter(r => r.gate).length >= 3, "bunkers opened");
  assert.ok(results.some(r => r.reason === "extract"), "extractions");
});

test("player camera and five hunters plus nineteen garrison and the strays meet the 4.5 ms P95 budget", async t => {
  const ctx = await campus(3), setup = campusSetup(ctx);
  const alpha = setup.teams[0];
  alpha.members[0] = { id: "player", slot: "player", name: "你" };
  ctx.player.pos.copy(alpha.start.pos);
  ctx.player.eye.copy(ctx.player.pos).y += 1.68;
  ctx.camera.position.copy(ctx.player.eye);
  ctx.camera.lookAt(setup.sites.lair.pos);
  ctx.camera.updateMatrixWorld();
  const match = startMatch(ctx, setup);
  const strays = match.rules.state.strays.reduce((sum, { squad }) => sum + BOUNTY.strays.squads[squad].length, 0);
  assert.ok(strays >= 8);
  assert.deepEqual(match.counts, { hunters: 5, garrison: 16 + strays });
  // a second core found: the last Mini-Boss squad comes on top of all that
  const { state } = match.rules, bot = match.roster.members("alpha").find(entry => entry.id !== "player");
  state.found = 1;
  Object.assign(state.cores[0], { state: "ground", pos: bot.body.pos.clone() });
  assert.equal(match.rules.takeCore(bot.id, state.cores[0].id), true);
  assert.equal(match.roster.members("garrison").length, 19 + strays);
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

