import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "../src/vendor/three-r180.js";
import { OPERATOR_STYLES, TEAM_COLORS, buildOperatorGeometry } from "../src/enemies/operator-mesh.js";
import { createOperator, updateHumanShell } from "../src/enemies/human-shells.js";
import { squadHex } from "../src/ui/squad-colours.js";

test("the fallback Hound uniforms carry the same scarlet in the lobby and the field", () => {
  for (const role of ["warden", "ghost", "quartermaster", "vanguard", "sentinel", "vulture"]) {
    const match = buildOperatorGeometry(role, "hounds");
    const portrait = buildOperatorGeometry(role, squadHex("hounds"));
    assert.equal(portrait.attributes.position, match.attributes.position);
    assert.equal(portrait.userData.team, 0xd40721);
    assert.equal(portrait, match);
  }
});

test("each role has two cached squad silhouettes shared by lobby and match", () => {
  for (const [role, spec] of Object.entries(OPERATOR_STYLES)) {
    if (spec.family !== "operator") continue;
    const wolf = buildOperatorGeometry(role, "alpha");
    const hound = buildOperatorGeometry(role, "hounds");
    assert.notEqual(wolf.attributes.position, hound.attributes.position, role);
    for (const team of ["alpha", "hounds"]) {
      const geometry = buildOperatorGeometry(role, team);
      assert.equal(buildOperatorGeometry(role, TEAM_COLORS[team]), geometry);
      const { position, color, skinIndex, skinWeight } = geometry.attributes;
      assert.ok(position.count / 3 <= 7000, role);
      assert.equal(geometry.groups.length, 0);
      assert.equal(position.count, color.count);
      assert.ok(position.array.every(Number.isFinite) && color.array.every(Number.isFinite));
      for (let i = 0; i < position.count; i++) {
        assert.ok(skinIndex.getX(i) > 0 && skinWeight.getX(i) === 1);
      }
    }
  }
});

test("the portrait grip lifts to a normal aim, keeping the skeleton through a squad switch", () => {
  const actor = { alive: true, mode: "idle", anim: { portrait: true }, archetype: "warden" };
  const human = createOperator({ id: "seat", style: "warden", team: TEAM_COLORS.alpha });
  const rig = human.skeleton;
  const barrel = () => new Vector3(0, 0, -1).applyQuaternion(human.rifle.quaternion);
  for (const id of ["m77", "bully", "wstr", "magnum"]) {
    human.setWeapon(id);
    actor.mode = "idle";
    for (let i = 0; i < 120; i++) updateHumanShell(human, 1 / 60, actor);
    assert.ok(barrel().z < -0.7, "the portrait rifle is carried across the chest");
    actor.mode = "engage";
    for (let i = 0; i < 120; i++) {
      updateHumanShell(human, 1 / 60, actor);
      assert.ok(human.lastReachError < 0.001);
    }
    assert.ok(barrel().x > 0.999, "the ready animation returns to standard forward aim");
  }
  human.setStyle("warden", TEAM_COLORS.hounds);
  updateHumanShell(human, 1 / 60, actor);
  assert.equal(human.skin.geometry, buildOperatorGeometry("warden", "hounds"));
  assert.equal(human.skin.skeleton, rig);
});
