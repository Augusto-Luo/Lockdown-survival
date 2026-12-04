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
  near(damageAtRange(rifle, 200), 26);
});

test("no non-sniper body volley kills a low-tier enemy, while Longshot is the exception", () => {
  for (const archetype of ["scav", "raider"]) {
    for (const def of ARSENAL) {
      const enemy = applyEnemyDifficulty({}, archetype);
      const result = absorbEnemyDamage(enemy, volleyDamage(def, 0), "body");
      const remaining = enemy.hp - result.damage;
      if (def.id === "longshot") assert.ok(remaining <= 0, `${archetype} should die to one sniper body shot`);
      else assert.ok(remaining > 0, `${archetype} died to ${def.id}'s body volley: ${volleyDamage(def, 0)}`);
    }
  }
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
