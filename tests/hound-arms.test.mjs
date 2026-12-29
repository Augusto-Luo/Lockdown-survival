import test from "node:test";
import assert from "node:assert/strict";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { weaponShotProfile } from "../src/weapons/damage.js";
import { applyEnemyDifficulty, absorbEnemyDamage } from "../src/enemies/difficulty.js";
import { shieldAbsorb, tickShield } from "../src/enemies/shield.js";
import { kitDef, kitEntries, KITS } from "../src/raid/kits.js";
import { createInventory } from "../src/raid/inventory.js";
import { carriedLoad } from "../src/raid/weight.js";
import { duel } from "./pvp-ttk.mjs";

test("only bounty Hounds spawn with both guns and a shared ammo stack", () => {
  for (const [index, original] of KITS.entries()) {
    assert.equal(kitDef(original.id, "alpha"), original);
    assert.equal(kitDef(original.id, "hounds", true), original);
    const kit = kitDef(original.id, "hounds");
    const inventory = createInventory();
    inventory.startMatch(kit);
    const reserve = [32,24,24][index];
    assert.deepEqual(kitEntries(kit).slice(0,3).map(item => item.id), ["lever","revolver","vest_1"]);
    assert.equal(carriedLoad({carry:[kit.primary,kit.secondary], armor:kit.armor, bag:kit.supplies}).gear, 7);
    assert.equal(inventory.ammo.count("lever"), reserve);
    inventory.ammo.take("lever", 2);
    inventory.ammo.add("revolver", 5);
    assert.equal(inventory.ammo.count("lever"), reserve + 3);
    assert.equal(inventory.ammo.count("revolver"), reserve + 3);
    assert.equal(kit.supplies[0].qty, reserve);
  }
});

// Hits required with enough reserve ammunition, counting all pellets from a barrel together.
function weakHits(gun, role, facing = true, alreadyUp = true) {
  const enemy = applyEnemyDifficulty({ yaw: 0 }, role);
  const profile = weaponShotProfile(gun);
  enemy.shield.up = alreadyUp;
  const dir = { x: 0, z: facing ? -1 : 1 };
  for (let n = 1; n <= 100; n++) {
    for (let pellet = 0; pellet < (gun.pellets || 1); pellet++) {
      const { through } = shieldAbsorb(enemy, profile.damage(12) * profile.headshot, dir);
      const hit = { amount: through, penetration: profile.penetration };
      enemy.hp -= absorbEnemyDamage(enemy, hit, "weak").damage;
      if (enemy.hp <= 0) return n;
    }
    tickShield(enemy, 60 / gun.rpm, true);
  }
  return Infinity;
}

test("12 m weak hits use common damage through heavy vests and both NPC shields", () => {
  // Full vest, frontal elite, frontal Boss.
  const counts = {
    lever: [3, 6, 10], revolver: [4, 7, 12], m77: [8, 16, 29], bully: [19, 41, 73],
    magnum: [5, 10, 18], twin_tap: [6, 13, 23], b33: [10, 20, 36], wstr: [2, 5, 8],
    longshot: [2, 4, 6], zeus: [2, 4, 6],
  };
  for (const gun of ARSENAL) {
    const [player, elite, boss] = counts[gun.id];
    assert.equal(duel(gun, { vest: "vest_3", part: "weak" }).shots, player, gun.id);
    assert.equal(weakHits(gun, "elite"), elite, gun.id);
    assert.equal(weakHits(gun, "boss"), boss, gun.id);
    if (!gun.hound) continue;
    assert.equal(weakHits(gun, "elite", false), gun.id === "lever" ? 4 : 5);
    assert.equal(weakHits(gun, "boss", false), gun.id === "lever" ? 6 : 7);
    assert.equal(weakHits(gun, "elite", true, false), elite);
  }
});

test("12 m full-vest headshot breakpoints hold for both health pools", () => {
  for (const hp of [100, 118]) {
    for (const [id, vest, shots, seconds] of [
      ["revolver", "vest_2", 3, 120 / 140],
      ["revolver", "vest_3", 4, 180 / 140],
      ["lever", "vest_3", 3, 1],
    ]) {
      const gun = ARSENAL.find(g => g.id === id);
      const result = duel(gun, { distance: 12, hp, vest, part: "weak" });
      assert.equal(result.shots, shots, id);
      assert.ok(Math.abs(result.seconds - seconds) < 1e-6, id);
    }
  }
});
