import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "../src/vendor/three-r180.js";
import { createRandom } from "../src/core/random.js";
import { DRAWS, GUARANTEED, ITEMS, LOOT } from "../src/raid/items.js";
import { KITS } from "../src/raid/kits.js";
import { CHARACTERS } from "../src/raid/characters.js";
import { containerLoot, enemyLoot, zoneRisk } from "../src/raid/risk.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { ENEMY_DIFFICULTY } from "../src/enemies/difficulty.js";
import { exposedExchange, shotsToKill, timeToKill } from "./balance-metrics.mjs";

test("nothing in the game has a price and every loot table is made of real combat gear", () => {
  for (const [id, def] of Object.entries(ITEMS)) {
    assert.equal(def.value, undefined, id);
    assert.ok(["weapon", "armor", "medical", "armor_kit", "ammo", "throwable", "core"].includes(def.kind), id);
  }
  for (const [name, table] of Object.entries(LOOT)) {
    assert.equal(table.reduce((sum, [, weight]) => sum + weight, 0), 100, name);
    assert.ok(table.every(([id]) => ITEMS[id]), name);
  }
  for (const kit of KITS) assert.equal(kit.price, undefined, kit.id);
});

test("themed ground loot leans on ammo and armour repair; each risk tier adds a chance at gear", () => {
  for (const type of ["health", "medical", "supply", "ammo", "military", "salvage"]) {
    const table = LOOT[type === "health" ? "medical" : type];
    for (const risk of [0, 1, 2]) {
      const rng = createRandom(1308);
      let weaponOrArmor = 0;
      for (let i = 0; i < 4000; i++) {
        const items = containerLoot(type, risk, rng);
        assert.equal(items.length, risk + 1);
        assert.ok(items.every((e) => ITEMS[e.id] && e.qty === (ITEMS[e.id].pickup ?? 1)));
        assert.ok(table.some(([id]) => id === items[0].id));
        weaponOrArmor += ["weapon", "armor"].includes(ITEMS[items.at(-1).id].kind);
      }
      // the extra contested / strategic draw is gear about a third to half the time, never most of the time
      if (risk === 1) assert.ok(weaponOrArmor / 4000 > 0.33 && weaponOrArmor / 4000 < 0.45, `${type} risk 1`);
      if (risk === 2) assert.ok(weaponOrArmor / 4000 > 0.44 && weaponOrArmor / 4000 < 0.56, `${type} risk 2`);
    }
  }
  const share = (table, ids) => LOOT[table].filter(([id]) => ids.includes(id)).reduce((sum, [, w]) => sum + w, 0) / 100;
  for (const table of ["supply", "salvage", "military", "ammo", "contested", "strategic", "scav", "raider", "heavy", "guard"])
    assert.ok(share(table, ["ammo_light", "ammo_heavy", "armor_kit"]) >= 0.32, `${table} is mostly ammo and armour repair`);
  for (const table of ["supply", "salvage", "military", "medical", "ammo", "contested", "strategic", "scav", "raider", "heavy", "guard", "elite"])
    assert.ok(share(table, ["armor_kit"]) >= 0.08, `${table} carries armour repair`);
  assert.equal(zoneRisk({ x: 500, z: 500, y: 0 }), 0);
});

test("heavy plates and tier 3–4 guns only come from high-danger crates, the elite squads and the Boss", () => {
  const strongholds = ["strategic", "guard", "elite", "boss"];
  for (const [name, table] of Object.entries(LOOT)) {
    const strong = table.filter(([id]) => ITEMS[id].tier >= 3 || id === "vest_3");
    if (!strongholds.includes(name)) assert.deepEqual(strong, [], name);
    const vest3 = table.find(([id]) => id === "vest_3")?.[1] ?? 0;
    assert.ok(vest3 <= 10, `${name}: vest_3 ${vest3}%`);
  }
  // a fifth of a high-danger crate's draws at most is a heavy plate or a T3+ weapon is not enough to equip a squad
  const rng = createRandom(77);
  let vest3 = 0;
  for (let i = 0; i < 4000; i++) vest3 += containerLoot("supply", 2, rng).filter((e) => e.id === "vest_3").length;
  assert.ok(vest3 / 4000 < 0.1, "vest_3 per high-danger crate");
});

test("enemy drops: guaranteed supplies on the elite squad, random draws by role, duplicates merged", () => {
  const count = (loot, id) => loot.filter((e) => e.id === id).reduce((sum, e) => sum + e.qty, 0);
  for (const [role, draws, guaranteed] of [
    ["scav", 1, {}],
    ["raider", 2, {}],
    ["heavy", 2, {}],
    ["guard", 1, { ammo_light: 30, ammo_heavy: 8, armor_kit: 1 }],
    ["elite", 3, { ammo_light: 60, ammo_heavy: 16, armor_kit: 1, medkit: 1 }],
    ["boss", 2, { ammo_light: 60, ammo_heavy: 16, medkit: 1 }],
  ]) {
    const rng = createRandom(321);
    const extra = Object.entries(guaranteed).reduce((sum, [id, qty]) => sum + qty / (ITEMS[id].pickup ?? 1), 0);
    for (let i = 0; i < 2000; i++) {
      const loot = enemyLoot(role, rng);
      assert.equal(loot.reduce((sum, e) => sum + e.qty / (ITEMS[e.id].pickup ?? 1), 0), draws + extra, role);
      assert.ok(loot.every((e) => e.qty <= (ITEMS[e.id].stack ?? 1)), `${role} stacks fit`);
      for (const [id, qty] of Object.entries(guaranteed)) assert.ok(count(loot, id) >= qty, `${role} always drops ${id}`);
    }
  }
  // scavs drop mostly ammo and bandages; a raider's best gun is the M77
  let matching = 0;
  const rng = createRandom(321);
  for (let i = 0; i < 3000; i++) matching += enemyLoot("scav", rng).filter((e) => ["bandage", "ammo_light", "ammo_heavy"].includes(e.id)).length;
  assert.ok(matching / 3000 >= 0.78);
  assert.ok(LOOT.raider.every(([id]) => (ITEMS[id].tier ?? 0) <= 2 && id !== "vest_3"));
  assert.deepEqual(enemyLoot("nobody", createRandom(1)).length, 1, "unknown roles fall back to the scav table");
});

test("clearing an elite squad with a starting kit is never a net loss in supplies", () => {
  // What a fight costs, in the units the loot pays: rounds for the kit's gun at a 55% hit
  // rate, fought where the gun still does full damage, the kit's own vest shot through once, and
  // 80 HP of healing.
  const HIT_RATE = 0.55;
  const squad = BOUNTY.garrison.eliteSquad.map((role) => ENEMY_DIFFICULTY[role]);
  const guaranteed = BOUNTY.garrison.eliteSquad.flatMap((role) => GUARANTEED[role] ?? []);
  const supply = (id) => guaranteed.filter((e) => e.id === id).reduce((sum, e) => sum + e.qty, 0);
  for (const kit of KITS) {
    const gun = ARSENAL.find((w) => w.id === kit.primary);
    const range = gun.falloff.start;
    const shots = squad.reduce((sum, role) => sum + shotsToKill(gun, role, range), 0);
    const rounds = shots / HIT_RATE;
    const ammo = ITEMS[gun.id].ammo;
    const repairs = ITEMS[kit.armor].durability / ITEMS.armor_kit.repair;
    const heal = 80 / ITEMS.medkit.heal;
    // guaranteed drops alone cover each kind of cost
    assert.ok(supply(ammo) >= rounds, `${kit.id}: ${supply(ammo)} rounds vs ${rounds.toFixed(2)} spent`);
    assert.ok(supply("armor_kit") >= repairs, `${kit.id}: ${supply("armor_kit")} repairs vs ${repairs.toFixed(2)} spent`);
    // healing is short on the guaranteed list; the random draws (5 of them) cover it on average
    const draws = BOUNTY.garrison.eliteSquad.reduce((sum, role) => sum + DRAWS[role], 0);
    const medsPerDraw = BOUNTY.garrison.eliteSquad.reduce((sum, role) => {
      const table = LOOT[role];
      const medkit = (table.find(([id]) => id === "medkit")?.[1] ?? 0) / 100;
      const bandage = ((table.find(([id]) => id === "bandage")?.[1] ?? 0) / 100) * (ITEMS.bandage.heal / ITEMS.medkit.heal);
      return sum + DRAWS[role] * (medkit + bandage);
    }, 0);
    assert.ok(draws >= 5);
    assert.ok(supply("medkit") + medsPerDraw >= heal, `${kit.id}: ${(supply("medkit") + medsPerDraw).toFixed(2)} medkits vs ${heal.toFixed(2)}`);
    // and on top of that, gear: each squad's draws hold a T3+ gun or heavy plate more often than not
    const strongPerSquad = BOUNTY.garrison.eliteSquad.reduce((sum, role) => {
      const share = LOOT[role].filter(([id]) => ITEMS[id].tier >= 3 || id === "vest_3").reduce((s, [, w]) => s + w, 0) / 100;
      return sum + DRAWS[role] * share;
    }, 0);
    assert.ok(strongPerSquad >= 0.9, `expected strong items per elite squad: ${strongPerSquad.toFixed(2)}`);
  }
});

test("the bounty config names real kits, profiles and zones, and the strongholds sit in hot zones", () => {
  assert.equal(BOUNTY.teams.length, 2);
  assert.ok(BOUNTY.teams.every((team) => team.members.length === 3));
  assert.equal(BOUNTY.teams.filter((team) => team.members.includes("player")).length, 1);
  for (const [id, archetype] of Object.entries(BOUNTY.archetypes)) {
    assert.ok(KITS.some((kit) => kit.id === archetype.kit), id);
    assert.ok(ENEMY_DIFFICULTY[archetype.profile], id);
    assert.ok(archetype.follow[0] < archetype.follow[1] && archetype.engage[0] < archetype.engage[1], id);
  }
  for (const team of BOUNTY.teams) for (const slot of team.members)
    assert.ok(["player", "mate"].includes(slot) || BOUNTY.archetypes[slot], slot);
  assert.ok(BOUNTY.archetypes[BOUNTY.mateDefault]);
  const { elites } = BOUNTY;
  assert.ok(elites.zones.length === 3 && elites.zones.every((code) => BOUNTY.zoneTiers[code] === 2 && code !== BOUNTY.lairZone));
  assert.equal(new Set(elites.titles.map((title) => title.beats)).size, elites.zones.length, "a Mini-Boss per stronghold, each with its own beats");
  const { clock } = BOUNTY;
  assert.equal(clock.startSeconds + elites.zones.length * clock.injectSeconds, clock.maxSeconds, "every time core counts in full");
  assert.equal(BOUNTY.zoneTiers[BOUNTY.lairZone], 2);
  for (const role of [...BOUNTY.garrison.bossSquad, ...BOUNTY.garrison.eliteSquad, ...BOUNTY.garrison.patrolMix.map(([id]) => id)])
    assert.ok(ENEMY_DIFFICULTY[role], role);
  assert.ok(Math.abs(BOUNTY.garrison.patrolMix.reduce((sum, [, w]) => sum + w, 0) - 1) < 1e-8);
});

test("exposed duels give an edge to the player but two attackers can exhaust a light vest", (t) => {
  for (const id of ["scav", "raider", "heavy"]) {
    const role = ENEMY_DIFFICULTY[id];
    const gun = ARSENAL.find((w) => w.id === role.weapon);
    assert.ok(role.hearRadius < role.sightRange);
    assert.ok(role.pursuitRange > role.sightRange && role.pursuitRange <= 60);
    const solo = exposedExchange(gun, role, 12, 1, false);
    const ratio = solo.death / solo.firstKill;
    // The heavy's gun is the double: both barrels settle one duel fast, and the reload after
    // them is what loses the next.
    const double = gun.reloadStyle === "break";
    assert.ok(ratio > 1.15 && ratio < (double ? 3.8 : 2.4), id);
    assert.ok(exposedExchange(gun, role, 12, 1).hp > 0);
    const crossfire = exposedExchange(gun, role, 12, 2, false);
    assert.ok(crossfire.death < solo.death * 0.7 && crossfire.death < 1.1, id);
    const flank = exposedExchange(gun, role, 12, 2);
    assert.ok(flank.hp < 15, id);
    if (flank.hp === 0) assert.ok(flank.death < solo.firstKill + (double ? gun.reloadEmptyT : 0), id);
    t.diagnostic(`${id}: player ${solo.firstKill.toFixed(2)}s, bot ${solo.death.toFixed(2)}s, vs two: ${flank.hp.toFixed(1)} HP`);
  }
});

test("new weapon types define a base reserve and rifle pickups cover 30 to 60 metres", () => {
  for (const gun of ARSENAL) {
    // one spare magazine; the double, whose "magazine" is its two barrels, comes with five reloads
    assert.equal(gun.reserve, gun.magSize * (gun.reloadStyle === "break" ? 5 : 1));
    assert.ok(gun.skillRounds > 0 && gun.skillRounds <= gun.reserve * 1.5);
    if (["m77", "b33", "twin_tap", "longshot", "zeus"].includes(gun.id)) {
      for (const distance of [30, 60]) assert.ok(timeToKill(gun, ENEMY_DIFFICULTY.raider, distance) < 0.8, gun.id);
    }
  }
});

test("Ghost scans only local live units and Quartermaster respects scarce cells", () => {
  const enemy = (x, alive = true) => ({ alive, pos: new Vector3(x, 0, 0) });
  const enemies = [enemy(48), enemy(49), enemy(2, false)];
  let ammo = 0;
  const c = {
    player: enemy(0),
    raid: { time: 7 },
    enemies: { list: enemies },
    weapon: { skillRounds: 3, addAmmo: (n) => (ammo += n) },
    events: { emit() {} },
  };
  CHARACTERS.ghost.activate(c);
  assert.deepEqual(
    enemies.map((e) => e.markedUntil),
    [11, undefined, undefined],
  );
  CHARACTERS.quartermaster.activate(c);
  assert.equal(ammo, 3);
});
