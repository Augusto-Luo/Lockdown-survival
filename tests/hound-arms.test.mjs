import test from "node:test";
import assert from "node:assert/strict";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { bountyWeapon, weaponShotProfile } from "../src/weapons/damage.js";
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

function eliteHits(gun, facing, alreadyUp) {
  const e = applyEnemyDifficulty({yaw:0}, "elite");
  const profile = weaponShotProfile(gun);
  e.shield.up = alreadyUp;
  for (let n=1; n<=40; n++) {
    const {through} = shieldAbsorb(e, profile.damage(12)*profile.headshot, {x:0,z:facing ? -1 : 1});
    e.hp -= absorbEnemyDamage(e, {amount:through, penetration:profile.penetration}, "weak").damage;
    if (e.hp <= 0) return n;
    tickShield(e, 60/gun.rpm, true);
  }
}

test("bounty weak points against heavy vests and the elite's real frontal shield", () => {
  const counts = {lever:3,revolver:4,m77:8,bully:19,magnum:5,twin_tap:6,b33:10,wstr:2,longshot:2,zeus:2};
  for (const def of ARSENAL) {
    const gun = bountyWeapon(def);
    const target = {vest:"vest_3",part:"weak"};
    assert.equal(duel(gun, target).shots, counts[gun.id],gun.id);
    if (!gun.hound) continue;
    assert.equal(duel(gun, {...target,hp:118}).shots, counts[gun.id]);
    const unshielded = gun.id === "lever" ? 2 : 3;
    assert.equal(eliteHits(gun,true,true), unshielded + 1);
    assert.equal(eliteHits(gun,false,true), unshielded);
    assert.equal(eliteHits(gun,true,false), gun.id === "lever" ? 2 : 4);
  }
});

test("12 m full-vest headshot breakpoints hold for both health pools in both PvP profiles", () => {
  for (const hp of [100, 118]) {
    for (const [id, vest, shots, seconds] of [
      ["revolver", "vest_2", 3, 120 / 140],
      ["revolver", "vest_3", 4, 180 / 140],
      ["lever", "vest_3", 3, 1],
    ]) {
      const def = ARSENAL.find(gun => gun.id === id);
      for (const gun of [def, bountyWeapon(def)]) {
        const result = duel(gun, { distance: 12, hp, vest, part: "weak" });
        assert.equal(result.shots, shots, id);
        assert.ok(Math.abs(result.seconds - seconds) < 1e-6, id);
      }
    }
  }
});
