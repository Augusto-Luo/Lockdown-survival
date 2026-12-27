import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "../src/vendor/three-r180.js";
import { createOperator, gaitFoot, updateHumanShell } from "../src/enemies/human-shells.js";
import { OPERATOR_STYLES } from "../src/enemies/operator-mesh.js";
import { arena } from "./bounty-arena.mjs";

const step = 1 / 60;
const world = bone => bone.getWorldPosition(new Vector3());

function actor(style = "warden") {
  const human = createOperator({ id: "motion", style, team: "alpha" });
  const enemy = { pos: new Vector3(), alive: true, mode: "engage", yaw: 0, hp: 100, anim: {} };
  function tick(frames = 1) {
    for (let i = 0; i < frames; i++) updateHumanShell(human, step, enemy);
  }
  tick(60);
  return { human, bones: human.bones, enemy, tick };
}

test("local and remote casualties keep their size, settle even when stationary, and retain the low target", async () => {
  const { enemies, events } = await arena([], 53, true);
  for (const remote of [false, true]) {
    const body = enemies.spawn("hound", new Vector3(2, 0, 3));
    const human = body.rig.human;
    if (remote) body.remote = { drive: () => true };
    const scale = body.rig.group.scale.clone();
    events.emit("enemy:fire", { enemy: body });
    assert.equal(human.recoil, 1);
    body.setDowned(true);
    for (let frame = 0; frame < 60; frame++) {
      body._update(step);
      assert.ok(body.rig.group.scale.equals(scale));
      assert.equal(body.headPos.y, 0.55);
      assert.equal(human.rifle.userData.flash.visible, false);
    }
    assert.ok(world(human.bones.head).y < 0.7);
    body.setDowned(false);
    // Keep the seat externally driven, without running navigation or combat.
    body.remote = { drive: () => true };
    body._update(step);
    assert.ok(world(human.bones.head).y < 0.7);
    assert.ok(body.headPos.y > 1.5);
    for (let frame = 0; frame < 60; frame++) body._update(step);
    assert.ok(world(human.bones.head).y > 1.55);
  }
});

test("all operator and garrison rigs kneel, brace and recover without bone scaling", () => {
  for (const style of Object.keys(OPERATOR_STYLES)) {
    const { human, bones, enemy, tick } = actor(style);
    enemy.downed = true;
    enemy.anim.crouch = 1;
    let previous = world(bones.head);
    for (let frame = 1; frame <= 110; frame++) {
      if (frame === 51) {
        enemy.downed = false;
        enemy.anim.crouch = 0;
      }
      tick();
      const head = world(bones.head);
      assert.ok(head.distanceTo(previous) < 0.09, style);
      previous = head;
      for (const bone of bones.list) assert.deepEqual(bone.scale.toArray(), [1, 1, 1]);
      if (frame === 14) {
        assert.ok(world(bones.legs.L.shin).y < 0.2);
        assert.ok(world(bones.legs.R.shin).y > 0.3);
      }
      if (frame === 50) {
        assert.ok(head.y > 0.43 && head.y < 0.66);
        assert.ok(world(bones.arms.L.hand).y < 0.12);
        assert.ok(world(bones.arms.R.hand).distanceTo(world(human.rifle)) < 0.01);
      }
    }
    assert.ok(previous.y > 1.55);
  }
});

test("crawl transfers weight between opposite limbs, then a finishing hit settles in place", () => {
  const { human, bones, enemy, tick } = actor("vulture");
  enemy.downed = true;
  tick(50);
  let left = false, right = false;
  for (let frame = 0; frame < 90; frame++) {
    enemy.pos.z += step;
    tick();
    const handL = world(bones.arms.L.hand).y, handR = world(bones.arms.R.hand).y;
    left ||= handL > 0.16 && handR < 0.12 && world(bones.legs.L.shin).y > 0.14;
    right ||= handR > 0.17 && handL < 0.11 && world(bones.legs.R.shin).y > 0.14;
  }
  assert.ok(left && right);
  const hip = world(bones.pelvis);
  enemy.alive = false;
  enemy.archetype = "scav"; // detached seat can still carry the underlying NPC archetype
  for (let frame = 0; frame < 80; frame++) {
    tick();
    assert.ok(world(bones.pelvis).y <= hip.y + 1e-6);
    assert.ok(world(bones.head).y < 0.7);
    assert.equal(human.style, "vulture");
  }
  assert.ok(world(bones.head).y < 0.35);
  assert.ok(world(human.rifle).y < 0.1);
  enemy.alive = true;
  enemy.downed = false;
  tick();
  assert.equal(human.style, "scav");
  assert.ok(world(bones.head).y > 1.5);
});

test("the foot rolls continuously and a wraparound turn settles without spinning", () => {
  for (const seam of [0.6, 1]) {
    const before = gaitFoot({}, seam - 0.0001, 0.6, 0.7, 0.1);
    const after = gaitFoot({}, seam + 0.0001, 0.6, 0.7, 0.1);
    assert.ok(Math.abs(before.pitch - after.pitch) < 0.001);
  }
  const { human, enemy, tick } = actor("heavy");
  enemy.yaw = Math.PI - 0.01;
  tick(90);
  enemy.yaw = -Math.PI + 0.01;
  tick();
  assert.ok(human.turn > 0 && human.turn < 0.3);
  tick(60);
  assert.ok(human.turn < 0.001);
});

test("a second knock during recovery continues from the current pose", () => {
  const { bones, enemy, tick } = actor("ghost");
  enemy.downed = true;
  tick(60);
  enemy.downed = false;
  tick(32);
  const head = world(bones.head);
  enemy.downed = true;
  tick();
  assert.ok(world(bones.head).distanceTo(head) < 0.09);
  tick(60);
  assert.ok(world(bones.head).y < 0.65);
});
