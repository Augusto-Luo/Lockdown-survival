import test from "node:test";
import assert from "node:assert/strict";
import { Group, Quaternion, Vector3 } from "../src/vendor/three-r180.js";
import { createGripSolver, operatorTurretLimit, solveArmPose } from "../src/enemies/human-pose.js";

test("low-ready and shouldered poses have distinct bounded torso turns", () => {
  assert.equal(operatorTurretLimit(0), 0.35);
  assert.equal(operatorTurretLimit(0.42), 0.35);
  assert.ok(Math.abs(operatorTurretLimit(1) - 0.75) < 1e-9);
  assert.ok(operatorTurretLimit(0.7) > operatorTurretLimit(0.42));
  assert.ok(operatorTurretLimit(1) < 0.76);
});

test("support grip travels from the receiver to the handguard without changing aim", () => {
  const solve = createGripSolver(new Group(), { def: { id: "m77" }, anchors: { fore: [0, 0, -0.2] } });
  const low = solve(0.42), aimed = solve(1);
  const lowReach = low.hands.L[0] - low.hands.R[0];
  const aimedReach = aimed.hands.L[0] - aimed.hands.R[0];
  assert.ok(lowReach < aimedReach);
  assert.ok(Math.abs(aimedReach - 0.2) < 1e-9);
  for (const pose of [low, aimed]) {
    const wrist = new Vector3(...pose.hands.L).lerp(new Vector3(0, 1.36, -0.28), 0.32 - 0.10 * (pose === low ? 0.42 : 1));
    const arm = solveArmPose(-1, wrist.toArray(), [0.34, 0.98, -0.42], new Quaternion());
    assert.ok(arm.reachError < 0.001);
  }
});
