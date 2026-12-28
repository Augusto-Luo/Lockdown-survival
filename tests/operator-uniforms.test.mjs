import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "../src/vendor/three-r180.js";
import { OPERATOR_STYLES, TEAM_COLORS } from "../src/enemies/operator-mesh.js";
import { createOperator, updateHumanShell } from "../src/enemies/human-shells.js";
import { squadHex } from "../src/ui/squad-colours.js";
import { squadBody } from "../src/enemies/bodies/squad-models.js";

test("every squad look selects the same Meshy asset for a lobby tint and a field team", () => {
  for (const [style, spec] of Object.entries(OPERATOR_STYLES)) {
    if (spec.family !== "operator") continue;
    for (const team of ["alpha", "hounds"]) {
      const match = squadBody(style, team);
      assert.equal(match.squad, team === "alpha" ? "wolves" : "hounds");
      assert.deepEqual(squadBody(style, squadHex(team)), match);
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
  assert.deepEqual(squadBody(human.style, human.team), { squad: "hounds", role: "vanguard" });
  assert.equal(human.skin.skeleton, rig);
});
