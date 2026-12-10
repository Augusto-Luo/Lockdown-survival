import test from "node:test";
import assert from "node:assert/strict";
import { arena, startMatch, v } from "./bounty-arena.mjs";
import { BOUNTY } from "../src/match/bounty-config.js";
import { GARRISON } from "../src/match/teams.js";
import { chooseTarget, resolveDistantShot } from "../src/enemies/hunt-perception.js";
import { advanceTravel } from "../src/enemies/hunt-navigation.js";
import { currentTarget } from "../src/combat/combatants.js";

const team = (id, start, ...slots) => ({ id, start: { pos: v(start), yaw: 0 },
  members: slots.map((slot, i) => ({ id: slot === "player" ? slot : id + i, slot, name: id + i })) });
const sites = { lair: { pos: v(160), zone: "UG", label: "巢穴" },
  elites: [{ id: "elite-N1", zone: "N1", pos: v(-120), perk: "swift", key: true, label: "据点" }],
  gates: [{ id: "UG01", pos: v(100), label: "闸门" }],
  extractions: ["alpha", "hounds", "vultures"].map((team, i) => ({ id: "exit-" + team, team, pos: v(100 + i * 20), label: "撤离" })) };
const teams = [team("alpha", 0, "player", "sentinel"), team("hounds", 120, "vanguard", "sentinel"),
  team("vultures", -200, "vulture", "sentinel")];
async function game(garrison = {}, lineup = teams, selectedSites = sites) {
  const context = await arena([v(70), v(-100), v(240)]);
  const config = { ...BOUNTY, protectSeconds: 0, garrison: { ...BOUNTY.garrison, bossSquad: [], eliteSquad: [], patrols: 0, ...garrison } };
  const match = startMatch(context, { teams: lineup, sites: selectedSites }, config);
  const body = id => match.roster.get(id).body;
  const move = (id, x, z = 0) => {
    const unit = body(id);
    unit.pos.set(x, 0, z);
    unit.eye.copy(unit.pos).y += 1.4;
  };
  function run(t) { for (let i = 0; i < Math.round(t * 20); i++) match.step(); }
  return { ...match, config, body, move, run };
}

test("spawn on the same component in distinct slots with the kit's gun and armour", async () => {
  const { counts, roster, bots, context } = await game({ bossSquad: BOUNTY.garrison.bossSquad, patrols: 2 });
  assert.deepEqual(counts, { hunters: 5, garrison: 6 });
  for (const t of teams) for (const m of roster.members(t.id).filter(m => m.kind === "bot")) {
    const d = m.body.pos.distanceTo(t.start.pos);
    assert.ok(d >= 2 && d <= 4);
    // Kits only issue tier 1–2 guns and at most a tactical vest (src/raid/kits.js).
    const gear = { sentinel: ["m77", 40], vanguard: ["wstr", 65], vulture: ["bully", 40] };
    assert.deepEqual([m.body.weaponId, m.body.armorDurability], gear[m.archetype]);
    assert.equal(m.body.hunter.id, m.id);
    assert.deepEqual([m.body.rangeMin, m.body.rangeMax], BOUNTY.archetypes[m.archetype].engage);
  }
  for (const p of roster.members(GARRISON).filter(m => !m.body.squadId)) {
    assert.ok(teams.every(t => t.start.pos.distanceTo(p.body.pos) >= BOUNTY.garrison.patrolClearOfStart));
    assert.ok(p.body.pos.distanceTo(sites.lair.pos) >= 25);
  }
  bots.reset();
  assert.deepEqual(roster.list.map(m => m.id), ["player"]);
  assert.deepEqual(bots.status(), []);
  assert.equal(context.enemies.list.length, 0);
});

test("target selection respects allies, sight and standing threats before wounded enemies", async () => {
  const { context, move, body, rules } = await game({ patrols: 1 });
  for (const [id, x] of [["player", 0], ["alpha1", 1], ["patrol-0", 90], ["hounds0", 92], ["hounds1", 100]]) move(id, x);
  assert.equal(chooseTarget(body("alpha1"), context), null);
  assert.equal(currentTarget(body("alpha1"), context.player), null);
  const patrol = body("patrol-0");
  assert.equal(chooseTarget(patrol, context), body("hounds0"));
  rules.lethal("hounds0");
  rules.update(2);
  assert.equal(chooseTarget(patrol, context), body("hounds1"));
  move("hounds1", 255);
  assert.equal(chooseTarget(patrol, context), body("hounds0"));
  context.physics.lineOfSight = () => false;
  assert.equal(chooseTarget(patrol, context), null);
});

test("real bullets, direct hits, explosions and distant exchanges cannot hurt allies", async () => {
  const { context, body, move } = await game({ patrols: 2 });
  const mate = body("alpha1"), initial = [mate.hp, mate.armorDurability];
  context.enemies.raycast = () => ({ enemy: mate, dist: 2, part: "body", point: mate.pos });
  context.combat.playerShot(v(), v(1), { damage: 999 });
  context.combat.explode(mate.pos.clone(), 6, 999);
  assert.deepEqual([mate.hp, mate.armorDurability], initial);
  assert.equal(context.combat.stats.hits, 0);
  let hurt = 0;
  context.player.damage = () => hurt++;
  context.enemies.raycast = () => null;
  context.combat.enemyShot(v(0, 1, -2), v(0, 0, 1), { shooter: mate, damage: 90 });
  assert.equal(hurt, 0);
  for (const [a, b] of [["hounds0", "hounds1"], ["patrol-0", "patrol-1"]]) {
    move(a, 18); move(b, 20);
    const enemy = body(b);
    assert.equal(enemy.damage(999, enemy.pos, null, "body", body(a)), false);
    assert.equal(resolveDistantShot(body(a), enemy, () => 0, 999), false);
    assert.equal(enemy.hp, enemy.maxHp);
  }
});

test("downed rigs stop, flinch protection, revive health and once-only kill attribution", async () => {
  const { context, body, move, run, rules } = await game();
  const victim = body("hounds0"), foe = body("vultures0"), deaths = [];
  context.events.on("enemy:killed", e => deaths.push([e.victimId, e.killerId, e.cause]));
  const hit = (n, who) => victim.damage(n, victim.pos, null, "body", who);
  assert.equal(hit(999, foe), false);
  const spot = victim.pos.clone();
  run(1);
  assert.deepEqual(victim.pos, spot);
  assert.equal(victim.hp, 1);
  assert.ok(victim.rig.group.scale.y < 0.6 && victim.alive);
  assert.equal(hit(1, foe), false);
  move("hounds1", spot.x, spot.z);
  for (let i = 0; i < 85; i++) rules.update(0.05, { hounds1: { interact: true } });
  assert.equal(victim.downed, false);
  assert.equal(victim.hp, BOUNTY.downed.reviveHealth);
  hit(999, null);
  hit(999, null);
  assert.deepEqual(deaths, [["hounds0", "player", "player"]]);
  const other = body("vultures0");
  other.damage(999, other.pos, null, "body", body("hounds1"));
  rules.update(BOUNTY.downed.grace + 0.1);
  assert.equal(other.damage(0.1, other.pos, null, "body", body("hounds1")), true);
  assert.deepEqual(deaths.at(-1), ["vultures0", "hounds1", "bot"]);
  body("alpha1").damage(999, spot, null, "body", body("hounds1"));
  rules.update(31);
  assert.deepEqual(deaths.at(-1), ["alpha1", null, "bleed"]);
  assert.equal(context.combat.stats.kills, 1);
});

test("a companion follows, escorts the player and holds only the revive interaction", async () => {
  const { body, move, run, rules, step, bots } = await game();
  move("alpha1", 0); move("player", 65);
  run(10);
  const mate = body("alpha1");
  assert.ok(mate.pos.distanceTo(body("player").pos) < 30);
  assert.equal(bots.status().find(u => u.id === "alpha1").plan, "follow");
  move("player", -120); move("alpha1", -120);
  run(1);
  assert.equal(rules.holdsKey("alpha1"), false);
  rules.bossKilled({ by: "player", pos: body("player").pos.clone() });
  run(1);
  assert.deepEqual(rules.carrying("alpha1"), []);
  rules.update(2, { player: { interact: true } });
  run(1);
  assert.equal(mate.hunt.plan, "escort");
  rules.lethal("player");
  const intents = [];
  for (let i = 0; i < 200 && !rules.isUp("player"); i++) intents.push(step().alpha1);
  assert.ok(intents.filter(Boolean).length >= 80);
  assert.equal(rules.isUp("player"), true);
  assert.deepEqual(rules.carrying("alpha1"), []);
});

test("elite death reports the site and the key carrier opens a gate", async () => {
  const { body, move, run, rules, log } = await game({ eliteSquad: ["elite"] });
  move("hounds0", -120); move("elite-N1-0", -119);
  body("elite-N1-0").damage(9999, v(-119), null, "body", body("hounds0"));
  assert.equal(log.find(e => e.type === "elite:killed").site, "elite-N1");
  run(3);
  assert.equal(rules.holdsKey("hounds0"), true);
  move("hounds0", 100); run(3);
  assert.equal(rules.view("hounds").gate.state, "opening");
});

test("a flashed hunter and guard cannot fire until recovered", async () => {
  const { body, move, run, context } = await game({ patrols: 1 });
  move("hounds0", 0); move("patrol-0", 10); move("hounds1", 100);
  const hunter = body("hounds0"), guard = body("patrol-0");
  hunter.blindUntil = guard.blindUntil = 5;
  let fired = 0;
  context.events.on("enemy:fire", e => { if (e.enemy === hunter || e.enemy === guard) fired++; });
  run(4); assert.equal(fired, 0);
  run(15); assert.ok(fired > 0);
});

test("a companion prioritizes threats to the player and enemies along their recent shot", async () => {
  const { context, body, move } = await game();
  move("alpha1", 0); move("player", 2);
  move("hounds0", 12); move("vultures0", 0, 14);
  const mate = body("alpha1");
  assert.equal(chooseTarget(mate, context), body("hounds0"));
  body("vultures0").hunt.target = body("player");
  assert.equal(chooseTarget(mate, context), body("vultures0"));
  body("vultures0").hunt.target = null;
  context.events.emit("weapon:fire", { origin: body("player").eye.clone(), dir: v(0, 0, 1) });
  assert.equal(chooseTarget(mate, context), body("vultures0"));
});

test("camera-side hunters use the real muzzle, tracer and hit geometry against rivals", async () => {
  const { context, body, move, run } = await game();
  move("alpha1", 1, -4); move("hounds0", 1, 10); move("hounds1", 130);
  let tracers = 0, wounds = 0;
  const patterns = new Map();
  context.fx.tracer = () => tracers++;
  context.events.on("enemy:fire", ({ enemy }) => {
    if (!enemy.hunt.distant) patterns.set(enemy.weaponId, tracers);
    tracers = 0;
  });
  context.events.on("enemy:hit", e => { if (e.enemy === body("hounds0")) wounds++; });
  run(20);
  assert.equal(body("alpha1").hunt.distant, false);
  assert.equal(patterns.get("m77"), 1); // the sentinel mate fires single tracers
  assert.equal(patterns.get("wstr"), 8);
  assert.ok(wounds > 0);
});

test("a patroller shoots a visible bot and its squad can flank a bot observer's contact", async () => {
  const { context, body, move, run } = await game({ patrols: 1, eliteSquad: ["elite", "guard", "guard"] });
  move("hounds0", 149); move("hounds1", 210); move("patrol-0", 146);
  move("elite-N1-0", 160); move("elite-N1-1", 162); move("elite-N1-2", 158);
  let patrolShots = 0, flanks = 0;
  context.events.on("enemy:fire", ({ enemy }) => {
    if (enemy === body("patrol-0") && enemy.hunt.target?.hunter?.team === "hounds") patrolShots++;
  });
  for (let i = 0; i < 32; i++) {
    run(0.25);
    if (context.enemies.list.some(e => e.squadTarget?.hunter?.team === "hounds" && e.squadOrder === "flank")) flanks++;
  }
  assert.ok(patrolShots > 0);
  assert.ok(flanks > 0);
});

test("the companion follows the route through a gap and faces the player from overwatch", async () => {
  const { context, body, move, run } = await game({}, [teams[0]]);
  move("player", 65); move("alpha1", 0);
  context.physics.nav.findPath = (from, goal) => {
    if (from.x <= 8 && goal.x >= 12) return [v(8, 0, 10), v(12, 0, 10), goal.clone()];
    return [goal.clone()];
  };
  let crossed = false;
  for (let i = 0; i < 400; i++) {
    run(0.05);
    const pos = body("alpha1").pos;
    if (pos.x > 8 && pos.x < 12) {
      assert.ok(pos.z >= 9.9);
      crossed = true;
    }
  }
  const mate = body("alpha1"), lead = body("player").pos;
  assert.ok(crossed);
  assert.ok(mate.pos.distanceTo(lead) >= 14 && mate.pos.distanceTo(lead) <= 26);
  const bearing = Math.atan2(lead.x - mate.pos.x, lead.z - mate.pos.z);
  assert.ok(Math.cos(mate.yaw - bearing) > 0.98);
});

test("acquiring another target preserves the remaining offscreen volley cooldown", async () => {
  const { context, body, move, run } = await game({}, teams.slice(1));
  move("hounds0", 0); move("vultures0", 6); move("hounds1", 150); move("vultures1", 165);
  const shooter = body("hounds0");
  shooter.hunt.shotAt = 10;
  let shots = 0;
  context.events.on("enemy:fire", e => { if (e.enemy === shooter) shots++; });
  run(1);
  assert.equal(shooter.hunt.target, body("vultures0"));
  move("vultures0", 120); move("vultures1", 5);
  run(1);
  assert.equal(shooter.hunt.target, body("vultures1"));
  assert.equal(shots, 0);
  assert.ok(shooter.hunt.shotAt >= 10);
});

test("silent item knowledge remains stale until the observing team approaches", async () => {
  const { rules, move, run, body } = await game();
  rules.eliteKilled({ site: "elite-N1", by: "hounds0", pos: v(-120) });
  move("vultures0", -120); rules.update(1.1, { vultures0: { interact: true } });
  assert.equal(rules.holdsKey("vultures0"), true);
  assert.ok(rules.view("hounds").items.some(i => i.kind === "key"));
  move("hounds0", -118); run(1);
  assert.equal(rules.view("hounds").items.some(i => i.kind === "key"), false);
  assert.equal(body("hounds0").hunt.match.rules.view("hounds").keys.length, 0);
});

test("sealed gates prevent hunters choosing an underground destination", async () => {
  const { body, run } = await game();
  run(3);
  for (const id of ["hounds0", "hounds1", "vultures0", "vultures1"]) {
    const goal = body(id).hunt.destination;
    assert.ok(!goal || goal.y >= -2);
  }
});

test("alarm sends looters to a gate and a carrier to its own exit", async () => {
  const { rules, move, body, run } = await game();
  rules.eliteKilled({ site: "elite-N1", by: "hounds0", pos: v(-120) });
  move("hounds0", -120); rules.update(1.1, { hounds0: { interact: true } });
  move("hounds0", 100); rules.update(1.6, { hounds0: { interact: true } });
  move("vultures0", -200); run(1);
  assert.equal(body("vultures0").hunt.plan, "gate");
  rules.bossKilled({ by: "hounds0", pos: v(100) });
  move("hounds0", 100);
  rules.update(1.6, { hounds0: { interact: true } });
  run(1);
  assert.equal(body("hounds0").hunt.plan, "extract");
  assert.equal(body("hounds0").hunt.destination.x, 120);
});


test("swift increases travel speed and plating reduces hunter damage", async () => {
  const modified = { ...sites, elites: [
    { ...sites.elites[0], perk: "swift", key: false },
    { id: "elite-W1", zone: "W1", pos: v(-80), perk: "plating", key: false, label: "据点" },
  ] };
  const { rules, body, move, context } = await game({}, teams, modified);
  const hunter = body("hounds0"), attacker = body("vultures0");
  rules.eliteKilled({ site: "elite-N1", by: "hounds0", pos: v(-120) });
  move("hounds0", -120); rules.update(1.1, { hounds0: { interact: true } });
  assert.equal(rules.perkValue("hounds0", "speed"), 0.08);
  hunter.hunt.destination = v(-80); hunter.hunt.travelSpeed = 1; hunter.hunt.working = false;
  const before = hunter.pos.clone();
  context.enemies.update(1);
  assert.ok(Math.abs(hunter.pos.distanceTo(before) - 0.054) < 0.01, `distance ${hunter.pos.distanceTo(before)}`);
  rules.eliteKilled({ site: "elite-W1", by: "hounds0", pos: v(-80) });
  move("hounds0", -80); rules.update(1.1, { hounds0: { interact: true } });
  hunter.armorDurability = 0;
  const hp = hunter.hp;
  hunter.damage(10, hunter.pos, null, "body", attacker);
  assert.ok(Math.abs((hp - hunter.hp) - 8.8) < 0.001);
});


test("sealed gates reject routes that cut through the underground", async () => {
  const { body } = await game();
  const hunter = body("hounds0"), before = hunter.pos.clone();
  hunter.hunt.destination = before.clone().add(v(20));
  hunter.nextPath = 0;
  const nav = { findPath: () => [v(before.x, -8, before.z), hunter.hunt.destination] };
  advanceTravel(hunter, nav, { take: () => true }, 1, 1, 3);
  assert.deepEqual(hunter.pos, before);
  assert.equal(hunter.path, null);
});
