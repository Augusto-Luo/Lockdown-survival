import test from "node:test";
import assert from "node:assert/strict";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { damageAtRange, weaponShotProfile } from "../src/weapons/damage.js";
import {
  ENEMY_DIFFICULTY as roles,
  applyEnemyDifficulty,
  absorbEnemyDamage,
} from "../src/enemies/difficulty.js";
import { createCombat } from "../src/combat/combat.js";
import { Vector3 } from "../src/vendor/three-r180.js";
import { timeToKill } from "./balance-metrics.mjs";

const guns = Object.fromEntries(ARSENAL.map((gun) => [gun.id, gun]));

test("each arsenal profile reaches the actual hit at its distance, part and remaining armor", () => {
  for (const gun of ARSENAL)
    for (const part of ["weak", "body"]) {
      const target = applyEnemyDifficulty({}, "heavy");
      const distance = gun.falloff.end;
      let reportedPart;
      target.damage = (amount, point, direction, hitPart) => {
        reportedPart = hitPart;
        target.hp -= absorbEnemyDamage(target, amount, hitPart).damage;
      };
      const events = { on() {}, emit() {} };
      const combat = createCombat({
        events,
        physics: { raycast: () => null },
        enemies: {
          raycast(origin, direction, limit) {
            if (distance > limit) return null;
            return {
              part,
              enemy: target,
              point: new Vector3(),
              dist: distance,
            };
          },
        },
      });
      combat.playerShot(
        new Vector3(),
        new Vector3(0, 0, -1),
        weaponShotProfile(gun),
      );
      assert.equal(reportedPart, part);
      const raw =
        gun.damage * gun.falloff.min * (part === "weak" ? gun.headshot : 1);
      const absorbed =
        raw *
        roles.heavy.reduction *
        (1 - gun.penetration) *
        (part === "weak" ? 0.3 : 1);
      assert.ok(
        Math.abs(target.hp - (roles.heavy.hp - raw + absorbed)) < 1e-8,
        gun.id,
      );
      assert.ok(
        Math.abs(target.armorDurability - roles.heavy.armor + absorbed) < 1e-8,
        gun.id,
      );
      assert.equal(damageAtRange(gun, gun.falloff.start), gun.damage);
      assert.ok(
        gun.falloff.start < gun.falloff.end && gun.falloff.end < gun.range,
      );
    }
});

test("near and far body TTK, weak hits, reloads and penetration keep distinct roles", () => {
  const t = (id, role, distance = 8, part) =>
    timeToKill(guns[id], roles[role], distance, part);
  assert.ok(t("m77", "scav") > 0.8 && t("m77", "scav") < 0.85);
  assert.ok(t("m77", "heavy") > 2.4 && t("m77", "heavy") < 2.6);
  assert.ok(t("m77", "boss") >= 8.7 && t("m77", "boss") <= 8.8);
  assert.ok(t("m77", "guard", 8, "weak") < t("m77", "guard") / 2);
  // Two barrels up close. Beyond falloff a third round needs an empty reload.
  assert.equal(t("wstr", "scav"), 0);
  assert.equal(t("wstr", "raider"), 60 / guns.wstr.rpm);
  assert.equal(t("wstr", "raider", 35), 60 / guns.wstr.rpm + guns.wstr.reloadEmptyT);
  assert.ok(t("wstr", "heavy", 35) > guns.wstr.reloadEmptyT);
  assert.equal(t("wstr", "raider", guns.wstr.range + 1), Infinity);
  assert.equal(t("longshot", "raider", 75, "weak"), 0);
  assert.ok(t("bully", "raider") < t("m77", "raider"));
  assert.ok(t("bully", "raider", 60) > t("m77", "raider", 60));
  assert.equal(t("magnum", "raider", 12, "weak"), 0.5);
  assert.ok(t("twin_tap", "scav") > 0.8 && t("twin_tap", "scav") < 0.9);
  assert.ok(t("b33", "guard") < t("twin_tap", "guard"));
  assert.ok(t("zeus", "heavy") < t("b33", "heavy"));
  assert.ok(
    guns.zeus.skillRounds < guns.m77.skillRounds / 3 &&
      guns.zeus.adsTime > guns.m77.adsTime,
  );
  assert.ok(t("magnum", "boss") > guns.magnum.reloadEmptyT);
  for (const gun of ARSENAL) {
    const times = ["scav", "raider", "guard", "heavy", "boss"].map((r) =>
      t(gun.id, r),
    );
    assert.deepEqual(
      times,
      times.slice().sort((a, b) => a - b),
    );
    assert.equal(Number.isFinite(times.at(-1)), !["bully", "magnum", "revolver"].includes(gun.id), gun.id);
  }
});

test("enemy fire threatens an exposed player while windups remain readable", () => {
  for (const [id, profile] of Object.entries(roles)) {
    const hits = Math.ceil(100 / (8 * profile.damage));
    assert.ok(hits >= 5 && hits <= 10, id);
    assert.ok(0.38 * profile.telegraph >= 0.18, id);
  }
  assert.ok(roles.boss.burst * 8 * roles.boss.damage > 150);
  assert.ok(roles.scav.burst * 8 * roles.scav.damage <= 140);
});
