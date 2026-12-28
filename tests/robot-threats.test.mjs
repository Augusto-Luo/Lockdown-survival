import test from "node:test";
import assert from "node:assert/strict";
import { Group, Matrix4, PerspectiveCamera } from "../src/vendor/three-r180.js";
import { ROBOT_SPECS } from "../src/enemies/bodies/robot-body.js";
import { createRobotThreats } from "../src/enemies/bodies/robot-threats.js";
import { createOperator, updateHumanShell } from "../src/enemies/human-shells.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { arena, startMatch, v } from "./bounty-arena.mjs";

function cameraAtVisor() {
  const camera = new PerspectiveCamera(75, 16 / 9, 0.1, 400);
  camera.position.set(0, 1.74, 10);
  camera.updateMatrixWorld();
  return camera;
}

test("six robot grades share a depth-tested flare pass and show it only towards the viewer", () => {
  const root = new Group(), camera = cameraAtVisor();
  const grades = Object.keys(ROBOT_SPECS);
  assert.equal(new Set(grades.map(id => ROBOT_SPECS[id].palette.paint)).size, grades.length);
  const threats = createRobotThreats(root, grades.length);
  const batch = root.getObjectByName("robot-threats");
  assert.equal(batch.material.depthTest, true);
  assert.equal(batch.material.depthWrite, false);
  const actors = grades.map(style => createOperator({ id: style, style }));
  actors.forEach(actor => threats.add(actor, camera));
  assert.equal(batch.count, grades.length);
  assert.equal(root.children.length, 1);

  const first = new Matrix4(), second = new Matrix4();
  batch.getMatrixAt(0, first);
  threats.clear();
  for (const actor of actors) {
    actor.group.rotation.y = Math.PI;
    threats.add(actor, camera);
  }
  assert.equal(batch.count, 0);
  assert.equal(batch.visible, false);
  const robot = actors[0];
  robot.group.rotation.y = 0;
  updateHumanShell(robot, 0.15, { alive: true, hp: 100, anim: { crouch: 1 } });
  threats.add(robot, camera);
  batch.getMatrixAt(0, second);
  assert.ok(second.elements[13] < first.elements[13] - 0.1, "flare follows the crouching head");
  assert.notEqual(first.elements[10], second.elements[10], "alert pulses");
  robot.bones.head.rotation.y = Math.PI / 2;
  threats.add(robot, camera);
  threats.add(createOperator({ id: "bot", style: "vanguard" }), camera);
  assert.equal(batch.count, 1, "head facing wins over torso and operators never flare");
});

test("a deployed garrison unit retains alerts with a hunt plan, until occluded, killed or retired", async () => {
  const ctx = await arena([], 53, true);
  ctx.camera = cameraAtVisor();
  ctx.player.pos.set(0, 0, 10);
  ctx.player.eye.copy(ctx.camera.position);
  const config = { ...BOUNTY, hanging: null, garrison: { ...BOUNTY.garrison, patrols: 0, bossSquad: ["boss"] } };
  const teams = [{ id: "alpha", start: { pos: ctx.player.pos, yaw: 0 }, members: [{ id: "player", slot: "player" }] }];
  const sites = { lair: { pos: v(), zone: "UG" }, elites: [], gates: [], extractions: [] };
  const match = startMatch(ctx, { teams, sites }, config);
  const foe = match.roster.members("garrison")[0].body;
  assert.ok(foe.hunt.distant);
  ctx.enemies.update(1 / 60);
  assert.equal(foe.rig.human.style, "boss", "a distant body has its grade before the first animated frame");
  foe.pos.set(0, 0, 0);
  foe.yaw = 0;
  match.step();
  assert.equal(foe.rig.human.style, "boss");
  assert.ok(foe.hunt && !foe.hunt.distant);
  const tick = () => {
    ctx.enemies.update(1 / 60);
    return ctx.scene.getObjectByName("robot-threats").count;
  };
  assert.equal(tick(), 1);
  ctx.physics.raycast = () => ({ dist: 3 });
  assert.equal(tick(), 0);
  ctx.physics.raycast = () => null;
  foe.absent = true;
  assert.equal(tick(), 0);
  foe.absent = false;
  assert.equal(tick(), 1);
  foe.alive = false;
  assert.equal(tick(), 0);
  ctx.enemies.clear();
  assert.equal(ctx.scene.getObjectByName("robot-threats").visible, false);
});
