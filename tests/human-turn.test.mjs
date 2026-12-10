import test from "node:test";
import assert from "node:assert/strict";
import { recenterOperatorYaw } from "../src/enemies/human-pose.js";

test("large target turns use footwork without changing the aim direction", () => {
  const initialYaw = 4.0;
  let yaw = 0, turretYaw = initialYaw;
  for (let i = 0; i < 40; i++) {
    ({ yaw, turretYaw } = recenterOperatorYaw(yaw, turretYaw));
    assert.ok(Math.abs(Math.sin(yaw + turretYaw) - Math.sin(initialYaw)) < 1e-9);
    assert.ok(Math.abs(Math.cos(yaw + turretYaw) - Math.cos(initialYaw)) < 1e-9);
    assert.ok(Math.abs(turretYaw) <= 1.05000001);
  }
  assert.ok(Math.abs(yaw) > 0.5, "the feet take the excess rotation");
});

test("natural torso angles do not overshoot or trigger corrective footwork", () => {
  for (const turret of [-1.05, -0.6, 0, 0.6, 1.05]) {
    const result = recenterOperatorYaw(0.4, turret);
    assert.equal(result.yaw, 0.4);
    assert.equal(result.turretYaw, turret);
  }
  const result = recenterOperatorYaw(0, 1.051);
  assert.ok(Math.abs(result.turretYaw - 1.05) < 1e-9);
});
