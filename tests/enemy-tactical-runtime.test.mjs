import test from "node:test";
import assert from "node:assert/strict";
import { Scene, Vector3 } from "../src/vendor/three-r180.js";
import { FALLBACKS } from "../src/core/fallbacks.js";
import { createEventBus } from "../src/core/events.js";
import { createEnemies } from "../src/enemies/enemies.js";
import { applyEnemyDifficulty } from "../src/enemies/difficulty.js";

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
async function arena() {
  const context = {
    params: {}, events: createEventBus(), scene: new Scene(), mats: FALLBACKS.mats(),
    fx: FALLBACKS.fx(), audio: FALLBACKS.audio(), render: {}, level: { coverPoints: [] },
    physics: { groundHeight: () => 0, lineOfSight: () => true, raycast: () => null,
      nav: { isWalkable: () => true, canReach: () => true, findPath: (_a, b) => [b.clone()] } },
    player: { pos: v(0, 0, 12), eye: v(0, 1.68, 12), vel: v(), alive: true, damage() {} },
    combat: { enemyShot: () => false },
  };
  context.enemies = await createEnemies(context);
  const spawn = (pos = v(), role = "raider", options = {}) =>
    applyEnemyDifficulty(context.enemies.spawn("hound", pos, { yaw: 0, patrolRadius: 0, ...options }), role);
  const step = (frames, after) => {
    for (let i = 0; i < frames; i++) {
      context.enemies.update(1 / 60);
      after?.(i);
    }
  };
  return { context, spawn, step };
}

// Thin panel between a hidden station and the player, with open space on both
// sides. The same intersection governs perception, planning and muzzle checks.
function panelClear(a, b) {
  const t = (2.5 - a.z) / (b.z - a.z);
  if (!(t >= 0 && t <= 1)) return true;
  return Math.abs(a.x + (b.x - a.x) * t) > 1.05;
}

test("a soldier takes real cover, pauses, peeks through a clear lane, fires and returns", async () => {
  const { context, spawn, step } = await arena();
  context.level.coverPoints = [v()];
  context.physics.lineOfSight = panelClear;
  const soldier = spawn(v(3));
  const states = [], fires = [];
  context.events.on("enemy:fire", ({ pos }) => {
    assert.ok(panelClear(pos, context.player.eye));
    fires.push(context.enemies.debug.ctx.t);
  });
  step(390, () => {
    if (states.at(-1) !== soldier.es) states.push(soldier.es);
    for (const key of ["crouch", "reload", "stagger", "melee", "throwing"]) {
      assert.ok(soldier.anim[key] >= 0 && soldier.anim[key] <= 1, key);
    }
    assert.ok([-1, 0, 1].includes(soldier.anim.peek));
    if (soldier.es === "hidden") assert.ok(soldier.anim.cover && !panelClear(soldier.pos, context.player.eye));
  });
  assert.ok(fires.length > 0, states.join(" "));
  assert.match(states.join(" "), /toCover hidden peek aim tele burst toCover hidden/);
});

test("a fresh shot checks its muzzle even when the sense timer still says visible", async () => {
  const { context, spawn, step } = await arena();
  const enemy = spawn();
  step(20);
  const remembered = enemy.lastKnown.clone();
  context.player.pos.x = context.player.eye.x = 5;
  context.physics.lineOfSight = () => false;
  enemy.mode = enemy.modeSeen = "engage";
  enemy.senseT = 0.09;
  enemy.es = "burst";
  enemy.shots = 1;
  enemy.esT = 0;
  enemy.hasToken = true;
  context.enemies.debug.ctx.tokens = 1;
  let shots = 0;
  context.events.on("enemy:fire", () => shots++);
  step(1);
  assert.equal(shots, 0);
  assert.equal(enemy.hasToken, false);
  assert.deepEqual(enemy.lastKnown, remembered);
  assert.notEqual(enemy.es, "burst");
});

test("reload and hit animations progress, prohibit firing, and reset on pool reuse", async () => {
  const { context, spawn, step } = await arena();
  const enemy = spawn();
  let reloadFrames = 0, previous = 0;
  context.events.on("enemy:fire", () => assert.equal(enemy.reloadLeft, 0));
  step(650, () => {
    if (enemy.anim.reload) {
      assert.ok(enemy.anim.reload >= previous);
      reloadFrames++;
    }
    previous = enemy.anim.reload;
  });
  assert.ok(reloadFrames >= 90);
  enemy.damage(3, enemy.pos, null, "body");
  assert.equal(enemy.anim.stagger, 1);
  step(10);
  assert.ok(enemy.anim.stagger > 0 && enemy.anim.stagger < 1);
  context.enemies.clear();
  assert.equal(spawn(), enemy);
  assert.deepEqual(enemy.anim, { crouch: 0, sprint: false, reload: 0, stagger: 0,
    melee: 0, cover: false, peek: 0, throwing: 0 });
});

test("weapon, footstep and loot cues reach a hidden listener after delay, and sight can be reacquired", async () => {
  for (const cue of ["fire", "step", "search"]) {
    const { context, spawn, step } = await arena();
    context.physics.lineOfSight = () => false;
    const listener = spawn(v(0, 0, 6));
    const spawnPos = listener.pos.clone();
    if (cue === "fire") context.events.emit("weapon:fire", { origin: context.player.eye });
    if (cue === "step") context.events.emit("player:step", { pos: context.player.pos });
    if (cue === "search") context.raid = { search: { target: { pos: context.player.pos.clone() } } };
    step(5);
    assert.deepEqual(listener.pos, spawnPos);
    assert.deepEqual(listener.lastKnown, spawnPos);
    step(38);
    assert.ok(listener.lastKnown.distanceTo(context.player.pos) < 1);
    assert.equal(listener.los, false);
    assert.equal(listener.mode, "investigate");
    context.physics.lineOfSight = () => true;
    step(70);
    assert.equal(listener.mode, "engage");
  }
});

test("capsule stalls trigger a reachable sidestep and replans stay within the shared frame budget", async () => {
  const { context, spawn, step } = await arena();
  context.physics.lineOfSight = () => false;
  context.physics.moveCapsule = () => {};
  let calls = 0, maxCalls = 0;
  const paths = [];
  context.physics.nav.findPath = (from, to) => {
    calls++;
    paths.push({ from: from.clone(), to: to.clone() });
    return [to.clone()];
  };
  for (let i = 0; i < 14; i++) spawn(v(3 * i - 18), "raider", {
    state: "alert", target: v(0, 0, 12),
  });
  step(200, () => {
    maxCalls = Math.max(maxCalls, calls);
    calls = 0;
  });
  assert.equal(maxCalls, 1);
  assert.ok(paths.some(p => p.to.distanceTo(p.from) > 1.8 && p.to.distanceTo(p.from) < 2.6));
  assert.ok(paths.length < 14 * 8);
});

test("visible reloads produce a longer forward bound than firing at an alert target", async () => {
  async function approach(state) {
    const { context, spawn, step } = await arena();
    context.player.pos.z = context.player.eye.z = 21;
    context.weapon = { state };
    const soldier = spawn();
    step(90);
    return soldier.pos.z;
  }
  assert.ok(await approach("reloading") > await approach("idle") + 1.5);
});

test("a local casualty alerts the survivors to the incident without revealing a concealed attacker", async () => {
  const { context, spawn, step } = await arena();
  context.physics.lineOfSight = () => false;
  const dead = spawn(), near = spawn(v(4)), far = spawn(v(35));
  dead.damage(10000, dead.pos, null, "body");
  step(2);
  assert.ok(near.casualtyUntil > context.enemies.debug.ctx.t);
  assert.equal(near.mode, "investigate");
  assert.ok(near.lastKnown.distanceTo(dead.pos) < 0.2);
  assert.ok(near.lastKnown.distanceTo(context.player.pos) > 10);
  assert.equal(far.mode, "patrol");
});

test("a hidden player crossing the pursuit radius cannot redirect a soldier or erase its sighting", async () => {
  const { context, spawn, step } = await arena();
  const soldier = spawn();
  step(50);
  const known = soldier.lastKnown.clone();
  context.physics.lineOfSight = () => false;
  context.player.pos.x = context.player.eye.x = 100;
  step(120);
  assert.deepEqual(soldier.lastKnown, known);
  assert.notEqual(soldier.mode, "patrol");
  assert.ok(soldier.goal.distanceTo(known) < 8);
});
