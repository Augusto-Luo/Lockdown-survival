import test from "node:test";
import assert from "node:assert/strict";
import { ENEMY_DIFFICULTY, applyEnemyDifficulty } from "../src/enemies/difficulty.js";
import { SHIELD, fitShield, shieldAbsorb, shieldCovers, shieldUp, tickShield } from "../src/enemies/shield.js";
import { FLAG, packFlags } from "../src/net/sync.js";

// yaw 0 faces +Z; a hit from the front travels towards -Z
const FRONT = { x: 0, y: 0, z: -1 }, BACK = { x: 0, y: 0, z: 1 }, SIDE = { x: 1, y: 0, z: 0 };
const unit = (role) => applyEnemyDifficulty({ yaw: 0, alive: true }, role);
const raised = (role) => {
  const enemy = unit(role);
  tickShield(enemy, SHIELD.raiseAfter, true);
  return enemy;
};

test("only ranking units carry a shield, the Boss a bigger one", () => {
  for (const role of ["scav", "raider", "heavy", "guard"]) assert.equal(unit(role).shield, null, role);
  const elite = unit("elite"), boss = unit("boss");
  assert.equal(elite.shield.hp, ENEMY_DIFFICULTY.elite.shield);
  assert.ok(boss.shield.max > elite.shield.max && elite.shield.max >= 100);
  assert.equal(shieldUp(elite), false, "down until there is a fight");
  assert.equal(fitShield(elite, 0), null, "a body reused for a rank-and-file unit has none");
});

test("it comes up a moment after the unit finds a target, not before", () => {
  const enemy = unit("elite");
  assert.equal(tickShield(enemy, 1, false), false);
  assert.equal(tickShield(enemy, SHIELD.raiseAfter / 2, true), false);
  assert.equal(tickShield(enemy, 0.01, false), false, "losing the target starts the wait again");
  assert.equal(tickShield(enemy, SHIELD.raiseAfter / 2, true), false);
  assert.equal(tickShield(enemy, SHIELD.raiseAfter / 2, true), true);
  assert.equal(shieldUp(enemy), true);
  assert.equal(tickShield(enemy, 1, true), false, "it comes up once");
  // an unraised shield stops nothing: the first shot of an ambush lands
  assert.deepEqual(shieldAbsorb(unit("elite"), 40, FRONT), { blocked: 0, through: 40, broke: false });
});

test("it covers the front only: the flanks, the back and a knife go through", () => {
  const enemy = raised("boss");
  assert.equal(shieldCovers(enemy, FRONT), true);
  assert.equal(shieldCovers(enemy, BACK), false);
  assert.equal(shieldCovers(enemy, SIDE), false, "square on the flank is outside the arc");
  const edge = (degrees) => ({ x: Math.sin((degrees * Math.PI) / 180), y: 0, z: -Math.cos((degrees * Math.PI) / 180) });
  assert.equal(shieldCovers(enemy, edge(SHIELD.arc / 2 - 3)), true);
  assert.equal(shieldCovers(enemy, edge(SHIELD.arc / 2 + 3)), false);
  assert.equal(shieldCovers(enemy, { x: 0, y: -1, z: -0.2 }), true, "a plunging hit from ahead is still the front");
  assert.equal(shieldCovers(enemy, null), false, "no direction: a knife");
  // it turns with the body
  enemy.yaw = Math.PI;
  assert.equal(shieldCovers(enemy, FRONT), false);
  assert.equal(shieldCovers(enemy, BACK), true);
  assert.deepEqual(shieldAbsorb(enemy, 30, FRONT), { blocked: 0, through: 30, broke: false });
  assert.equal(enemy.shield.hp, enemy.shield.max);
});

test("it soaks frontal hits whole, passes on only what breaks it, and never comes back", () => {
  const enemy = raised("elite"), max = enemy.shield.max;
  assert.deepEqual(shieldAbsorb(enemy, 50, FRONT), { blocked: 50, through: 0, broke: false });
  assert.equal(enemy.shield.hp, max - 50);
  assert.equal(enemy.hp, enemy.maxHp, "the body is untouched");
  const last = shieldAbsorb(enemy, max, FRONT);
  assert.deepEqual(last, { blocked: max - 50, through: 50, broke: true });
  assert.equal(shieldUp(enemy), false);
  assert.equal(enemy.shield.broken, true);
  assert.deepEqual(shieldAbsorb(enemy, 20, FRONT), { blocked: 0, through: 20, broke: false }, "gone: hits land");
  for (let i = 0; i < 100; i++) tickShield(enemy, 1, true);
  assert.equal(shieldUp(enemy), false, "no recharge, however long the fight goes on");
  assert.equal(enemy.shield.hp, 0);
});

test("a guest's page is told whether the shield stands", () => {
  const enemy = raised("elite");
  assert.equal(packFlags({ shield: shieldUp(enemy) }) & FLAG.shield, FLAG.shield);
  shieldAbsorb(enemy, 1e4, FRONT);
  assert.equal(packFlags({ shield: shieldUp(enemy), crouch: true }), FLAG.crouch);
  assert.equal(new Set(Object.values(FLAG)).size, Object.keys(FLAG).length, "every flag has its own bit");
});
