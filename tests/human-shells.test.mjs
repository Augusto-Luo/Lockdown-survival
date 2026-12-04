import test from "node:test";
import assert from "node:assert/strict";
import { Box3, BufferAttribute, BufferGeometry, Vector3 } from "../src/vendor/three-r180.js";
import { normalizedGeometry } from "../src/enemies/human-shells.js";

const BONES = [
  "root", "pelvis", "spine", "chest", "neck", "head",
  "upperArm.L", "forearm.L", "hand.L", "upperArm.R", "forearm.R", "hand.R",
  "thigh.L", "shin.L", "foot.L", "thigh.R", "shin.R", "foot.R",
];

function surface(points) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(points.flat()), 3));
  return normalizedGeometry(
    geometry,
    new Box3(new Vector3(-1, 0, -1), new Vector3(1, 2, 1)),
    new Vector3(0, 1, 0),
    0.5,
    { bones: BONES, indices: points.flatMap(() => [0, 0, 0, 0]), weights: points.flatMap(() => [1, 0, 0, 0]) },
  );
}

test("operator surface and weapon share forward +X and anatomical right +Z", () => {
  const geometry = surface([[0.5, 1.6, 0], [0, 1.4, 0.5], [0, 1.4, -0.5]]);
  const nose = new Vector3().fromBufferAttribute(geometry.attributes.position, 0);
  const right = new Vector3().fromBufferAttribute(geometry.attributes.position, 1);
  const left = new Vector3().fromBufferAttribute(geometry.attributes.position, 2);
  assert.ok(nose.distanceTo(new Vector3(0.25, 0.8, 0)) < 1e-6);
  assert.ok(right.distanceTo(new Vector3(0, 0.7, 0.25)) < 1e-6);
  assert.ok(left.distanceTo(new Vector3(0, 0.7, -0.25)) < 1e-6);
  assert.equal(geometry.attributes.position.count, geometry.attributes.skinIndex.count);
  assert.equal(geometry.attributes.position.count, geometry.attributes.skinWeight.count);
});
