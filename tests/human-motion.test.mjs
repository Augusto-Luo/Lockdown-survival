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

test("squad operators load the forward knee without moving their boots when aiming", () => {
  for (const team of ["alpha", "hounds"]) {
    for (const style of ["warden", "ghost", "quartermaster", "vanguard", "sentinel", "vulture"]) {
      const h = createOperator({ style, team });
      const enemy = { alive: true, mode: "patrol", pos: new Vector3() };
      const legs = Object.values(h.bones.legs);
      const local = bone => h.body.worldToLocal(world(bone));
      const ankles = [];
      let readyHeight;
      for (let frame = 0; frame < 240; frame++) {
        if (frame === 120) enemy.mode = "engage";
        updateHumanShell(h, step, enemy);
        if (!frame) readyHeight = h.bones.pelvis.position.y;
        for (const [index, leg] of legs.entries()) {
          const foot = local(leg.foot);
          const hip = local(leg.thigh), knee = local(leg.shin);
          if (!frame) ankles.push(foot);
          assert.ok(Math.abs(foot.y - 0.09) < 1e-5);
          assert.ok(foot.distanceTo(ankles[index]) < 1e-5, style + " skate");
          assert.ok(hip.sub(knee).angleTo(knee.sub(foot)) > 0.2, style + " locked knee");
          assert.ok(h.lastReachError < 0.001);
        }
      }
      const lead = local(h.bones.legs.R.foot), rear = local(h.bones.legs.L.foot);
      assert.ok(lead.x - rear.x > 0.32 && rear.z - lead.z > 0.4);
      assert.ok(h.bones.pelvis.position.y < readyHeight - 0.006);
      assert.ok(h.bones.pelvis.position.x > 0 && h.bones.pelvis.position.z < 0);
    }
  }
});

test("a forward step releases the rear boot first and a stop replants both feet", () => {
  const { human, bones, enemy, tick } = actor("vanguard");
  const feet = [bones.legs.L.foot, bones.legs.R.foot];
  const sample = () => feet.map(b => world(b).add(enemy.pos));
  const start = sample();
  for (let frame = 0; frame < 120; frame++) {
    enemy.pos.z += 1.5 * step;
    tick();
    if (frame === 5) {
      const [swing, support] = sample();
      assert.ok(swing.y > 0.12);
      assert.ok(support.distanceTo(start[1]) < 1e-5);
    }
  }
  tick(23);
  const stop = sample();
  for (let frame = 0; frame < 80; frame++) {
    tick();
    sample().forEach((foot, i) => {
      assert.ok(stop[i].distanceTo(foot) < 0.001);
      assert.ok(Math.abs(foot.z - enemy.pos.z - start[i].z) < 0.001);
    });
  }
});
