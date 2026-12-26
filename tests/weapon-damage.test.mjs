import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "../src/vendor/three-r180.js";
import { createEventBus } from "../src/core/events.js";
import { createCombat } from "../src/combat/combat.js";
import { applyEnemyDifficulty, absorbEnemyDamage } from "../src/enemies/difficulty.js";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { damageAtRange, volleyDamage } from "../src/weapons/damage.js";

const near = (actual, expected, tolerance = 1e-8) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);

test("SMG damage falls to 45 percent by 48 metres and never drops further", () => {
  const smg = ARSENAL.find((def) => def.id === "bully");
  near(damageAtRange(smg, 0), 18);
  near(damageAtRange(smg, 14), 18);
  near(damageAtRange(smg, 31), 13.05);
  near(damageAtRange(smg, 48), 8.1);
  near(damageAtRange(smg, 90), 8.1);
  const rifle = ARSENAL.find((def) => def.id === "m77");
  near(damageAtRange(rifle, 100), 26 * 0.52); // tier 2 M77: 26 damage, floor 52%
});

test("only the shotgun, Longshot and a full ZEUS charge drop an unarmoured scav with one close body volley", () => {
  const scav = applyEnemyDifficulty({}, "scav");
  assert.deepEqual(ARSENAL.filter((def) => volleyDamage(def) >= scav.hp).map((def) => def.id), ["longshot", "wstr", "zeus"]);
  const shotgun = ARSENAL.find((def) => def.id === "wstr");
  const raider = applyEnemyDifficulty({}, "raider");
  assert.ok(absorbEnemyDamage(raider, { amount: volleyDamage(shotgun), penetration: shotgun.penetration }).damage >= raider.hp);
  assert.ok(volleyDamage(shotgun, 25) >= scav.hp, "one barrel still does it at 25 m");
  assert.ok(volleyDamage(shotgun, shotgun.falloff.end) < scav.hp);
});

test("the real combat path applies SMG falloff at the ray hit distance", () => {
  let applied = 0;
  const context = {
    events: createEventBus(),
    physics: { raycast: () => null },
    enemies: {
      raycast: () => ({
        part: "body", dist: 31, point: new Vector3(), normal: new Vector3(),
        enemy: { damage(amount) { applied = amount; return false; } },
      }),
    },
  };
  const combat = createCombat(context);
  const smg = ARSENAL.find((def) => def.id === "bully");
  combat.playerShot(new Vector3(), new Vector3(0, 0, -1), {
    damage: (distance) => damageAtRange(smg, distance), range: 180,
  });
  near(applied, 13.05);
  assert.equal(combat.stats.hits, 1);
});
