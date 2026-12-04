import test from "node:test";
import assert from "node:assert/strict";
import { BoxGeometry, BufferAttribute, Group, MeshStandardMaterial, Vector3 } from "../src/vendor/three-r180.js";
import { attachHumanShell, updateHumanShell } from "../src/enemies/human-shells.js";

test("the bladed shoulder chain preserves aim, stock side and bone lengths", () => {
  const group = new Group(), mesh = new Group(), extraMesh = new Group();
  group.add(mesh, extraMesh);
  const geometry = new BoxGeometry(1, 1, 1);
  const count = geometry.attributes.position.count;
  geometry.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(count * 4), 4));
  geometry.setAttribute("skinWeight", new BufferAttribute(Float32Array.from({ length: count * 4 }, (_, index) => index % 4 === 0 ? 1 : 0), 4));
  const human = attachHumanShell({ group, mesh, extraMesh }, {
    id: "test", parts: [{ geometry, material: new MeshStandardMaterial() }],
  });
  const enemy = { alive: true, mode: "engage", speed: 0, flare: 0, tyaw: 0.3, tpitch: 0, hyaw: 0.1, hpitch: 0 };
  for (let i = 0; i < 50; i++) updateHumanShell(human, 0.1, enemy);
  assert.equal(human.rifle.parent, human.body);
  assert.equal(human.aim, 1);
  assert.ok(human.pose.stock.z > 0.2);
  assert.ok(human.lastReachError < 0.001);
  const torsoYaw = human.bones.pelvis.rotation.y + human.bones.spine.rotation.y + human.bones.chest.rotation.y;
  assert.ok(Math.abs(torsoYaw - (enemy.tyaw - 0.28)) < 1e-6);
  const barrel = new Vector3(0, 0, -1).applyQuaternion(human.rifle.quaternion);
  const target = new Vector3(1, 0, 0).applyAxisAngle(new Vector3(0, 1, 0), enemy.tyaw);
  assert.ok(barrel.dot(target) > 0.99999);
  for (const arm of Object.values(human.bones.arms)) {
    assert.deepEqual(arm.upper.scale.toArray(), [1, 1, 1]);
    assert.deepEqual(arm.fore.scale.toArray(), [1, 1, 1]);
  }
});
