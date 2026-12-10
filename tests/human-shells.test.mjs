import test from "node:test";
import assert from "node:assert/strict";
import {
  BONE_NAMES,
  OPERATOR_STYLES,
  buildOperatorGeometry,
  buildRifleGeometry,
  operatorMaterial,
} from "../src/enemies/operator-mesh.js";
import { createOperator, loadHumanShells } from "../src/enemies/human-shells.js";

test("every operator vertex is rigidly bound to exactly one skeleton bone", () => {
  for (const style of Object.keys(OPERATOR_STYLES)) {
    const geometry = buildOperatorGeometry(style);
    const { position, skinIndex, skinWeight, glow, color } = geometry.attributes;
    assert.equal(skinIndex.count, position.count);
    assert.equal(glow.count, position.count);
    assert.equal(color.count, position.count);
    for (let index = 0; index < position.count; index++) {
      assert.ok(skinIndex.getX(index) > 0 && skinIndex.getX(index) < BONE_NAMES.length);
      assert.equal(skinWeight.getX(index), 1);
      assert.equal(skinWeight.getY(index) + skinWeight.getZ(index) + skinWeight.getW(index), 0);
    }
    // Hardware budget: a whole body stays well under a thousand triangles.
    assert.ok(position.count / 3 < 600, `${style} uses ${position.count / 3} triangles`);
    assert.equal(buildOperatorGeometry(style), geometry, "geometry is cached per archetype");
  }
});

test("the body stands on the ground, faces +X and carries the firing arm at +Z", () => {
  const geometry = buildOperatorGeometry("raider");
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  assert.ok(Math.abs(box.min.y) < 0.01 && box.max.y > 1.75 && box.max.y < 1.95);
  assert.ok(Math.abs(box.max.z + box.min.z) < 1e-6, "left/right symmetric");
  const { position, glow } = geometry.attributes;
  let visorX = -Infinity;
  for (let index = 0; index < position.count; index++) {
    if (glow.getX(index) > 3 && position.getY(index) > 1.6) visorX = Math.max(visorX, position.getX(index));
  }
  assert.ok(visorX > 0.09, "the glowing visor sits on the +X face of the helmet");
});

test("bodies and weapons share one material and one draw call each", async () => {
  const templates = await loadHumanShells();
  assert.ok(templates.length >= 1);
  const a = createOperator(templates[0], 0), b = createOperator(templates[0], 1);
  assert.equal(a.skin.material, b.skin.material);
  assert.equal(a.skin.material, operatorMaterial());
  assert.equal(a.skin.geometry, b.skin.geometry);
  let meshes = 0;
  a.group.traverse((object) => { if (object.isMesh && object.visible) meshes++; });
  assert.equal(meshes, 2, "one skinned body + one rifle (the muzzle flash is hidden)");
  assert.ok(a.skin.boundingSphere.radius > 1.5, "fixed culling bound instead of frustumCulled = false");
  assert.equal(a.skin.frustumCulled, true);
});

test("third-person weapons are tiny silhouettes with solver anchors", () => {
  for (const id of ["m77", "bully", "wstr"]) {
    const geometry = buildRifleGeometry(id);
    assert.ok(geometry.attributes.position.count / 3 < 120);
    const { muzzle, fore, mag, bolt } = geometry.userData.anchors;
    assert.ok(muzzle[2] < fore[2] && fore[2] < 0, "muzzle and handguard sit ahead of the grip (-Z)");
    assert.equal(mag.length, 3);
    assert.equal(bolt.length, 3);
  }
});

test("archetypes swap silhouette without rebuilding the rig", () => {
  const human = createOperator();
  const skeleton = human.skeleton;
  human.setStyle("heavy");
  assert.equal(human.skin.geometry, buildOperatorGeometry("heavy"));
  assert.equal(human.skin.skeleton, skeleton);
});
