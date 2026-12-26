import test from "node:test";
import assert from "node:assert/strict";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from "../src/vendor/three-r180.js";
import { createGripSolver, operatorAimAngles, solveArmPose } from "../src/enemies/human-pose.js";

const close = (a, b, epsilon = 1e-6) => assert.ok(Math.abs(a - b) < epsilon, `${a} != ${b}`);

test("two-bone IK retains both segment lengths and reaches an anatomical target", () => {
  for (const side of [-1, 1]) {
    const target = [0.48, 1.28, side * 0.12];
    const pose = solveArmPose(side, target, [0.28, 1.02, side * 0.48]);
    close(pose.shoulder.distanceTo(pose.elbow), pose.upperLength);
    close(pose.elbow.distanceTo(pose.wrist), pose.foreLength);
    assert.ok(pose.wrist.distanceTo(new Vector3(...target)) < 1e-6);
    assert.ok(pose.elbow.y < pose.shoulder.y);
    for (const q of [pose.upper, pose.fore]) close(q.length(), 1);
  }
});

test("IK clamps extreme targets instead of stretching shoulders or neck", () => {
  const pose = solveArmPose(-1, [4, 2.8, -2], [0.2, 1, -0.4]);
  close(pose.shoulder.distanceTo(pose.elbow), pose.upperLength);
  close(pose.elbow.distanceTo(pose.wrist), pose.foreLength);
  assert.ok(pose.reachError > 0);
  assert.ok(Number.isFinite(pose.wrist.length()));
});

test("the measured butt pad seats at the right shoulder, not the left pectoral", () => {
  const rifle = new Group();
  rifle.add(new Mesh(new BoxGeometry(1, 0.14, 0.1), new MeshStandardMaterial()));
  const solve = createGripSolver(rifle, {
    def: { id: "bully" },
    anchors: { fore: [0, 0.06, -0.44], muzzle: [0, 0.12, -0.8] },
  });
  const pose = solve(1);
  close(pose.stock.x, -0.12);
  close(pose.stock.y, 1.355);
  close(pose.stock.z, 0.255);
  assert.ok(pose.stock.z > 0.2, "stock must be on the anatomical right");
  assert.ok(pose.hands.R[2] > 0.2, "firing hand stays on the right");
  assert.ok(Math.abs(pose.fore.x - pose.hands.R[0] - 0.12) < 1e-6);
  assert.notDeepEqual(pose.hands.L, pose.hands.R);
  const low = solve(0);
  assert.ok(low.stock.y < pose.stock.y);
});

test("support grips stay reachable without scaling the arms or changing aim direction", () => {
  for (const [id, expected] of [["m77", 0.2], ["wstr", 0.2], ["bully", 0.12], ["magnum", 0.08]]) {
    const solve = createGripSolver(new Group(), { def: { id }, anchors: { fore: [0, 0, -0.2] } });
    const pose = solve(1);
    close(pose.hands.L[0] - pose.hands.R[0], expected);
    for (const side of [-1, 1]) {
      const label = side === 1 ? "R" : "L";
      const target = new Vector3(...pose.hands[label]);
      if (label === "L") target.lerp(new Vector3(0, 1.36, side * 0.28), 0.22);
      const chest = new Quaternion();
      const arm = solveArmPose(side, target.toArray(), [0.3, 1.02, side * 0.48], chest.invert());
      assert.ok(arm.reachError < 0.08, `${id} ${label} cannot reach the grip`);
    }
  }
});


test("a bladed torso keeps the independent weapon mount on target", () => {
  const frame = operatorAimAngles({ tyaw: 0.1, tpitch: -0.25, hyaw: 0.2, hpitch: -0.18 }, 0, 0, 1);
  close(frame.chest[1], -0.054);
  close(frame.mount[1], 0.1);
  close(frame.mount[2], 0.25);
  close(frame.pelvis[1], -0.056);
  close(frame.spine[1], -0.07);
  close(frame.neck[1], 0.38);
  close(frame.head[2], -0.07);
  const forward = new Vector3(1, 0, 0).applyAxisAngle(new Vector3(0, 0, 1), frame.mount[2]);
  const rightShoulder = new Vector3(0, 0, 0.28).applyAxisAngle(new Vector3(0, 1, 0), frame.pelvis[1] + frame.spine[1] + frame.chest[1]);
  assert.ok(forward.y > 0, "negative target pitch must elevate the +X barrel");
  assert.ok(rightShoulder.x < 0, "the anatomical right shoulder blades backward");
  close(rightShoulder.y, 0);
});
