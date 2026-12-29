import test from "node:test";
import assert from "node:assert/strict";
import { arena, v } from "./bounty-arena.mjs";
import { BOUNTY } from "../src/match/bounty-config.js";
import { blastShare, daze, dazed, dazeFrom, hearingLeft, paceLeft } from "../src/combat/blast.js";
import { queueSound } from "../src/enemies/perception.js";
import { createThrowables } from "../src/weapons/throwables.js";

const { frag, flashbang, daze: tune } = BOUNTY.throwables;

test("a frag reaches further than it used to, and the outer part of its reach is thin", () => {
  const at = (d) => frag.damage * blastShare(d, frag.radius, frag.falloff);
  const before = (d) => 110 * blastShare(d, 6); // six metres, in a straight line
  assert.ok(frag.radius > 6);
  assert.equal(at(0), before(0));
  for (let d = 0; d < frag.radius; d++) assert.ok(at(d) > at(d + 1), `${d} m`);
  for (const d of [1, 2, 3]) assert.ok(Math.abs(at(d) - before(d)) < 10, `${d} m: ${at(d)} was ${before(d)}`);
  assert.ok(at(6) > 0 && at(6) < frag.damage * 0.2, `six metres: ${at(6)}`);
  assert.equal(at(frag.radius), 0);
  assert.equal(at(frag.radius + 5), 0);
  assert.equal(blastShare(3, 6), 0.5, "anything else that explodes keeps its straight line");
});

test("a daze is weaker and shorter the further off the grenade was, and wears off", () => {
  for (const grenade of [frag, flashbang]) {
    let last = { strength: 2, seconds: 99 };
    for (let d = 0; d < grenade.radius; d += 0.5) {
      const dose = dazeFrom(grenade, d);
      assert.ok(dose.strength < last.strength && dose.seconds < last.seconds, `${d} m`);
      last = dose;
    }
    assert.ok(last.strength > 0 && last.seconds > 0.5, "still felt at the edge");
    assert.equal(dazeFrom(grenade, grenade.radius), null);
  }
  const body = {};
  daze(body, 10, dazeFrom(frag, 1));
  const levels = [10, 11, 12, 13, 14].map((t) => dazed(body, t));
  assert.ok(levels[0] > 0.8);
  assert.ok(levels.every((level, i) => !i || level <= levels[i - 1]), levels.join());
  assert.equal(levels.at(-1), 0);
  assert.ok(paceLeft(1, tune) > 0.3 && paceLeft(1, tune) < 0.7 && hearingLeft(1, tune) < 0.4);
  assert.equal(paceLeft(0, tune), 1);
  // a faint second one takes nothing away from the first
  daze(body, 20, dazeFrom(frag, 0.5));
  const { until } = body.daze, level = dazed(body, 20.5);
  daze(body, 20.5, dazeFrom(frag, 7.5));
  assert.equal(body.daze.until, until);
  assert.ok(dazed(body, 20.5) >= level);
});

test("a grenade dazes whoever it reaches, by distance; not its own side, nor anyone behind a wall", async () => {
  const context = await arena([]);
  Object.assign(context, { time: { t: 5 }, camera: { position: v(300), getWorldDirection: (out) => out.set(0, 0, -1) } });
  const unit = (x, z = 0) => ({ pos: v(x, 0, z), headPos: v(x, 1.5, z), alive: true, hp: 500, damage() {} });
  const near = unit(2), far = unit(6.5), out = unit(20), hidden = unit(0, 3);
  context.enemies = { list: [near, far, out, hidden] };
  context.physics.lineOfSight = (from, to) => Math.abs(to.z - 3) > 0.5;
  context.physics.raycast = (from, dir, max) => { // a floor
    const dist = dir.y < 0 ? from.y / -dir.y : Infinity;
    return dist <= max ? { dist, normal: v(0, 1, 0) } : null;
  };
  context.combat = { explode() {} };
  Object.assign(context.player, { pos: v(-4), alive: true, health: 100, damage() {} });
  const heard = [];
  context.events.on("player:dazed", (e) => heard.push(e));
  const throwables = createThrowables(context);
  for (const kind of ["frag", "flashbang"]) {
    for (const one of [near, far, out, hidden]) one.daze = null;
    throwables.toss({ kind, from: v(0, 0.3, 0), dir: v(0, -1, 0), by: "player" });
    for (let t = 0; t < BOUNTY.throwables[kind].fuse + 0.2; t += 0.05) throwables.update(0.05);
    assert.ok(near.daze.strength > far.daze.strength && near.daze.seconds > far.daze.seconds, kind);
    assert.equal(out.daze, null);
    assert.equal(hidden.daze, null);
  }
  assert.deepEqual(heard.map((e) => e.kind), ["frag"], "a careless one gets it too");
  throwables.reset();
  assert.equal(context.player.daze, null);
});

test("with its ears ringing a guard misses a noise it would have turned to", () => {
  const listener = (shaken) => ({ pos: v(), hearRadius: 24, los: false, mode: "patrol", pendingSound: null, shaken });
  const hears = (shaken, d) => { const one = listener(shaken); queueSound(one, v(d), 60, 1, () => 0.5); return Boolean(one.pendingSound); };
  assert.equal(hears(0, 15), true);
  assert.equal(hears(0.9, 15), false);
  assert.equal(hears(0.3, 15), true, "a little of it is not enough");
  assert.equal(hears(1, 3), true, "right beside it, it still hears");
});
