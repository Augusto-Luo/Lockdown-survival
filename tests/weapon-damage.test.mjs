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
  near(damageAtRange(smg, 0), 7.25);
  near(damageAtRange(smg, 14), 7.25);
  near(damageAtRange(smg, 31), 5.25625);
  near(damageAtRange(smg, 48), 3.2625);
  near(damageAtRange(smg, 90), 3.2625);
  const rifle = ARSENAL.find((def) => def.id === "m77");
  near(damageAtRange(rifle, 100), 16.5 * 0.52); // tier 2 M77: 16.5 damage, floor 52%
});

test("only the shotgun and a full ZEUS charge drop an unarmoured scav with one close body volley", () => {
  const scav = applyEnemyDifficulty({}, "scav");
  assert.deepEqual(ARSENAL.filter((def) => volleyDamage(def) >= scav.hp).map((def) => def.id), ["wstr", "zeus"]);
  const shotgun = ARSENAL.find((def) => def.id === "wstr");
  const raider = applyEnemyDifficulty({}, "raider");
  assert.ok(absorbEnemyDamage(raider, { amount: volleyDamage(shotgun), penetration: shotgun.penetration }).damage < raider.hp);
  assert.ok(volleyDamage(shotgun, 25) < scav.hp, "falloff costs the single-barrel kill");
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
  near(applied, 5.25625);
  assert.equal(combat.stats.hits, 1);
});
