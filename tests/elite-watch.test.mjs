// The short watch of a stronghold's squad and what a hit from beyond it does
// (BOUNTY.elites.watch / reply, src/enemies/enemies.js `alarm`).
import assert from "node:assert/strict";
import test from "node:test";
import { botMatch } from "./bounty-arena.mjs";

test("a stronghold's squad looks 35% less far, until somebody shoots it from out there", async () => {
  const match = await botMatch(7);
  const { rules, roster, context } = match, tune = rules.config.elites;
  assert.equal(tune.watch, 0.65);
  const elites = roster.list.filter(entry => entry.body.reply).map(entry => entry.body);
  assert.ok(elites.length >= 6, "every stronghold's squad is on the short watch");
  for (const unit of elites) {
    assert.equal(unit.reply, tune.reply);
    assert.equal(unit.watch, unit.sightRange);
    assert.ok(unit.watch <= unit.difficulty.sightRange * tune.watch + 1e-6, `${unit.archetype}: ${unit.watch} of ${unit.difficulty.sightRange}`);
    assert.ok(unit.watch < unit.fireRange, "it can shoot farther than it looks, which is what the reply uses");
  }

  const squad = elites.filter(unit => unit.squadId === elites[0].squadId), lead = squad[0];
  const shooter = roster.get("alpha-1").body, { nav } = context.physics;
  // a spot on the leader's floor, 55 m out, with a clear line to it
  let spot = null;
  for (let a = 0; a < 24 && !spot; a++) {
    const point = nav.nearestPoint({ x: lead.pos.x + Math.cos(a * Math.PI / 12) * 55, y: lead.pos.y, z: lead.pos.z + Math.sin(a * Math.PI / 12) * 55 }, 3);
    if (point && Math.abs(point.y - lead.pos.y) < 1.5 &&
      context.physics.lineOfSight({ x: point.x, y: point.y + 1.5, z: point.z }, lead.eye || lead.pos)) spot = point.clone();
  }
  assert.ok(spot, "there is somewhere to shoot from");
  for (const entry of roster.list) if (entry.kind !== "garrison" && entry.body !== shooter) { entry.body.pos.set(300, 0, 300); entry.body.absent = true; }
  const hold = () => { shooter.pos.copy(spot); shooter.hunt.destination = null; };
  const run = (seconds, each) => { for (let i = 0; i < seconds * 30; i++) { hold(); match.step(); each?.(); } };
  hold();
  while (rules.state.time < rules.config.protectSeconds + 1) { hold(); match.step(); }
  const distance = lead.pos.distanceTo(shooter.pos);
  assert.ok(distance > lead.watch + 10, `the shooter stands beyond the watch (${distance.toFixed(0)} m of ${lead.watch.toFixed(0)})`);

  // out there it is left alone
  run(2);
  assert.ok(squad.every(unit => unit.hunt.target !== shooter && !unit.alarm), "nobody looks that far unprovoked");
  const posts = squad.map(unit => unit.pos.clone());
  const health = shooter.hp + (shooter.armorDurability || 0);

  lead.damage({ amount: 20, penetration: 0 }, lead.pos, { x: 0, y: 0, z: 1 }, "body", shooter);
  for (const unit of squad) {
    assert.ok(unit.alarm?.by === shooter, "the whole squad learns where it came from");
    assert.ok(unit.sightRange >= Math.min(unit.pursuitRange, unit.pos.distanceTo(shooter.pos)), "and can see that far now");
    assert.ok(unit.sightRange <= unit.pursuitRange);
    assert.ok(unit.hunt.duckUntil > rules.state.time, "first it gets its head down");
  }
  let aimed = false, moved = 0;
  run(8, () => {
    aimed ||= squad.some(unit => unit.hunt.target === shooter);
    squad.forEach((unit, i) => { moved = Math.max(moved, unit.pos.distanceTo(posts[i])); });
  });
  assert.ok(aimed, "then somebody answers");
  assert.ok(moved > 1, `and it did not stand in the open for it (${moved.toFixed(1)} m)`);
  assert.ok(shooter.hp + (shooter.armorDurability || 0) <= health, "the reply never heals the shooter");

  // The shooter leaves. Nobody is near the squad then and it is not simulated (drone.js `absent`);
  // when somebody shows up again the far watch has run out, and it is back on its short one.
  shooter.pos.set(300, 0, 300);
  shooter.absent = true;
  for (let i = 0; i < (tune.reply.hold + 2) * 30; i++) match.step();
  shooter.absent = false;
  const back = rules.state.time;
  let seen = 0;
  run(6, () => { if (rules.state.time > back + 3 && squad.some(unit => unit.hunt.target === shooter)) seen++; });
  for (const unit of squad.filter(unit => unit.alive)) {
    assert.ok(unit.alarm === null, "the alarm is over");
    assert.equal(unit.sightRange, unit.watch);
    assert.equal(unit.fireRange, unit.difficulty.fireRange);
  }
  assert.equal(seen, 0, "and the same spot is out of sight again");
});
