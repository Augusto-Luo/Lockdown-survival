// How a body goes for good (src/effects/dissolve.js; drone.js has the timing, enemies.js the pool):
// it sags, comes apart into blocks, and is back in the pool, whole, when the last of them is gone.
import assert from "node:assert/strict";
import test from "node:test";
import { DISSOLVE, frontDistance } from "../src/effects/dissolve.js";
import { applyEnemyDifficulty } from "../src/enemies/difficulty.js";
import { operatorMaterial } from "../src/enemies/operator-mesh.js";
import { PerspectiveCamera } from "../src/vendor/three-r180.js";
import { arena, v } from "./bounty-arena.mjs";

const STEP = 1 / 60, BLOCKS = DISSOLVE.body + DISSOLVE.gun, STRIDE = 20;
const END = DISSOLVE.delay + DISSOLVE.length;

async function field() {
  const context = await arena([], 53, true), { enemies } = context, { dissolve } = enemies.debug;
  dissolve.mesh.onAfterRender(); // the first frame has been drawn (it is there for that one, empty)
  const told = [], killed = [];
  let clock = 0;
  context.events.on("enemy:killed", ({ enemy }) => killed.push([enemy, clock]));
  context.events.on("enemy:dissolve", ({ enemy, pos }) => told.push([enemy, clock, pos]));
  const run = (seconds) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      clock += STEP;
      enemies.update(STEP);
    }
  };
  const guard = (x = 0, z = 0, grade = "raider") => {
    const unit = enemies.spawn("hound", v(x, 0, z), { passive: true, yaw: 0 });
    applyEnemyDifficulty(unit, grade);
    return unit;
  };
  const shoot = (unit, dir = v(1), y = 1.3) => unit.damage(9999, unit.pos.clone().setY(unit.pos.y + unit.hover + y), dir, "body");
  // the blocks of one body, as they were written
  const blocks = (slot = 0) => {
    const from = dissolve.mesh.geometry.attributes.aFrom.data.array, list = [];
    for (let i = 0; i < BLOCKS; i++) {
      const b = from.subarray((slot * BLOCKS + i) * STRIDE, (slot * BLOCKS + i + 1) * STRIDE);
      if (b[19] > 0) list.push({ x: b[0], y: b[1], z: b[2], at: b[3], vx: b[4], vy: b[5], vz: b[6], rest: b[7], size: [b[8], b[9], b[10]], roll: b[16], until: b[19] });
    }
    return list;
  };
  return { context, enemies, dissolve, told, killed, run, guard, shoot, blocks, now: () => clock };
}

test("a death: told at once, apart after the delay, nothing left and back in the pool at the end", async () => {
  const { enemies, dissolve, told, killed, run, guard, shoot, blocks } = await field();
  const unit = guard(), { human } = unit.rig;
  run(0.5);
  shoot(unit);
  assert.equal(killed.length, 1, "enemy:killed comes with the shot");
  assert.equal(told.length, 0);
  assert.equal(human.skin.material, operatorMaterial(), "it is whole while it gives way");
  const standing = human.bones.pelvis.position.y;
  run(DISSOLVE.delay - 0.05);
  assert.equal(told.length, 0);
  assert.ok(human.bones.pelvis.position.y < standing - 0.2, "its knees have gone");
  run(0.1);
  assert.equal(told.length, 1);
  assert.equal(told[0][0], unit);
  assert.ok(Math.abs(told[0][1] - killed[0][1] - DISSOLVE.delay) < 2 * STEP, "DISSOLVE.delay after enemy:killed");
  assert.equal(told[0][2], unit.pos);
  assert.notEqual(human.skin.material, operatorMaterial(), "it wears away in a copy of its material");
  assert.equal(dissolve.mesh.visible, true);
  const held = human.bones.pelvis.position.clone(), at = unit.pos.clone();
  run(DISSOLVE.spread / 2);
  assert.ok(human.skin.visible, "half of it is still there");
  assert.ok(held.equals(human.bones.pelvis.position) && at.equals(unit.pos), "and it does not move: the blocks were taken from this pose");
  run(DISSOLVE.spread / 2);
  assert.equal(human.skin.visible, false);
  assert.equal(human.rifle.visible, false, "its gun went with it");
  assert.equal(blocks().length, BLOCKS);
  assert.ok(enemies.list.includes(unit) && unit.pos.y === 0, "nothing sinks into the ground");
  run(END - DISSOLVE.delay - DISSOLVE.spread - 0.15);
  assert.ok(unit.active);
  run(0.2);
  assert.equal(unit.active, false);
  assert.equal(enemies.list.length, 0);
  assert.equal(enemies.debug.wrecks.length, 0);
  run(0.1);
  assert.equal(dissolve.mesh.visible, false, "no draw when nobody is dying");
  run(3);
  assert.equal(told.length, 1, "told once");
  assert.ok(END >= 2.4 && END <= 3);
});

test("the blocks start on the body as it stands, let go as the front passes, and stop lying on the ground", async () => {
  const { context, run, guard, shoot, blocks, dissolve } = await field();
  context.physics.groundHeight = (x) => x > 0.45 ? -1 : 0; // a ledge on the far side
  context.physics.raycast = (_from, dir, far) => dir.z > 0.9 && far > 0.7 ? { dist: 0.7 } : null; // a wall in front
  const unit = guard();
  run(0.5);
  shoot(unit, v(1));
  run(DISSOLVE.delay + STEP);
  const list = blocks(), start = dissolve.slots[0].at;
  assert.equal(list.length, BLOCKS);
  const tall = Math.max(...list.map((b) => b.y)) - Math.min(...list.map((b) => b.y));
  assert.ok(tall > 1.1 && tall < 1.9, `the outline of a body on its knees: ${tall.toFixed(2)} m`);
  assert.ok(new Set(list.map((b) => b.at.toFixed(3))).size > 100, "one after the other");
  for (const b of list) {
    assert.ok(b.at >= start && b.at <= start + DISSOLVE.spread + 1e-4);
    assert.ok(b.until - start >= DISSOLVE.life[0] - 1e-4 && b.until - start <= DISSOLVE.length + 1e-4);
    assert.ok(b.until - DISSOLVE.fade > b.at + 0.5, "it is seen whole before it fades");
    assert.ok(b.size.every((side) => side > 0.012 && side <= DISSOLVE.size[1] * 1.001));
    // whole quarter turns, so the side it stands on is flat on one of the two floors
    const turns = b.roll / (Math.PI / 2), half = (Math.round(turns) % 2 ? b.size[2] : b.size[1]) / 2;
    assert.ok(Math.abs(turns - Math.round(turns)) < 1e-5);
    assert.ok([0, -1].some((floor) => Math.abs(b.rest - floor - half) < 1e-5), `rests at ${b.rest}`);
  }
  assert.ok(list.some((b) => b.rest < -0.5), "some go over the ledge");
  // near where it was hit they go first and hardest; all in all they go with the shot
  const body = list.slice(0, DISSOLVE.body).sort((a, b) => a.at - b.at), mean = (part, key) => part.reduce((sum, b) => sum + b[key], 0) / part.length;
  assert.ok(mean(body.slice(0, 70), "vx") > mean(body.slice(-70), "vx") + 0.5);
  assert.ok(mean(body, "vx") > 0.8 && Math.abs(mean(body, "vz")) < 0.4);
  // none of them ends up in the wall
  for (const b of list) {
    const hit = Math.sqrt(b.vy ** 2 + 2 * 9.8 * Math.max(0, b.y - Math.max(b.rest, 0))), t = (b.vy + hit) / 9.8;
    if (Math.abs(b.vx) < b.vz * 0.4) assert.ok(b.z + b.vz * t < 0.95, `z ${b.z + b.vz * t}`);
  }
  // the shader holds the same front: a cell further off is never reached much before a nearer one
  const chest = v(0, 1.3, 0);
  assert.ok(frontDistance(0, 1.3, 0, chest) < 0.15 && frontDistance(0, 0.1, 0.1, chest) > 1);
});

test("killed without a shot it goes from the feet up", async () => {
  const { run, guard, blocks } = await field();
  const unit = guard();
  run(0.5);
  unit.die("bleed");
  run(DISSOLVE.delay + STEP);
  const list = blocks().slice(0, DISSOLVE.body).sort((a, b) => a.at - b.at);
  const height = (part) => part.reduce((sum, b) => sum + b.y, 0) / part.length;
  assert.ok(height(list.slice(0, 60)) + 0.5 < height(list.slice(-60)));
});

test("one that hangs falls first, and comes apart where it lands", async () => {
  const { run, guard, shoot, told, now } = await field();
  const unit = guard();
  unit.hang = { asleep: true, wait: 0, t: 0, v: 0, by: null, seed: 0.4, kind: 0, limp: 1, jolt: 0, weight: 1, from: 2 };
  unit.hover = 2;
  unit.poseHanging();
  shoot(unit);
  const shot = now();
  while (unit.hover > 0) run(STEP);
  const down = now();
  assert.ok(down - shot > 0.3);
  assert.equal(told.length, 0);
  run(DISSOLVE.delay + STEP);
  assert.equal(told.length, 1);
  assert.ok(Math.abs(told[0][1] - down - DISSOLVE.delay) < 2 * STEP);
});

test("going down is not dying", async () => {
  const { run, guard, told, blocks, dissolve } = await field();
  const unit = guard();
  run(0.3);
  unit.setDowned(true);
  run(3);
  assert.equal(told.length, 0);
  assert.equal(dissolve.mesh.visible, false);
  assert.equal(unit.rig.human.skin.material, operatorMaterial());
  unit.setDowned(false);
  run(1);
  assert.ok(unit.alive && unit.rig.human.skin.visible);
  unit.setDowned(true);
  run(1);
  unit.die("bleed");
  run(DISSOLVE.delay + STEP);
  assert.equal(told.length, 1);
  assert.ok(Math.max(...blocks().map((b) => b.y)) < 0.8, "it never got up again: it goes as it lay");
});

// The pool gives out the most rested body first: the others go out and come back until it is this one's turn.
function useAgain(enemies, unit) {
  const others = [];
  for (;;) {
    const body = enemies.spawn("hound", v(2), { passive: true });
    if (body === unit) break;
    others.push(body);
  }
  others.forEach((body) => enemies.debug.ctx.retire(body));
  return unit;
}

test("a used body is whole again, and nobody else ever wore its holes", async () => {
  const { enemies, run, guard, shoot } = await field();
  const shared = operatorMaterial(), before = { side: shared.side, key: shared.customProgramCacheKey(), compile: shared.onBeforeCompile, transparent: shared.transparent };
  const other = guard(6), unit = guard(), { human } = unit.rig;
  run(0.3);
  shoot(unit);
  run(DISSOLVE.delay + DISSOLVE.spread / 2);
  assert.equal(other.rig.human.skin.material, shared);
  // taken back in the middle of it, or after it: the same
  for (const wait of [0, END]) {
    run(wait);
    if (unit.active) enemies.debug.ctx.retire(unit);
    const again = useAgain(enemies, unit);
    for (let i = 0; i < 2; i++) {
      assert.equal(human.skin.material, shared);
      assert.ok(human.skin.visible && human.skin.castShadow && human.rifle.visible && unit.rig.group.visible);
      run(0.7); // the old blocks may still be in the air: they do not touch it
    }
    assert.ok(human.bones.pelvis.position.y > 0.7, "on its feet");
    applyEnemyDifficulty(again, "raider");
    shoot(again);
  }
  assert.deepEqual({ side: shared.side, key: shared.customProgramCacheKey(), compile: shared.onBeforeCompile, transparent: shared.transparent }, before);
});

test("at most a set number at once: the oldest is cut short, and still told", async () => {
  const { enemies, dissolve, run, guard, shoot, told } = await field();
  const units = Array.from({ length: DISSOLVE.bodies + 3 }, (_, i) => guard(i * 2));
  run(0.2);
  units.forEach((unit) => {
    shoot(unit);
    run(2 * STEP);
  });
  assert.equal(enemies.debug.wrecks.length, DISSOLVE.bodies);
  assert.deepEqual(units.map((unit) => unit.active), units.map((_, i) => i >= 3));
  run(DISSOLVE.delay + STEP);
  assert.equal(dissolve.mesh.geometry.instanceCount, DISSOLVE.bodies * BLOCKS);
  // an earlier one's place is taken while its blocks still lie there
  const late = guard(-4);
  run(1);
  const oldest = dissolve.slots.reduce((a, b) => a.at <= b.at ? a : b);
  shoot(late);
  run(DISSOLVE.delay + STEP);
  assert.equal(oldest.human, late.rig.human);
  assert.equal(dissolve.mesh.geometry.instanceCount, DISSOLVE.bodies * BLOCKS);
  run(END);
  assert.equal(enemies.list.length, 0);
  assert.equal(told.length, units.length + 1, "once for every death"); // (the late one is a used body)
  assert.ok(units.every((unit) => told.some(([enemy]) => enemy === unit)));
});

test("too far away there is nothing to throw about; a match that ends says nothing", async () => {
  const { context, enemies, dissolve, run, guard, shoot, told } = await field();
  context.camera = new PerspectiveCamera(74, 16 / 9, 0.1, 400);
  context.camera.position.set(0, 1.7, DISSOLVE.far + 5);
  context.camera.updateMatrixWorld();
  const unit = guard();
  run(0.2);
  shoot(unit);
  run(DISSOLVE.delay + 2 * STEP);
  assert.equal(told.length, 1, "what it leaves behind is there all the same");
  assert.equal(dissolve.mesh.visible, false);
  assert.ok(unit.active, "it wears away");
  run(DISSOLVE.spread + STEP);
  assert.equal(unit.active, false);
  context.camera.fov = 20; // through a scope
  context.camera.updateProjectionMatrix();
  shoot(guard(1));
  run(DISSOLVE.delay + 2 * STEP);
  assert.equal(dissolve.mesh.visible, true);
  shoot(guard(3));
  run(0.1);
  enemies.clear();
  assert.equal(dissolve.mesh.visible, false);
  run(1);
  assert.equal(told.length, 2);
});

test("the pool gives out the most rested body, and one whose seat is still empty last of all", async () => {
  const { enemies, run, guard, told } = await field();
  const [first, second, third] = [guard(), guard(3), guard(6)];
  run(0.1);
  for (const unit of [first, second, third]) {
    unit.die("bot");
    run(0.2);
  }
  first.hunt = { id: "alpha-1" }; // 3v3 对抗: the roster entry holds this body until its seat is put back
  run(END);
  assert.equal(enemies.list.length, 0);
  // whoever still has one of them in mind does not see it get up again as somebody else
  const order = [];
  for (let unit; (unit = enemies.spawn("hound", v(0, 0, order.length), { passive: true }));) order.push(unit);
  assert.equal(new Set(order).size, order.length);
  assert.deepEqual(order.slice(-3).map((unit) => [first, second, third].indexOf(unit)), [1, 2, 0]);
  assert.equal(told.length, 3, "going back to the pool afterwards says nothing more");
  // a new match starts with all of them rested
  enemies.clear();
  assert.equal(guard(), first);
});

test("what warms it up waits for the player's camera: the reflection probe draws first, to another kind of target", async () => {
  const context = await arena([], 53, true), { dissolve } = context.enemies.debug;
  context.camera = new PerspectiveCamera();
  const drawn = [dissolve.mesh, ...dissolve.mesh.parent.children.filter((child) => child.name === "fx_dissolve_warm")];
  assert.ok(drawn.length > 1);
  const pass = (camera) => {
    for (const mesh of drawn) mesh.onAfterRender(null, null, camera);
    context.enemies.update(STEP);
    return [dissolve.mesh.visible, dissolve.mesh.parent.children.filter((child) => child.name === "fx_dissolve_warm").length];
  };
  assert.deepEqual(pass(new PerspectiveCamera()), [true, drawn.length - 1]);
  assert.deepEqual(pass(context.camera), [false, 0]);
});
