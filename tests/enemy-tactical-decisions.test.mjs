import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "../src/vendor/three-r180.js";
import { createSquadTactics } from "../src/enemies/squad-tactics.js";
import { evaluateCover, findNearbyCover, searchPoint, movementStalled, doorwayPost, createQueryBudget } from "../src/enemies/tactical-navigation.js";
import { resetPerception, observePlayer, queueSound, deliverSound } from "../src/enemies/perception.js";
import { enemyShotSpread } from "../src/combat/targeting.js";

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
function unit(id, x = 0, z = 0) {
  const enemy = { id, type: "hound", archetype: "scav", pos: v(x, 0, z), lastKnown: v(0, 0, 12),
    progressOrigin: v(x, 0, z), coverScan: 0, peekSide: 1, alive: true,
    mode: "engage", los: true, stuckT: 0, stalls: 0 };
  resetPerception(enemy);
  return enemy;
}
function field() {
  return { groundHeight: () => 0, nav: { canReach: () => true, isWalkable: () => true },
    lineOfSight: (from) => Math.abs(from.x % 6) >= 1, raycast: () => null };
}

test("cover requires a hidden crouched position, a clear adjacent firing lane and reachable floor", () => {
  const enemy = unit(1, 2), physics = field();
  const cover = evaluateCover(physics, enemy, v(), enemy.lastEye, []);
  assert.ok(cover);
  assert.equal(physics.lineOfSight(cover.hide), false);
  assert.equal(physics.lineOfSight(cover.peek), true);
  assert.equal(evaluateCover(physics, enemy, v(2), enemy.lastEye, []), null);
  physics.nav.canReach = () => false;
  assert.equal(evaluateCover(physics, enemy, v(), enemy.lastEye, []), null);
  physics.nav.canReach = () => true;
  physics.nav.clearLine = () => false;
  assert.equal(evaluateCover(physics, enemy, v(), enemy.lastEye, []), null);
  assert.equal(evaluateCover(physics, enemy, v(), enemy.lastEye, [], [], true).peek, null);
});

test("cover scoring favors nearby stations and rejects occupied positions and ladder landings", () => {
  const enemy = unit(1, 2), physics = field(), level = { coverPoints: [v(6), v()] };
  const nearest = findNearbyCover(physics, level, enemy, [], null);
  assert.ok(nearest.hide.distanceTo(enemy.pos) <= 2);
  assert.equal(evaluateCover(physics, enemy, v(), enemy.lastEye, [unit(2)]), null);
  const ladders = [{ x: 0, z: 0, bottom: 0, exitX: 0, exitZ: 2, top: 9.6 }];
  assert.equal(evaluateCover(physics, enemy, v(), enemy.lastEye, [], ladders), null);
});

test("a heavy only holds a narrow, visible approach away from ladder mouths", () => {
  const physics = field(), enemy = unit(1);
  physics.lineOfSight = () => true;
  physics.raycast = (_from, direction) => Math.abs(direction.x) > 0.9;
  assert.ok(doorwayPost(physics, enemy, v(), []));
  physics.raycast = (_from, direction) => direction.x > 0.9;
  assert.equal(doorwayPost(physics, enemy, v(), []), false);
});

test("separate sectors and successive search legs use only the observed anchor", () => {
  const a = unit(1), b = unit(2), physics = field();
  const p = searchPoint(physics, a, 0);
  assert.ok(p.distanceTo(searchPoint(physics, b, 0)) > 4);
  assert.ok(p.distanceTo(searchPoint(physics, a, 1)) > 4);
  assert.ok(p.distanceTo(a.lastKnown) < 6);
  a.lastKnown.y = 9.6;
  assert.equal(searchPoint(physics, a, 0).y, 0, "search the accessible side of a disconnected deck");
});

test("stall detection counts blocked travel, resets after progress, and ignores an intentional hold", () => {
  const a = unit(1);
  for (let n = 0; n < 18; n++) assert.equal(movementStalled(a, 0.05, true), false);
  assert.equal(movementStalled(a, 0.06, true), true);
  assert.equal(a.stalls, 1);
  a.pos.x += 0.5;
  assert.equal(movementStalled(a, 0.05, true), false);
  assert.equal(a.stalls, 0);
  for (let n = 0; n < 50; n++) assert.equal(movementStalled(a, 0.05, false), false);
});

test("spread grows with range, both actors' movement, suppression, crouch and lean", () => {
  const tuning = { spreadFar: 0.12, spreadNear: 0.045, fireRange: 30 };
  const spread = (enemy = {}, player = {}, distance = 10, speed = 0) =>
    enemyShotSpread({ exposure: 1, ...enemy }, player, distance, speed, tuning);
  for (const value of [spread({}, {}, 26), spread({}, {}, 10, 3), spread({ speed: 3 }),
    spread({ suppression: 1 }), spread({}, { crouching: true }), spread({}, { lean: -1 }),
    spread({ exposure: 0 })]) assert.ok(value > spread());
});

test("pressure needs an observation of the action, injury or sustained camping", () => {
  const a = unit(1), player = { pos: v(), eye: v(0, 1.68), health: 100, maxHealth: 100 };
  for (let tick = 0; tick < 35; tick++) observePlayer(a, player, {}, tick / 10);
  assert.equal(a.pressureUntil, -Infinity);
  observePlayer(a, player, {}, 3.5);
  assert.ok(a.pressureUntil > 3.5);
  for (const [state, health] of [["reloading", 100], ["using", 100], ["idle", 29]]) {
    resetPerception(a);
    observePlayer(a, { ...player, health }, { state }, 10);
    assert.ok(a.pressureUntil > 10);
  }
});

test("sounds snapshot their origin, respect hearing range and never override a newer sighting", () => {
  const a = unit(1), origin = v(6);
  a.los = false;
  queueSound(a, origin, 3, 0, () => 0.5);
  assert.equal(a.pendingSound, null);
  queueSound(a, origin, 8, 0, () => 0.5);
  origin.x = 80;
  assert.equal(deliverSound(a, 0.1), false);
  assert.equal(deliverSound(a, 0.6), true);
  assert.equal(a.lastKnown.x, 6);
  queueSound(a, v(2), 8, 1, () => 0.5);
  observePlayer(a, { pos: v(5), eye: v(5, 1.68) }, {}, 1.1);
  assert.equal(deliverSound(a, 2), false);
  assert.equal(a.lastKnown.x, 5);
});

test("regular field team hands off suppression during reload and stops bounding after contact loss", () => {
  const rifle = unit(1), scout = unit(2, 2), third = unit(3, -2);
  rifle.archetype = "raider";
  const team = [rifle, scout, third];
  const tactics = createSquadTactics({ physics: field() }, team, () => 0);
  tactics.update(0.2);
  assert.equal(rifle.squadOrder, "suppress");
  assert.equal(tactics.states.get(rifle.fieldTeam).phase, "prepare");
  assert.equal(scout.squadOrder, "hold");
  rifle.es = "tele";
  tactics.update(0.21);
  assert.ok([scout, third].every(e => e.squadOrder === "flank"));
  assert.ok(scout.squadGoal.distanceTo(third.squadGoal) > 6);
  rifle.reloadLeft = 1;
  tactics.update(0.21);
  assert.equal(scout.squadOrder, "suppress");
  assert.ok(team.every(e => !e.squadId), "raid's regular-enemy count relies on an empty squadId");
  for (const e of team) e.los = false;
  tactics.update(0.21);
  assert.equal(tactics.states.get(rifle.fieldTeam).phase, "search");
  assert.ok(team.every(e => !e.squadGoal));
});

test("wounded commander withdraws while a guard takes the supporting lane", () => {
  const leader = unit(1), left = unit(2, -3), right = unit(3, 3);
  for (const unit of [leader, left, right]) unit.squadId = "command";
  Object.assign(leader, { squadRole: "leader", hp: 34, maxHp: 100 });
  left.squadRole = right.squadRole = "guard";
  const tactics = createSquadTactics({ physics: field() }, [leader, left, right], () => 0);
  tactics.update(0.2);
  assert.equal(tactics.states.get("command").phase, "withdraw");
  assert.equal(leader.squadOrder, "withdraw");
  assert.equal(left.squadOrder, "suppress");
  assert.equal(right.squadOrder, "flank");
  assert.ok(right.squadGoal.distanceTo(leader.pos) < 9);
});

test("deferred queries reach every waiting soldier in fixed update order", () => {
  const troops = Array.from({ length: 20 }, (_, i) => unit(i));
  const budget = createQueryBudget(), served = [];
  for (let frame = 0; frame < 20; frame++) {
    budget.beginFrame();
    const grants = troops.filter(soldier => budget.take(soldier));
    assert.equal(grants.length, 1);
    served.push(grants[0].id);
  }
  assert.equal(new Set(served).size, 20);
  troops[0].alive = false;
  budget.beginFrame();
  assert.ok(budget.take(troops[1]));
});
