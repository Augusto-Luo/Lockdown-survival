import test from "node:test";
import assert from "node:assert/strict";
import { Group, Quaternion, Vector3 } from "../src/vendor/three-r180.js";
import { attachHumanShell, createOperator, gaitFoot, solveLimb, updateHumanShell } from "../src/enemies/human-shells.js";

const STEP = 1 / 60;
const makeEnemy = (extra = {}) => ({
  alive: true, mode: "patrol", flare: 0, hp: 100, pos: new Vector3(), yaw: 0,
  tyaw: 0, tpitch: 0, hyaw: 0, hpitch: 0, ...extra,
});
const world = (object) => object.getWorldPosition(new Vector3());

function stage(human) {
  const scene = new Group();
  scene.add(human.group);
  return () => scene.updateMatrixWorld(true);
}

test("the bladed shoulder chain preserves aim, stock side and bone lengths", () => {
  const group = new Group(), mesh = new Group(), extraMesh = new Group();
  group.add(mesh, extraMesh);
  const human = attachHumanShell({ group, mesh, extraMesh }, { id: "test", style: "raider" });
  assert.equal(mesh.visible, false);
  const enemy = makeEnemy({ mode: "engage", tyaw: 0.3, hyaw: 0.1 });
  for (let i = 0; i < 300; i++) updateHumanShell(human, STEP, enemy);
  assert.equal(human.rifle.parent, human.body);
  assert.ok(Math.abs(human.aim - 1) < 1e-6);
  assert.ok(human.pose.stock.z > 0.2);
  assert.ok(human.lastReachError < 1e-3);
  const torsoYaw = human.bones.pelvis.rotation.y + human.bones.spine.rotation.y + human.bones.chest.rotation.y;
  assert.ok(Math.abs(torsoYaw - (enemy.tyaw - 0.28)) < 1e-3);
  const barrel = new Vector3(0, 0, -1).applyQuaternion(human.rifle.quaternion);
  const target = new Vector3(1, 0, 0).applyAxisAngle(new Vector3(0, 1, 0), enemy.tyaw);
  assert.ok(barrel.dot(target) > 0.9999);
  for (const arm of Object.values(human.bones.arms)) {
    assert.deepEqual(arm.upper.scale.toArray(), [1, 1, 1]);
    assert.deepEqual(arm.fore.scale.toArray(), [1, 1, 1]);
  }
});

test("both hands stay on the weapon through every living clip", () => {
  const human = createOperator();
  const update = stage(human);
  const enemy = makeEnemy();
  const clips = [
    ["idle", () => {}],
    ["walk", () => { enemy.pos.z += 1.5 * STEP; }],
    ["run", () => { enemy.pos.z += 5.5 * STEP; }],
    ["strafe", () => { enemy.pos.x += 1.4 * STEP; }],
    ["aim", () => { enemy.mode = "engage"; enemy.tyaw = -0.6; enemy.tpitch = 0.3; }],
    ["fire", () => { enemy.flare = 1; }],
    ["crouch", () => { enemy.flare = 0; enemy.anim = { crouch: 1, peek: 1 }; }],
    ["melee", () => { enemy.anim = {}; enemy.es = "lunge"; }],
  ];
  for (const [name, drive] of clips) {
    for (let i = 0; i < 90; i++) {
      drive();
      updateHumanShell(human, STEP, enemy);
      assert.ok(human.lastReachError < 1e-3, `${name}: arm over-extended by ${human.lastReachError}`);
    }
    update();
    const grip = world(human.rifle);
    const hand = world(human.bones.arms.R.hand);
    assert.ok(hand.distanceTo(grip) < 0.02, `${name}: firing hand left the grip`);
    for (const leg of Object.values(human.bones.legs)) {
      assert.ok(world(leg.foot).y > 0.03, `${name}: a foot sank into the ground`);
    }
  }
});

test("a planted foot does not slide while the body walks over it", () => {
  const human = createOperator();
  const update = stage(human);
  const enemy = makeEnemy();
  const speed = 1.5;
  let worst = 0;
  let anchor = null;
  for (let i = 0; i < 480; i++) {
    enemy.pos.z += speed * STEP;
    updateHumanShell(human, STEP, enemy);
    if (i < 240) continue; // let the gait blend in
    update();
    // human-local +X is the direction of travel; add the distance walked.
    const foot = world(human.bones.legs.L.foot);
    const planted = foot.y < 0.092;
    const along = foot.z + enemy.pos.z;
    if (planted && anchor != null) worst = Math.max(worst, Math.abs(along - anchor));
    anchor = planted ? (anchor ?? along) : null;
  }
  assert.ok(worst < 0.03, `stance foot slid ${worst.toFixed(3)} m`);
});

test("gait cycle is continuous across the stance/swing seams", () => {
  const a = {}, b = {};
  for (const [before, after] of [[0.5999, 0.6001], [0.9999, 1.0001]]) {
    gaitFoot(a, before, 0.6, 0.7, 0.1);
    gaitFoot(b, after, 0.6, 0.7, 0.1);
    assert.ok(Math.abs(a.along - b.along) < 1e-3);
    assert.ok(Math.abs(a.lift - b.lift) < 1e-3);
  }
});

test("two-bone limb IK keeps segment lengths and clamps over-extension", () => {
  const upper = new Quaternion(), lower = new Quaternion();
  const down = new Vector3(0, -1, 0);
  const origin = new Vector3(0, 0, 0.15);
  const miss = solveLimb(upper, lower, origin, new Vector3(0.3, -0.6, 0.15), new Vector3(1, 0, 0), 0.43, 0.36, down, down);
  assert.equal(miss, 0);
  const knee = down.clone().multiplyScalar(0.43).applyQuaternion(upper).add(origin);
  const ankle = down.clone().multiplyScalar(0.36).applyQuaternion(upper.clone().multiply(lower)).add(knee);
  assert.ok(ankle.distanceTo(new Vector3(0.3, -0.6, 0.15)) < 1e-6);
  assert.ok(knee.x > 0.1, "the knee bends towards the pole");
  assert.ok(solveLimb(upper, lower, origin, new Vector3(0, -3, 0.15), new Vector3(1, 0, 0), 0.43, 0.36, down, down) > 2);
});

test("hits stagger the torso and the pose recovers on its own", () => {
  const human = createOperator();
  const enemy = makeEnemy({ mode: "engage" });
  for (let i = 0; i < 120; i++) updateHumanShell(human, STEP, enemy);
  const rest = human.bones.chest.rotation.z;
  enemy.hp = 60;
  let peak = 0;
  for (let i = 0; i < 20; i++) {
    updateHumanShell(human, STEP, enemy);
    peak = Math.max(peak, human.bones.chest.rotation.z - rest);
  }
  assert.ok(peak > 0.08, "chest snaps back when hit");
  for (let i = 0; i < 120; i++) updateHumanShell(human, STEP, enemy);
  assert.ok(Math.abs(human.bones.chest.rotation.z - rest) < 0.01);
});

test("each death fall ends lying on the ground, and a pooled rig stands back up", () => {
  const seen = new Set();
  for (const dieRoll of [0.3, -0.301, 0.302, -0.303]) {
    const human = createOperator();
    const update = stage(human);
    const enemy = makeEnemy({ mode: "engage", dieRoll });
    for (let i = 0; i < 60; i++) updateHumanShell(human, STEP, enemy);
    enemy.alive = false;
    let previous = null;
    for (let i = 0; i < 150; i++) {
      updateHumanShell(human, STEP, enemy);
      const pelvis = human.bones.pelvis.position;
      if (previous) assert.ok(pelvis.distanceTo(previous) < 0.08, "the fall never teleports between frames");
      previous = pelvis.clone();
    }
    update();
    seen.add(human.deathVariant);
    assert.ok(world(human.bones.pelvis).y < 0.3);
    assert.ok(world(human.bones.head).y < 0.45);
    assert.ok(world(human.rifle).y < 0.12, "the weapon is dropped");
    for (const arm of Object.values(human.bones.arms)) assert.ok(world(arm.hand).y > -0.02 && world(arm.hand).y < 0.4);
    assert.ok(human.headHeight < 0.4);

    enemy.alive = true;
    enemy.hp = 100;
    for (let i = 0; i < 120; i++) updateHumanShell(human, STEP, enemy);
    update();
    assert.ok(Math.abs(world(human.bones.pelvis).y - 0.88) < 0.02);
    assert.ok(human.lastReachError < 1e-3);
  }
  assert.equal(seen.size, 3, "back, front and side falls are all reachable");
});
